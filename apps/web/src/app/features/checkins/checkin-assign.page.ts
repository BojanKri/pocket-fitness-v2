import { Component, computed, effect, inject, input, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { Router } from '@angular/router';
import { AlertController, IonSpinner } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { CheckinRecurrence, CheckinTemplate } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { Toasts } from '../../core/ui/toast.service';
import { ChipSelect } from '../../ui/chip-select';
import { PAGE } from '../../ui/ionic';
import { Segmented } from '../../ui/segmented';
import { todayStr } from '../sessions/dates';
import { draftProblem, fromDrafts, toDrafts, weekdayName, type QuestionDraft } from './checkin-utils';
import { QuestionEditor } from './question-editor';

/** Dodela check-in-a klijentu (/checkins/new?clientId=) ili izmena dodele (/checkins/:id/edit). */
@Component({
  imports: [...PAGE, IonSpinner, ChipSelect, Segmented, QuestionEditor, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/t/clients" text="" /></ion-buttons>
        <ion-title>{{ (id() ? 'checkins.editTitle' : 'checkins.assignTitle') | transloco }}</ion-title>
        <ion-buttons slot="end">
          <button
            type="button"
            class="pf-btn pf-btn--ghost pf-btn--sm"
            style="font-weight: 700"
            (click)="save()"
            [disabled]="busy() || loading()"
          >
            @if (busy()) {
              <ion-spinner name="crescent" />
            } @else {
              {{ (id() ? 'common.save' : 'checkins.assign') | transloco }}
            }
          </button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (loading()) {
          <div class="pf-skeleton" style="height: 320px"></div>
        } @else {
          @if (clientName()) {
            <span class="pf-small pf-muted">{{
              'checkins.forClient' | transloco: { name: clientName() }
            }}</span>
          }
          @if (!id() && templateOptions().length) {
            <div class="pf-field">
              <span class="pf-field__label">{{ 'checkins.fromTemplate' | transloco }}</span>
              <pf-chip-select
                [options]="templateOptions()"
                [multiple]="false"
                [scroll]="true"
                [value]="templateId() ? [templateId()!] : []"
                (valueChange)="pickTemplate($event[0])"
              />
            </div>
          }
          <div class="pf-field">
            <label for="cname">{{ 'checkins.name' | transloco }}</label>
            <input
              id="cname"
              class="pf-input"
              maxlength="80"
              [value]="name()"
              (input)="name.set($any($event.target).value); touch()"
              [placeholder]="'checkins.namePlaceholder' | transloco"
            />
          </div>

          <h2 class="pf-eyebrow">{{ 'checkins.questions' | transloco }}</h2>
          @if (id()) {
            <p class="pf-small pf-muted" style="margin: 0">
              {{ 'checkins.questionsFutureOnly' | transloco }}
            </p>
          }
          <pf-question-editor [(questions)]="questions" (changed)="touch()" />

          <h2 class="pf-eyebrow">{{ 'checkins.scheduleTitle' | transloco }}</h2>
          <pf-segmented
            [options]="recurrenceOptions()"
            [value]="recurrence()"
            (valueChange)="recurrence.set($event); touch()"
          />
          @if (recurrence() === 'EVERY_N_DAYS') {
            <div class="pf-field">
              <label for="interval">{{ 'checkins.intervalDays' | transloco }}</label>
              <input
                id="interval"
                class="pf-input"
                type="number"
                inputmode="numeric"
                min="2"
                max="30"
                [value]="interval()"
                (input)="interval.set(+$any($event.target).value || 2); touch()"
              />
            </div>
          }
          @if (recurrence() === 'WEEKDAYS') {
            <pf-chip-select
              [options]="weekdayOptions()"
              [value]="weekdays()"
              (valueChange)="weekdays.set($event); touch()"
              [label]="'checkins.weekdays' | transloco"
            />
          }
          <div class="dates">
            <div class="pf-field">
              <label for="start">{{ 'checkins.startDate' | transloco }}</label>
              <input
                id="start"
                class="pf-input"
                type="date"
                [min]="today"
                [value]="startDate()"
                (change)="startDate.set($any($event.target).value || today); touch()"
              />
            </div>
            <div class="pf-field">
              <label for="end">{{ 'checkins.endDate' | transloco }}</label>
              <input
                id="end"
                class="pf-input"
                type="date"
                [min]="startDate()"
                [value]="endDate()"
                (change)="endDate.set($any($event.target).value); touch()"
              />
            </div>
          </div>
          <span class="pf-small pf-muted">{{ 'checkins.rulesHint' | transloco }}</span>
          @if (!id()) {
            <label class="pf-between" style="justify-content: flex-start; gap: 12px">
              <input
                type="checkbox"
                style="width: 22px; height: 22px; accent-color: var(--pf-accent); flex: none"
                [checked]="saveAsTemplate()"
                (change)="saveAsTemplate.set($any($event.target).checked)"
              />
              <span class="pf-small">{{ 'checkins.saveAsTemplate' | transloco }}</span>
            </label>
          }
          @if (problem(); as p) {
            <p class="pf-field__error" role="alert">{{ p.key | transloco: { n: p.n } }}</p>
          }
          <button type="button" class="pf-btn" (click)="save()" [disabled]="busy()">
            {{ (id() ? 'common.save' : 'checkins.assign') | transloco }}
          </button>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .dates {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
  `,
})
export default class CheckinAssignPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(Toasts);

  /** Izmena postojeće dodele. */
  readonly id = input<string>();
  readonly clientId = input<string>();

  protected readonly today = todayStr();
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly name = signal('');
  protected readonly questions = signal<QuestionDraft[]>([]);
  protected readonly recurrence = signal<CheckinRecurrence>('DAILY');
  protected readonly interval = signal(7);
  protected readonly weekdays = signal<string[]>(['1']);
  protected readonly startDate = signal(todayStr());
  protected readonly endDate = signal('');
  protected readonly saveAsTemplate = signal(false);
  protected readonly templateId = signal<string | null>(null);
  protected readonly problem = signal<{ key: string; n: number } | null>(null);
  protected readonly clientName = signal('');
  private dirty = false;
  private originalStart = '';

  protected readonly templates = resource({
    params: () => (this.id() ? undefined : true),
    loader: () => this.api.checkins.templates(),
  });
  protected readonly templateOptions = computed(() =>
    (valueOf(this.templates)?.items ?? []).map((x) => ({ value: x.id, label: x.name })),
  );
  protected readonly recurrenceOptions = computed(() =>
    (['DAILY', 'EVERY_N_DAYS', 'WEEKDAYS'] as const).map((r) => ({
      value: r,
      label: this.t.translate(`checkins.recurrence.${r}`),
    })),
  );
  protected readonly weekdayOptions = computed(() => {
    const lang = this.t.getActiveLang();
    return [1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: String(d), label: weekdayName(d, lang) }));
  });

  constructor() {
    effect(() => {
      const id = this.id();
      if (id) void this.load(id);
    });
    effect(() => {
      const cid = this.clientId();
      if (!cid || this.id()) return;
      void this.api.coach
        .clients('ACTIVE')
        .then((r) => this.clientName.set(r.items.find((c) => c.id === cid)?.name ?? ''));
    });
  }

  private async load(id: string) {
    this.loading.set(true);
    try {
      const { assignment: a } = await this.api.checkins.assignment(id);
      this.name.set(a.name);
      this.questions.set(toDrafts(a.questions));
      this.recurrence.set(a.recurrence);
      this.interval.set(a.intervalDays ?? 7);
      this.weekdays.set(a.weekdays.length ? a.weekdays.map(String) : ['1']);
      this.startDate.set(a.startDate);
      this.originalStart = a.startDate;
      this.endDate.set(a.endDate ?? '');
      this.clientName.set(a.client.name);
      this.dirty = false;
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.loading.set(false);
    }
  }

  protected touch() {
    this.dirty = true;
    this.problem.set(null);
  }

  protected pickTemplate(id: string | undefined) {
    this.templateId.set(id ?? null);
    const tpl: CheckinTemplate | undefined = valueOf(this.templates)?.items.find((x) => x.id === id);
    if (!tpl) return;
    this.name.set(tpl.name);
    this.questions.set(toDrafts(tpl.questions));
    this.touch();
  }

  async save() {
    const problem = !this.name().trim()
      ? { key: 'checkins.nameRequired', n: 0 }
      : this.recurrence() === 'WEEKDAYS' && !this.weekdays().length
        ? { key: 'checkins.weekdaysRequired', n: 0 }
        : draftProblem(this.questions());
    if (problem) {
      this.problem.set(problem);
      return;
    }
    const schedule = {
      recurrence: this.recurrence(),
      intervalDays: this.recurrence() === 'EVERY_N_DAYS' ? Math.min(30, Math.max(2, this.interval())) : null,
      weekdays: this.recurrence() === 'WEEKDAYS' ? this.weekdays().map(Number) : [],
      endDate: this.endDate() || null,
    };
    this.busy.set(true);
    try {
      const id = this.id();
      if (id) {
        await this.api.checkins.update(id, {
          name: this.name().trim(),
          questions: fromDrafts(this.questions()),
          ...schedule,
          ...(this.startDate() !== this.originalStart ? { startDate: this.startDate() } : {}),
        });
        this.dirty = false;
        await this.toasts.show('checkins.saved');
        await this.router.navigate(['/checkins', id], { replaceUrl: true });
      } else {
        const a = await this.api.checkins.assign({
          clientId: this.clientId()!,
          name: this.name().trim(),
          questions: fromDrafts(this.questions()),
          startDate: this.startDate(),
          templateId: this.templateId(),
          saveAsTemplate: this.saveAsTemplate(),
          ...schedule,
        });
        this.dirty = false;
        await this.toasts.show('checkins.assigned');
        await this.router.navigate(['/checkins', a.id], { replaceUrl: true });
      }
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  async canLeave(): Promise<boolean> {
    if (!this.dirty) return true;
    const alert = await this.alerts.create({
      header: this.t.translate('builder.unsavedTitle'),
      message: this.t.translate('builder.unsavedText'),
      buttons: [
        { text: this.t.translate('builder.keepEditing'), role: 'cancel' },
        { text: this.t.translate('builder.discard'), role: 'destructive' },
      ],
    });
    await alert.present();
    return (await alert.onDidDismiss()).role === 'destructive';
  }
}
