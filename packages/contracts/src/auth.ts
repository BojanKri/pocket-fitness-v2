import { z } from 'zod';
import { Locale, Plan, Role, Theme, TimeZone } from './common.js';

export const Email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const Password = z.string().min(8).max(128);
export const PersonName = z.string().trim().min(1).max(80);

export const CoachStatus = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export type CoachStatus = z.infer<typeof CoachStatus>;

export const RegisterBody = z.object({
  email: Email,
  password: Password,
  name: PersonName,
  role: Role,
  locale: Locale.default('en'),
  timezone: TimeZone.default('Europe/Belgrade'),
  /** Samo za trenera: kratak opis, npr. "Personalni trener · Beograd". */
  headline: z.string().trim().max(80).optional(),
  /** Samo za klijenta: kod pozivnice; posle registracije klijent je povezan sa trenerom. */
  inviteCode: z.string().trim().max(32).optional(),
});
export type RegisterBody = z.input<typeof RegisterBody>;

export const LoginBody = z.object({
  email: Email,
  password: z.string().min(1).max(128),
});
export type LoginBody = z.input<typeof LoginBody>;

export const Me = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  role: Role,
  isAdmin: z.boolean(),
  locale: Locale,
  timezone: z.string(),
  theme: Theme,
  plan: Plan,
  /** Samo za trenera. */
  coachStatus: CoachStatus.nullable(),
  /** Samo za klijenta: aktivni trener. */
  coach: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  /** Samo za klijenta: onboarding završen ili preskočen. */
  onboardingDone: z.boolean(),
});
export type Me = z.infer<typeof Me>;

export const AuthResponse = z.object({
  accessToken: z.string(),
  /** Trajanje access tokena u sekundama. */
  expiresIn: z.number().int(),
  user: Me,
});
export type AuthResponse = z.infer<typeof AuthResponse>;

export const UpdateMeBody = z
  .object({
    name: PersonName,
    locale: Locale,
    timezone: TimeZone,
    theme: Theme,
  })
  .partial();
export type UpdateMeBody = z.input<typeof UpdateMeBody>;

export const ForgotPasswordBody = z.object({ email: Email });
export const ResetPasswordBody = z.object({ token: z.string().min(16).max(200), password: Password });
export const ChangePasswordBody = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: Password,
});
export type ForgotPasswordBody = z.input<typeof ForgotPasswordBody>;
export type ResetPasswordBody = z.input<typeof ResetPasswordBody>;
export type ChangePasswordBody = z.input<typeof ChangePasswordBody>;
