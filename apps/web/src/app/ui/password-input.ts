import { Component, input, signal } from '@angular/core';
import { ReactiveFormsModule, type FormControl } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Icon } from './icon';

@Component({
  selector: 'pf-password-input',
  imports: [ReactiveFormsModule, Icon, TranslocoPipe],
  template: `
    <div class="pf-input-wrap">
      <input
        class="pf-input"
        [id]="inputId()"
        [type]="visible() ? 'text' : 'password'"
        [formControl]="control()"
        [attr.autocomplete]="autocomplete()"
        autocapitalize="off"
        spellcheck="false"
      />
      <button
        type="button"
        class="pf-icon-btn pf-input-wrap__end"
        [attr.aria-label]="(visible() ? 'auth.hidePassword' : 'auth.showPassword') | transloco"
        [attr.aria-pressed]="visible()"
        (click)="visible.set(!visible())"
      >
        <pf-icon [name]="visible() ? 'eyeOff' : 'eye'" />
      </button>
    </div>
  `,
})
export class PasswordInput {
  readonly control = input.required<FormControl<string>>();
  readonly inputId = input.required<string>();
  readonly autocomplete = input<'current-password' | 'new-password'>('current-password');
  protected readonly visible = signal(false);
}
