import { z } from 'zod';

export const Locale = z.enum(['en', 'sr']);
export type Locale = z.infer<typeof Locale>;

export const Role = z.enum(['COACH', 'CLIENT']);
export type Role = z.infer<typeof Role>;

export const Theme = z.enum(['SYSTEM', 'LIGHT', 'DARK']);
export type Theme = z.infer<typeof Theme>;

export const Plan = z.enum(['FREE']);
export type Plan = z.infer<typeof Plan>;

export const Id = z.uuid();
export const IdParams = z.object({ id: Id });

/** IANA vremenska zona, npr. "Europe/Belgrade". */
export const TimeZone = z.string().refine(
  (tz) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  },
  { message: 'Invalid time zone' },
);

/** Kalendarski datum bez vremena, "YYYY-MM-DD". */
export const DateOnly = z.iso.date();

export const ErrorCode = z.enum([
  'BAD_REQUEST',
  'VALIDATION',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'INTERNAL',
  // domenski
  'EMAIL_TAKEN',
  'INVALID_CREDENTIALS',
  'TOKEN_INVALID',
  'COACH_NOT_APPROVED',
  'INVITE_INVALID',
  'INVITE_EXPIRED',
  'ALREADY_HAS_COACH',
  'NOT_A_CLIENT',
  'EXERCISE_NOT_AVAILABLE',
  'SESSION_ACTION_NOT_ALLOWED',
  'INVALID_TIME',
  'FOOD_NOT_AVAILABLE',
  'CHECKIN_CLOSED',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ApiError = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

export const Ok = z.object({ ok: z.literal(true) });
