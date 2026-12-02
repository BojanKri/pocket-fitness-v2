import { Component, inject, resource } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';

/** Trenerovi šabloni check-in upitnika (segment u Biblioteci). */
@Component({
  selector: 'pf-checkin-template-list',
  imports: [RouterLink, EmptyState, Icon, TranslocoPipe],
  template: `
    @if (list.isLoading() && !valueOf(list)) {
      <div class="pf-skeleton" style="height: 120px"></div>
    } @else if (!valueOf(list)?.items?.length) {
      <pf-empty-state
        icon="checkin"
        [title]="'checkins.templates.emptyTitle' | transloco"
        [text]="'checkins.templates.emptyText' | transloco"
      >
        <a class="pf-btn" routerLink="/checkin-templates/new">{{ 'checkins.templates.new' | transloco }}</a>
      </pf-empty-state>
    } @else {
      <ul class="pf-list">
        @for (t of valueOf(list)!.items; track t.id) {
          <li>
            <a class="pf-row" [routerLink]="['/checkin-templates', t.id]">
              <span class="pf-row__body">
                <span class="pf-row__title">{{ t.name }}</span>
                <span class="pf-row__sub"
                  >{{ 'checkins.templates.count' | transloco: { n: t.questions.length } }}
                  @if (t.description) {
                    · {{ t.description }}
                  }
                </span>
              </span>
              <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
            </a>
          </li>
        }
      </ul>
    }
  `,
  host: { class: 'pf-stack' },
})
export class CheckinTemplateList {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  protected readonly list = resource({ loader: () => this.api.checkins.templates() });
  reload() {
    this.list.reload();
  }
}
