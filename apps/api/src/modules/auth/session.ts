import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthResponse } from '@pf/contracts';
import type { App } from '../../types.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { addDays } from '../../lib/time.js';
import { unauthorized } from '../../lib/errors.js';
import { loadMe } from '../users/me.js';

export const REFRESH_COOKIE = 'pf_refresh';
const COOKIE_PATH = '/api/auth';
/** Dva taba mogu istovremeno da osvežavaju; drugi dobija 401 bez gašenja sesije. */
const REUSE_GRACE_MS = 30_000;

function setRefreshCookie(app: App, reply: FastifyReply, token: string) {
  reply.setCookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: app.env.COOKIE_SECURE,
    sameSite: 'strict',
    path: COOKIE_PATH,
    maxAge: app.env.REFRESH_TOKEN_TTL_DAYS * 86_400,
  });
}

export function clearRefreshCookie(reply: FastifyReply) {
  reply.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
}

/** Novi par tokena: access u telu odgovora, refresh u httpOnly kolačiću. */
export async function issueSession(
  app: App,
  req: FastifyRequest,
  reply: FastifyReply,
  userId: string,
  familyId: string = crypto.randomUUID(),
): Promise<AuthResponse> {
  const refresh = randomToken();
  await app.db.refreshToken.create({
    data: {
      userId,
      familyId,
      tokenHash: sha256(refresh),
      expiresAt: addDays(new Date(), app.env.REFRESH_TOKEN_TTL_DAYS),
      userAgent: req.headers['user-agent']?.slice(0, 300) ?? null,
    },
  });
  setRefreshCookie(app, reply, refresh);
  const accessToken = await reply.jwtSign({ sub: userId }, { expiresIn: app.env.ACCESS_TOKEN_TTL_SECONDS });
  return { accessToken, expiresIn: app.env.ACCESS_TOKEN_TTL_SECONDS, user: await loadMe(app.db, userId) };
}

/** Rotacija: stari refresh token se troši; ponovna upotreba potrošenog gasi celu porodicu (krađa tokena). */
export async function rotateSession(
  app: App,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<AuthResponse> {
  const raw = req.cookies[REFRESH_COOKIE];
  if (!raw) throw unauthorized('No session', 'TOKEN_INVALID');
  const record = await app.db.refreshToken.findUnique({ where: { tokenHash: sha256(raw) } });
  if (!record || record.revokedAt || record.expiresAt < new Date()) {
    clearRefreshCookie(reply);
    throw unauthorized('Session expired', 'TOKEN_INVALID');
  }
  const claimed = await app.db.refreshToken.updateMany({
    where: { id: record.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (claimed.count === 0) {
    const usedAt = (await app.db.refreshToken.findUnique({ where: { id: record.id } }))?.usedAt;
    if (!usedAt || Date.now() - usedAt.getTime() > REUSE_GRACE_MS) {
      await revokeFamily(app, record.familyId);
      req.log.warn({ userId: record.userId }, 'refresh token reuse – family revoked');
      clearRefreshCookie(reply);
    }
    throw unauthorized('Session expired', 'TOKEN_INVALID');
  }
  return issueSession(app, req, reply, record.userId, record.familyId);
}

export async function revokeFamily(app: App, familyId: string) {
  await app.db.refreshToken.updateMany({
    where: { familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllForUser(app: App, userId: string) {
  await app.db.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function endSession(app: App, req: FastifyRequest, reply: FastifyReply) {
  const raw = req.cookies[REFRESH_COOKIE];
  if (raw) {
    const record = await app.db.refreshToken.findUnique({ where: { tokenHash: sha256(raw) } });
    if (record) await revokeFamily(app, record.familyId);
  }
  clearRefreshCookie(reply);
}
