import { Component, effect, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ActionSheetController, AlertController, IonSpinner } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { Toasts } from '../../core/ui/toast.service';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { draftProblem, fromDrafts, toDrafts, type QuestionDraft } from './checkin-utils';
import { QuestionEditor } from './question-editor';

/** Šablon check-in upitnika (/checkin-templates/new, /checkin-templates/:id). Dodele čuvaju svoju kopiju. */
@Component({
  imports: [...PAGE, IonSpinner, Icon, QuestionEditor, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/t/library" text="" /></ion-buttons>
        <ion-title>{{ (id() ? 'checkins.templates.edit' : 'checkins.templates.new') | transloco }}</ion-title>
        <ion-buttons slot="end">
          @if (id()) {
            <button
              type="button"
              class="pf-icon-btn"
              (click)="more()"
              [attr.aria-label]="'common.more' | transloco"
            >
              <pf-icon name="more" />
            </button>
          }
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
              {{ 'common.save' | transloco }}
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
          <div class="pf-field">
            <label for="tname">{{ 'checkins.name' | transloco }}</label>
            <input
              id="tname"
              class="pf-input"
              maxlength="80"
              [value]="name()"
              (input)="name.set($any($event.target).value); touch()"
              [placeholder]="'checkins.namePlaceholder' | transloco"
            />
          </div>
          <div class="pf-field">
            <label for="tdesc">{{ 'checkins.templates.description' | transloco }}</label>
            <input
              id="tdesc"
              class="pf-input"
              maxlength="500"
              [value]="description()"
              (input)="description.set($any($event.target).value); touch()"
            />
          </div>
          <h2 class="pf-eyebrow">{{ 'checkins.questions' | transloco }}</h2>
          @if (id()) {
            <p class="pf-small pf-muted" style="margin: 0">{{ 'checkins.templates.copyHint' | transloco }}</p>
          }
          <pf-question-editor [(questions)]="questions" (changed)="touch()" />
          @if (problem(); as p) {
            <p class="pf-field__error" role="alert">{{ p.key | transloco: { n: p.n } }}</p>
          }
          <button type="button" class="pf-btn" (click)="save()" [disabled]="busy()">
            {{ 'common.save' | transloco }}
          </button>
        }
      </div>
    </ion-content>
  `,
})
export default class CheckinTemplatePage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  private readonly alerts = inject(AlertController);
  private readonly sheets = inject(ActionSheetController);
  private readonly toasts = inject(Toasts);

  readonly id = input<string>();
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly name = signal('');
  protected readonly description = signal('');
  protected readonly questions = signal<QuestionDraft[]>([]);
  protected readonly problem = signal<{ key: string; n: number } | null>(null);
  private dirty = false;

  constructor() {
    effect(() => {
      const id = this.id();
      if (!id) return;
      this.loading.set(true);
      this.api.checkins
        .templates()
        .then((r) => {
          const t = r.items.find((x) => x.id === id);
          if (!t) return;
          this.name.set(t.name);
          this.description.set(t.description ?? '');
          this.questions.set(toDrafts(t.questions));
          this.dirty = false;
        })
        .catch((err) => this.toasts.error(err))
        .finally(() => this.loading.set(false));
    });
  }

  protected touch() {
    this.dirty = true;
    this.problem.set(null);
  }

  async save() {
    const problem = !this.name().trim()
      ? { key: 'checkins.nameRequired', n: 0 }
      : draftProblem(this.questions());
    if (problem) {
      this.problem.set(problem);
      return;
    }
    const body = {
      name: this.name().trim(),
      description: this.description().trim() || null,
      questions: fromDrafts(this.questions()),
    };
    this.busy.set(true);
    try {
      const id = this.id();
      const saved = id
        ? await this.api.checkins.saveTemplate(id, body)
        : await this.api.checkins.createTemplate(body);
      this.dirty = false;
      await this.toasts.show('checkins.templates.saved');
      if (id) this.questions.set(toDrafts(saved.questions));
      else await this.router.navigate(['/checkin-templates', saved.id], { replaceUrl: true });
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  async more() {
    const id = this.id();
    if (!id) return;
    const sheet = await this.sheets.create({
      header: this.name(),
      buttons: [
        { text: this.t.translate('common.delete'), role: 'destructive', data: 'delete' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    if ((await sheet.onDidDismiss()).data !== 'delete') return;
    try {
      await this.api.checkins.deleteTemplate(id);
      this.dirty = false;
      await this.toasts.show('checkins.templates.deleted');
      await this.router.navigate(['/t/library'], { replaceUrl: true });
    } catch (err) {
      await this.toasts.error(err);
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
