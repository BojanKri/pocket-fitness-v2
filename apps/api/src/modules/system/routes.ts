import { runCheckinJobs } from '../checkins/jobs.js';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/health',
    {
      config: { rateLimit: false },
      schema: {
        tags: ['system'],
        response: { 200: z.object({ status: z.literal('ok'), db: z.literal('ok') }) },
      },
    },
    async () => {
      await app.db.$queryRaw`SELECT 1`;
      return { status: 'ok' as const, db: 'ok' as const };
    },
  );
};

const escape = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
const linkify = (s: string) => s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');

/** Samo lokalno: pregled "poslatih" mejlova (reset lozinke i sl.). */
export const devRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/mailbox', { schema: { hide: true } }, async (_req, reply) => {
    const mails = app.mailer.recent();
    const items = mails
      .map(
        (m) => `<article><h2>${escape(m.subject)}</h2><p class="meta">${escape(m.to)} · ${m.sentAt}</p>
<pre>${linkify(escape(m.text))}</pre></article>`,
      )
      .join('');
    reply.type('text/html; charset=utf-8');
    return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dev mailbox</title><style>body{font:15px/1.5 system-ui;max-width:720px;margin:24px auto;padding:0 16px;color:#0b0b0c}
article{border:1px solid #e4e4e7;border-radius:16px;padding:16px;margin:12px 0}h2{margin:0;font-size:17px}.meta{color:#63636b;margin:4px 0 8px}
pre{white-space:pre-wrap;font:inherit;margin:0}a{color:#2f5bff}</style>
<h1>Dev mailbox</h1><p class="meta">Mejlovi se lokalno ne šalju. Prikazano poslednjih ${mails.length} (od starta API-ja).</p>${items || '<p>Prazno.</p>'}`;
  });

  app.get('/mailbox.json', { schema: { hide: true } }, async () => app.mailer.recent());

  /** e2e: "zaboravi" današnji check-in podsetnik za nalog i odmah pokreni posao (umesto čekanja na minut). */
  app.post(
    '/run-checkin-jobs',
    { schema: { hide: true, body: z.object({ email: z.string().email() }) } },
    async (req) => {
      await app.db.clientProfile.updateMany({
        where: { user: { email: req.body.email.toLowerCase() } },
        data: { checkinReminderSentOn: null },
      });
      return runCheckinJobs(app.db);
    },
  );
};
