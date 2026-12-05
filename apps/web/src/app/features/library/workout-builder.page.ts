import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  ActionSheetController,
  AlertController,
  IonModal,
  IonReorder,
  IonReorderGroup,
  IonSpinner,
  type ReorderEndCustomEvent,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Exercise, ExerciseTarget, SaveWorkoutBody, Workout, WorkoutFocus } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { errorKey } from '../../core/api/errors';
import { Toasts } from '../../core/ui/toast.service';
import { ChipSelect } from '../../ui/chip-select';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { ExerciseList } from './exercise-list';
import { chipOptions } from './labels';
import { rememberExercise } from './recent';
import { parsePrescription, targetLabels, targetText } from './target';
import { TargetEditor } from './target-editor';

type ExerciseRef = Workout['blocks'][number]['items'][number]['exercises'][number]['exercise'];
interface DExercise {
  exercise: ExerciseRef;
  /** Slobodan tekst – dodatna napomena uz propisane serije. */
  prescription: string;
  target: ExerciseTarget | null;
}
interface DItem {
  key: string;
  note: string;
  exercises: DExercise[];
}
interface DBlock {
  key: string;
  title: string;
  items: DItem[];
}
type PickTarget = { kind: 'newItem'; blockKey: string } | { kind: 'superset'; itemKey: string };

let seq = 0;
const key = () => `k${++seq}`;
const ref = (e: Exercise): ExerciseRef => ({
  id: e.id,
  name: e.name,
  videoUrl: e.videoUrl,
  archived: e.archived,
});

