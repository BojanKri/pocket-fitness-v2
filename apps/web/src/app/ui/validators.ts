import type { AbstractControl, ValidationErrors } from '@angular/forms';

/** Potvrda mora biti ista kao drugo polje iste grupe (npr. nova lozinka). */
export function sameAs(otherName: string) {
  return (c: AbstractControl): ValidationErrors | null =>
    c.parent && c.value !== c.parent.get(otherName)?.value ? { mismatch: true } : null;
}
