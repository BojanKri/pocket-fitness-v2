import { Component, computed, effect, inject, input, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { Router } from '@angular/router';
import { ActionSheetController, AlertController, IonModal, IonSpinner } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Food, Macros, MacroTargets, MealPlan, SaveMealPlanBody, VariantKind } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { errorKey } from '../../core/api/errors';
import { relativeTime } from '../../core/i18n/format';
import { Toasts } from '../../core/ui/toast.service';
import { Avatar } from '../../ui/avatar';
import { ChipSelect } from '../../ui/chip-select';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { AmountForm, FoodPicker } from './food-picker';
import { fmtAmount, foodName, macroLine, macrosFor } from './food-utils';

type FoodRef = MealPlan['variants'][number]['meals'][number]['options'][number]['items'][number]['food'];
interface DItem {
  food: FoodRef;
  per100: Macros;
  amount: number;
}
interface DOption {
  key?: string;
  name: string | null;
  items: DItem[];
}
interface DMeal {
  key?: string;
  uid: string;
  name: string;
  time: string | null;
  options: DOption[];
  sel: number;
}
interface DVariant {
  key?: string;
  uid: string;
  name: string;
  kind: VariantKind;
  targets: MacroTargets | null;
  meals: DMeal[];
}

let seq = 0;
const uid = () => `u${++seq}`;
const ZERO: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
const add = (a: Macros, b: Macros): Macros => ({
  kcal: a.kcal + b.kcal,
  protein: a.protein + b.protein,
  carbs: a.carbs + b.carbs,
  fat: a.fat + b.fat,
});
const per100Of = (m: Macros, amount: number): Macros => macrosFor(m, amount > 0 ? 10000 / amount : 0);
const KINDS: VariantKind[] = ['ANY', 'TRAINING', 'REST'];
const DEFAULT_MEALS = ['breakfast', 'snack', 'lunch', 'dinner'];

