import { Component, computed, input, output, signal, type OnInit } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { RescheduleRequestBody } from '@pf/contracts';
import { ChipSelect } from '../../ui/chip-select';
import { combine, fmtTime, todayStr } from './dates';

const DURATIONS = ['30', '45', '60', '75', '90'];

/** Novi termin: datum + (vreme + trajanje) ili ceo dan. Za zahtev klijenta i poruka. */
@Component({
  selector: 'pf-when-form',
  imports: [ChipSelect, TranslocoPipe],
  template: `
    <div class="pf-form">
      <h2 class="pf-h2">
        {{
          (mode() === 'request' ? 'sessions.when.requestTitle' : 'sessions.when.rescheduleTitle') | transloco
        }}
      </h2>
      <div class="pf-field">
        <label for="wdate">{{ 'sessions.when.date' | transloco }}</label>
        <input
          id="wdate"
          class="pf-input"
          type="date"
          [min]="minDate()"
          [value]="date()"
          (input)="date.set($any($event.target).value)"
        />
      </div>
      <label class="pf-between" style="justify-content: flex-start; gap: 10px">
        <input
          type="checkbox"
          style="width: 22px; height: 22px; accent-color: var(--pf-accent)"
          [checked]="allDay()"
          (change)="allDay.set($any($event.target).checked)"
        />
        <span class="pf-text">{{ 'sessions.when.allDay' | transloco }}</span>
      </label>
      @if (!allDay()) {
        <div class="pf-field">
          <label for="wtime">{{ 'sessions.when.time' | transloco }}</label>
          <input
            id="wtime"
            class="pf-input"
            type="time"
            step="900"
            [value]="time()"
            (input)="time.set($any($event.target).value)"
          />
        </div>
        <div class="pf-field">
          <span class="pf-field__label">{{ 'sessions.when.duration' | transloco }}</span>
          <pf-chip-select
            [options]="durations"
            [multiple]="false"
            [value]="[duration()]"
            (valueChange)="duration.set($event[0] ?? '60')"
          />
        </div>
      }
      @if (mode() === 'request') {
        <div class="pf-field">
          <label for="wmsg">{{ 'sessions.when.message' | transloco }}</label>
          <textarea
            id="wmsg"
            class="pf-input"
            rows="2"
            maxlength="500"
            [value]="message()"
            (input)="message.set($any($event.target).value)"
          ></textarea>
        </div>
      }
      @if (invalid()) {
        <p class="pf-field__error" role="alert">{{ 'errors.INVALID_TIME' | transloco }}</p>
      }
      <button type="button" class="pf-btn" [disabled]="busy() || !valid()" (click)="submit()">
        {{ (mode() === 'request' ? 'sessions.when.submitRequest' : 'sessions.when.submit') | transloco }}
      </button>
    </div>
  `,
})
export class WhenForm implements OnInit {
  readonly mode = input<'reschedule' | 'request'>('reschedule');
  /** Propuštena sesija se pomera najranije za sutra. */
  readonly fromTomorrow = input(false);
  readonly initial = input<{ date: string; startAt: string | null; endAt: string | null }>();
  readonly busy = input(false);
  readonly submitted = output<RescheduleRequestBody>();

  protected readonly durations = DURATIONS.map((d) => ({ value: d, label: `${d} min` }));
  protected readonly date = signal(todayStr());
  protected readonly allDay = signal(false);
  protected readonly time = signal('18:00');
  protected readonly duration = signal('60');
  protected readonly message = signal('');
  protected readonly invalid = signal(false);

  protected readonly minDate = computed(() => {
    const t = todayStr();
    if (!this.fromTomorrow()) return t;
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  protected readonly valid = computed(() => !!this.date() && (this.allDay() || !!this.time()));

  ngOnInit() {
    const i = this.initial();
    if (!i) return;
    this.date.set(i.date < this.minDate() ? this.minDate() : i.date);
    this.allDay.set(!i.startAt);
    if (i.startAt) this.time.set(fmtTime(i.startAt, 'sr'));
    if (i.startAt && i.endAt) {
      const min = Math.round((Date.parse(i.endAt) - Date.parse(i.startAt)) / 60_000);
      this.duration.set(DURATIONS.includes(String(min)) ? String(min) : '60');
    }
  }

  protected submit() {
    const startAt = this.allDay() ? undefined : combine(this.date(), this.time());
    const tooEarly =
      this.date() < this.minDate() || (startAt !== undefined && Date.parse(startAt) <= Date.now());
    this.invalid.set(tooEarly);
    if (tooEarly) return;
    this.submitted.emit({
      date: this.date(),
      ...(startAt ? { startAt, durationMin: Number(this.duration()) } : {}),
      ...(this.mode() === 'request' && this.message().trim() ? { message: this.message().trim() } : {}),
    });
  }
}
