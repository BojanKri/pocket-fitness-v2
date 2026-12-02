import type { FastifyInstance } from 'fastify';
import type { WebHandler } from './web.js';
import { hasZodFastifySchemaValidationErrors, isResponseSerializationError } from 'fastify-type-provider-zod';
import type { ApiError } from '@pf/contracts';
import { Prisma } from '../db.js';
import { AppError } from '../lib/errors.js';

/** Jedinstven format grešaka: { error: { code, message, details? } }. */
/** `web`: hosting – ne-API GET zahtevi idu na web aplikaciju (vidi plugins/web.ts). */
export function registerErrorHandling(app: FastifyInstance, web?: WebHandler | null) {
  app.setErrorHandler((err, req, reply) => {
    const send = (status: number, body: ApiError) => reply.status(status).send(body);

    if (err instanceof AppError) {
      return send(err.statusCode, { error: { code: err.code, message: err.message, details: err.details } });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      return send(400, {
        error: {
          code: 'VALIDATION',
          message: 'Invalid request',
          details: err.validation.map((v) => ({
            path: `${err.validationContext ?? ''}${v.instancePath}`,
            message: v.message,
          })),
        },
      });
    }
    if (isResponseSerializationError(err)) {
      req.log.error({ err, issues: err.cause.issues }, 'response does not match schema');
      return send(500, { error: { code: 'INTERNAL', message: 'Internal error' } });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return send(409, { error: { code: 'CONFLICT', message: 'Already exists' } });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status === 429) {
      return send(429, { error: { code: 'RATE_LIMITED', message: 'Too many requests, try again later' } });
    }
    if (status < 500) {
      return send(status, {
        error: {
          code: status === 401 ? 'UNAUTHORIZED' : status === 404 ? 'NOT_FOUND' : 'BAD_REQUEST',
          message: err instanceof Error ? err.message : 'Bad request',
        },
      });
    }
    req.log.error({ err }, 'unhandled error');
    return send(500, { error: { code: 'INTERNAL', message: 'Internal error' } });
  });

  app.setNotFoundHandler(
    (req, reply) =>
      web?.(req, reply) ??
      reply
        .status(404)
        .send({ error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.url} not found` } }),
  );
}
