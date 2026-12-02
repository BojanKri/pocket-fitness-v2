import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SessionDetail, SessionSummary } from '@pf/contracts';
import { addDaysToDate, localDate } from '../src/lib/tz.js';
import { runSessionJobs } from '../src/modules/sessions/jobs.js';
import {
  closeTestApp,
  createTestApp,
  makeAdmin,
  makeApprovedCoach,
  makeLinkedClient,
  resetDb,
  type Session,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => closeTestApp(ctx));
beforeEach(() => resetDb(ctx.db));

const TZ = 'Europe/Belgrade';
const H = 3600_000;
const call = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  s: Session,
  payload?: object,
) => ctx.app.inject({ method, url, headers: s.auth, ...(payload ? { payload } : {}) });
const today = () => localDate(new Date(), TZ);
const inHours = (h: number) => new Date(Date.now() + h * H).toISOString();
const notes = async (s: Session) =>
  (await call('GET', '/api/notifications', s)).json().items as {
    type: string;
    data: Record<string, unknown>;
  }[];

async function setup() {
  const admin = await makeAdmin(ctx);
  const coach = await makeApprovedCoach(ctx, 'Marko');
  const mina = await makeLinkedClient(ctx, coach, 'Mina');
  const luka = await makeLinkedClient(ctx, coach, 'Luka');
  const ex = async (name: string) =>
    (await call('POST', '/api/exercises', admin, { name, shared: true })).json().id as string;
  const bench = await ex('Bench Press');
  const dip = await ex('Dip');
  const template = (
    await call('POST', '/api/workouts', coach, {
      name: 'Push A',
      blocks: [
        {
          title: 'Glavni',
          items: [
            { exercises: [{ exerciseId: bench, prescription: '5 × 5' }] },
            { exercises: [{ exerciseId: dip, prescription: '3 × max' }] },
          ],
        },
      ],
    })
  ).json().id as string;
  return { admin, coach, mina, luka, template };
}

async function schedule(coach: Session, body: Record<string, unknown>): Promise<SessionSummary[]> {
  const r = await call('POST', '/api/sessions', coach, body);
  expect(r.statusCode, r.body).toBe(201);
  return r.json().items;
}

/** Pomera termin sesije u bazi (za pravila koja zavise od vremena). */
async function moveTo(id: string, startAt: Date | null, minutes = 60) {
  await ctx.db.trainingSession.update({
    where: { id },
    data: {
      startAt,
      endAt: startAt ? new Date(startAt.getTime() + minutes * 60_000) : null,
      date: new Date(`${startAt ? localDate(startAt, TZ) : today()}T00:00:00Z`),
    },
  });
}

