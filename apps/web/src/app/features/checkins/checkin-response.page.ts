import { Component, computed, inject, input, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { CheckinAnswer, CheckinQuestion } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { relativeTime } from '../../core/i18n/format';
import { Toasts } from '../../core/ui/toast.service';
import { Avatar } from '../../ui/avatar';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { STATUS_CLASS, answerText, shortDate, statusKey } from './checkin-utils';

/** Odgovor na check-in (trener i klijent) + komentari (P16). /checkins/responses/:id */
@Component({
  imports: [...PAGE, RouterLink, Avatar, Icon, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button [defaultHref]="auth.isCoach() ? '/t/clients' : '/c/checkin'" text=""
        /></ion-buttons>
        <ion-title>{{ 'checkins.response' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (data.isLoading() && !valueOf(data)) {
          <div class="pf-skeleton" style="height: 320px"></div>
        } @else if (valueOf(data); as r) {
          <div class="pf-between" style="justify-content: flex-start; gap: 8px">
            <span class="pf-pill" [class]="cls()">{{ statusLabel() | transloco }}</span>
            <span class="pf-small pf-muted">{{ date(r.dueDate) }}</span>
          </div>
          <div class="pf-between">
            <h1 class="pf-h2" style="margin: 0">{{ r.name }}</h1>
            @if (auth.isCoach()) {
              <a class="pf-link pf-small" [routerLink]="['/checkins', r.assignmentId]">{{
                'checkins.allAnswers' | transloco
              }}</a>
            }
          </div>
          <span class="pf-small pf-muted">{{ auth.isCoach() ? r.client.name : r.coach.name }}</span>

          @if (r.status === 'SUBMITTED') {
            <dl class="answers">
              @for (q of r.questions; track q.key) {
                <div class="pf-card qa">
                  <dt class="pf-small pf-muted">{{ q.label }}</dt>
                  <dd>{{ text(q, r.answers?.[q.key]) }}</dd>
                </div>
              }
            </dl>
            @if (r.canAnswer) {
              <a class="pf-btn pf-btn--secondary" [routerLink]="['/checkins/responses', r.id, 'fill']">
                <pf-icon name="edit" [size]="18" />
                {{ 'checkins.editAnswers' | transloco: { date: date(r.answerUntil) } }}
              </a>
            }
          } @else if (r.canAnswer) {
            <p class="pf-text" style="margin: 0">
              {{
                (r.status === 'LATE' ? 'checkins.lateHint' : 'checkins.pendingHint')
                  | transloco: { date: date(r.answerUntil) }
              }}
            </p>
            <a class="pf-btn" [routerLink]="['/checkins/responses', r.id, 'fill']">{{
              'checkins.fill' | transloco
            }}</a>
          } @else {
            <p class="pf-text pf-muted" style="margin: 0">
              {{ (r.status === 'MISSED' ? 'checkins.missedHint' : 'checkins.waitingHint') | transloco }}
            </p>
          }

          <section class="pf-stack">
            <h2 class="pf-eyebrow">{{ 'sessions.comments' | transloco }}</h2>
            @for (c of r.comments; track c.id) {
              <div class="comment">
                <pf-avatar [name]="c.author.name" [size]="32" />
                <span class="comment__body">
                  <span class="pf-small"
                    ><strong>{{ c.mine ? ('sessions.you' | transloco) : c.author.name }}</strong
                    ><span class="pf-muted"> · {{ ago(c.createdAt) }}</span></span
                  >
                  <span class="pf-text" style="white-space: pre-line">{{ c.body }}</span>
                </span>
              </div>
            } @empty {
              <p class="pf-small pf-muted">{{ 'sessions.noComments' | transloco }}</p>
            }
            <div class="composer">
              <textarea
                class="pf-input"
                rows="1"
                maxlength="2000"
                [placeholder]="'sessions.commentPlaceholder' | transloco"
                [attr.aria-label]="'sessions.commentPlaceholder' | transloco"
                [value]="comment()"
                (input)="comment.set($any($event.target).value)"
              ></textarea>
              <button
                type="button"
                class="pf-btn pf-btn--sm"
                (click)="send()"
                [disabled]="!comment().trim() || sending()"
              >
                {{ 'sessions.send' | transloco }}
              </button>
            </div>
          </section>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .answers {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .qa {
      gap: 4px;
      padding: 14px 18px;
      dd {
        margin: 0;
        font-size: 17px;
        font-weight: 600;
        white-space: pre-line;
      }
    }
    .comment {
      display: flex;
      gap: 10px;
      &__body {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 10px 14px;
        border-radius: 16px;
        background: var(--pf-surface);
      }
    }
    .composer {
      display: flex;
      gap: 8px;
      align-items: flex-end;
      textarea {
        min-height: 48px;
        padding: 12px 14px;
      }
    }
  `,
})
export default class CheckinResponsePage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly t = inject(TranslocoService);
  private readonly toasts = inject(Toasts);
  protected readonly auth = inject(AuthService);

  readonly id = input.required<string>();
  protected readonly data = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.checkins.instance(params),
  });
  protected readonly comment = signal('');
  protected readonly sending = signal(false);
  protected readonly cls = computed(() => STATUS_CLASS[valueOf(this.data)?.status ?? 'PENDING']);
  protected readonly statusLabel = computed(() => {
    const r = valueOf(this.data);
    return r ? statusKey(r.status, r.late) : '';
  });

  private lang() {
    return this.t.getActiveLang();
  }
  protected date(d: string) {
    return shortDate(d, this.lang());
  }
  protected text(q: CheckinQuestion, a: CheckinAnswer | undefined) {
    return answerText(q, a, this.lang());
  }
  protected ago(iso: string) {
    return relativeTime(iso, this.lang());
  }

  ionViewWillEnter() {
    if (valueOf(this.data)) this.data.reload();
  }

  async send() {
    const body = this.comment().trim();
    if (!body) return;
    this.sending.set(true);
    try {
      this.data.set(await this.api.checkins.comment(this.id(), body));
      this.comment.set('');
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.sending.set(false);
    }
  }
}
