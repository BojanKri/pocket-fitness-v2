import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AttentionItem, ClientDetail } from '@pf/contracts';
import { addDaysToDate, dateToDb, localDate } from '../src/lib/tz.js';
import {
  closeTestApp,
  createTestApp,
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
const DAY = 86_400_000;
const today = () => localDate(new Date(), TZ);
const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, s: Session, payload?: object) =>
  ctx.app.inject({ method, url, headers: s.auth, ...(payload ? { payload } : {}) });
const attention = async (s: Session) =>
  ((await call('GET', '/api/coach/attention', s)).json() as { items: AttentionItem[] }).items;

async function setup() {
  const coach = await makeApprovedCoach(ctx, 'Marko');
  const mina = await makeLinkedClient(ctx, coach, 'Mina');
  const session = (over: Record<string, unknown>) =>
    ctx.db.trainingSession.create({
      data: {
        coachId: coach.user.id,
        clientId: mina.user.id,
        type: 'IN_PERSON',
        date: dateToDb(today()),
        title: 'Trening',
        ...over,
      },
    });
  return { coach, mina, session };
}

describe('traži pažnju (Danas trenera)', () => {
  it('zahtev za pomeranje i sesija bez ishoda; buduća i završena se ne prikazuju', async () => {
    const { coach, mina, session } = await setup();
    const past = new Date(Date.now() - 3 * 3600_000);
    const noOutcome = await session({ startAt: past, endAt: new Date(past.getTime() + 3600_000) });
    const yesterdayAllDay = await session({ date: dateToDb(addDaysToDate(today(), -1)) });
    await session({ date: dateToDb(addDaysToDate(today(), -1)), status: 'COMPLETED' });
    await session({ startAt: new Date(Date.now() + 3600_000), endAt: new Date(Date.now() + 7200_000) });
    await session({ date: dateToDb(addDaysToDate(today(), -1)), type: 'SELF_GUIDED' });
    const requested = await session({ date: dateToDb(addDaysToDate(today(), 2)) });
    await ctx.db.rescheduleRequest.create({
      data: {
        sessionId: requested.id,
        requestedById: mina.user.id,
        date: dateToDb(addDaysToDate(today(), 3)),
      },
    });

    const items = await attention(coach);
    expect(items.map((i) => i.kind)).toEqual(['RESCHEDULE', 'OUTCOME', 'OUTCOME']);
    const ids = items.map((i) => ('session' in i ? i.session.id : null));
    expect(ids).toEqual([requested.id, yesterdayAllDay.id, noOutcome.id]);
  });

  it('novi check-in odgovor nestaje kad ga trener otvori', async () => {
    const { coach, mina } = await setup();
    const a = await call('POST', '/api/checkins/assignments', coach, {
      clientId: mina.user.id,
      name: 'Dnevni',
      questions: [{ type: 'SCALE', label: 'Energija' }],
      recurrence: 'DAILY',
      intervalDays: null,
      weekdays: [],
      startDate: today(),
      endDate: null,
    });
    const q = a.json().questions[0].key as string;
    const id = (await call('GET', '/api/checkins/my', mina)).json().open[0].id as string;
    expect(await attention(coach)).toEqual([]);
    await call('PUT', `/api/checkins/instances/${id}/answers`, mina, { answers: { [q]: 7 } });
    const items = await attention(coach);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'CHECKIN',
      instance: { id, status: 'SUBMITTED', client: { name: 'Mina' } },
    });

    await call('GET', `/api/checkins/instances/${id}`, mina); // klijent – ne računa se
    expect(await attention(coach)).toHaveLength(1);
    await call('GET', `/api/checkins/instances/${id}`, coach);
    expect(await attention(coach)).toEqual([]);
  });

  it('klijent neaktivan 3+ dana; aktivnost (bilo koji zahtev) ga skida sa liste', async () => {
    const { coach, mina } = await setup();
    const luka = await makeLinkedClient(ctx, coach, 'Luka');
    await call('GET', '/api/me', mina);
    expect(
      (await ctx.db.user.findUniqueOrThrow({ where: { id: mina.user.id } })).lastActiveAt,
    ).not.toBeNull();

    // Mina: veza od pre 10 dana, poslednja aktivnost pre 5 dana. Luka: veza od pre 2 dana, bez aktivnosti.
    const ago = (d: number) => new Date(Date.now() - d * DAY - 60_000);
    await ctx.db.coachClient.updateMany({ where: { clientId: mina.user.id }, data: { startedAt: ago(10) } });
    await ctx.db.user.update({ where: { id: mina.user.id }, data: { lastActiveAt: ago(5) } });
    await ctx.db.coachClient.updateMany({ where: { clientId: luka.user.id }, data: { startedAt: ago(2) } });
    await ctx.db.user.update({ where: { id: luka.user.id }, data: { lastActiveAt: null } });

    const items = await attention(coach);
    expect(items).toEqual([
      {
        kind: 'INACTIVE',
        client: { id: mina.user.id, name: 'Mina' },
        lastActiveAt: expect.any(String),
        days: 5,
      },
    ]);
    await call('GET', '/api/me', mina);
    expect(await attention(coach)).toEqual([]);
  });

  it('samo trener', async () => {
    const { mina } = await setup();
    expect((await call('GET', '/api/coach/attention', mina)).statusCode).toBe(403);
  });
});