describe('zakazivanje', () => {
  it('više klijenata odjednom → po jedna sesija, ista kopija treninga; klijenti obavešteni', async () => {
    const { coach, mina, luka, template } = await setup();
    const items = await schedule(coach, {
      clientIds: [mina.user.id, luka.user.id],
      type: 'IN_PERSON',
      date: today(),
      startAt: inHours(3),
      durationMin: 60,
      workoutTemplateId: template,
    });
    expect(items).toHaveLength(2);
    expect(items.map((s) => s.client.name).sort()).toEqual(['Luka', 'Mina']);
    expect(items[0]).toMatchObject({
      status: 'SCHEDULED',
      workoutName: 'Push A',
      progress: { done: 0, total: 2 },
    });
    expect((await notes(mina))[0]).toMatchObject({
      type: 'SESSION_SCHEDULED',
      data: { what: 'Push A', coachName: 'Marko' },
    });

    // Izmena šablona ne menja zakazanu sesiju (snapshot).
    await call('PUT', `/api/workouts/${template}`, coach, { name: 'Push A v2', blocks: [] });
    const d = (await call('GET', `/api/sessions/${items[0]!.id}`, coach)).json() as SessionDetail;
    expect(d.workout!.name).toBe('Push A');
    expect(d.workout!.blocks[0]!.items[0]!.exercises[0]!.key).toMatch(/^[\w-]{8}$/);
  });

  it('bez termina, online sa linkom; prošlo vreme i tuđ klijent nisu dozvoljeni', async () => {
    const { coach, mina } = await setup();
    const other = await makeApprovedCoach(ctx, 'Drugi');
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'ONLINE_LIVE',
      date: addDaysToDate(today(), 2),
      meetingUrl: 'https://meet.example/x',
    });
    expect(s).toMatchObject({
      startAt: null,
      date: addDaysToDate(today(), 2),
      meetingUrl: 'https://meet.example/x',
    });

    const past = await call('POST', '/api/sessions', coach, {
      clientIds: [mina.user.id],
      type: 'IN_PERSON',
      date: today(),
      startAt: inHours(-1),
      durationMin: 60,
    });
    expect(past.json().error.code).toBe('INVALID_TIME');
    const foreign = await call('POST', '/api/sessions', other, {
      clientIds: [mina.user.id],
      type: 'IN_PERSON',
      date: today(),
    });
    expect(foreign.statusCode).toBe(404);
  });

  it('lista: trener vidi svoje (i filtrira po klijentu), klijent samo svoje', async () => {
    const { coach, mina, luka } = await setup();
    await schedule(coach, { clientIds: [mina.user.id, luka.user.id], type: 'SELF_GUIDED', date: today() });
    const range = `from=${today()}&to=${addDaysToDate(today(), 7)}`;
    expect((await call('GET', `/api/sessions?${range}`, coach)).json().items).toHaveLength(2);
    expect(
      (await call('GET', `/api/sessions?${range}&clientId=${luka.user.id}`, coach)).json().items,
    ).toHaveLength(1);
    const own = (await call('GET', `/api/sessions?${range}`, mina)).json().items as SessionSummary[];
    expect(own.map((s) => s.client.name)).toEqual(['Mina']);
    const other = await call('GET', `/api/sessions/${own[0]!.id}`, luka);
    expect(other.statusCode).toBe(404);
  });
});

