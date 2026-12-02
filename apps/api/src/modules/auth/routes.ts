import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  AuthResponse,
  ChangePasswordBody,
  ForgotPasswordBody,
  InviteCode,
  LoginBody,
  Ok,
  RegisterBody,
  ResetPasswordBody,
} from '@pf/contracts';
import { Prisma } from '../../db.js';
import { badRequest, conflict, unauthorized } from '../../lib/errors.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../../lib/password.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { passwordResetMail } from '../../lib/mail-templates.js';
import { authOf } from '../../plugins/auth.js';
import { acceptInvite } from '../coaching/invites.service.js';
import { notifyAdmins } from '../notifications/service.js';
import { endSession, issueSession, revokeAllForUser, rotateSession } from './session.js';

const RESET_TTL_MS = 60 * 60 * 1000;
const strict = { rateLimit: { max: 10, timeWindow: '1 minute' } };

/**
 * Ograničenje po IP + email (posle parsiranja tela): pogađanje lozinke jednog naloga je ograničeno,
 * a više korisnika iza iste IP adrese (teretana, kancelarija, NAT) ne blokira jedni druge.
 */
const perAccount = (max: number | ((env: { AUTH_RATE_LIMIT: number }) => number), timeWindow: string) => ({
  rateLimit: {
    max: (req: FastifyRequest) => (typeof max === 'number' ? max : max(req.server.env)),
    timeWindow,
    hook: 'preHandler' as const,
    keyGenerator: (req: FastifyRequest) => {
      const email = (req.body as { email?: unknown } | undefined)?.email;
      return `${req.ip}|${typeof email === 'string' ? email.trim().toLowerCase() : ''}`;
    },
  },
});

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['auth'];

  app.post(
    '/register',
    {
      config: perAccount((env) => env.AUTH_RATE_LIMIT, '1 minute'),
      schema: {
        tags,
        summary: 'Registracija trenera (čeka odobrenje) ili klijenta (opciono sa kodom pozivnice)',
        body: RegisterBody,
        response: { 201: AuthResponse },
      },
    },
    async (req, reply) => {
      const body = req.body;
      if (body.role === 'COACH' && body.inviteCode) throw badRequest('Coaches cannot use an invite code');
      const code = body.inviteCode ? InviteCode.safeParse(body.inviteCode) : undefined;
      if (code && !code.success) throw badRequest('Invite is not valid', 'INVITE_INVALID');

      const exists = await app.db.user.findUnique({ where: { email: body.email }, select: { id: true } });
      if (exists) throw conflict('Email is already registered', 'EMAIL_TAKEN');

      const passwordHash = await hashPassword(body.password);
      let userId: string;
      try {
        userId = await app.db.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              email: body.email,
              passwordHash,
              name: body.name,
              role: body.role,
              locale: body.locale,
              timezone: body.timezone,
              ...(body.role === 'COACH'
                ? { coachProfile: { create: { headline: body.headline || null } } }
                : { clientProfile: { create: {} } }),
            },
          });
          if (body.role === 'COACH') {
            await notifyAdmins(tx, 'COACH_REQUEST', { coachId: user.id, coachName: user.name });
          } else if (code?.success) {
            await acceptInvite(tx, code.data, user.id, user.name);
          }
          return user.id;
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw conflict('Email is already registered', 'EMAIL_TAKEN');
        }
        throw err;
      }
      reply.status(201);
      return issueSession(app, req, reply, userId);
    },
  );

  app.post(
    '/login',
    {
      config: perAccount((env) => env.AUTH_RATE_LIMIT, '1 minute'),
      schema: { tags, body: LoginBody, response: { 200: AuthResponse } },
    },
    async (req, reply) => {
      const user = await app.db.user.findUnique({
        where: { email: req.body.email },
        select: { id: true, passwordHash: true },
      });
      if (!user) {
        await burnPasswordCheck(req.body.password);
        throw unauthorized('Wrong email or password', 'INVALID_CREDENTIALS');
      }
      if (!(await verifyPassword(user.passwordHash, req.body.password))) {
        throw unauthorized('Wrong email or password', 'INVALID_CREDENTIALS');
      }
      return issueSession(app, req, reply, user.id);
    },
  );

  app.post(
    '/refresh',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Novi access token iz refresh kolačića (rotacija)',
        response: { 200: AuthResponse },
      },
    },
    async (req, reply) => rotateSession(app, req, reply),
  );

  app.post('/logout', { schema: { tags, response: { 200: Ok } } }, async (req, reply) => {
    await endSession(app, req, reply);
    return { ok: true as const };
  });

  app.post(
    '/forgot-password',
    {
      config: perAccount(5, '15 minutes'),
      schema: {
        tags,
        summary: 'Uvek 200 – ne otkriva da li nalog postoji',
        body: ForgotPasswordBody,
        response: { 200: Ok },
      },
    },
    async (req) => {
      const user = await app.db.user.findUnique({ where: { email: req.body.email } });
      if (user) {
        const token = randomToken();
        await app.db.passwordResetToken.create({
          data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
        });
        const link = `${app.env.APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
        await app.mailer.send(passwordResetMail(user.email, user.locale, user.name, link));
      }
      return { ok: true as const };
    },
  );

  app.post(
    '/reset-password',
    { config: strict, schema: { tags, body: ResetPasswordBody, response: { 200: Ok } } },
    async (req) => {
      const record = await app.db.passwordResetToken.findUnique({
        where: { tokenHash: sha256(req.body.token) },
      });
      if (!record || record.usedAt || record.expiresAt < new Date()) {
        throw badRequest('Reset link is invalid or expired', 'TOKEN_INVALID');
      }
      const passwordHash = await hashPassword(req.body.password);
      await app.db.$transaction([
        app.db.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
        app.db.user.update({
          where: { id: record.userId },
          data: { passwordHash, passwordChangedAt: new Date() },
        }),
        app.db.refreshToken.updateMany({
          where: { userId: record.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
      return { ok: true as const };
    },
  );

  app.post(
    '/change-password',
    {
      config: strict,
      onRequest: [app.authenticate],
      schema: {
        tags,
        summary: 'Gasi sve ostale sesije i vraća novu',
        security: [{ bearer: [] }],
        body: ChangePasswordBody,
        response: { 200: AuthResponse },
      },
    },
    async (req, reply) => {
      const { userId } = authOf(req);
      const user = await app.db.user.findUniqueOrThrow({ where: { id: userId } });
      if (!(await verifyPassword(user.passwordHash, req.body.currentPassword))) {
        throw badRequest('Current password is wrong', 'INVALID_CREDENTIALS');
      }
      // Sekundna preciznost JWT `iat`: novi token mora biti izdat posle trenutka promene.
      const changedAt = new Date(Math.floor(Date.now() / 1000) * 1000);
      await app.db.user.update({
        where: { id: userId },
        data: { passwordHash: await hashPassword(req.body.newPassword), passwordChangedAt: changedAt },
      });
      await revokeAllForUser(app, userId);
      return issueSession(app, req, reply, userId);
    },
  );
};
