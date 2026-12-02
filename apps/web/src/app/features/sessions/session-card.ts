import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { SessionSummary } from '@pf/contracts';
import { AuthService } from '../../core/auth/auth.service';
import { Icon } from '../../ui/icon';
import { fmtTime } from './dates';
import { sessionTitle, STATUS_PILL, TYPE_ICON } from './session-meta';

/** Kartica sesije za "Danas": vreme, naslov/klijent, tip, napredak, "Pridruži se". */
@Component({
  selector: 'pf-session-card',
  imports: [RouterLink, Icon, TranslocoPipe],
  template: `
    @let s = session();
    <a class="pf-card card" [class.pf-card--hero]="hero()" [routerLink]="['/sessions', s.id]">
      <div class="pf-between">
        <span class="pf-small" [class.pf-muted]="true">
          <pf-icon [name]="typeIcon[s.type]" [size]="14" /> {{ when() }} ·
          {{ 'sessions.typeShort.' + s.type | transloco }}
        </span>
        @if (s.status !== 'SCHEDULED') {
          <span class="pf-pill" [class]="statusPill[s.status]">{{
            'sessions.status.' + s.status | transloco
          }}</span>
        }
      </div>
      <span class="pf-h2">{{ heading() }}</span>
      @if (s.progress.total) {
        <span class="pf-small pf-muted">{{ 'sessions.progress' | transloco: s.progress }}</span>
      }
    </a>
    @if (s.type === 'ONLINE_LIVE' && s.meetingUrl && s.status === 'SCHEDULED') {
      <a class="pf-btn pf-btn--accent join" [href]="s.meetingUrl" target="_blank" rel="noopener noreferrer">
        <pf-icon name="video" [size]="18" /> {{ 'sessions.join' | transloco }}
      </a>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .card {
      text-decoration: none;
      gap: 6px;
      &:not(.pf-card--hero) {
        color: inherit;
      }
    }
  `,
})
export class SessionCard {
  readonly session = input.required<SessionSummary>();
  readonly hero = input(false);
  private readonly t = inject(TranslocoService);
  private readonly auth = inject(AuthService);
  protected readonly typeIcon = TYPE_ICON;
  protected readonly statusPill = STATUS_PILL;

  protected readonly when = computed(() => {
    const s = this.session();
    const lang = this.t.getActiveLang();
    if (!s.startAt) return this.t.translate('sessions.allDay');
    return s.endAt ? `${fmtTime(s.startAt, lang)}–${fmtTime(s.endAt, lang)}` : fmtTime(s.startAt, lang);
  });
  protected readonly heading = computed(() => {
    const s = this.session();
    const title = sessionTitle(s) ?? this.t.translate(`sessions.type.${s.type}`);
    return this.auth.isCoach() ? `${s.client.name} · ${title}` : title;
  });
}
