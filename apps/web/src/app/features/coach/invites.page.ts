import { Component, computed, effect, inject, input, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActionSheetController, IonModal, IonSpinner } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Invite } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { shortDate } from '../../core/i18n/format';
import { PlatformService } from '../../core/platform/platform.service';
import { Toasts } from '../../core/ui/toast.service';
import { EmptyState } from '../../ui/empty-state';
import { FieldError } from '../../ui/field-error';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { formatCode, inviteUrl } from '../invite/invite-code';

const PILL: Record<Invite['status'], string> = {
  PENDING: 'pf-pill--accent',
  ACCEPTED: 'pf-pill--ok',
  REVOKED: '',
  EXPIRED: 'pf-pill--warn',
};

/** Lične pozivnice (P3): kod + link, jednokratne, važe 7 dana. */
@Component({
  imports: [...PAGE, IonModal, IonSpinner, ReactiveFormsModule, EmptyState, FieldError, Icon, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/t/clients" text="" /></ion-buttons>
        <ion-title>{{ 'invites.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        <button type="button" class="pf-btn" (click)="openSheet()">
          <pf-icon name="plus" [size]="18" /> {{ 'invites.new' | transloco }}
        </button>
        <p class="pf-small pf-muted">{{ 'invites.text' | transloco }}</p>

        @if (invites.isLoading() && !valueOf(invites)) {
          <div class="pf-skeleton" style="height: 180px"></div>
        } @else if (valueOf(invites)?.items?.length === 0) {
          <pf-empty-state
            icon="ticket"
            [title]="'invites.emptyTitle' | transloco"
            [text]="'invites.emptyText' | transloco"
          />
        } @else {
          <ul class="pf-list">
            @for (inv of valueOf(invites)?.items; track inv.id) {
              <li>
                <button type="button" class="pf-row" (click)="actions(inv)">
                  <span class="pf-row__icon"><pf-icon name="ticket" [stroke]="1.75" /></span>
                  <span class="pf-row__body">
                    <span class="pf-row__title">{{
                      inv.acceptedBy?.name ?? inv.forName ?? ('invites.untitled' | transloco)
                    }}</span>
                    <span class="pf-row__sub">{{ subline(inv) }}</span>
                  </span>
                  <span class="pf-pill" [class]="pill[inv.status]">{{
                    'invites.status.' + inv.status | transloco
                  }}</span>
                </button>
              </li>
            }
          </ul>
        }
      </div>

      <ion-modal
        class="pf-sheet"
        [isOpen]="sheetOpen()"
        [initialBreakpoint]="1"
        [breakpoints]="[0, 1]"
        (didDismiss)="closeSheet()"
      >
        <ng-template>
          <div class="pf-page sheet">
            @if (created(); as inv) {
              <div class="pf-stack pf-stack--sm pf-center">
                <h2 class="pf-h2">{{ 'invites.createdTitle' | transloco }}</h2>
                <p class="pf-text pf-muted">{{ 'invites.createdText' | transloco }}</p>
              </div>
              <div class="code" [attr.aria-label]="'register.inviteCode' | transloco">
                {{ format(inv.code) }}
              </div>
              <p class="pf-small pf-muted pf-center link">{{ url(inv.code) }}</p>
              <div class="pf-stack pf-stack--sm">
                <button type="button" class="pf-btn pf-btn--accent" (click)="share(inv)">
                  <pf-icon name="share" [size]="18" /> {{ 'invites.share' | transloco }}
                </button>
                <button type="button" class="pf-btn pf-btn--secondary" (click)="copy(inv)">
                  <pf-icon name="copy" [size]="18" /> {{ 'invites.copy' | transloco }}
                </button>
                <button type="button" class="pf-btn pf-btn--ghost" (click)="closeSheet()">
                  {{ 'common.done' | transloco }}
                </button>
              </div>
            } @else {
              <h2 class="pf-h2">{{ 'invites.new' | transloco }}</h2>
              <form class="pf-form" [formGroup]="form" (ngSubmit)="create()" novalidate>
                <div class="pf-field">
                  <label for="forName">{{ 'invites.forName' | transloco }}</label>
                  <input
                    id="forName"
                    class="pf-input"
                    formControlName="forName"
                    autocapitalize="words"
                    [placeholder]="'invites.forNamePlaceholder' | transloco"
                  />
                  <span class="pf-field__hint">{{ 'invites.forNameHint' | transloco }}</span>
                  <pf-field-error [control]="form.controls.forName" />
                </div>
                <button type="submit" class="pf-btn" [disabled]="busy()">
                  @if (busy()) {
                    <ion-spinner name="crescent" />
                  } @else {
                    {{ 'invites.create' | transloco }}
                  }
                </button>
              </form>
            }
          </div>
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
  styles: `
    .sheet {
      padding-top: 28px;
      padding-bottom: calc(24px + env(safe-area-inset-bottom));
      min-height: 0;
    }
    .code {
      text-align: center;
      font-size: 34px;
      font-weight: 700;
      letter-spacing: 0.12em;
      padding: 20px;
      border-radius: var(--pf-radius-lg);
      background: var(--pf-surface);
      font-variant-numeric: tabular-nums;
    }
    .link {
      word-break: break-all;
      margin: 0;
    }
  `,
})
export default class InvitesPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly sheets = inject(ActionSheetController);
  private readonly platform = inject(PlatformService);
  private readonly t = inject(TranslocoService);
  private readonly toasts = inject(Toasts);

  /** ?new=1 otvara formu odmah (prečica sa "Danas" i "Klijenti"). */
  readonly openNew = input<string | undefined>(undefined, { alias: 'new' });
  protected readonly pill = PILL;
  protected readonly format = formatCode;
  protected readonly url = inviteUrl;
  protected readonly sheetOpen = signal(false);
  protected readonly created = signal<Invite | null>(null);
  protected readonly busy = signal(false);
  protected readonly form = inject(NonNullableFormBuilder).group({ forName: ['', Validators.maxLength(80)] });
  protected readonly invites = resource({ loader: () => this.api.coach.invites() });
  private readonly lang = computed(() => this.t.getActiveLang());

  constructor() {
    effect(() => {
      if (this.openNew()) this.openSheet();
    });
  }

  protected subline(inv: Invite) {
    const lang = this.lang();
    if (inv.status === 'PENDING') {
      return `${formatCode(inv.code)} · ${this.t.translate('invites.expires', { date: shortDate(inv.expiresAt, lang) })}`;
    }
    if (inv.status === 'ACCEPTED' && inv.acceptedAt) {
      return this.t.translate('invites.acceptedOn', { date: shortDate(inv.acceptedAt, lang) });
    }
    return formatCode(inv.code);
  }

  openSheet() {
    this.created.set(null);
    this.form.reset();
    this.sheetOpen.set(true);
  }

  closeSheet() {
    this.sheetOpen.set(false);
  }

  async create() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      const inv = await this.api.coach.createInvite(this.form.getRawValue().forName.trim() || undefined);
      this.created.set(inv);
      this.invites.reload();
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  async share(inv: Invite) {
    const r = await this.platform.share({
      title: 'Pocket Fitness',
      text: this.t.translate('invites.shareText', { code: formatCode(inv.code) }),
      url: inviteUrl(inv.code),
    });
    if (r === 'copied') await this.toasts.show('invites.copied');
  }

  async copy(inv: Invite) {
    const ok = await this.platform.copy(inviteUrl(inv.code));
    await this.toasts.show(ok ? 'invites.copied' : 'errors.INTERNAL');
  }

  async actions(inv: Invite) {
    if (inv.status !== 'PENDING') return;
    const sheet = await this.sheets.create({
      header: formatCode(inv.code),
      buttons: [
        { text: this.t.translate('invites.share'), data: 'share' },
        { text: this.t.translate('invites.copy'), data: 'copy' },
        { text: this.t.translate('invites.revoke'), role: 'destructive', data: 'revoke' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    if (data === 'share') await this.share(inv);
    if (data === 'copy') await this.copy(inv);
    if (data === 'revoke') {
      try {
        await this.api.coach.revokeInvite(inv.id);
        await this.toasts.show('invites.revoked');
        this.invites.reload();
      } catch (err) {
        await this.toasts.error(err);
      }
    }
  }
}
