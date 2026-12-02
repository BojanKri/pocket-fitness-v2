import Fastify, { type FastifyServerOptions } from 'fastify';
import { createWebHandler } from './plugins/web.js';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Db } from './db.js';
import type { Env } from './env.js';
import type { Mailer } from './lib/mailer.js';
import type { App } from './types.js';
import { registerErrorHandling } from './plugins/errors.js';
import { createAuthenticate } from './plugins/auth.js';
import { authRoutes } from './modules/auth/routes.js';
import { meRoutes } from './modules/users/routes.js';
import { coachRoutes, inviteRoutes } from './modules/coaching/routes.js';
import { adminRoutes } from './modules/admin/routes.js';
import { notificationRoutes } from './modules/notifications/routes.js';
import { devRoutes, healthRoutes } from './modules/system/routes.js';
import { eventRoutes, pushRoutes } from './modules/notifications/push-routes.js';
import { RealtimeHub } from './modules/notifications/realtime.js';
import { exerciseRoutes } from './modules/library/exercises.routes.js';
import { workoutRoutes } from './modules/library/workouts.routes.js';
import { sessionRoutes } from './modules/sessions/routes.js';
import { startSessionJobs } from './modules/sessions/jobs.js';
import { foodRoutes } from './modules/nutrition/foods.js';
import { mealPlanRoutes, mealTemplateRoutes } from './modules/nutrition/plans.js';
import { nutritionRoutes } from './modules/nutrition/day.js';
import { checkinRoutes, checkinTemplateRoutes } from './modules/checkins/routes.js';
import { startNotificationListener } from './modules/notifications/dispatcher.js';
import { createWebPushSender, type PushSender } from './lib/push.js';

export interface AppDeps {
  env: Env;
  db: Db;
  mailer: Mailer;
  /** Podrazumevano pravi Web Push iz VAPID ključeva; testovi daju lažni. */
  push?: PushSender | null;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp({ env, db, mailer, push, logger }: AppDeps): Promise<App> {
  const app = Fastify({
    logger: logger ?? {
      level: env.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      ...(env.NODE_ENV === 'development'
        ? { transport: { target: 'pino-pretty', options: { ignore: 'pid,hostname' } } }
        : {}),
    },
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('env', env);
  app.decorate('db', db);
  app.decorate('mailer', mailer);
  app.decorate('push', push === undefined ? createWebPushSender(env) : push);
  app.decorate('realtime', new RealtimeHub());
  app.decorateRequest('auth', null);
  app.decorate('authenticate', createAuthenticate(app));

  registerErrorHandling(app, env.WEB_DIR ? createWebHandler(env.WEB_DIR, app.log) : null);

  // API vraća samo JSON; CSP je za HTML i ovde bi samo smetao Swagger UI-ju.
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cookie);
  await app.register(jwt, { secret: env.JWT_SECRET });
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
    enableDraftSpec: true,
    ...(env.RATE_LIMIT ? {} : { allowList: () => true }),
  });

  await app.register(swagger, {
    openapi: {
      info: { title: 'Pocket Fitness API', version: '2.0.0' },
      components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
      security: [{ bearer: [] }],
    },
    transform: jsonSchemaTransform,
  });
  if (env.NODE_ENV !== 'production') {
    await app.register(swaggerUi, { routePrefix: '/api/docs' });
  }

  await app.register(
    async (api) => {
      await api.register(healthRoutes);
      await api.register(authRoutes, { prefix: '/auth' });
      await api.register(meRoutes, { prefix: '/me' });
      await api.register(coachRoutes, { prefix: '/coach' });
      await api.register(inviteRoutes, { prefix: '/invites' });
      await api.register(adminRoutes, { prefix: '/admin' });
      await api.register(notificationRoutes, { prefix: '/notifications' });
      await api.register(pushRoutes, { prefix: '/push' });
      await api.register(eventRoutes, { prefix: '/events' });
      await api.register(exerciseRoutes, { prefix: '/exercises' });
      await api.register(workoutRoutes, { prefix: '/workouts' });
      await api.register(sessionRoutes, { prefix: '/sessions' });
      await api.register(foodRoutes, { prefix: '/foods' });
      await api.register(mealPlanRoutes, { prefix: '/meal-plans' });
      await api.register(mealTemplateRoutes, { prefix: '/meal-templates' });
      await api.register(nutritionRoutes, { prefix: '/nutrition' });
      await api.register(checkinTemplateRoutes, { prefix: '/checkin-templates' });
      await api.register(checkinRoutes, { prefix: '/checkins' });
      if (env.NODE_ENV !== 'production') await api.register(devRoutes, { prefix: '/dev' });
    },
    { prefix: '/api' },
  );

  // Nove notifikacije (pg NOTIFY posle commit-a) → SSE + Web Push.
  if (env.REALTIME) {
    const listener = startNotificationListener(env.DATABASE_URL, {
      db,
      hub: app.realtime,
      push: app.push,
      log: app.log,
    });
    await listener.ready;
    // SSE veze moraju da se zatvore pre gašenja servera, inače close() čeka na njih.
    app.addHook('preClose', async () => app.realtime.closeAll());
    app.addHook('onClose', async () => listener.stop());
  }
  if (env.JOBS) {
    const stopJobs = startSessionJobs(db, app.log);
    app.addHook('onClose', async () => stopJobs());
  }
  if (!app.push && env.NODE_ENV !== 'test')
    app.log.warn('VAPID ključevi nisu podešeni – Web Push je isključen');

  return app;
}