/** Plan ishrane: trener uređuje (P11), klijent gleda i komentariše (P16). /meal-plans/:id ili /meal-plans/new?clientId= */
@Component({
  imports: [...PAGE, IonModal, IonSpinner, Avatar, ChipSelect, Icon, FoodPicker, AmountForm, TranslocoPipe],
  templateUrl: './meal-plan.page.html',
  styleUrl: './meal-plan.page.scss',
})
export default class MealPlanPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  private readonly alerts = inject(AlertController);
  private readonly sheets = inject(ActionSheetController);
  private readonly toasts = inject(Toasts);

  readonly id = input<string>();
  readonly clientId = input<string>();

  protected readonly plan = signal<MealPlan | null>(null);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly editable = computed(() => !this.id() || !!this.plan()?.editable);
  protected readonly name = signal('');
  protected readonly notes = signal('');
  protected readonly variants = signal<DVariant[]>([]);
  protected readonly active = signal(0);
  protected readonly nameError = signal(false);
  protected readonly commentText = signal('');
  private dirty = false;

  // Dodavanje namirnice / šablona
  protected readonly target = signal<{ meal: string } | null>(null);
  protected readonly pickedFood = signal<Food | null>(null);
  protected readonly templatesOpen = signal<string | null>(null);
  protected readonly templates = resource({
    params: () => (this.templatesOpen() ? true : undefined),
    loader: () => this.api.nutrition.templates(),
  });

  protected readonly kinds = computed(() =>
    KINDS.map((k) => ({ value: k, label: this.t.translate(`plans.kind.${k}`) })),
  );
  protected readonly variantChips = computed(() =>
    this.variants().map((v) => ({ value: v.uid, label: v.name })),
  );
  protected readonly current = computed(() => this.variants()[this.active()] ?? null);
  protected readonly ownerClientId = computed(() => this.plan()?.client.id ?? this.clientId());

  constructor() {
    effect(() => {
      const id = this.id();
      if (id) void this.load(id);
      else if (!this.variants().length) this.reset();
    });
  }

  private reset() {
    this.variants.set([
      { uid: uid(), name: this.t.translate('plans.kind.ANY'), kind: 'ANY', targets: null, meals: [] },
    ]);
  }

  private async load(id: string) {
    this.loading.set(true);
    try {
      this.apply(await this.api.nutrition.plan(id));
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.loading.set(false);
    }
  }

  private apply(p: MealPlan) {
    this.plan.set(p);
    this.name.set(p.name);
    this.notes.set(p.notes ?? '');
    this.variants.set(
      p.variants.map((v) => ({
        key: v.key,
        uid: uid(),
        name: v.name,
        kind: v.kind,
        targets: v.targets,
        meals: v.meals.map((m) => ({
          key: m.key,
          uid: uid(),
          name: m.name,
          time: m.time,
          sel: 0,
          options: m.options.map((o) => ({
            key: o.key,
            name: o.name,
            items: o.items.map((i) => ({
              food: i.food,
              amount: i.amount,
              per100: per100Of(i.macros, i.amount),
            })),
          })),
        })),
      })),
    );
    this.active.set(Math.min(this.active(), Math.max(0, p.variants.length - 1)));
    this.dirty = false;
  }

  // ---------- Prikaz ----------

  protected lang() {
    return this.t.getActiveLang();
  }
  protected foodLabel(f: FoodRef) {
    return foodName(f, this.lang());
  }
  protected amountLabel(i: DItem) {
    return fmtAmount(i.amount, i.food.unit);
  }
  protected itemMacros(i: DItem) {
    return macrosFor(i.per100, i.amount);
  }
  protected optionMacros(o: DOption) {
    return o.items.reduce((s, i) => add(s, this.itemMacros(i)), ZERO);
  }
  protected totals(v: DVariant) {
    return v.meals.reduce((s, m) => (m.options[0] ? add(s, this.optionMacros(m.options[0])) : s), ZERO);
  }
  protected line(m: Macros) {
    return macroLine(m, {
      protein: this.t.translate('nutrition.short.protein'),
      carbs: this.t.translate('nutrition.short.carbs'),
      fat: this.t.translate('nutrition.short.fat'),
    });
  }
  protected optionChips(m: DMeal) {
    return m.options.map((o, i) => ({
      value: String(i),
      label: o.name || this.t.translate<string>('nutrition.option', { n: i + 1 }),
    }));
  }
  protected readonly round = Math.round;
  protected readonly targetFields = ['kcal', 'protein', 'carbs', 'fat'] as const;
  protected ago(iso: string) {
    return relativeTime(iso, this.lang());
  }

  // ---------- Izmene ----------

  protected edit(fn: () => void) {
    fn();
    this.dirty = true;
  }

  private updateVariant(fn: (v: DVariant) => DVariant) {
    const i = this.active();
    this.edit(() => this.variants.update((vs) => vs.map((v, j) => (j === i ? fn(v) : v))));
  }

  private updateMeal(mealUid: string, fn: (m: DMeal) => DMeal) {
    this.updateVariant((v) => ({ ...v, meals: v.meals.map((m) => (m.uid === mealUid ? fn(m) : m)) }));
  }

  protected setKind(kind: VariantKind | undefined) {
    if (kind) this.updateVariant((v) => ({ ...v, kind }));
  }

  protected setTarget(field: keyof MacroTargets, value: string) {
    const n = Math.max(0, Math.round(Number(value) || 0));
    this.updateVariant((v) => {
      const base = v.targets ?? { kcal: 0, protein: 0, carbs: 0, fat: 0 };
      return { ...v, targets: { ...base, [field]: n } };
    });
  }

  async addVariant() {
    const name = await this.ask(
      'plans.variantName',
      this.t.translate('plans.variantDefault', { n: this.variants().length + 1 }),
    );
    if (!name) return;
    this.edit(() =>
      this.variants.update((vs) => [...vs, { uid: uid(), name, kind: 'ANY', targets: null, meals: [] }]),
    );
    this.active.set(this.variants().length - 1);
  }

  async variantActions() {
    const v = this.current();
    if (!v) return;
    const sheet = await this.sheets.create({
      header: v.name,
      buttons: [
        { text: this.t.translate('plans.rename'), data: 'rename' },
        { text: this.t.translate('plans.duplicateVariant'), data: 'dup' },
        ...(this.variants().length > 1
          ? [{ text: this.t.translate('plans.deleteVariant'), role: 'destructive', data: 'delete' }]
          : []),
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    if (data === 'rename') {
      const name = await this.ask('plans.variantName', v.name);
      if (name) this.updateVariant((x) => ({ ...x, name }));
    }
    if (data === 'dup') {
      const copy: DVariant = structuredClone({
        ...v,
        key: undefined,
        uid: uid(),
        name: `${v.name} (${this.t.translate('plans.copy')})`,
      });
      copy.meals = copy.meals.map((m) => ({
        ...m,
        key: undefined,
        uid: uid(),
        options: m.options.map((o) => ({ ...o, key: undefined })),
      }));
      this.edit(() => this.variants.update((vs) => [...vs, copy]));
      this.active.set(this.variants().length - 1);
    }
    if (data === 'delete') {
      const i = this.active();
      this.edit(() => this.variants.update((vs) => vs.filter((_, j) => j !== i)));
      this.active.set(Math.max(0, i - 1));
    }
  }

  async addMeal() {
    const v = this.current();
    if (!v) return;
    const fallback = this.t.translate(`nutrition.meals.${DEFAULT_MEALS[v.meals.length] ?? 'snack'}`);
    const name = await this.ask('plans.mealName', fallback);
    if (!name) return;
    this.updateVariant((x) => ({
      ...x,
      meals: [...x.meals, { uid: uid(), name, time: null, sel: 0, options: [{ name: null, items: [] }] }],
    }));
  }

  async mealActions(m: DMeal) {
    const opt = m.options[m.sel];
    const sheet = await this.sheets.create({
      header: m.name,
      buttons: [
        { text: this.t.translate('plans.editMeal'), data: 'edit' },
        { text: this.t.translate('plans.insertTemplate'), data: 'template' },
        ...(opt?.items.length
          ? [{ text: this.t.translate('plans.saveAsTemplate'), data: 'save-template' }]
          : []),
        ...(m.options.length > 1
          ? [{ text: this.t.translate('plans.deleteOption'), role: 'destructive', data: 'delete-option' }]
          : []),
        { text: this.t.translate('plans.deleteMeal'), role: 'destructive', data: 'delete' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    if (data === 'edit') {
      const alert = await this.alerts.create({
        header: this.t.translate('plans.editMeal'),
        inputs: [
          { name: 'name', value: m.name, placeholder: this.t.translate('plans.mealName') },
          { name: 'time', type: 'time', value: m.time ?? '' },
        ],
        buttons: [
          { text: this.t.translate('common.cancel'), role: 'cancel' },
          { text: this.t.translate('common.save'), role: 'confirm' },
        ],
      });
      await alert.present();
      const r = await alert.onDidDismiss<{ values: { name?: string; time?: string } }>();
      if (r.role === 'confirm' && r.data?.values?.name?.trim()) {
        const time = /^\d{2}:\d{2}$/.test(r.data.values.time ?? '') ? r.data.values.time! : null;
        this.updateMeal(m.uid, (x) => ({ ...x, name: r.data!.values.name!.trim(), time }));
      }
    }
    if (data === 'template') this.templatesOpen.set(m.uid);
    if (data === 'save-template' && opt) {
      const name = await this.ask('plans.templateName', opt.name ?? m.name);
      if (!name) return;
      try {
        await this.api.nutrition.createTemplate({
          name,
          items: opt.items.map((i) => ({ foodId: i.food.id, amount: i.amount })),
        });
        await this.toasts.show('plans.templateSaved');
      } catch (err) {
        await this.toasts.error(err);
      }
    }
    if (data === 'delete-option') {
      this.updateMeal(m.uid, (x) => ({ ...x, options: x.options.filter((_, i) => i !== x.sel), sel: 0 }));
    }
    if (data === 'delete')
      this.updateVariant((v) => ({ ...v, meals: v.meals.filter((x) => x.uid !== m.uid) }));
  }

  protected selectOption(m: DMeal, value: string | undefined) {
    if (value === undefined) return;
    const variants = this.variants();
    const i = this.active();
    // Izbor opcije za prikaz nije izmena plana.
    this.variants.set(
      variants.map((v, j) =>
        j === i
          ? { ...v, meals: v.meals.map((x) => (x.uid === m.uid ? { ...x, sel: Number(value) } : x)) }
          : v,
      ),
    );
  }

  protected addOption(m: DMeal) {
    this.updateMeal(m.uid, (x) => ({
      ...x,
      options: [...x.options, { name: null, items: [] }],
      sel: x.options.length,
    }));
  }

  protected openFoodPicker(m: DMeal) {
    this.pickedFood.set(null);
    this.target.set({ meal: m.uid });
  }

  protected confirmFood(amount: number) {
    const f = this.pickedFood();
    const t = this.target();
    if (!f || !t) return;
    const item: DItem = {
      food: {
        id: f.id,
        nameEn: f.nameEn,
        nameSr: f.nameSr,
        unit: f.unit,
        servingName: f.servingName,
        servingSize: f.servingSize,
      },
      per100: { kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat },
      amount,
    };
    this.updateMeal(t.meal, (x) => ({
      ...x,
      options: x.options.map((o, i) => (i === x.sel ? { ...o, items: [...o.items, item] } : o)),
    }));
    this.target.set(null);
  }

  protected insertTemplate(t: { items: { food: FoodRef; amount: number; macros: Macros }[] }) {
    const mealUid = this.templatesOpen();
    if (!mealUid) return;
    const items: DItem[] = t.items.map((i) => ({
      food: i.food,
      amount: i.amount,
      per100: per100Of(i.macros, i.amount),
    }));
    this.updateMeal(mealUid, (x) => ({
      ...x,
      options: x.options.map((o, i) => (i === x.sel ? { ...o, items: [...o.items, ...items] } : o)),
    }));
    this.templatesOpen.set(null);
  }

  async itemActions(m: DMeal, index: number) {
    const opt = m.options[m.sel];
    const item = opt?.items[index];
    if (!item) return;
    const alert = await this.alerts.create({
      header: this.foodLabel(item.food),
      inputs: [{ name: 'amount', type: 'number', value: String(Math.round(item.amount)) }],
      buttons: [
        { text: this.t.translate('builder.remove'), role: 'destructive' },
        { text: this.t.translate('common.save'), role: 'confirm' },
      ],
    });
    await alert.present();
    const r = await alert.onDidDismiss<{ values: { amount?: string } }>();
    const setItems = (fn: (items: DItem[]) => DItem[]) =>
      this.updateMeal(m.uid, (x) => ({
        ...x,
        options: x.options.map((o, i) => (i === x.sel ? { ...o, items: fn(o.items) } : o)),
      }));
    if (r.role === 'destructive') setItems((items) => items.filter((_, i) => i !== index));
    if (r.role === 'confirm') {
      const amount = Number(r.data?.values?.amount);
      if (amount >= 1) setItems((items) => items.map((it, i) => (i === index ? { ...it, amount } : it)));
    }
  }

  // ---------- Čuvanje, status, komentari ----------

  private body(): SaveMealPlanBody {
    return {
      name: this.name().trim(),
      notes: this.notes().trim() || null,
      variants: this.variants().map((v) => ({
        ...(v.key ? { key: v.key } : {}),
        name: v.name,
        kind: v.kind,
        targets: v.targets && v.targets.kcal >= 500 ? v.targets : null,
        meals: v.meals
          .map((m) => ({
            ...(m.key ? { key: m.key } : {}),
            name: m.name,
            time: m.time,
            options: m.options
              .filter((o) => o.items.length)
              .map((o) => ({
                ...(o.key ? { key: o.key } : {}),
                name: o.name,
                items: o.items.map((i) => ({ foodId: i.food.id, amount: i.amount })),
              })),
          }))
          .filter((m) => m.options.length),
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
      if (id) {
        this.apply(await this.api.nutrition.savePlan(id, this.body()));
        await this.toasts.show('plans.saved');
      } else {
        const created = await this.api.nutrition.createPlan({ ...this.body(), clientId: this.clientId()! });
        this.dirty = false;
        await this.toasts.show('plans.created');
        await this.router.navigate(['/meal-plans', created.id], { replaceUrl: true });
      }
    } catch (err) {
      await this.toasts.show(errorKey(err));
    } finally {
      this.saving.set(false);
    }
  }

  async planActions() {
    const p = this.plan();
    if (!p) return;
    const sheet = await this.sheets.create({
      header: p.name,
      buttons: [
        p.status === 'ACTIVE'
          ? { text: this.t.translate('plans.archive'), data: 'archive' }
          : { text: this.t.translate('plans.activate'), data: 'activate' },
        { text: this.t.translate('common.delete'), role: 'destructive', data: 'delete' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    try {
      if (data === 'archive' || data === 'activate') {
        this.apply(await this.api.nutrition.setPlanStatus(p.id, data));
        await this.toasts.show(data === 'archive' ? 'plans.archived' : 'plans.activated');
      }
      if (data === 'delete') {
        const alert = await this.alerts.create({
          header: this.t.translate('plans.deleteTitle'),
          buttons: [
            { text: this.t.translate('common.cancel'), role: 'cancel' },
            { text: this.t.translate('common.delete'), role: 'destructive' },
          ],
        });
        await alert.present();
        if ((await alert.onDidDismiss()).role !== 'destructive') return;
        await this.api.nutrition.deletePlan(p.id);
        this.dirty = false;
        await this.toasts.show('plans.deleted');
        await this.router.navigate(['/clients', p.client.id, 'meal-plans'], { replaceUrl: true });
      }
    } catch (err) {
      await this.toasts.error(err);
    }
  }

  async sendComment() {
    const id = this.id();
    const body = this.commentText().trim();
    if (!id || !body) return;
    try {
      const p = await this.api.nutrition.commentPlan(id, body);
      this.plan.update((cur) => (cur ? { ...cur, comments: p.comments } : p));
      this.commentText.set('');
    } catch (err) {
      await this.toasts.error(err);
    }
  }

  private async ask(header: string, value: string): Promise<string | null> {
    const alert = await this.alerts.create({
      header: this.t.translate(header),
      inputs: [{ name: 'v', value, attributes: { maxlength: 60 } }],
      buttons: [
        { text: this.t.translate('common.cancel'), role: 'cancel' },
        { text: this.t.translate('common.save'), role: 'confirm' },
      ],
    });
    await alert.present();
    const r = await alert.onDidDismiss<{ values: { v?: string } }>();
    return r.role === 'confirm' ? r.data?.values?.v?.trim() || null : null;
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
