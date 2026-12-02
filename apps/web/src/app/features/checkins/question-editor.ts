import { Component, inject, model, output } from '@angular/core';
import { ActionSheetController } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { QuestionType } from '@pf/contracts';
import { Icon } from '../../ui/icon';
import { isChoice, newDraft, QUESTION_TYPES, type QuestionDraft } from './checkin-utils';

/** Uređivanje pitanja upitnika: tip, tekst, obavezno, opcije (izbor) ili jedinica (broj); redosled. */
@Component({
  selector: 'pf-question-editor',
  imports: [Icon, TranslocoPipe],
  template: `
    @for (q of questions(); track $index; let i = $index, first = $first, last = $last) {
      <article class="pf-card q">
        <div class="pf-between">
          <span class="pf-between" style="gap: 8px; justify-content: flex-start">
            <span class="num">{{ i + 1 }}</span>
            <span class="pf-pill">{{ 'checkins.type.' + q.type | transloco }}</span>
          </span>
          <span class="tools">
            <button
              type="button"
              class="pf-icon-btn"
              [disabled]="first"
              (click)="move(i, -1)"
              [attr.aria-label]="'checkins.editor.up' | transloco"
            >
              <pf-icon name="up" [size]="18" />
            </button>
            <button
              type="button"
              class="pf-icon-btn"
              [disabled]="last"
              (click)="move(i, 1)"
              [attr.aria-label]="'checkins.editor.down' | transloco"
            >
              <pf-icon name="down" [size]="18" />
            </button>
            <button
              type="button"
              class="pf-icon-btn"
              (click)="remove(i)"
              [attr.aria-label]="'checkins.editor.remove' | transloco"
            >
              <pf-icon name="trash" [size]="18" />
            </button>
          </span>
        </div>
        <textarea
          class="pf-input"
          rows="2"
          maxlength="200"
          [value]="q.label"
          [placeholder]="'checkins.editor.labelPlaceholder' | transloco"
          [attr.aria-label]="'checkins.editor.label' | transloco: { n: i + 1 }"
          (input)="patch(i, { label: $any($event.target).value })"
        ></textarea>
        @if (isChoice(q.type)) {
          <div class="opts">
            @for (o of q.options; track $index; let oi = $index) {
              <div class="opt">
                <span class="dot" [class.square]="q.type === 'MULTI'"></span>
                <input
                  class="pf-input"
                  maxlength="100"
                  [value]="o.label"
                  [placeholder]="'checkins.editor.option' | transloco: { n: oi + 1 }"
                  [attr.aria-label]="'checkins.editor.option' | transloco: { n: oi + 1 }"
                  (input)="setOption(i, oi, $any($event.target).value)"
                />
                @if (q.options.length > 2) {
                  <button
                    type="button"
                    class="pf-icon-btn"
                    (click)="removeOption(i, oi)"
                    [attr.aria-label]="'checkins.editor.removeOption' | transloco"
                  >
                    <pf-icon name="close" [size]="16" />
                  </button>
                }
              </div>
            }
            @if (q.options.length < 10) {
              <button
                type="button"
                class="pf-link pf-small"
                style="align-self: flex-start"
                (click)="addOption(i)"
              >
                + {{ 'checkins.editor.addOption' | transloco }}
              </button>
            }
          </div>
        }
        @if (q.type === 'NUMBER') {
          <input
            class="pf-input unit"
            maxlength="12"
            [value]="q.unit"
            [placeholder]="'checkins.editor.unit' | transloco"
            [attr.aria-label]="'checkins.editor.unit' | transloco"
            (input)="patch(i, { unit: $any($event.target).value })"
          />
        }
        @if (q.type === 'SCALE') {
          <span class="pf-small pf-muted">{{ 'checkins.editor.scaleHint' | transloco }}</span>
        }
        <label class="req">
          <input
            type="checkbox"
            [checked]="q.required"
            (change)="patch(i, { required: $any($event.target).checked })"
          />
          <span class="pf-small">{{ 'checkins.editor.required' | transloco }}</span>
        </label>
      </article>
    }
    <button type="button" class="add" (click)="add()">+ {{ 'checkins.editor.add' | transloco }}</button>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .q {
      gap: 10px;
      padding: 14px 12px 14px 16px;
    }
    .num {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      display: inline-grid;
      place-items: center;
      background: var(--pf-inv);
      color: var(--pf-on-inv);
      font-size: 13px;
      font-weight: 700;
    }
    .tools {
      display: inline-flex;
      gap: 0;
      .pf-icon-btn {
        width: 36px;
        height: 36px;
      }
    }
    .pf-input {
      background: var(--pf-bg);
    }
    textarea.pf-input {
      min-height: 64px;
      padding: 12px 14px;
    }
    .opts {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .opt {
      display: flex;
      align-items: center;
      gap: 8px;
      .pf-input {
        min-height: 44px;
      }
    }
    .dot {
      flex: none;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      border: 1.5px solid var(--pf-muted);
      &.square {
        border-radius: 4px;
      }
    }
    .unit {
      max-width: 160px;
      min-height: 44px;
    }
    .req {
      display: flex;
      align-items: center;
      gap: 10px;
      input {
        width: 20px;
        height: 20px;
        accent-color: var(--pf-accent);
      }
    }
    .add {
      height: 52px;
      border: 1.5px dashed var(--pf-muted);
      border-radius: 20px;
      background: transparent;
      color: var(--pf-ink);
      font: 600 15px var(--pf-font);
      cursor: pointer;
    }
  `,
})
export class QuestionEditor {
  readonly questions = model.required<QuestionDraft[]>();
  /** Svaka izmena (za zaštitu od nesačuvanih izmena). */
  readonly changed = output<void>();
  private readonly sheets = inject(ActionSheetController);
  private readonly t = inject(TranslocoService);
  protected readonly isChoice = isChoice;

  private set(fn: (qs: QuestionDraft[]) => QuestionDraft[]) {
    this.questions.update(fn);
    this.changed.emit();
  }
  protected patch(i: number, p: Partial<QuestionDraft>) {
    this.set((qs) => qs.map((q, j) => (j === i ? { ...q, ...p } : q)));
  }
  protected move(i: number, d: number) {
    this.set((qs) => {
      const next = [...qs];
      [next[i], next[i + d]] = [next[i + d]!, next[i]!];
      return next;
    });
  }
  protected remove(i: number) {
    this.set((qs) => qs.filter((_, j) => j !== i));
  }
  protected setOption(i: number, oi: number, label: string) {
    this.set((qs) =>
      qs.map((q, j) =>
        j === i ? { ...q, options: q.options.map((o, k) => (k === oi ? { ...o, label } : o)) } : q,
      ),
    );
  }
  protected addOption(i: number) {
    this.set((qs) => qs.map((q, j) => (j === i ? { ...q, options: [...q.options, { label: '' }] } : q)));
  }
  protected removeOption(i: number, oi: number) {
    this.set((qs) =>
      qs.map((q, j) => (j === i ? { ...q, options: q.options.filter((_, k) => k !== oi) } : q)),
    );
  }

  async add() {
    const sheet = await this.sheets.create({
      header: this.t.translate('checkins.editor.add'),
      buttons: [
        ...QUESTION_TYPES.map((type) => ({ text: this.t.translate(`checkins.type.${type}`), data: type })),
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss<QuestionType>();
    if (data) this.set((qs) => [...qs, newDraft(data)]);
  }
}
