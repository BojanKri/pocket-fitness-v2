import { Component, computed, inject, input, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { RouterLink } from '@angular/router';
import {
  ActionSheetController,
  AlertController,
  IonContent,
  IonHeader,
  IonRefresher,
  IonRefresherContent,
  type RefresherCustomEvent,
  IonModal,
  IonToolbar,
  IonButtons,
  IonBackButton,
  IonTitle,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Food, NutritionDay, PlanMeal } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { Toasts } from '../../core/ui/toast.service';
import { ChipSelect } from '../../ui/chip-select';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { addDays, fmtDay, todayStr } from '../sessions/dates';
import { AmountForm, FoodPicker } from './food-picker';
import { fmtAmount, foodName, macroLine } from './food-utils';
import { MacroSummary } from './macro-summary';

type Meal = NutritionDay['meals'][number];
const DEFAULT_MEALS = ['breakfast', 'snack', 'lunch', 'dinner'] as const;

/** Dan ishrane: klijent (tab Ishrana) i trener (dnevnik klijenta, samo čitanje + cilj). */
@Component({
  imports: [
    IonContent,
    IonHeader,
    IonRefresher,
    IonRefresherContent,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonModal,
    RouterLink,
    ChipSelect,
    EmptyState,
    Icon,
    MacroSummary,
    FoodPicker,
    AmountForm,
    TranslocoPipe,
  ],
  templateUrl: './nutrition-day.page.html',
  styleUrl: './nutrition-day.page.scss',
})
export default class NutritionDayPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly t = inject(TranslocoService);
  private readonly alerts = inject(AlertController);
  private readonly sheets = inject(ActionSheetController);
  private readonly toasts = inject(Toasts);
  protected readonly auth = inject(AuthService);

  /** Trener: /clients/:id/nutrition. */
  readonly id = input<string>();
  protected readonly coachMode = computed(() => !!this.id());
  /** Trener vodi svoju ishranu: /my-nutrition (bez plana i podsetnika). */
  protected readonly coachSelf = computed(() => !this.id() && this.auth.isCoach());
  /** Podstranica sa zaglavljem (nije tab). */
  protected readonly subpage = computed(() => this.coachMode() || this.coachSelf());

  protected readonly date = signal(todayStr());
  protected readonly variant = signal<string | null>(null);
  protected readonly day = resource({
    params: () => ({ date: this.date(), clientId: this.id(), variant: this.variant() ?? undefined }),
    loader: ({ params }) => this.api.nutrition.day(params),
  });
  protected readonly d = computed(() => valueOf(this.day));
  /** Izabrana opcija po obroku (podrazumevano: uneta, pa prva). */
  private readonly picked = signal<Record<string, string>>({});
  protected readonly busy = signal(false);

  // Dodavanje namirnice
  protected readonly adding = signal(false);
  protected readonly addFood = signal<Food | null>(null);
  protected readonly addMeal = signal<string>('');

  protected readonly mealNames = computed(() => {
    const plan = this.d()?.meals.map((m) => m.name) ?? [];
    return plan.length ? plan : DEFAULT_MEALS.map((k) => this.t.translate(`nutrition.meals.${k}`));
  });
  protected readonly groups = computed(() => {
    const m = new Map<string, NutritionDay['entries']>();
    for (const e of this.d()?.entries ?? []) m.set(e.mealName, [...(m.get(e.mealName) ?? []), e]);
    return [...m.entries()].map(([name, items]) => ({
      name,
      items,
      kcal: items.reduce((s, e) => s + e.macros.kcal, 0),
    }));
  });
  protected readonly mealChips = computed(() => this.mealNames().map((n) => ({ value: n, label: n })));
  protected readonly round = Math.round;
  protected readonly variantOptions = computed(() =>
    (this.d()?.variants ?? []).map((v) => ({ value: v.key, label: v.name })),
  );

  protected lang() {
    return this.t.getActiveLang();
  }
  protected dateLabel() {
    const d = this.date();
    return d === todayStr() ? this.t.translate('calendar.today') : fmtDay(d, this.lang());
  }
  protected shift(n: number) {
    this.date.update((d) => addDays(d, n));
    this.variant.set(null);
    this.picked.set({});
  }
  protected amount(e: { amount: number; unit: 'G' | 'ML' }) {
    return fmtAmount(e.amount, e.unit);
  }
  protected short() {
    return {
      protein: this.t.translate('nutrition.short.protein'),
      carbs: this.t.translate('nutrition.short.carbs'),
      fat: this.t.translate('nutrition.short.fat'),
    };
  }
  protected line(m: { kcal: number; protein: number; carbs: number; fat: number }) {
    return macroLine(m, this.short());
  }
  protected foodLabel(f: { nameEn: string; nameSr: string | null }) {
    return foodName(f, this.lang());
  }
  protected optionLabel(o: { name: string | null }, i: number): string {
    return o.name || this.t.translate<string>('nutrition.option', { n: i + 1 });
  }
  protected optionChips(m: PlanMeal) {
    return m.options.map((o, i) => ({ value: o.key, label: this.optionLabel(o, i) }));
  }
  protected selected(m: Meal) {
    const key = this.picked()[m.key] ?? m.loggedOptionKey ?? m.options[0]?.key;
    return m.options.find((o) => o.key === key) ?? m.options[0]!;
  }
  protected pick(m: Meal, key: string | undefined) {
    if (key) this.picked.update((p) => ({ ...p, [m.key]: key }));
  }

  private async run(fn: () => Promise<NutritionDay | void>, done?: string) {
    this.busy.set(true);
    try {
      const r = await fn();
      if (r) this.day.set(r);
      if (done) await this.toasts.show(done);
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  /** Jednim dodirom: unesi izabranu opciju obroka (ponovni dodir na unetu poništava). */
  async toggleMeal(m: Meal) {
    const d = this.d();
    if (!d?.plan || !d.variantKey) return;
    await this.run(() =>
      this.api.nutrition.logFromPlan({
        date: this.date(),
        planId: d.plan!.id,
        variantKey: d.variantKey!,
        mealKey: m.key,
        optionKey: this.selected(m).key,
      }),
    );
  }

  openAdd() {
    this.addFood.set(null);
    this.addMeal.set(this.mealNames()[0] ?? '');
    this.adding.set(true);
  }

  async confirmAdd(amount: number) {
    const f = this.addFood();
    if (!f) return;
    await this.run(async () => {
      const r = await this.api.nutrition.log({
        date: this.date(),
        mealName: this.addMeal(),
        foodId: f.id,
        amount,
      });
      this.adding.set(false);
      return r;
    }, 'nutrition.added');
  }

  async entryActions(e: NutritionDay['entries'][number]) {
    if (!this.d()?.editable) return;
    const sheet = await this.sheets.create({
      header: `${e.name} · ${this.amount(e)}`,
      buttons: [
        { text: this.t.translate('nutrition.editAmount'), data: 'edit' },
        { text: this.t.translate('common.delete'), role: 'destructive', data: 'delete' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    if (data === 'delete') await this.run(() => this.api.nutrition.deleteEntry(e.id));
    if (data === 'edit') {
      const n = await this.prompt('nutrition.editAmount', [
        { name: 'amount', type: 'number', value: String(Math.round(e.amount)) },
      ]);
      const amount = Number(n?.['amount']);
      if (amount >= 1) await this.run(() => this.api.nutrition.updateEntry(e.id, amount));
    }
  }

  async copyYesterday() {
    await this.run(
      () => this.api.nutrition.copyDay({ from: addDays(this.date(), -1), to: this.date() }),
      'nutrition.copied',
    );
  }

  async water(delta: number) {
    const d = this.d();
    if (!d) return;
    const ml = Math.max(0, d.waterMl + delta);
    this.day.set({ ...d, waterMl: ml });
    await this.api.nutrition.water({ date: this.date(), ml }).catch((err) => this.toasts.error(err));
  }

  async setGoal() {
    const g = this.d()?.goal;
    const fields = ['kcal', 'protein', 'carbs', 'fat'] as const;
    const v = await this.prompt(
      this.coachMode() ? 'nutrition.setCoachGoal' : 'nutrition.setGoal',
      fields.map((f) => ({
        name: f,
        type: 'number' as const,
        value: g ? String(g[f]) : '',
        placeholder: f === 'kcal' ? 'kcal' : `${this.t.translate(`nutrition.${f}`)} (g)`,
      })),
    );
    if (!v) return;
    const body = Object.fromEntries(fields.map((f) => [f, Math.round(Number(v[f]) || 0)])) as Record<
      (typeof fields)[number],
      number
    >;
    await this.run(async () => {
      await this.api.nutrition.goal({ ...body, ...(this.id() ? { clientId: this.id() } : {}) });
      this.day.reload();
    }, 'nutrition.goalSaved');
  }

  async setReminder() {
    const v = await this.prompt('nutrition.reminder', [
      {
        name: 'time',
        type: 'time',
        value: this.d()?.reminderTime ?? '07:00',
        placeholder: this.t.translate('nutrition.reminderHint'),
      },
    ]);
    if (!v) return;
    const time = /^\d{2}:\d{2}$/.test(v['time'] ?? '') ? v['time']! : null;
    await this.run(async () => {
      await this.api.nutrition.reminder(time);
      this.day.reload();
    }, 'nutrition.reminderSaved');
  }

  private async prompt(
    header: string,
    inputs: { name: string; type: 'number' | 'time' | 'text'; value?: string; placeholder?: string }[],
  ): Promise<Record<string, string> | null> {
    const alert = await this.alerts.create({
      header: this.t.translate(header),
      inputs,
      buttons: [
        { text: this.t.translate('common.cancel'), role: 'cancel' },
        { text: this.t.translate('common.save'), role: 'confirm' },
      ],
    });
    await alert.present();
    const r = await alert.onDidDismiss<{ values: Record<string, string> }>();
    return r.role === 'confirm' ? (r.data?.values ?? {}) : null;
  }

  ionViewWillEnter() {
    if (this.d()) this.day.reload();
  }

  async refresh(e: RefresherCustomEvent) {
    this.day.reload();
    await e.target.complete();
  }
}