describe('statusi po pravilima (P10)', () => {
  it('uživo: trener završava tek posle pola termina; klijent nikad', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'IN_PERSON',
      date: today(),
      startAt: inHours(2),
      durationMin: 60,
    });
    expect((await call('POST', `/api/sessions/${s!.id}/complete`, coach)).json().error.code).toBe(
      'SESSION_ACTION_NOT_ALLOWED',
    );
    await moveTo(s!.id, new Date(Date.now() - 40 * 60_000));
    expect((await call('POST', `/api/sessions/${s!.id}/complete`, mina)).statusCode).toBe(403);
    const done = await call('POST', `/api/sessions/${s!.id}/complete`, coach);
    expect(done.json()).toMatchObject({ status: 'COMPLETED', can: { cancel: false, comment: true } });
  });

  it('samostalni: klijent završava od početka; trener dobija notifikaciju', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'SELF_GUIDED',
      date: today(),
      startAt: inHours(1),
      durationMin: 45,
    });
    expect((await call('POST', `/api/sessions/${s!.id}/complete`, mina)).statusCode).toBe(403);
    await moveTo(s!.id, new Date(Date.now() - 60_000), 45);
    expect((await call('POST', `/api/sessions/${s!.id}/complete`, mina)).json().status).toBe('COMPLETED');
    expect((await notes(coach))[0]).toMatchObject({
      type: 'SESSION_COMPLETED',
      data: { variant: 'byClient', clientName: 'Mina' },
    });
  });

  it('otkazivanje: oba; druga strana obaveštena; otkazana se više ne menja', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'IN_PERSON',
      date: today(),
      startAt: inHours(5),
      durationMin: 60,
    });
    const r = await call('POST', `/api/sessions/${s!.id}/cancel`, mina, { reason: 'Bolesna' });
    expect(r.json()).toMatchObject({ status: 'CANCELLED', cancelReason: 'Bolesna' });
    expect((await notes(coach))[0]).toMatchObject({
      type: 'SESSION_CANCELLED',
      data: { variant: 'byClient', reason: 'Bolesna' },
    });
    expect((await call('POST', `/api/sessions/${s!.id}/cancel`, coach, {})).statusCode).toBe(403);
  });

  it('uživo: klijent traži pomeranje → trener prihvata; drugi zahtev dok prvi čeka nije moguć', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'IN_PERSON',
      date: today(),
      startAt: inHours(3),
      durationMin: 60,
    });
    expect(
      (await call('POST', `/api/sessions/${s!.id}/reschedule`, mina, { date: today(), startAt: inHours(26) }))
        .statusCode,
    ).toBe(403);

    const newStart = inHours(26);
    const req = await call('POST', `/api/sessions/${s!.id}/reschedule-requests`, mina, {
      date: today(),
      startAt: newStart,
      message: 'Može sutra?',
    });
    expect(req.json()).toMatchObject({
      pendingReschedule: true,
      pendingRequest: { message: 'Može sutra?' },
      can: { requestReschedule: false },
    });
    expect(
      (
        await call('POST', `/api/sessions/${s!.id}/reschedule-requests`, mina, {
          date: today(),
          startAt: inHours(30),
        })
      ).statusCode,
    ).toBe(403);
    expect((await notes(coach))[0]).toMatchObject({
      type: 'RESCHEDULE_REQUESTED',
      data: { newStartAt: newStart },
    });

    const requestId = req.json().pendingRequest.id;
    const ok = await call('POST', `/api/sessions/${s!.id}/reschedule-requests/${requestId}/accept`, coach);
    expect(ok.json()).toMatchObject({ startAt: newStart, pendingReschedule: false, status: 'SCHEDULED' });
    expect(Date.parse(ok.json().endAt) - Date.parse(newStart)).toBe(H);
    expect((await notes(mina))[0]!.type).toBe('RESCHEDULE_ACCEPTED');
  });

  it('zahtev: trener odbija ili klijent povlači', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'ONLINE_LIVE',
      date: today(),
      startAt: inHours(3),
      durationMin: 60,
    });
    const r1 = (
      await call('POST', `/api/sessions/${s!.id}/reschedule-requests`, mina, {
        date: addDaysToDate(today(), 2),
      })
    ).json();
    expect(
      (await call('POST', `/api/sessions/${s!.id}/reschedule-requests/${r1.pendingRequest.id}/accept`, mina))
        .statusCode,
    ).toBe(403);
    await call('POST', `/api/sessions/${s!.id}/reschedule-requests/${r1.pendingRequest.id}/reject`, coach);
    expect((await notes(mina))[0]!.type).toBe('RESCHEDULE_REJECTED');
    const r2 = (
      await call('POST', `/api/sessions/${s!.id}/reschedule-requests`, mina, {
        date: addDaysToDate(today(), 3),
      })
    ).json();
    const w = await call(
      'POST',
      `/api/sessions/${s!.id}/reschedule-requests/${r2.pendingRequest.id}/withdraw`,
      mina,
    );
    expect(w.json()).toMatchObject({ pendingReschedule: false, startAt: s!.startAt });
  });

  it('samostalni: klijent direktno pomera; novi termin mora biti u budućnosti', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, { clientIds: [mina.user.id], type: 'SELF_GUIDED', date: today() });
    expect(
      (
        await call('POST', `/api/sessions/${s!.id}/reschedule`, mina, { date: addDaysToDate(today(), -1) })
      ).json().error.code,
    ).toBe('INVALID_TIME');
    const r = await call('POST', `/api/sessions/${s!.id}/reschedule`, mina, {
      date: addDaysToDate(today(), 1),
    });
    expect(r.json()).toMatchObject({ date: addDaysToDate(today(), 1), status: 'SCHEDULED' });
    expect((await notes(coach))[0]).toMatchObject({
      type: 'SESSION_RESCHEDULED',
      data: { variant: 'byClient' },
    });
  });

  it('propušteno: trener posle kraja; propuštena se pomera najranije za sutra', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'IN_PERSON',
      date: today(),
      startAt: inHours(2),
      durationMin: 60,
    });
    expect((await call('POST', `/api/sessions/${s!.id}/missed`, coach)).statusCode).toBe(403);
    await moveTo(s!.id, new Date(Date.now() - 2 * H));
    expect((await call('POST', `/api/sessions/${s!.id}/missed`, coach)).json().status).toBe('MISSED');
    expect((await notes(mina))[0]).toMatchObject({ type: 'SESSION_MISSED', data: { variant: 'client' } });

    // Klijent sme direktno da pomeri propuštenu, ali ne za danas.
    expect(
      (await call('POST', `/api/sessions/${s!.id}/reschedule`, mina, { date: today() })).json().error.code,
    ).toBe('INVALID_TIME');
    const r = await call('POST', `/api/sessions/${s!.id}/reschedule`, mina, {
      date: addDaysToDate(today(), 1),
      startAt: inHours(30),
      durationMin: 60,
    });
    expect(r.json()).toMatchObject({ status: 'SCHEDULED', missedAt: null });
  });
});