describe('profil klijenta kod trenera', () => {
  it('podaci, statistika 30 dana, aktivni plan, napomene; drugi trener ne vidi', async () => {
    const { coach, mina, session } = await setup();
    await call('PATCH', '/api/me/client-profile', mina, { heightCm: 168, allergies: 'Kikiriki' });
    await session({ date: dateToDb(addDaysToDate(today(), -3)), status: 'COMPLETED' });
    await session({ date: dateToDb(addDaysToDate(today(), -5)), status: 'MISSED' });
    await session({ date: dateToDb(addDaysToDate(today(), -40)), status: 'COMPLETED' }); // van 30 dana
    await session({ date: dateToDb(addDaysToDate(today(), 2)) });
    await ctx.db.foodLogEntry.createMany({
      data: [0, 0, -1, -9].map((d) => ({
        clientId: mina.user.id,
        date: dateToDb(addDaysToDate(today(), d)),
        mealName: 'Doručak',
        name: 'Ovsene',
        amount: 80,
        unit: 'G' as const,
        kcal: 300,
        protein: 10,
        carbs: 50,
        fat: 5,
      })),
    });

    const r = await call('GET', `/api/coach/clients/${mina.user.id}`, coach);
    expect(r.statusCode, r.body).toBe(200);
    const d = r.json() as ClientDetail;
    expect(d).toMatchObject({
      name: 'Mina',
      status: 'ACTIVE',
      notes: null,
      activePlan: null,
      profile: { heightCm: 168, allergies: 'Kikiriki' },
      stats: { sessionsCompleted: 1, sessionsMissed: 1, sessionsUpcoming: 1, foodLogDays7: 2 },
    });

    const save = await call('PUT', `/api/coach/clients/${mina.user.id}/notes`, coach, {
      notes: '  Pazi na koleno.  ',
    });
    expect(save.statusCode, save.body).toBe(200);
    expect((await call('GET', `/api/coach/clients/${mina.user.id}`, coach)).json().notes).toBe(
      'Pazi na koleno.',
    );

    const other = await makeApprovedCoach(ctx, 'Drugi');
    expect((await call('GET', `/api/coach/clients/${mina.user.id}`, other)).statusCode).toBe(404);
    expect(
      (await call('PUT', `/api/coach/clients/${mina.user.id}/notes`, other, { notes: 'x' })).statusCode,
    ).toBe(404);
    expect((await call('GET', `/api/coach/clients/${mina.user.id}`, mina)).statusCode).toBe(403);
  });

  it('bivši klijent: profil i napomene ostaju dostupni treneru (P13)', async () => {
    const { coach, mina } = await setup();
    await call('PUT', `/api/coach/clients/${mina.user.id}/notes`, coach, { notes: 'Vratiće se u martu.' });
    await call('POST', `/api/coach/clients/${mina.user.id}/end`, coach);
    const d = (await call('GET', `/api/coach/clients/${mina.user.id}`, coach)).json() as ClientDetail;
    expect(d).toMatchObject({ status: 'ENDED', notes: 'Vratiće se u martu.' });
    expect(d.endedAt).not.toBeNull();
  });
});
