import { Component, computed, effect, inject, input, resource, signal, untracked } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { Router } from '@angular/router';
import { ActionSheetController, AlertController, IonModal, IonSpinner } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { RescheduleRequestBody, SessionDetail } from '@pf/contracts';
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
import { fmtDay, fmtTime } from './dates';
import { sessionTitle, STATUS_PILL, TYPE_ICON } from './session-meta';
import { WhenForm } from './when-form';

type SheetMode = 'reschedule' | 'request' | null;

@Component({
  imports: [...PAGE, IonModal, IonSpinner, Avatar, EmptyState, Icon, Video, WhenForm, TranslocoPipe],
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
        if (!this.actionHandled && this.action() === 'reschedule') {
          this.actionHandled = true;
          if (s.can.reschedule) this.sheet.set('reschedule');
          else if (s.can.requestReschedule) this.sheet.set('request');
        }
      });
    });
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