/** Šablon treninga: blokovi → stavke → vežbe (superset = 2+ vežbe u stavci) → propisano (serije × ponavljanja). */
@Component({
  imports: [
    ...PAGE,
    IonModal,
    IonReorder,
    IonReorderGroup,
    IonSpinner,
    ChipSelect,
    ExerciseList,
    Icon,
    TargetEditor,
    TranslocoPipe,
  ],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/t/library" text="" /></ion-buttons>
        <ion-title>{{ (id() ? 'builder.editTitle' : 'builder.newTitle') | transloco }}</ion-title>
        <ion-buttons slot="end">
          <button
            type="button"
            class="pf-btn pf-btn--ghost pf-btn--sm save"
            (click)="save()"
            [disabled]="saving() || loading()"
          >
            @if (saving()) {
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
          <div class="pf-skeleton" style="height: 52px"></div>
          <div class="pf-skeleton" style="height: 220px"></div>
        } @else {
          <div class="pf-field">
            <label for="wname">{{ 'builder.name' | transloco }}</label>
            <input
              id="wname"
              class="pf-input"
              [value]="name()"
              (input)="edit(() => name.set($any($event.target).value))"
              [placeholder]="'builder.namePlaceholder' | transloco"
              maxlength="80"
            />
            @if (nameError()) {
              <span class="pf-field__error" role="alert">{{ 'builder.nameRequired' | transloco }}</span>
            }
          </div>
          <div class="pf-field">
            <span class="pf-field__label">{{ 'builder.focus' | transloco }}</span>
            <pf-chip-select
              [options]="focusOptions()"
              [value]="focuses()"
              (valueChange)="edit(() => focuses.set($event))"
              [label]="'builder.focus' | transloco"
            />
          </div>

          @for (b of blocks(); track b.key; let bi = $index) {
            <section class="block">
              <header class="block__head">
                <h2 class="block__title">{{ b.title }}</h2>
                <button
                  type="button"
                  class="pf-icon-btn"
                  [attr.aria-label]="'builder.blockOptions' | transloco: { title: b.title }"
                  (click)="blockActions(b, bi)"
                >
                  <pf-icon name="more" />
                </button>
              </header>
              @if (b.items.length === 0) {
                <p class="block__empty pf-small pf-muted">{{ 'builder.emptyBlock' | transloco }}</p>
              }
              <ion-reorder-group
                [disabled]="b.items.length < 2"
                (ionReorderEnd)="reorderItems(b.key, $event)"
              >
                @for (it of b.items; track it.key) {
                  <div class="item">
                    <button type="button" class="item__main" (click)="editing.set(it.key)">
                      @if (it.exercises.length > 1) {
                        <span class="item__bar" aria-hidden="true"></span>
                      }
                      <span class="item__body">
                        @if (it.exercises.length > 1) {
                          <span class="item__label">{{ 'builder.superset' | transloco }}</span>
                        }
                        @for (e of it.exercises; track $index) {
                          <span class="item__ex">
                            <span class="pf-h3">{{ e.exercise.name }}</span>
                            @if (e.target) {
                              <span class="pf-small rx">{{ rxText(e.target) }}</span>
                            }
                            @if (e.prescription || e.exercise.archived) {
                              <span class="pf-small pf-muted">
                                {{ e.prescription }}
                                @if (e.exercise.archived) {
                                  {{ e.prescription ? '·' : '' }} {{ 'builder.archivedExercise' | transloco }}
                                }
                              </span>
                            }
                          </span>
                        }
                        @if (it.note) {
                          <span class="pf-small pf-muted">{{ it.note }}</span>
                        }
                      </span>
                    </button>
                    <ion-reorder [attr.aria-label]="'builder.reorder' | transloco"
                      ><pf-icon name="grip" [size]="18"
                    /></ion-reorder>
                  </div>
                }
              </ion-reorder-group>
              <button
                type="button"
                class="block__add"
                (click)="openPicker({ kind: 'newItem', blockKey: b.key })"
              >
                <pf-icon name="plus" [size]="16" /> {{ 'builder.addExercise' | transloco }}
              </button>
            </section>
          }

          @if (blocks().length === 0) {
            <button type="button" class="pf-card pf-card--accent quick" (click)="addBasicBlocks()">
              <span class="pf-h3">{{ 'builder.quickBlocks' | transloco }}</span>
              <span class="pf-small pf-muted">{{ 'builder.quickBlocksText' | transloco }}</span>
            </button>
          }
          <button type="button" class="add-block" (click)="addBlock()">
            + {{ 'builder.addBlock' | transloco }}
          </button>
          <div class="pf-field">
            <label for="wdesc">{{ 'builder.description' | transloco }}</label>
            <textarea
              id="wdesc"
              class="pf-input"
              rows="2"
              maxlength="1000"
              [value]="description()"
              (input)="edit(() => description.set($any($event.target).value))"
            ></textarea>
          </div>
        }
      </div>

      <!-- Izbor vežbe -->
      <ion-modal
        [isOpen]="pickTarget() !== null"
        [initialBreakpoint]="0.92"
        [breakpoints]="[0, 0.92]"
        (didDismiss)="pickTarget.set(null)"
      >
        <ng-template>
          <div class="sheet-head">
            <h2 class="pf-h2">{{ 'builder.pickTitle' | transloco }}</h2>
            <button
              type="button"
              class="pf-icon-btn"
              [attr.aria-label]="'common.close' | transloco"
              (click)="pickTarget.set(null)"
            >
              <pf-icon name="close" />
            </button>
          </div>
          <div class="pf-page sheet-scroll"><pf-exercise-list mode="pick" (picked)="picked($event)" /></div>
        </ng-template>
      </ion-modal>

      <!-- Izmena stavke -->
      <ion-modal
        class="pf-sheet"
        [isOpen]="editingItem() !== null"
        [initialBreakpoint]="1"
        [breakpoints]="[0, 1]"
        (didDismiss)="editing.set(null)"
      >
        <ng-template>
          @if (editingItem(); as it) {
            <!-- Superset sa više vežbi zna da bude viši od ekrana: list se skroluje. -->
            <div class="pf-page sheet ion-content-scroll-host">
              <h2 class="pf-h2">
                {{ (it.exercises.length > 1 ? 'builder.supersetTitle' : 'builder.itemTitle') | transloco }}
              </h2>
              @for (e of it.exercises; track $index; let ei = $index) {
                <div class="pf-card pf-card--outline ex">
                  <div class="pf-between">
                    <span class="pf-h3">{{ e.exercise.name }}</span>
                    @if (it.exercises.length > 1) {
                      <button
                        type="button"
                        class="pf-btn pf-btn--ghost pf-btn--sm"
                        (click)="removeExercise(it.key, ei)"
                      >
                        {{ 'builder.remove' | transloco }}
                      </button>
                    }
                  </div>
                  <pf-target-editor
                    [uid]="'t' + ei"
                    [target]="e.target"
                    [modeLabels]="{
                      REPS: 'target.modeReps' | transloco,
                      TIME: 'target.modeTime' | transloco,
                    }"
                    (changed)="setTarget(it.key, ei, $event)"
                  />
                  <label class="pf-visually-hidden" [for]="'rx' + ei">{{
                    'builder.prescription' | transloco
                  }}</label>
                  <input
                    class="pf-input"
                    [id]="'rx' + ei"
                    [value]="e.prescription"
                    (input)="setPrescription(it.key, ei, $any($event.target).value)"
                    [placeholder]="'builder.prescriptionPlaceholder' | transloco"
                    maxlength="200"
                  />
                </div>
              }
              <button
                type="button"
                class="pf-btn pf-btn--secondary"
                (click)="openPicker({ kind: 'superset', itemKey: it.key })"
                [disabled]="it.exercises.length >= 6"
              >
                <pf-icon name="superset" [size]="18" /> {{ 'builder.addToSuperset' | transloco }}
              </button>
              <div class="pf-field">
                <label for="inote">{{ 'builder.note' | transloco }}</label>
                <input
                  id="inote"
                  class="pf-input"
                  [value]="it.note"
                  (input)="setNote(it.key, $any($event.target).value)"
                  maxlength="500"
                />
              </div>
              <div class="pf-between">
                <button type="button" class="pf-btn pf-btn--danger pf-btn--sm" (click)="deleteItem(it.key)">
                  {{ 'builder.deleteItem' | transloco }}
                </button>
                <button type="button" class="pf-btn pf-btn--sm" style="flex: 1" (click)="editing.set(null)">
                  {{ 'common.done' | transloco }}
                </button>
              </div>
            </div>
          }
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
  styles: `
    .save {
      font-weight: 700;
    }
    .block {
      border: 1px solid var(--pf-line);
      border-radius: 20px;
      overflow: hidden;
    }
    .block__head {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 4px 4px 16px;
      background: var(--pf-surface);
    }
    .block__title {
      flex: 1;
      margin: 0;
      font-size: 15px;
      font-weight: 600;
    }
    .block__empty {
      margin: 0;
      padding: 12px 16px 0;
    }
    .item {
      display: flex;
      align-items: stretch;
      border-top: 1px solid var(--pf-line);
      background: var(--pf-bg);
    }
    .item__main {
      flex: 1;
      min-width: 0;
      display: flex;
      gap: 10px;
      padding: 12px 4px 12px 16px;
      border: 0;
      background: transparent;
      text-align: left;
      color: var(--pf-ink);
      cursor: pointer;
    }
    .item__bar {
      width: 3px;
      border-radius: 2px;
      background: var(--pf-accent);
      flex: none;
    }
    .item__body {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    .item__label {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--pf-muted);
    }
    .item__ex {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    ion-reorder {
      display: flex;
      align-items: center;
      padding: 0 14px;
      color: var(--pf-muted);
    }
    .block__add {
      width: 100%;
      height: 48px;
      border: 0;
      border-top: 1px solid var(--pf-line);
      background: transparent;
      color: var(--pf-ink);
      font: 600 14px var(--pf-font);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      cursor: pointer;
    }
    .quick {
      border: 0;
      text-align: left;
      cursor: pointer;
      gap: 4px;
    }
    .add-block {
      height: 52px;
      border: 1.5px dashed var(--pf-muted);
      border-radius: 20px;
      background: transparent;
      color: var(--pf-ink);
      font: 600 15px var(--pf-font);
      cursor: pointer;
    }
    .sheet-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 20px 12px 4px 20px;
    }
    .sheet-scroll {
      height: calc(100% - 64px);
      overflow-y: auto;
      padding-top: 8px;
    }
    .sheet {
      padding-top: 28px;
      padding-bottom: calc(24px + env(safe-area-inset-bottom));
      min-height: 0;
      max-height: calc(100dvh - 40px);
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    .ex {
      gap: 12px;
      padding: 14px;
    }
    .rx {
      font-weight: 600;
    }
  `,
})
export default class WorkoutBuilderPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly sheets = inject(ActionSheetController);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslocoService);
  private readonly toasts = inject(Toasts);

  /** Prazno = novi šablon. */
  readonly id = input<string>();
  protected readonly focusOptions = chipOptions().focuses;
  protected rxText(t: ExerciseTarget) {
    return targetText(
      t,
      targetLabels((k) => this.t.translate(k)),
      this.t.getActiveLang(),
    );
  }

  protected readonly name = signal('');
  protected readonly description = signal('');
  protected readonly focuses = signal<WorkoutFocus[]>([]);
  protected readonly blocks = signal<DBlock[]>([]);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly nameError = signal(false);
  private dirty = false;

  protected readonly pickTarget = signal<PickTarget | null>(null);
  protected readonly editing = signal<string | null>(null);
  protected readonly editingItem = computed(() => {
    const k = this.editing();
    return k
      ? (this.blocks()
          .flatMap((b) => b.items)
          .find((i) => i.key === k) ?? null)
      : null;
  });

  constructor() {
    effect(() => {
      const id = this.id();
      if (id) void this.load(id);
    });
  }

  private async load(id: string) {
    this.loading.set(true);
    try {
      this.apply(await this.api.workouts.get(id));
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.loading.set(false);
    }
  }

  private apply(w: Workout) {
    this.name.set(w.name);
    this.description.set(w.description ?? '');
    this.focuses.set(w.focuses);
    this.blocks.set(
      w.blocks.map((b) => ({
        key: key(),
        title: b.title,
        items: b.items.map((it) => ({
          key: key(),
          note: it.note ?? '',
          exercises: it.exercises.map((e) => {
            // Stari slobodan tekst koji se može razumeti postaje propisane serije.
            const parsed = e.target ? null : parsePrescription(e.prescription);
            return parsed
              ? { exercise: e.exercise, prescription: '', target: parsed }
              : { exercise: e.exercise, prescription: e.prescription, target: e.target };
          }),
        })),
      })),
    );
    this.dirty = false;
  }

  /** Svaka izmena prolazi ovde (za upozorenje o nesačuvanim izmenama). */
  protected edit(fn: () => void) {
    fn();
    this.dirty = true;
    if (this.nameError() && this.name().trim()) this.nameError.set(false);
  }

  private updateItem(itemKey: string, fn: (it: DItem) => DItem) {
    this.edit(() =>
      this.blocks.update((bs) =>
        bs.map((b) => ({ ...b, items: b.items.map((it) => (it.key === itemKey ? fn(it) : it)) })),
      ),
    );
  }

  // ---------- Blokovi ----------

  addBlock(title = this.t.translate('builder.blocks.n', { n: this.blocks().length + 1 })) {
    this.edit(() => this.blocks.update((bs) => [...bs, { key: key(), title, items: [] }]));
  }

  addBasicBlocks() {
    for (const k of ['warmup', 'main', 'finisher']) this.addBlock(this.t.translate(`builder.blocks.${k}`));
  }

  async blockActions(b: DBlock, index: number) {
    const last = this.blocks().length - 1;
    const sheet = await this.sheets.create({
      header: b.title,
      buttons: [
        { text: this.t.translate('builder.rename'), data: 'rename' },
        ...(index > 0 ? [{ text: this.t.translate('builder.moveUp'), data: 'up' }] : []),
        ...(index < last ? [{ text: this.t.translate('builder.moveDown'), data: 'down' }] : []),
        { text: this.t.translate('builder.deleteBlock'), role: 'destructive', data: 'delete' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    if (data === 'up' || data === 'down') {
      const to = data === 'up' ? index - 1 : index + 1;
      this.edit(() =>
        this.blocks.update((bs) => {
          const next = [...bs];
          [next[index], next[to]] = [next[to]!, next[index]!];
          return next;
        }),
      );
    } else if (data === 'delete') {
      this.edit(() => this.blocks.update((bs) => bs.filter((x) => x.key !== b.key)));
    } else if (data === 'rename') {
      const alert = await this.alerts.create({
        header: this.t.translate('builder.blockTitle'),
        inputs: [{ name: 'title', value: b.title, attributes: { maxlength: 60 } }],
        buttons: [
          { text: this.t.translate('common.cancel'), role: 'cancel' },
          { text: this.t.translate('common.save'), role: 'confirm' },
        ],
      });
      await alert.present();
      const r = await alert.onDidDismiss<{ values: { title: string } }>();
      const title = r.data?.values?.title?.trim();
      if (r.role === 'confirm' && title) {
        this.edit(() => this.blocks.update((bs) => bs.map((x) => (x.key === b.key ? { ...x, title } : x))));
      }
    }
  }

  // ---------- Stavke ----------

  openPicker(target: PickTarget) {
    this.pickTarget.set(target);
  }

  picked(e: Exercise) {
    const target = this.pickTarget();
    if (!target) return;
    rememberExercise(e.id);
    const ex: DExercise = { exercise: ref(e), prescription: '', target: null };
    if (target.kind === 'newItem') {
      const item: DItem = { key: key(), note: '', exercises: [ex] };
      this.edit(() =>
        this.blocks.update((bs) =>
          bs.map((b) => (b.key === target.blockKey ? { ...b, items: [...b.items, item] } : b)),
        ),
      );
      this.pickTarget.set(null);
      // Odmah unos serija/ponavljanja – najkraći put do gotovog šablona.
      setTimeout(() => this.editing.set(item.key), 250);
    } else {
      this.updateItem(target.itemKey, (it) => ({ ...it, exercises: [...it.exercises, ex] }));
      this.pickTarget.set(null);
    }
  }

  reorderItems(blockKey: string, ev: ReorderEndCustomEvent) {
    const block = this.blocks().find((b) => b.key === blockKey);
    if (!block) return;
    const items = ev.detail.complete(block.items) as DItem[];
    this.edit(() => this.blocks.update((bs) => bs.map((b) => (b.key === blockKey ? { ...b, items } : b))));
  }

  setPrescription(itemKey: string, index: number, value: string) {
    this.updateItem(itemKey, (it) => ({
      ...it,
      exercises: it.exercises.map((e, i) => (i === index ? { ...e, prescription: value } : e)),
    }));
  }

  setTarget(itemKey: string, index: number, target: ExerciseTarget | null) {
    this.updateItem(itemKey, (it) => ({
      ...it,
      exercises: it.exercises.map((e, i) => (i === index ? { ...e, target } : e)),
    }));
  }

  setNote(itemKey: string, note: string) {
    this.updateItem(itemKey, (it) => ({ ...it, note }));
  }

  removeExercise(itemKey: string, index: number) {
    this.updateItem(itemKey, (it) => ({ ...it, exercises: it.exercises.filter((_, i) => i !== index) }));
  }

  deleteItem(itemKey: string) {
    this.editing.set(null);
    this.edit(() =>
      this.blocks.update((bs) => bs.map((b) => ({ ...b, items: b.items.filter((i) => i.key !== itemKey) }))),
    );
  }

  // ---------- Čuvanje ----------

  private body(): SaveWorkoutBody {
    return {
      name: this.name().trim(),
      description: this.description().trim() || null,
      focuses: this.focuses(),
      blocks: this.blocks().map((b) => ({
        title: b.title.trim() || '—',
        items: b.items.map((it) => ({
          note: it.note.trim() || null,
          exercises: it.exercises.map((e) => ({
            exerciseId: e.exercise.id,
            prescription: e.prescription.trim(),
            target: e.target,
          })),
        })),
      })),
    };
  }

  async save() {
    if (!this.name().trim()) {
      this.nameError.set(true);
      return;
    }
    this.saving.set(true);
    try {
      const id = this.id();
      const saved = id
        ? await this.api.workouts.save(id, this.body())
        : await this.api.workouts.create(this.body());
      this.dirty = false;
      await this.toasts.show('builder.saved');
      if (!id) await this.router.navigate(['/workouts', saved.id], { replaceUrl: true });
      else this.apply(saved);
    } catch (err) {
      await this.toasts.show(errorKey(err));
    } finally {
      this.saving.set(false);
    }
  }

  /** CanDeactivate: potvrda pre izlaska sa nesačuvanim izmenama. */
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
