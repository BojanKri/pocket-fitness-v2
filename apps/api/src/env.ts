import { z } from 'zod';

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : undefined));

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().default('127.0.0.1'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    DATABASE_URL: z.string().startsWith('postgresql://'),
    JWT_SECRET: z.string().min(32),
    APP_URL: z.url(),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    COOKIE_SECURE: z.stringbool().default(false),
    MAIL_MODE: z.enum(['dev', 'memory']).default('dev'),
    MAIL_DIR: z.string().default('../../.data/mail'),
    RATE_LIMIT: z.stringbool().default(true),
    /** Pokušaja prijave/registracije u minuti po IP + email. Lokalno više (e2e se često prijavljuje). */
    AUTH_RATE_LIMIT: z.coerce.number().int().min(1).max(1000).default(10),
    // Web Push – prazno = isključeno.
    VAPID_PUBLIC_KEY: optionalString,
    VAPID_PRIVATE_KEY: optionalString,
    /** mailto: ili https: adresa za push servise. */
    VAPID_SUBJECT: z.string().default('mailto:admin@pocket.local'),
    /** Realtime (LISTEN/NOTIFY + SSE); u testovima se može isključiti. */
    REALTIME: z.stringbool().default(true),
    /** Periodični poslovi (podsetnici, auto-propušteno); u testovima isključeni – testovi ih pozivaju direktno. */
    JOBS: z.stringbool().default(true),
    /** Hosting: folder sa build-ovanom web aplikacijom koju API služi (prazno = ne služi). */
    WEB_DIR: optionalString,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.JWT_SECRET.startsWith('dev-only')) {
        ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Set a real secret in production' });
      }
      if (env.AUTH_RATE_LIMIT > 20) {
        ctx.addIssue({
          code: 'custom',
          path: ['AUTH_RATE_LIMIT'],
          message: 'Keep it at most 20 in production',
        });
      }
      if (!env.COOKIE_SECURE) {
        ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'Must be true in production' });
      }
    }
  });

export type Env = z.infer<typeof EnvSchema>;

/** Validira okruženje; pri grešci ispisuje sve probleme odjednom i prekida start. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Render daje javni URL servisa; koristi se kad APP_URL nije zadat.
  // Render daje javni URL servisa: koristi se za APP_URL i kao VAPID kontakt (Apple odbija lažne adrese).
  const parsed = EnvSchema.safeParse({
    ...source,
    APP_URL: source.APP_URL || source.RENDER_EXTERNAL_URL,
    VAPID_SUBJECT: source.VAPID_SUBJECT || source.RENDER_EXTERNAL_URL || undefined,
  });
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Neispravan .env:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
