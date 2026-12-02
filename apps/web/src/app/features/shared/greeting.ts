import { Component, computed, inject, input } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

/** Datum i pozdrav na vrhu ekrana "Danas". */
@Component({
  selector: 'pf-greeting',
  imports: [TranslocoPipe],
  template: `
    <div class="pf-stack pf-stack--sm">
      <p class="pf-eyebrow">{{ date() }}</p>
      <h1 class="pf-h1">{{ 'today.hello' | transloco: { name: firstName() } }}</h1>
    </div>
  `,
})
export class Greeting {
  readonly name = input.required<string>();
  private readonly transloco = inject(TranslocoService);
  protected readonly firstName = computed(() => this.name().split(/\s+/)[0] ?? '');
  protected readonly date = computed(() => {
    const locale = this.transloco.getActiveLang() === 'sr' ? 'sr-Latn-RS' : 'en-GB';
    return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(
      new Date(),
    );
  });
}
