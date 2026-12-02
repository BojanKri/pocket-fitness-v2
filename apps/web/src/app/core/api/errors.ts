import { HttpErrorResponse } from '@angular/common/http';
import type { ApiError, ErrorCode } from '@pf/contracts';

export type ClientErrorCode = ErrorCode | 'NETWORK';

/** Kod greške iz odgovora API-ja; 'NETWORK' kad server nije dostupan. */
export function errorCode(err: unknown): ClientErrorCode {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'NETWORK';
    const body = err.error as Partial<ApiError> | null;
    return body?.error?.code ?? 'INTERNAL';
  }
  return 'INTERNAL';
}

/** i18n ključ za poruku greške. */
export const errorKey = (err: unknown) => `errors.${errorCode(err)}`;
