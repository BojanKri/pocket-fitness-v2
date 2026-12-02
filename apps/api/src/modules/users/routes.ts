import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ClientProfile, Me, Ok, UpdateClientProfileBody, UpdateMeBody } from '@pf/contracts';
import { authOf, requireClient } from '../../plugins/auth.js';
import { dateOnly, isoOrNull, parseDateOnly } from '../../lib/time.js';
import { notFound } from '../../lib/errors.js';
import type { Db, Prisma } from '../../db.js';
import { endCoaching } from '../coaching/service.js';
import { loadMe } from './me.js';

async function loadClientProfile(db: Db, userId: string): Promise<ClientProfile> {
  return toClientProfile(
    await db.clientProfile.upsert({ where: { userId }, create: { userId }, update: {} }),
  );
}

export function toClientProfile(p: Prisma.ClientProfileGetPayload<object>): ClientProfile {
  return {
    birthDate: dateOnly(p.birthDate),
    sex: p.sex,
    heightCm: p.heightCm,
    startWeightKg: p.startWeightKg,
    goal: p.goal,
    goalText: p.goalText,
    experience: p.experience,
    healthNotes: p.healthNotes,
    allergies: p.allergies,
    onboardingCompletedAt: isoOrNull(p.onboardingCompletedAt),
    onboardingSkippedAt: isoOrNull(p.onboardingSkippedAt),
  };
}

/** /api/me – sopstveni nalog, profil klijenta i onboarding. */
export const meRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['me'];
  app.addHook('onRequest', app.authenticate);

  app.get('/', { schema: { tags, response: { 200: Me } } }, async (req) =>
    loadMe(app.db, authOf(req).userId),
  );

  app.patch('/', { schema: { tags, body: UpdateMeBody, response: { 200: Me } } }, async (req) => {
    const { userId } = authOf(req);
    await app.db.user.update({ where: { id: userId }, data: req.body });
    return loadMe(app.db, userId);
  });

  app.get(
    '/client-profile',
    { onRequest: [requireClient], schema: { tags, response: { 200: ClientProfile } } },
    async (req) => loadClientProfile(app.db, authOf(req).userId),
  );

  app.patch(
    '/client-profile',
    {
      onRequest: [requireClient],
      schema: {
        tags,
        summary: 'Čuvanje profila / koraka onboarding-a',
        body: UpdateClientProfileBody,
        response: { 200: ClientProfile },
      },
    },
    async (req) => {
      const { userId } = authOf(req);
      const { completeOnboarding, birthDate, ...rest } = req.body;
      const data = {
        ...rest,
        ...(birthDate !== undefined ? { birthDate: birthDate ? parseDateOnly(birthDate) : null } : {}),
        ...(completeOnboarding ? { onboardingCompletedAt: new Date() } : {}),
      };
      await app.db.clientProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      return loadClientProfile(app.db, userId);
    },
  );

  app.post(
    '/client-profile/skip-onboarding',
    { onRequest: [requireClient], schema: { tags, response: { 200: Me } } },
    async (req) => {
      const { userId } = authOf(req);
      await app.db.clientProfile.upsert({
        where: { userId },
        create: { userId, onboardingSkippedAt: new Date() },
        update: { onboardingSkippedAt: new Date() },
      });
      return loadMe(app.db, userId);
    },
  );

  app.post(
    '/coach/end',
    {
      onRequest: [requireClient],
      schema: { tags, summary: 'Klijent prekida saradnju sa trenerom (P13)', response: { 200: Ok } },
    },
    async (req) => {
      const { userId } = authOf(req);
      const link = await app.db.coachClient.findFirst({ where: { clientId: userId, status: 'ACTIVE' } });
      if (!link) throw notFound('You have no coach');
      await endCoaching(app.db, link.id, userId);
      return { ok: true as const };
    },
  );
};
