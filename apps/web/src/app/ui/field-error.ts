import { Component, computed, effect, input, signal } from '@angular/core';
import type { AbstractControl } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * Prva greška kontrole, prevedena. Prikazuje se tek kad je polje dodirnuto.
 * Greška sa servera: control.setErrors({ server: 'errors.EMAIL_TAKEN' }).
 */
@Component({
  selector: 'pf-field-error',
  imports: [TranslocoPipe],
  template: `
    @if (error(); as e) {
      <span class="pf-field__error" role="alert">{{ e.key | transloco: e.params }}</span>
    }
  `,
})
export class FieldError {
  readonly control = input.required<AbstractControl>();
  private readonly tick = signal(0);

  constructor() {
    effect((onCleanup) => {
      const sub = this.control().events.subscribe(() => this.tick.update((v) => v + 1));
      onCleanup(() => sub.unsubscribe());
    });
  }

  protected readonly error = computed(() => {
    this.tick();
    const c = this.control();
    if (!c.errors || !c.touched) return null;
    const [name, value] = Object.entries(c.errors)[0]!;
    if (name === 'server') return { key: String(value), params: {} };
    if (name === 'minlength' || name === 'maxlength') {
      return {
        key: `validation.${name}`,
        params: { n: (value as { requiredLength: number }).requiredLength },
      };
    }
    if (name === 'min' || name === 'max') {
      return { key: `validation.${name}`, params: { n: (value as Record<string, number>)[name] } };
    }
    return { key: `validation.${name}`, params: {} };
  });
}
