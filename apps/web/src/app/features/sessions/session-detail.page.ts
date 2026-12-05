import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  resource,
  signal,
  untracked,
} from '@angular/core';
import { valueOf } from '../../ui/resource';
import { Router } from '@angular/router';
import { ActionSheetController, AlertController, IonModal, IonSpinner } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type {
  LoggedSet,
  LogSetBody,
  RescheduleRequestBody,
  SessionDetail,
  SessionWorkout,
} from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { watchSessionEvents } from '../../core/notifications/notifications.store';
import { Toasts } from '../../core/ui/toast.service';
import { relativeTime } from '../../core/i18n/format';
import { Avatar } from '../../ui/avatar';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { Video } from '../../ui/video';
import { effectiveTarget, extrasText, fmtSeconds, setsText, targetLabels } from '../library/target';
import { fmtDay, fmtTime } from './dates';
import { sessionTitle, STATUS_PILL, TYPE_ICON } from './session-meta';
import { SetLog } from './set-log';
import { WhenForm } from './when-form';

type SheetMode = 'reschedule' | 'request' | null;
type SessionExercise = SessionWorkout['blocks'][number]['items'][number]['exercises'][number];

/** Podrazumevani odmor posle serije kad trener nije propisao. */
const DEFAULT_REST = 90;
const FEELINGS = [1, 2, 3, 4, 5] as const;

