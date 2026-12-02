import { Component, computed, inject, input, output, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Exercise, ExerciseSource, MuscleGroup } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { ChipSelect, type ChipOption } from '../../ui/chip-select';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { chipOptions, exerciseSubline } from './labels';
import { recentExerciseIds } from './recent';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj').toLowerCase();

/**
 * Lista vežbi sa pretragom i filterima. Učitava se jednom, filtrira lokalno (trenutno, bez čekanja mreže).
 * - browse: dodir otvara detalj vežbe;
 * - pick: dodir emituje `picked` (picker u workout builder-u), na vrhu "Nedavno korišćene".
 */
@Component({
  selector: 'pf-exercise-list',
  imports: [NgTemplateOutlet, ChipSelect, EmptyState, Icon, TranslocoPipe],
  template: `
    <div class="pf-stack">
      <div class="pf-input-wrap search">
        <pf-icon name="search" [size]="18" class="search-icon" />
        <input
          class="pf-input"
          type="search"
          [value]="q()"
          (input)="q.set($any($event.target).value)"
          [placeholder]="'common.search' | transloco"
          [attr.aria-label]="'common.search' | transloco"
          enterkeyhint="search"
        />
      </div>
      <pf-chip-select
        [options]="sourceOptions()"
        [multiple]="false"
        [scroll]="true"
        [value]="sourceValue()"
        (valueChange)="setSource($event)"
      />
      <pf-chip-select
        [options]="muscleOptions()"
        [multiple]="false"
        [scroll]="true"
        [label]="'exercise.muscles' | transloco"
        [value]="muscle() ? [muscle()!] : []"
        (valueChange)="muscle.set($event[0] ?? null)"
      />

      @if (list.isLoading() && !valueOf(list)) {
        @for (i of [1, 2, 3, 4]; track i) {
          <div class="pf-skeleton" style="height: 60px"></div>
        }
      } @else if (filtered().length === 0) {
        <pf-empty-state
          icon="search"
          [title]="'exercise.emptyTitle' | transloco"
          [text]="'exercise.emptyText' | transloco"
        />
      } @else {
        @if (recent().length) {
          <h3 class="pf-eyebrow">{{ 'exercise.recent' | transloco }}</h3>
          <ul class="pf-list">
            @for (e of recent(); track e.id) {
              <li>
                <ng-container *ngTemplateOutlet="row; context: { $implicit: e }" />
              </li>
            }
          </ul>
          <h3 class="pf-eyebrow">{{ 'exercise.all' | transloco }}</h3>
        }
        <ul class="pf-list">
          @for (e of filtered(); track e.id) {
            <li>
              <button type="button" class="pf-row" (click)="open(e)">
                <span class="pf-row__body">
                  <span class="pf-row__title">{{ e.name }}</span>
                  <span class="pf-row__sub">{{ sub(e) }}</span>
                </span>
                <span class="pf-row__end">
                  @if (e.videoUrl) {
                    <pf-icon name="play" [size]="16" />
                  }
                  @if (e.source === 'MINE') {
                    <span class="pf-pill">{{
                      (auth.isClient() ? 'library.badge.COACH' : 'library.badge.MINE') | transloco
                    }}</span>
                  }
                  @if (mode() === 'pick') {
                    <pf-icon name="plus" [size]="18" />
                  } @else {
                    <pf-icon name="chevron" [size]="18" />
                  }
                </span>
              </button>
            </li>
          }
        </ul>
      }
    </div>

    <ng-template #row let-e>
      <button type="button" class="pf-row" (click)="open(e)">
        <span class="pf-row__body">
          <span class="pf-row__title">{{ e.name }}</span>
          <span class="pf-row__sub">{{ sub(e) }}</span>
        </span>
        <span class="pf-row__end"><pf-icon name="plus" [size]="18" /></span>
      </button>
    </ng-template>
  `,
  styles: `
    .search .pf-input {
      padding-left: 44px;
      padding-right: 16px;
    }
    .search-icon {
      position: absolute;
      left: 16px;
      color: var(--pf-muted);
      pointer-events: none;
    }
  `,
})
export class ExerciseList {
  protected readonly valueOf = valueOf;
  readonly mode = input<'browse' | 'pick'>('browse');
  readonly archived = input(false);
  readonly picked = output<Exercise>();

  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  protected readonly auth = inject(AuthService);
  private readonly labels = chipOptions();

  protected readonly q = signal('');
  protected readonly source = signal<ExerciseSource | null>(null);
  protected readonly muscle = signal<MuscleGroup | null>(null);
  protected readonly muscleOptions = this.labels.muscles;

  protected readonly list = resource({
    params: () => ({ archived: String(this.archived()) }),
    loader: ({ params }) => this.api.exercises.list(params),
  });

  protected readonly sourceOptions = computed<ChipOption<'ALL' | ExerciseSource>[]>(() => [
    { value: 'ALL', label: this.t.translate('library.source.ALL') },
    {
      value: 'MINE',
      label: this.t.translate(this.auth.isClient() ? 'library.source.COACH' : 'library.source.MINE'),
    },
    { value: 'SHARED', label: this.t.translate('library.source.SHARED') },
  ]);
  protected readonly sourceValue = computed<('ALL' | ExerciseSource)[]>(() => [this.source() ?? 'ALL']);

  protected readonly filtered = computed(() => {
    const q = norm(this.q().trim());
    const src = this.source();
    const m = this.muscle();
    return (valueOf(this.list)?.items ?? []).filter(
      (e) => (!q || norm(e.name).includes(q)) && (!src || e.source === src) && (!m || e.muscles.includes(m)),
    );
  });

  /** Samo u picker-u, dok se ne pretražuje i ne filtrira. */
  protected readonly recent = computed(() => {
    if (this.mode() !== 'pick' || this.q() || this.source() || this.muscle()) return [];
    const byId = new Map((valueOf(this.list)?.items ?? []).map((e) => [e.id, e]));
    return recentExerciseIds()
      .map((id) => byId.get(id))
      .filter((e): e is Exercise => !!e)
      .slice(0, 5);
  });

  protected setSource(v: ('ALL' | ExerciseSource)[]) {
    const s = v[0];
    this.source.set(!s || s === 'ALL' ? null : s);
  }

  protected sub(e: Exercise) {
    return exerciseSubline(e, this.t);
  }

  protected open(e: Exercise) {
    if (this.mode() === 'pick') this.picked.emit(e);
    else void this.router.navigate(['/exercises', e.id]);
  }

  reload() {
    this.list.reload();
  }
}
