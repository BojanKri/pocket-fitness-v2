import type { Resource } from '@angular/core';

/** Vrednost resursa ili undefined (resource.value() baca grešku kad je resurs u stanju greške). */
export const valueOf = <T>(r: Resource<T>): T | undefined => (r.hasValue() ? r.value() : undefined);