@Component({
  imports: [...PAGE, IonModal, IonSpinner, Avatar, EmptyState, Icon, SetLog, Video, WhenForm, TranslocoPipe],
  templateUrl: './session-detail.page.html',
  styleUrl: './session-detail.page.scss',
})
export default class SessionDetailPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  private readonly alerts = inject(AlertController);
  private readonly sheets = inject(ActionSheetController);
  private readonly toasts = inject(Toasts);
  protected readonly auth = inject(AuthService);

  readonly id = input.required<string>();
  /** ?action=reschedule – otvara izbor termina (brza akcija iz kalendara). */
  readonly action = input<string>();

  protected readonly session = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.sessions.get(params),
  });
  protected readonly s = computed(() => valueOf(this.session));
  protected readonly busy = signal(false);
  protected readonly sheet = signal<SheetMode>(null);
  protected readonly video = signal<{ url: string; name: string } | null>(null);
  protected readonly commentText = signal('');
  protected readonly editing = signal<string | null>(null);
  protected readonly checks = signal<Set<string>>(new Set());
  /** Upisane serije (optimistički). */
  protected readonly sets = signal<LoggedSet[]>([]);
  protected readonly feelings = FEELINGS;
  protected readonly rpeScale = Array.from({ length: 10 }, (_, i) => i + 1);
  /** Forma ocene: otvorena za novu ocenu ili izmenu. */
  protected readonly fbEditing = signal(false);
  protected readonly fb = signal<{
    rpe: number | null;
    feeling: number | null;
    duration: string;
    note: string;
  }>({
    rpe: null,
    feeling: null,
    duration: '',
    note: '',
  });
  /** Tajmer odmora: kraj (ms) i trenutno vreme (otkucaji). */
  protected readonly restEnd = signal<number | null>(null);
  private readonly now = signal(Date.now());
  protected readonly restLeft = computed(() => {
    const end = this.restEnd();
    return end === null ? null : Math.max(0, Math.ceil((end - this.now()) / 1000));
  });
  private restTimer: ReturnType<typeof setInterval> | null = null;
  /** Upisi serija u toku: posle više istovremenih upisa stanje se učitava ponovo. */
  private logPending = 0;
  private logOverlap = false;
  protected readonly coachView = this.auth.isCoach();
  protected readonly typeIcon = TYPE_ICON;
  protected readonly statusPill = STATUS_PILL;
  private actionHandled = false;

  protected readonly title = computed(() => {
    const s = this.s();
    return s ? (sessionTitle(s) ?? this.t.translate(`sessions.type.${s.type}`)) : '';
  });
  protected readonly progress = computed(() => ({
    done: this.checks().size,
    total: this.s()?.progress.total ?? 0,
  }));
  protected readonly backHref = this.coachView ? '/t/calendar' : '/c/training';

  constructor() {
    effect(() => {
      const s = this.s();
      if (!s) return;
      untracked(() => {
        this.checks.set(new Set(s.checks));
        this.sets.set(s.sets);
        if (!this.actionHandled && this.action() === 'reschedule') {
          this.actionHandled = true;
          if (s.can.reschedule) this.sheet.set('reschedule');
          else if (s.can.requestReschedule) this.sheet.set('request');
        }
      });
    });
    inject(DestroyRef).onDestroy(() => this.stopRest());
    // Promena koju je napravila druga strana (komentar, pomeranje…) stiže uživo.
    watchSessionEvents((ids) => {
      if (ids.has(this.id())) this.session.reload();
    });
  }

  ionViewWillEnter() {
    if (this.s()) this.session.reload();
  }

  // ---------- Prikaz ----------

  protected lang() {
    return this.t.getActiveLang();
  }

  protected whenText(d: { date: string; startAt: string | null; endAt: string | null }) {
    const day = fmtDay(d.date, this.lang());
    if (!d.startAt) return `${day} · ${this.t.translate('sessions.allDay')}`;
    const end = d.endAt ? `–${fmtTime(d.endAt, this.lang())}` : '';
    return `${day} · ${fmtTime(d.startAt, this.lang())}${end}`;
  }

  protected ago(iso: string) {
    return relativeTime(iso, this.lang());
  }

  /** Oznaka u supersetu: A1, A2… (slovo po redu supersetova u bloku). */
  protected tag(items: { exercises: unknown[] }[], itemIndex: number, exIndex: number) {
    if (items[itemIndex]!.exercises.length < 2) return '';
    const letter = String.fromCharCode(
      65 + items.slice(0, itemIndex).filter((i) => i.exercises.length > 1).length,
    );
    return `${letter}${exIndex + 1}`;
  }

  protected readonly labels = computed(() => {
    this.s(); // posle učitavanja prevoda
    return targetLabels((k) => this.t.translate(k));
  });

  protected targetOf(e: SessionExercise) {
    return effectiveTarget(e);
  }

  protected rxLine(e: SessionExercise) {
    const t = effectiveTarget(e);
    if (!t) return null;
    return {
      sets: setsText(t, this.labels(), this.lang()),
      extras: extrasText(t, this.labels(), this.lang()),
    };
  }

  /** Stari slobodan tekst koji je postao cilj se ne ponavlja kao napomena. */
  protected noteOf(e: SessionExercise) {
    return e.target || !effectiveTarget(e) ? e.prescription : '';
  }

  /** Upisane serije po ključu vežbe (stabilni nizovi za ulaz komponente). */
  protected readonly setsByKey = computed(() => {
    const out: Record<string, LoggedSet[]> = {};
    for (const x of this.sets()) (out[x.exerciseKey] ??= []).push(x);
    return out;
  });
  protected readonly noSets: LoggedSet[] = [];
  protected readonly feelEmoji = ['', '😫', '🙁', '😐', '🙂', '😄'];

  protected fmtRest(sec: number) {
    return sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : fmtSeconds(sec);
  }

  // ---------- Akcije ----------

  private async run(fn: () => Promise<SessionDetail | void>, doneKey?: string) {
    this.busy.set(true);
    try {
      const r = await fn();
      if (r) this.session.set(r);
      if (doneKey) await this.toasts.show(doneKey);
    } catch (err) {
      await this.toasts.error(err);
      this.session.reload();
    } finally {
      this.busy.set(false);
    }
  }

  async complete() {
    await this.run(() => this.api.sessions.complete(this.id()), 'sessions.done.completed');
  }

  async cancel() {
    const alert = await this.alerts.create({
      header: this.t.translate('sessions.cancelTitle'),
      inputs: [{ name: 'reason', type: 'text', placeholder: this.t.translate('sessions.cancelReason') }],
      buttons: [
        { text: this.t.translate('sessions.keep'), role: 'cancel' },
        { text: this.t.translate('sessions.actions.cancel'), role: 'destructive' },
      ],
    });
    await alert.present();
    const r = await alert.onDidDismiss<{ values: { reason?: string } }>();
    if (r.role !== 'destructive') return;
    await this.run(
      () => this.api.sessions.cancel(this.id(), r.data?.values?.reason?.trim() || undefined),
      'sessions.done.cancelled',
    );
  }

  async markMissed() {
    await this.run(() => this.api.sessions.missed(this.id()), 'sessions.done.missed');
  }

  async submitWhen(body: RescheduleRequestBody) {
    const mode = this.sheet();
    await this.run(
      async () => {
        const r =
          mode === 'request'
            ? await this.api.sessions.requestReschedule(this.id(), body)
            : await this.api.sessions.reschedule(this.id(), body);
        this.sheet.set(null);
        return r;
      },
      mode === 'request' ? 'sessions.done.requestSent' : 'sessions.done.rescheduled',
    );
  }

  async respond(decision: 'accept' | 'reject' | 'withdraw') {
    const req = this.s()?.pendingRequest;
    if (!req) return;
    const key = {
      accept: 'sessions.done.accepted',
      reject: 'sessions.done.rejected',
      withdraw: 'sessions.done.withdrawn',
    }[decision];
    await this.run(() => this.api.sessions.respond(this.id(), req.id, decision), key);
  }

  async more() {
    const s = this.s();
    if (!s) return;
    const buttons = [
      ...(s.can.edit ? [{ text: this.t.translate('sessions.actions.edit'), data: 'edit' }] : []),
      ...(this.coachView && s.workout
        ? [{ text: this.t.translate('sessions.actions.saveAsTemplate'), data: 'template' }]
        : []),
      ...(s.can.markMissed
        ? [{ text: this.t.translate('sessions.actions.markMissed'), data: 'missed' }]
        : []),
      ...(s.can.cancel
        ? [{ text: this.t.translate('sessions.actions.cancel'), role: 'destructive', data: 'cancel' }]
        : []),
      { text: this.t.translate('common.cancel'), role: 'cancel' },
    ];
    const sheet = await this.sheets.create({ header: this.title(), buttons });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    if (data === 'edit') await this.router.navigate(['/sessions', s.id, 'edit']);
    if (data === 'template') await this.saveAsTemplate();
    if (data === 'missed') await this.markMissed();
    if (data === 'cancel') await this.cancel();
  }

  private async saveAsTemplate() {
    const alert = await this.alerts.create({
      header: this.t.translate('sessions.actions.saveAsTemplate'),
      inputs: [{ name: 'name', value: this.title(), placeholder: this.t.translate('sessions.templateName') }],
      buttons: [
        { text: this.t.translate('common.cancel'), role: 'cancel' },
        { text: this.t.translate('common.save'), role: 'confirm' },
      ],
    });
    await alert.present();
    const r = await alert.onDidDismiss<{ values: { name?: string } }>();
    const name = r.data?.values?.name?.trim();
    if (r.role !== 'confirm' || !name) return;
    await this.run(async () => {
      await this.api.sessions.saveAsTemplate(this.id(), name);
    }, 'sessions.done.templateSaved');
  }

  // ---------- Čekiranje (optimistički) ----------

  async toggle(key: string) {
    const next = new Set(this.checks());
    const checked = !next.has(key);
    if (checked) next.add(key);
    else next.delete(key);
    this.checks.set(next);
    try {
      await this.api.sessions.check(this.id(), key, checked);
    } catch (err) {
      this.checks.set(new Set(this.s()?.checks ?? []));
      await this.toasts.error(err);
    }
  }

  // ---------- Serije (optimistički) i tajmer odmora ----------

  async logSet(e: SessionExercise, body: Omit<LogSetBody, 'exerciseKey'>) {
    const before = this.sets();
    const rest = before.filter((x) => !(x.exerciseKey === e.key && x.setIndex === body.setIndex));
    this.sets.set(
      body.done
        ? [
            ...rest,
            {
              exerciseKey: e.key,
              setIndex: body.setIndex,
              reps: body.reps ?? null,
              seconds: body.seconds ?? null,
              kg: body.kg ?? null,
            },
          ]
        : rest,
    );
    const isNew = body.done && !before.some((x) => x.exerciseKey === e.key && x.setIndex === body.setIndex);
    if (isNew) this.startRest(this.targetOf(e)?.restSec ?? DEFAULT_REST);
    if (++this.logPending > 1) this.logOverlap = true;
    let fresh: SessionDetail | null = null;
    try {
      fresh = await this.api.sessions.logSet(this.id(), { ...body, exerciseKey: e.key });
    } catch (err) {
      this.logOverlap = true;
      await this.toasts.error(err);
    } finally {
      if (--this.logPending === 0) {
        // Odgovori brzih dodira mogu stići obrnutim redom – tada važi ponovo učitano stanje.
        if (this.logOverlap || !fresh) this.session.reload();
        else this.session.set(fresh);
        this.logOverlap = false;
      }
    }
  }

  startRest(sec: number) {
    if (sec <= 0) return;
    this.stopRest();
    this.restEnd.set(Date.now() + sec * 1000);
    this.now.set(Date.now());
    this.restTimer = setInterval(() => {
      this.now.set(Date.now());
      if (this.restLeft() === 0) {
        navigator.vibrate?.([200, 100, 200]);
        this.stopTicking();
        setTimeout(() => {
          if (this.restLeft() === 0) this.restEnd.set(null);
        }, 4000);
      }
    }, 250);
  }

  addRest(sec: number) {
    const end = this.restEnd();
    if (end === null) return;
    this.restEnd.set(Math.max(Date.now(), end) + sec * 1000);
    if (!this.restTimer) this.startRest(Math.ceil((this.restEnd()! - Date.now()) / 1000));
  }

  private stopTicking() {
    if (this.restTimer) clearInterval(this.restTimer);
    this.restTimer = null;
  }

  stopRest() {
    this.stopTicking();
    this.restEnd.set(null);
  }

  // ---------- Ocena posle treninga ----------

  openFeedback() {
    const f = this.s()?.feedback;
    this.fb.set({
      rpe: f?.rpe ?? null,
      feeling: f?.feeling ?? null,
      duration: f?.durationMin ? String(f.durationMin) : '',
      note: f?.note ?? '',
    });
    this.fbEditing.set(true);
  }

  patchFb(p: Partial<ReturnType<typeof this.fb>>) {
    this.fb.update((f) => ({ ...f, ...p }));
  }

  async sendFeedback() {
    const f = this.fb();
    if (!f.rpe) return;
    const d = Number(f.duration);
    await this.run(async () => {
      const r = await this.api.sessions.feedback(this.id(), {
        rpe: f.rpe!,
        feeling: f.feeling,
        durationMin: Number.isInteger(d) && d >= 1 && d <= 600 ? d : null,
        note: f.note.trim() || null,
      });
      this.fbEditing.set(false);
      return r;
    }, 'sessions.feedback.sent');
  }

  // ---------- Komentari ----------

  async sendComment() {
    const body = this.commentText().trim();
    if (!body) return;
    const editing = this.editing();
    await this.run(async () => {
      const r = editing
        ? await this.api.sessions.editComment(this.id(), editing, body)
        : await this.api.sessions.comment(this.id(), body);
      this.commentText.set('');
      this.editing.set(null);
      return r;
    });
  }

  async commentActions(c: SessionDetail['comments'][number]) {
    if (!c.mine) return;
    const sheet = await this.sheets.create({
      buttons: [
        { text: this.t.translate('common.edit'), data: 'edit' },
        { text: this.t.translate('common.delete'), role: 'destructive', data: 'delete' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    if (data === 'edit') {
      this.editing.set(c.id);
      this.commentText.set(c.body);
    }
    if (data === 'delete') await this.run(() => this.api.sessions.deleteComment(this.id(), c.id));
  }
}
