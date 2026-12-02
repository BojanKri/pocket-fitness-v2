import { Component, effect, inject, input, resource, signal, untracked } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { IonSpinner, NavController } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import type { UpdateSessionBody } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { Toasts } from '../../core/ui/toast.service';
import { PAGE } from '../../ui/ionic';

/** Trener menja naslov, napomenu, link i trening zakazane sesije (termin se menja kroz "Pomeri"). */
@Component({
  imports: [...PAGE, IonSpinner, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button [defaultHref]="'/sessions/' + id()" text=""
        /></ion-buttons>
        <ion-title>{{ 'sessions.editTitle' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (session.isLoading() && !valueOf(session)) {
          <div class="pf-skeleton" style="height: 240px"></div>
        } @else if (valueOf(session); as s) {
          <div class="pf-field">
            <label for="etitle">{{ 'sessions.titleLabel' | transloco }}</label>
            <input
              id="etitle"
              class="pf-input"
              maxlength="80"
              [value]="title()"
              (input)="title.set($any($event.target).value)"
              [placeholder]="s.workoutName ?? ''"
            />
          </div>
          <div class="pf-field">
            <label for="enotes">{{ 'newSession.notes' | transloco }}</label>
            <textarea
              id="enotes"
              class="pf-input"
              rows="3"
              maxlength="2000"
              [value]="notes()"
              (input)="notes.set($any($event.target).value)"
            ></textarea>
          </div>
          @if (s.type === 'ONLINE_LIVE') {
            <div class="pf-field">
              <label for="emeet">{{ 'sessions.meetingUrl' | transloco }}</label>
              <input
                id="emeet"
                class="pf-input"
                type="url"
                [value]="meetingUrl()"
                (input)="meetingUrl.set($any($event.target).value)"
              />
            </div>
          }
          <section class="pf-field">
            <span class="pf-field__label">{{ 'sessions.changeWorkout' | transloco }}</span>
            <div class="pf-choices">
              <label class="pf-choice">
                <input
                  type="radio"
                  name="w"
                  [checked]="workout() === 'keep'"
                  (change)="workout.set('keep')"
                />
                <span class="pf-choice__body">
                  <span class="pf-choice__title">{{ 'sessions.keepWorkout' | transloco }}</span>
                  @if (s.workoutName) {
                    <span class="pf-choice__sub">{{ s.workoutName }}</span>
                  }
                </span>
                <span class="pf-choice__dot"></span>
              </label>
              @for (w of valueOf(templates)?.items; track w.id) {
                <label class="pf-choice">
                  <input type="radio" name="w" [checked]="workout() === w.id" (change)="workout.set(w.id)" />
                  <span class="pf-choice__body"
                    ><span class="pf-choice__title">{{ w.name }}</span></span
                  >
                  <span class="pf-choice__dot"></span>
                </label>
              }
              <label class="pf-choice">
                <input
                  type="radio"
                  name="w"
                  [checked]="workout() === 'none'"
                  (change)="workout.set('none')"
                />
                <span class="pf-choice__body"
                  ><span class="pf-choice__title">{{ 'sessions.noWorkoutOption' | transloco }}</span></span
                >
                <span class="pf-choice__dot"></span>
              </label>
            </div>
          </section>
          <button type="button" class="pf-btn" (click)="save()" [disabled]="busy()">
            @if (busy()) {
              <ion-spinner name="crescent" />
            } @else {
              {{ 'common.save' | transloco }}
            }
          </button>
        }
      </div>
    </ion-content>
  `,
})
export default class SessionEditPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly nav = inject(NavController);
  private readonly toasts = inject(Toasts);

  readonly id = input.required<string>();
  protected readonly session = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.sessions.get(params),
  });
  protected readonly templates = resource({ loader: () => this.api.workouts.list() });
  protected readonly title = signal('');
  protected readonly notes = signal('');
  protected readonly meetingUrl = signal('');
  protected readonly workout = signal<string>('keep');
  protected readonly busy = signal(false);

  constructor() {
    effect(() => {
      const s = valueOf(this.session);
      if (!s) return;
      untracked(() => {
        this.title.set(s.title ?? '');
        this.notes.set(s.notes ?? '');
        this.meetingUrl.set(s.meetingUrl ?? '');
      });
    });
  }

  async save() {
    const w = this.workout();
    const body: UpdateSessionBody = {
      title: this.title().trim() || null,
      notes: this.notes().trim() || null,
      ...(valueOf(this.session)?.type === 'ONLINE_LIVE'
        ? { meetingUrl: this.meetingUrl().trim() || null }
        : {}),
      ...(w === 'keep' ? {} : { workoutTemplateId: w === 'none' ? null : w }),
    };
    this.busy.set(true);
    try {
      await this.api.sessions.update(this.id(), body);
      await this.toasts.show('sessions.done.saved');
      this.nav.back();
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
