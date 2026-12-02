import type { FastifyReply, FastifyRequest } from 'fastify';
import type { App, AuthContext } from '../types.js';
import { forbidden, unauthorized } from '../lib/errors.js';

/**
 * Proverava access token (Authorization: Bearer) i učitava aktuelno stanje korisnika iz baze,
 * tako da promena uloge/odobrenja i promena lozinke važe odmah.
 */
const ACTIVITY_THROTTLE_MS = 10 * 60_000;

export function createAuthenticate(app: App) {
  return async function authenticate(req: FastifyRequest) {
    let payload: { sub: string; iat: number };
    try {
      payload = await req.jwtVerify();
    } catch {
      throw unauthorized();
    }
    const user = await app.db.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        role: true,
        isAdmin: true,
        passwordChangedAt: true,
        lastActiveAt: true,
        coachProfile: { select: { status: true } },
      },
    });
    if (!user) throw unauthorized();
    if (payload.iat < Math.floor(user.passwordChangedAt.getTime() / 1000))
      throw unauthorized('Session expired');
    // Aktivnost (za "neaktivan 3+ dana"): upis najviše jednom u 10 min.
    const now = Date.now();
    if (!user.lastActiveAt || now - user.lastActiveAt.getTime() > ACTIVITY_THROTTLE_MS) {
      await app.db.user.update({ where: { id: user.id }, data: { lastActiveAt: new Date(now) } });
    }
    req.auth = {
      userId: user.id,
      role: user.role,
      isAdmin: user.isAdmin,
      coachStatus: user.coachProfile?.status ?? null,
    };
  };
}

/** Za handlere iza `authenticate`. */
export function authOf(req: FastifyRequest): AuthContext {
  if (!req.auth) throw unauthorized();
  return req.auth;
}

export async function requireClient(req: FastifyRequest, _reply: FastifyReply) {
  if (authOf(req).role !== 'CLIENT') throw forbidden('Clients only', 'NOT_A_CLIENT');
}

export async function requireCoach(req: FastifyRequest, _reply: FastifyReply) {
  if (authOf(req).role !== 'COACH') throw forbidden('Coaches only');
}

/** Trener koga je admin odobrio (P4). */
export async function requireApprovedCoach(req: FastifyRequest, _reply: FastifyReply) {
  const auth = authOf(req);
  if (auth.role !== 'COACH') throw forbidden('Coaches only');
  if (auth.coachStatus !== 'APPROVED')
    throw forbidden('Coach account is not approved yet', 'COACH_NOT_APPROVED');
}

export async function requireAdmin(req: FastifyRequest, _reply: FastifyReply) {
  if (!authOf(req).isAdmin) throw forbidden('Admins only');
}
