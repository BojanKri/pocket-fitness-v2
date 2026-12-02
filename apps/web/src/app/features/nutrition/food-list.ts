import { Component, computed, inject, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { Router } from '@angular/router';
import { ActionSheetController, AlertController } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Food, FoodSource } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { Toasts } from '../../core/ui/toast.service';
import { ChipSelect } from '../../ui/chip-select';
import { EmptyState } from '../../ui/empty-state';
import { foodName, macroLine, matchesFood, sortFoods, unitLabel } from './food-utils';

/** Pregled namirnica (P12) sa pretragom i filterom izvora; izmena/arhiva svojih. */
@Component({
  selector: 'pf-food-list',
  imports: [ChipSelect, EmptyState, TranslocoPipe],
  template: `
    <input
      class="pf-input"
      type="search"
      [value]="q()"
      (input)="q.set($any($event.target).value)"
      [placeholder]="'common.search' | transloco"
      [attr.aria-label]="'common.search' | transloco"
    />
    <pf-chip-select
      [options]="sourceOptions()"
      [multiple]="false"
      [value]="source() ? [source()!] : []"
      (valueChange)="source.set($event[0] ?? null)"
    />
    @if (foods.isLoading() && !valueOf(foods)) {
      <div class="pf-skeleton" style="height: 240px"></div>
    } @else if (!filtered().length) {
      <pf-empty-state icon="nutrition" [title]="'foods.emptyTitle' | transloco" />
    } @else {
      <ul class="pf-list">
        @for (f of shown(); track f.id) {
          <li>
            <button type="button" class="pf-row" (click)="actions(f)">
              <span class="pf-row__body">
                <span class="pf-row__title"
                  >{{ name(f) }}
                  @if (f.brand) {
                    <span class="pf-muted"> · {{ f.brand }}</span>
                  }
                </span>
                <span class="pf-row__sub">{{ round(f.kcal) }} kcal / 100 {{ unit(f) }} · {{ line(f) }}</span>
              </span>
              @if (f.source !== 'SHARED') {
                <span class="pf-pill">{{ 'foods.source.' + f.source | transloco }}</span>
              }
            </button>
          </li>
        }
      </ul>
      @if (filtered().length > shown().length) {
        <button type="button" class="pf-link pf-center" (click)="limit.set(limit() + 100)">
          {{ 'foods.more' | transloco: { n: filtered().length - shown().length } }}
        </button>
      }
    }
  `,
  host: { class: 'pf-stack' },
})
export class FoodList {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  private readonly sheets = inject(ActionSheetController);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(Toasts);
  private readonly auth = inject(AuthService);

  protected readonly q = signal('');
  protected readonly source = signal<FoodSource | null>(null);
  protected readonly limit = signal(100);
  protected readonly round = Math.round;
  protected readonly foods = resource({ loader: () => this.api.nutrition.foods() });

  protected readonly sourceOptions = computed(() =>
    (this.auth.isCoach() ? (['SHARED', 'MINE'] as const) : (['SHARED', 'COACH', 'MINE'] as const)).map(
      (s) => ({
        value: s,
        label: this.t.translate(`foods.source.${s}`),
      }),
    ),
  );
  protected readonly filtered = computed(() => {
    const s = this.source();
    const items = (valueOf(this.foods)?.items ?? []).filter(
      (f) => (!s || f.source === s) && matchesFood(f, this.q()),
    );
    return sortFoods(items, this.t.getActiveLang());
  });
  protected readonly shown = computed(() => this.filtered().slice(0, this.limit()));

  reload() {
    this.foods.reload();
  }

  protected name(f: Food) {
    return foodName(f, this.t.getActiveLang());
  }
  protected unit(f: Food) {
    return unitLabel(f.unit);
  }
  protected line(f: Food) {
    return macroLine(f, {
      protein: this.t.translate('nutrition.short.protein'),
      carbs: this.t.translate('nutrition.short.carbs'),
      fat: this.t.translate('nutrition.short.fat'),
    });
  }

  async actions(f: Food) {
    if (!f.editable) {
      await this.toasts.show('foods.readOnly');
      return;
    }
    const sheet = await this.sheets.create({
      header: this.name(f),
      buttons: [
        { text: this.t.translate('common.edit'), data: 'edit' },
        { text: this.t.translate('foods.archive'), role: 'destructive', data: 'archive' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    if (data === 'edit') await this.router.navigate(['/foods', f.id, 'edit']);
    if (data === 'archive') {
      const alert = await this.alerts.create({
        header: this.t.translate('foods.archiveTitle'),
        message: this.t.translate('foods.archiveText'),
        buttons: [
          { text: this.t.translate('common.cancel'), role: 'cancel' },
          { text: this.t.translate('foods.archive'), role: 'destructive' },
        ],
      });
      await alert.present();
      if ((await alert.onDidDismiss()).role !== 'destructive') return;
      try {
        await this.api.nutrition.archiveFood(f.id);
        await this.toasts.show('foods.archived');
        this.foods.reload();
      } catch (err) {
        await this.toasts.error(err);
      }
    }
  }
}
