import type {
  FastifyBaseLogger,
  FastifyInstance,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerDefault,
} from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { CoachStatus, Role } from '@pf/contracts';
import type { Db } from './db.js';
import type { Env } from './env.js';
import type { Mailer } from './lib/mailer.js';
import type { PushSender } from './lib/push.js';
import type { RealtimeHub } from './modules/notifications/realtime.js';

export interface AuthContext {
  userId: string;
  role: Role;
  isAdmin: boolean;
  coachStatus: CoachStatus | null;
}

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    env: Env;
    mailer: Mailer;
    /** null kad VAPID ključevi nisu podešeni. */
    push: PushSender | null;
    realtime: RealtimeHub;
    /** onRequest hook: proverava access token i puni `request.auth`. */
    authenticate: (req: FastifyRequest) => Promise<void>;
  }
  interface FastifyRequest {
    /** Postavlja `authenticate`; na zaštićenim rutama nikad nije null. */
    auth: AuthContext | null;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string };
    user: { sub: string; iat: number; exp: number };
  }
}

export type App = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  FastifyBaseLogger,
  ZodTypeProvider
>;
