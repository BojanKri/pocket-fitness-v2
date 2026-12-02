import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { CheckinAnswer, CheckinInstance } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { Toasts } from '../../core/ui/toast.service';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { answerText, shortDate } from './checkin-utils';

/** Popunjavanje check-in-a: jedno pitanje po ekranu, traka napretka, pregled pre slanja. */
@Component({
  imports: [...PAGE, IonSpinner, Icon, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/c/checkin" text="" /></ion-buttons>
        <ion-title>{{ r()?.name }}</ion-title>
      </ion-toolbar>
      @if (r(); as x) {
        <div
          class="progress"
          role="progressbar"
          [attr.aria-valuenow]="step() + 1"
          aria-valuemin="1"
          [attr.aria-valuemax]="total()"
        >
          <span [style.width.%]="((step() + 1) / total()) * 100"></span>
        </div>
      }
    </ion-header>
    <ion-content>
      <div class="pf-page fill">
        @if (!r()) {
          <div class="pf-skeleton" style="height: 320px"></div>
        } @else if (q(); as q) {
          <span class="pf-small pf-muted"
            >{{ 'checkins.stepOf' | transloco: { n: step() + 1, total: questionCount() } }} ·
            {{ date() }}</span
          >
          <h1 class="pf-h2 question">
            {{ q.label }}
            @if (!q.required) {
              <span class="pf-small pf-muted"> ({{ 'checkins.optional' | transloco }})</span>
            }
          </h1>

          @switch (q.type) {
            @case ('SCALE') {
              <div class="scale" role="radiogroup" [attr.aria-label]="q.label">
                @for (n of scale; track n) {
                  <button
                    type="button"
                    role="radio"
                    [attr.aria-checked]="value() === n"
                    [class.on]="value() === n"
                    (click)="set(n)"
                  >
                    {{ n }}
                  </button>
                }
              </div>
              <div class="pf-between pf-small pf-muted">
                <span>{{ 'checkins.scaleLow' | transloco }}</span><span>{{
                  'checkins.scaleHigh' | transloco
                }}</span>
              </div>
            }
            @case ('NUMBER') {
              <div class="number">
                <input
                  class="pf-input"
                  type="number"
                  inputmode="decimal"
                  step="any"
                  [value]="value() ?? ''"
                  (input)="setNumber($any($event.target).value)"
                  [attr.aria-label]="q.label"
                  autofocus
                />
                @if (q.unit) {
                  <span class="pf-h3">{{ q.unit }}</span>
                }
              </div>
            }
            @case ('TEXT') {
              <textarea
                class="pf-input"
                rows="5"
                maxlength="2000"
                [value]="value() ?? ''"
                (input)="set($any($event.target).value)"
                [attr.aria-label]="q.label"
                [placeholder]="'checkins.textPlaceholder' | transloco"
              ></textarea>
            }
            @default {
              <div
                class="choices"
                [attr.role]="q.type === 'SINGLE' ? 'radiogroup' : 'group'"
                [attr.aria-label]="q.label"
              >
                @for (o of q.options; track o.key) {
                  <button
                    type="button"
                    [attr.role]="q.type === 'SINGLE' ? 'radio' : 'checkbox'"
                    [attr.aria-checked]="picked(o.key)"
                    [class.on]="picked(o.key)"
                    (click)="choose(o.key)"
                  >
                    <span class="mark" [class.square]="q.type === 'MULTI'">
                      @if (picked(o.key)) {
                        <pf-icon name="check" [size]="14" [stroke]="3" />
                      }
                    </span>
                    {{ o.label }}
                  </button>
                }
              </div>
              @if (q.type === 'MULTI') {
                <span class="pf-small pf-muted">{{ 'checkins.multiHint' | transloco }}</span>
              }
            }
          }
        } @else {
          <!-- Pregled pre slanja -->
          <h1 class="pf-h2" style="margin: 0">{{ 'checkins.review' | transloco }}</h1>
          <ul class="pf-list">
            @for (qq of r()!.questions; track qq.key; let i = $index) {
              <li>
                <button type="button" class="pf-row" (click)="step.set(i)">
                  <span class="pf-row__body">
                    <span class="pf-row__sub">{{ qq.label }}</span>
                    <span class="pf-row__title" style="white-space: pre-line">{{ text(i) }}</span>
                  </span>
                  <span class="pf-row__end"><pf-icon name="edit" [size]="16" /></span>
                </button>
              </li>
            }
          </ul>
        }

        @if (r()) {
          <div class="nav">
            <button
              type="button"
              class="pf-btn pf-btn--secondary"
              (click)="step.set(step() - 1)"
              [disabled]="step() === 0"
            >
              {{ 'checkins.back' | transloco }}
            </button>
            @if (q()) {
              <button type="button" class="pf-btn" (click)="next()" [disabled]="!canNext()">
                {{ (value() === null && !q()!.required ? 'checkins.skip' : 'checkins.next_') | transloco }}
              </button>
            } @else {
              <button type="button" class="pf-btn" (click)="submit()" [disabled]="busy()">
                @if (busy()) {
                  <ion-spinner name="crescent" />
                } @else {
                  {{ (r()!.status === 'SUBMITTED' ? 'checkins.saveAnswers' : 'checkins.submit') | transloco }}
                }
              </button>
            }
          </div>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .progress {
      height: 4px;
      margin: 0 20px;
      border-radius: 2px;
      background: var(--pf-surface-2);
      overflow: hidden;
      span {
        display: block;
        height: 100%;
        background: var(--pf-accent);
        transition: width 0.2s ease;
      }
    }
    .fill {
      min-height: 100%;
    }
    .question {
      margin: 4px 0 8px;
    }
    .scale {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 8px;
      button {
        height: 56px;
        border: 0;
        border-radius: 16px;
        background: var(--pf-surface);
        color: var(--pf-ink);
        font: 700 20px var(--pf-font);
        cursor: pointer;
        &.on {
          background: var(--pf-accent);
          color: var(--pf-on-accent);
        }
      }
    }
    .number {
      display: flex;
      align-items: center;
      gap: 12px;
      .pf-input {
        font-size: 28px;
        font-weight: 700;
        min-height: 64px;
        max-width: 200px;
      }
    }
    textarea.pf-input {
      min-height: 140px;
      padding: 14px 16px;
    }
    .choices {
      display: flex;
      flex-direction: column;
      gap: 10px;
      button {
        display: flex;
        align-items: center;
        gap: 14px;
        min-height: 60px;
        padding: 0 18px;
        border: 1.5px solid transparent;
        border-radius: 18px;
        background: var(--pf-surface);
        color: var(--pf-ink);
        font: 600 17px var(--pf-font);
        text-align: left;
        cursor: pointer;
        &.on {
          border-color: var(--pf-accent);
          background: var(--pf-accent-soft);
        }
      }
    }
    .mark {
      flex: none;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      border: 2px solid var(--pf-muted);
      display: grid;
      place-items: center;
      color: var(--pf-on-accent);
      &.square {
        border-radius: 6px;
      }
    }
    .on .mark {
      border-color: var(--pf-accent);
      background: var(--pf-accent);
    }
    .nav {
      margin-top: auto;
      display: grid;
      grid-template-columns: 1fr 2fr;
      gap: 10px;
      padding-bottom: calc(8px + env(safe-area-inset-bottom));
    }
  `,
})
export default class CheckinFillPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  private readonly toasts = inject(Toasts);

  readonly id = input.required<string>();
  protected readonly r = signal<CheckinInstance | null>(null);
  protected readonly step = signal(0);
  protected readonly answers = signal<Record<string, CheckinAnswer>>({});
  protected readonly busy = signal(false);
  protected readonly scale = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  protected readonly questionCount = computed(() => this.r()?.questions.length ?? 0);
  /** Pitanja + ekran za pregled. */
  protected readonly total = computed(() => this.questionCount() + 1);
  protected readonly q = computed(() => this.r()?.questions[this.step()] ?? null);
  protected readonly value = computed<CheckinAnswer>(() => {
    const q = this.q();
    return q ? (this.answers()[q.key] ?? null) : null;
  });
  protected readonly canNext = computed(() => {
    const q = this.q();
    const v = this.value();
    const empty = v === null || (Array.isArray(v) && !v.length) || (typeof v === 'string' && !v.trim());
    return !q?.required || !empty;
  });

  constructor() {
    effect(() => {
      const id = this.id();
      void this.api.checkins
        .instance(id)
        .then((r) => {
          if (!r.canAnswer) {
            void this.router.navigate(['/checkins/responses', id], { replaceUrl: true });
            return;
          }
          this.r.set(r);
          this.answers.set({ ...(r.answers ?? {}) });
          // Izmena poslatog: odmah pregled; novo: prvo pitanje.
          this.step.set(r.answers ? r.questions.length : 0);
        })
        .catch((err) => this.toasts.error(err));
    });
  }

  protected date() {
    return shortDate(this.r()!.dueDate, this.t.getActiveLang());
  }
  protected text(i: number) {
    const q = this.r()!.questions[i]!;
    return answerText(q, this.answers()[q.key], this.t.getActiveLang());
  }
  protected picked(key: string) {
    const v = this.value();
    return Array.isArray(v) ? v.includes(key) : v === key;
  }

  protected set(v: CheckinAnswer) {
    const q = this.q();
    if (q) this.answers.update((a) => ({ ...a, [q.key]: v }));
  }
  protected setNumber(raw: string) {
    const n = raw.trim() === '' ? null : Number(raw.replace(',', '.'));
    this.set(n === null || Number.isNaN(n) ? null : n);
  }
  protected choose(key: string) {
    const q = this.q();
    if (!q) return;
    if (q.type === 'SINGLE') {
      this.set(key);
      return;
    }
    const cur = Array.isArray(this.value()) ? (this.value() as string[]) : [];
    this.set(cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]);
  }
  protected next() {
    if (this.canNext()) this.step.update((s) => s + 1);
  }

  async submit() {
    const r = this.r();
    if (!r) return;
    this.busy.set(true);
    try {
      await this.api.checkins.answer(r.id, { answers: this.answers() });
      await this.toasts.show(r.status === 'SUBMITTED' ? 'checkins.updated' : 'checkins.sent');
      await this.router.navigate(['/checkins/responses', r.id], { replaceUrl: true });
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