describe('čekiranje, komentari, izmena', () => {
  it('klijent čekira vežbe, trener vidi napredak', async () => {
    const { coach, mina, template } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'SELF_GUIDED',
      date: today(),
      workoutTemplateId: template,
    });
    const d = (await call('GET', `/api/sessions/${s!.id}`, mina)).json() as SessionDetail;
    const key = d.workout!.blocks[0]!.items[0]!.exercises[0]!.key;
    expect(
      (await call('PUT', `/api/sessions/${s!.id}/checks/${key}`, mina, { checked: true })).statusCode,
    ).toBe(200);
    expect(
      (await call('PUT', `/api/sessions/${s!.id}/checks/${key}`, coach, { checked: true })).statusCode,
    ).toBe(403);
    expect(
      (await call('PUT', `/api/sessions/${s!.id}/checks/nepostoji`, mina, { checked: true })).statusCode,
    ).toBe(404);
    const seen = (await call('GET', `/api/sessions/${s!.id}`, coach)).json() as SessionDetail;
    expect(seen.progress).toEqual({ done: 1, total: 2 });
    expect(seen.checks).toEqual([key]);
    await call('PUT', `/api/sessions/${s!.id}/checks/${key}`, mina, { checked: false });
    expect((await call('GET', `/api/sessions/${s!.id}`, coach)).json().progress.done).toBe(0);
  });

  it('komentari: druga strana obaveštena; menja i briše samo autor', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, { clientIds: [mina.user.id], type: 'SELF_GUIDED', date: today() });
    const d = (
      await call('POST', `/api/sessions/${s!.id}/comments`, coach, { body: 'Kontrolisano spuštanje, 3 s.' })
    ).json();
    expect(d.comments).toEqual([
      expect.objectContaining({
        body: 'Kontrolisano spuštanje, 3 s.',
        mine: true,
        author: { id: coach.user.id, name: 'Marko' },
      }),
    ]);
    expect((await notes(mina))[0]).toMatchObject({ type: 'SESSION_COMMENT', data: { authorName: 'Marko' } });
    const id = d.comments[0].id;
    expect(
      (await call('PATCH', `/api/sessions/${s!.id}/comments/${id}`, mina, { body: 'x' })).statusCode,
    ).toBe(404);
    expect(
      (await call('PATCH', `/api/sessions/${s!.id}/comments/${id}`, coach, { body: 'Ispravka' })).json()
        .comments[0],
    ).toMatchObject({ body: 'Ispravka', editedAt: expect.any(String) });
    expect((await call('DELETE', `/api/sessions/${s!.id}/comments/${id}`, coach)).json().comments).toEqual(
      [],
    );
  });

  it('izmena treninga briše čekiranje; sačuvaj kao šablon', async () => {
    const { coach, mina, template } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'SELF_GUIDED',
      date: today(),
      workoutTemplateId: template,
    });
    const key = ((await call('GET', `/api/sessions/${s!.id}`, mina)).json() as SessionDetail).workout!
      .blocks[0]!.items[0]!.exercises[0]!.key;
    await call('PUT', `/api/sessions/${s!.id}/checks/${key}`, mina, { checked: true });
    const edited = await call('PATCH', `/api/sessions/${s!.id}`, coach, {
      title: 'Lakši dan',
      workoutTemplateId: template,
    });
    expect(edited.json()).toMatchObject({ title: 'Lakši dan', checks: [] });
    expect((await call('PATCH', `/api/sessions/${s!.id}`, mina, { title: 'x' })).statusCode).toBe(403);

    const saved = await call('POST', `/api/sessions/${s!.id}/save-as-template`, coach, { name: 'Iz sesije' });
    expect(saved.statusCode).toBe(201);
    const w = (await call('GET', `/api/workouts/${saved.json().id}`, coach)).json();
    expect(
      w.blocks[0].items.map((i: { exercises: { prescription: string }[] }) => i.exercises[0]!.prescription),
    ).toEqual(['5 × 5', '3 × max']);
  });

  it('prekid saradnje otkazuje buduće sesije (P13)', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'IN_PERSON',
      date: addDaysToDate(today(), 3),
    });
    await call('POST', `/api/coach/clients/${mina.user.id}/end`, coach);
    expect((await call('GET', `/api/sessions/${s!.id}`, mina)).json()).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'COACHING_ENDED',
    });
  });
});

describe('periodični poslovi', () => {
  it('samostalni nezavršen do 23:59 → propušten (oba obaveštena), jednom', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, { clientIds: [mina.user.id], type: 'SELF_GUIDED', date: today() });
    expect((await runSessionJobs(ctx.db, new Date())).missed).toBe(0);
    const tomorrowNoon = new Date(Date.now() + 36 * H);
    expect((await runSessionJobs(ctx.db, tomorrowNoon)).missed).toBe(1);
    expect((await runSessionJobs(ctx.db, tomorrowNoon)).missed).toBe(0);
    const d = (await call('GET', `/api/sessions/${s!.id}`, coach)).json();
    expect(d).toMatchObject({ status: 'MISSED', missedAuto: true });
    expect((await notes(mina))[0]).toMatchObject({
      type: 'SESSION_MISSED',
      data: { variant: 'client', auto: true },
    });
    expect((await notes(coach))[0]).toMatchObject({ type: 'SESSION_MISSED', data: { variant: 'coach' } });
  });

  it('uživo se nikad ne označava automatski; treneru podsetnik 24 h posle termina, jednom', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'IN_PERSON',
      date: today(),
      startAt: inHours(2),
      durationMin: 60,
    });
    // Termin: +2 h do +3 h → podsetnik od +27 h.
    expect((await runSessionJobs(ctx.db, new Date(Date.now() + 26.5 * H))).outcomeReminders).toBe(0);
    const later = new Date(Date.now() + 27.5 * H);
    const r = await runSessionJobs(ctx.db, later);
    expect(r).toMatchObject({ missed: 0, outcomeReminders: 1 });
    expect((await runSessionJobs(ctx.db, later)).outcomeReminders).toBe(0);
    expect((await call('GET', `/api/sessions/${s!.id}`, coach)).json().status).toBe('SCHEDULED');
    expect((await notes(coach))[0]!.type).toBe('SESSION_OUTCOME_REMINDER');
  });

  it('klijentu podsetnik 30 min pre početka (treneru ne); posle pomeranja ponovo', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'ONLINE_LIVE',
      date: today(),
      startAt: inHours(1),
      durationMin: 60,
    });
    expect((await runSessionJobs(ctx.db, new Date(Date.now() + 10 * 60_000))).reminders).toBe(0);
    const soon = new Date(Date.now() + 40 * 60_000);
    expect((await runSessionJobs(ctx.db, soon)).reminders).toBe(1);
    expect((await runSessionJobs(ctx.db, soon)).reminders).toBe(0);
    expect((await notes(mina))[0]!.type).toBe('SESSION_REMINDER');
    expect((await notes(coach)).some((n) => n.type === 'SESSION_REMINDER')).toBe(false);

    await call('POST', `/api/sessions/${s!.id}/reschedule`, coach, {
      date: today(),
      startAt: inHours(5),
      durationMin: 60,
    });
    expect((await runSessionJobs(ctx.db, new Date(Date.now() + 4.6 * H))).reminders).toBe(1);
  });
});
