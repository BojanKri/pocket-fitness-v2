import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  CheckinAssignment,
  CheckinAssignmentDetail,
  CheckinInstance,
  CheckinProgress,
  CheckinTrend,
  CreateCheckinAssignmentBody,
  MyCheckins,
} from '@pf/contracts';
import { addDaysToDate, dateToDb, localDate, localTime } from '../src/lib/tz.js';
import { runCheckinJobs } from '../src/modules/checkins/jobs.js';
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
const today = () => localDate(new Date(), TZ);
const call = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  s: Session,
  payload?: object,
) => ctx.app.inject({ method, url, headers: s.auth, ...(payload ? { payload } : {}) });

const QUESTIONS: CreateCheckinAssignmentBody['questions'] = [
  { type: 'SCALE', label: 'Energija', required: true },
  { type: 'NUMBER', label: 'Težina', unit: 'kg', required: true },
  { type: 'SINGLE', label: 'San', options: [{ label: 'Loš' }, { label: 'Dobar' }] },
  { type: 'MULTI', label: 'Bolovi', required: false, options: [{ label: 'Leđa' }, { label: 'Kolena' }] },
  { type: 'TEXT', label: 'Napomena', required: false },
];

async function setup() {
  const coach = await makeApprovedCoach(ctx, 'Marko');
  const mina = await makeLinkedClient(ctx, coach, 'Mina');
  const assign = async (over: Partial<CreateCheckinAssignmentBody> = {}) => {
    const r = await call('POST', '/api/checkins/assignments', coach, {
      clientId: mina.user.id,
      name: 'Dnevni check-in',
      questions: QUESTIONS,
      recurrence: 'DAILY',
      intervalDays: null,
      weekdays: [],
      startDate: today(),
      endDate: null,
      ...over,
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json() as CheckinAssignment;
  };
  return { coach, mina, assign };
}

const my = async (s: Session) => (await call('GET', '/api/checkins/my', s)).json() as MyCheckins;
const answersFor = (a: CheckinAssignment, energy = 7, weight = 70.5) => {
  const [e, w, sleep] = a.questions;
  return { [e!.key]: energy, [w!.key]: weight, [sleep!.key]: sleep!.options[1]!.key };
};
const notifs = (s: Session, type: string) =>
  ctx.db.notification.findMany({ where: { userId: s.user.id, type: type as never } });

/** Pomeri dodelu u prošlost (kao da je počela pre N dana) i obriši instance. */
async function backdate(assignmentId: string, days: number) {
  await ctx.db.checkinInstance.deleteMany({ where: { assignmentId } });
  await ctx.db.checkinAssignment.update({
    where: { id: assignmentId },
    data: { startDate: dateToDb(addDaysToDate(today(), -days)), generatedThrough: null },
  });
}

describe('dodela i popunjavanje (P15)', () => {
  it('dodela → notifikacija → popunjavanje → trener obavešten → trend', async () => {
    const { coach, mina, assign } = await setup();
    const a = await assign();
    expect(a.questions.map((q) => q.type)).toEqual(['SCALE', 'NUMBER', 'SINGLE', 'MULTI', 'TEXT']);
    expect(a.questions[2]!.required).toBe(true); // podrazumevano obavezno
    expect(a.nextDue).toBe(today());
    expect(await notifs(mina, 'CHECKIN_ASSIGNED')).toHaveLength(1);

    const m = await my(mina);
    expect(m.open).toHaveLength(1);
    expect(m.open[0]).toMatchObject({ status: 'PENDING', canAnswer: true, dueDate: today() });
    expect(m.reminderTime).toBe('07:00');
    const id = m.open[0]!.id;

    // Validacija odgovora.
    const bad = async (answers: object) =>
      (await call('PUT', `/api/checkins/instances/${id}/answers`, mina, { answers })).statusCode;
    const [e, w, sleep, pain] = a.questions;
    expect(await bad({ [e!.key]: 7 })).toBe(400); // fale obavezna
    expect(await bad({ ...answersFor(a), [e!.key]: 11 })).toBe(400); // skala 1–10
    expect(await bad({ ...answersFor(a), [sleep!.key]: 'nepostoji' })).toBe(400);
    expect(await bad({ ...answersFor(a), [pain!.key]: ['nepostoji'] })).toBe(400);
    expect(await bad({ ...answersFor(a), [w!.key]: 'sedamdeset' })).toBe(400);
    expect(
      (await call('PUT', `/api/checkins/instances/${id}/answers`, coach, { answers: {} })).statusCode,
    ).toBe(403);

    const r = await call('PUT', `/api/checkins/instances/${id}/answers`, mina, {
      answers: { ...answersFor(a), [pain!.key]: [pain!.options[0]!.key], foreign: 'x' },
    });
    expect(r.statusCode, r.body).toBe(200);
    const sent = r.json() as CheckinInstance;
    expect(sent).toMatchObject({ status: 'SUBMITTED', late: false, canAnswer: true });
    expect(sent.answers).not.toHaveProperty('foreign');
    expect(await notifs(coach, 'CHECKIN_SUBMITTED')).toHaveLength(1);

    // Izmena do kraja roka – bez nove notifikacije.
    await call('PUT', `/api/checkins/instances/${id}/answers`, mina, { answers: answersFor(a, 8, 70.2) });
    expect(await notifs(coach, 'CHECKIN_SUBMITTED')).toHaveLength(1);

    const trend = (
      await call('GET', `/api/checkins/assignments/${a.id}/trend`, coach)
    ).json() as CheckinTrend;
    expect(trend.series.map((s) => [s.label, s.points.map((p) => p.value)])).toEqual([
      ['Energija', [8]],
      ['Težina', [70.2]],
    ]);
    expect(trend.series[1]!.unit).toBe('kg');

    const detail = (
      await call('GET', `/api/checkins/assignments/${a.id}`, coach)
    ).json() as CheckinAssignmentDetail;
    expect(detail.assignment.stats).toEqual({ submitted: 1, late: 0, missed: 0, open: 0 });
    expect(detail.instances[0]!.canAnswer).toBe(true);
  });

  it('izmena pitanja važi samo za buduće instance; poslato čuva svoja pitanja', async () => {
    const { coach, mina, assign } = await setup();
    const a = await assign();
    const id = (await my(mina)).open[0]!.id;
    await call('PUT', `/api/checkins/instances/${id}/answers`, mina, { answers: answersFor(a) });

    const questions = [...a.questions.slice(0, 2), { type: 'TEXT', label: 'Novo pitanje', required: true }];
    const r = await call('PATCH', `/api/checkins/assignments/${a.id}`, coach, { questions });
    expect(r.statusCode, r.body).toBe(200);
    const updated = r.json() as CheckinAssignment;
    expect(updated.version).toBe(2);
    expect(updated.questions[0]!.key).toBe(a.questions[0]!.key); // ključ ostaje → trend se nastavlja

    const old = (await call('GET', `/api/checkins/instances/${id}`, coach)).json() as CheckinInstance;
    expect(old.questions.map((q) => q.label)).toEqual(['Energija', 'Težina', 'San', 'Bolovi', 'Napomena']);

    // Nova (neposlata) instanca dobija nova pitanja.
    await backdate(a.id, 1);
    const open = (await my(mina)).open;
    const fresh = (
      await call('GET', `/api/checkins/instances/${open.at(-1)!.id}`, mina)
    ).json() as CheckinInstance;
    expect(fresh.questions.map((q) => q.label)).toEqual(['Energija', 'Težina', 'Novo pitanje']);
  });

  it('statusi: danas na vreme, 2 dana kasni (zakasnelo), zatim propušten', async () => {
    const { mina, assign } = await setup();
    const a = await assign();
    await backdate(a.id, 4);
    const m = await my(mina);
    expect(m.open.map((i) => [i.dueDate, i.status])).toEqual([
      [addDaysToDate(today(), -2), 'LATE'],
      [addDaysToDate(today(), -1), 'LATE'],
      [today(), 'PENDING'],
    ]);
    expect(m.recent.map((i) => i.status)).toEqual(['MISSED', 'MISSED']);

    const late = m.open[0]!;
    const r = await call('PUT', `/api/checkins/instances/${late.id}/answers`, mina, {
      answers: answersFor(a),
    });
    expect(r.json()).toMatchObject({ status: 'SUBMITTED', late: true });
    const missed = m.recent[0]!;
    const closed = await call('PUT', `/api/checkins/instances/${missed.id}/answers`, mina, {
      answers: answersFor(a),
    });
    expect(closed.statusCode).toBe(409);
    expect(closed.json().error.code).toBe('CHECKIN_CLOSED');

    const stats = (
      (await call('GET', `/api/checkins/assignments/${a.id}`, mina)).json() as CheckinAssignmentDetail
    ).assignment.stats;
    expect(stats).toEqual({ submitted: 1, late: 1, missed: 2, open: 2 });
  });

  it('napredak: svi rokovi do danas sa statusom; uklonjeno pitanje sa odgovorima ostaje; samo trener', async () => {
    const { coach, mina, assign } = await setup();
    const a = await assign();
    await backdate(a.id, 4);
    const m = await my(mina);
    const [late, , todays] = m.open; // -2, -1, danas
    const note = a.questions[4]!;
    await call('PUT', `/api/checkins/instances/${late!.id}/answers`, mina, {
      answers: { ...answersFor(a, 5, 72), [note.key]: 'Umorna' },
    });
    await call('PUT', `/api/checkins/instances/${todays!.id}/answers`, mina, {
      answers: answersFor(a, 8, 71),
    });

    // Trener ukloni "Bolovi" (bez odgovora) i "Napomena" (ima odgovor) i preimenuje opciju sna.
    const [e, w, sleep] = a.questions;
    const questions = [
      e!,
      w!,
      { ...sleep!, options: [sleep!.options[0]!, { ...sleep!.options[1]!, label: 'Odličan' }] },
    ];
    expect((await call('PATCH', `/api/checkins/assignments/${a.id}`, coach, { questions })).statusCode).toBe(
      200,
    );

    const r = await call('GET', `/api/checkins/assignments/${a.id}/progress`, coach);
    expect(r.statusCode, r.body).toBe(200);
    const p = r.json() as CheckinProgress;
    expect(p.questions.map((q) => [q.label, q.removed])).toEqual([
      ['Energija', false],
      ['Težina', false],
      ['San', false],
      ['Napomena', true],
    ]);
    expect(p.questions[2]!.options.map((o) => o.label)).toEqual(['Loš', 'Odličan']);
    expect(p.entries.map((x) => [x.date, x.status, x.late])).toEqual([
      [addDaysToDate(today(), -4), 'MISSED', false],
      [addDaysToDate(today(), -3), 'MISSED', false],
      [addDaysToDate(today(), -2), 'SUBMITTED', true],
      [addDaysToDate(today(), -1), 'LATE', false],
      [today(), 'SUBMITTED', false],
    ]);
    expect(p.entries[2]!.answers).toMatchObject({ [e!.key]: 5, [w!.key]: 72, [note.key]: 'Umorna' });
    expect(p.entries[1]!.answers).toBeNull();

    // Klijent i drugi trener ne vide.
    expect((await call('GET', `/api/checkins/assignments/${a.id}/progress`, mina)).statusCode).toBe(403);
    const other = await makeApprovedCoach(ctx, 'Drugi');
    expect((await call('GET', `/api/checkins/assignments/${a.id}/progress`, other)).statusCode).toBe(404);
  });

  it('na N dana: rokovi od početka; neispravan raspored je 400', async () => {
    const { coach, mina, assign } = await setup();
    const a = await assign({ recurrence: 'EVERY_N_DAYS', intervalDays: 3 });
    await backdate(a.id, 6);
    const dates = (await my(mina)).open
      .concat((await my(mina)).recent)
      .map((i) => i.dueDate)
      .sort();
    expect([...new Set(dates)]).toEqual([addDaysToDate(today(), -6), addDaysToDate(today(), -3), today()]);
    const noDays = await call('POST', '/api/checkins/assignments', coach, {
      clientId: mina.user.id,
      name: 'X',
      questions: QUESTIONS,
      recurrence: 'WEEKDAYS',
      intervalDays: null,
      weekdays: [],
      startDate: today(),
      endDate: null,
    });
    expect(noDays.statusCode).toBe(400);
  });
});

describe('pauza, nastavak, kraj, izmena rasporeda', () => {
  it('pauza briše današnju otvorenu instancu; nastavak preskače period pauze', async () => {
    const { coach, mina, assign } = await setup();
    const a = await assign();
    expect((await my(mina)).open).toHaveLength(1);
    const paused = await call('POST', `/api/checkins/assignments/${a.id}/pause`, coach);
    expect(paused.json()).toMatchObject({ status: 'PAUSED', nextDue: null });
    expect((await my(mina)).open).toHaveLength(0);
    expect((await call('POST', `/api/checkins/assignments/${a.id}/pause`, coach)).statusCode).toBe(409);

    // Pauza je trajala 5 dana (dodela počela pre 7, poslednja instanca pre 5).
    await ctx.db.checkinAssignment.update({
      where: { id: a.id },
      data: {
        startDate: dateToDb(addDaysToDate(today(), -7)),
        generatedThrough: dateToDb(addDaysToDate(today(), -5)),
      },
    });
    const resumed = await call('POST', `/api/checkins/assignments/${a.id}/resume`, coach);
    expect(resumed.json()).toMatchObject({ status: 'ACTIVE', nextDue: today() });
    const all = await ctx.db.checkinInstance.findMany({ where: { assignmentId: a.id } });
    expect(all).toHaveLength(1); // samo današnja – nema "propuštenih" iz pauze
  });

  it('kraj: nema više instanci ni izmena; klijent ga ne vidi kao aktivan', async () => {
    const { coach, mina, assign } = await setup();
    const a = await assign();
    const ended = await call('POST', `/api/checkins/assignments/${a.id}/end`, coach);
    expect(ended.json()).toMatchObject({ status: 'ENDED', nextDue: null });
    expect((await call('PATCH', `/api/checkins/assignments/${a.id}`, coach, { name: 'X' })).statusCode).toBe(
      409,
    );
    const m = await my(mina);
    expect(m.open).toHaveLength(0);
    expect(m.assignments).toHaveLength(0);
  });

  it('izmena rasporeda važi od danas; početak ne može u prošlost', async () => {
    const { coach, mina, assign } = await setup();
    const a = await assign();
    const tomorrow = addDaysToDate(today(), 1);
    const r = await call('PATCH', `/api/checkins/assignments/${a.id}`, coach, { startDate: tomorrow });
    expect(r.json()).toMatchObject({ startDate: tomorrow, nextDue: tomorrow });
    expect((await my(mina)).open).toHaveLength(0);
    const past = await call('PATCH', `/api/checkins/assignments/${a.id}`, coach, {
      startDate: addDaysToDate(today(), -3),
    });
    expect(past.statusCode).toBe(400);
    const pastCreate = await call('POST', '/api/checkins/assignments', coach, {
      clientId: mina.user.id,
      name: 'X',
      questions: QUESTIONS,
      recurrence: 'DAILY',
      intervalDays: null,
      weekdays: [],
      startDate: addDaysToDate(today(), -1),
      endDate: null,
    });
    expect(pastCreate.statusCode).toBe(400);
  });

  it('prekid saradnje završava dodele (P13)', async () => {
    const { coach, mina, assign } = await setup();
    const a = await assign();
    const r = await call('POST', `/api/coach/clients/${mina.user.id}/end`, coach);
    expect(r.statusCode, r.body).toBe(200);
    const row = await ctx.db.checkinAssignment.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.status).toBe('ENDED');
    expect((await my(mina)).open).toHaveLength(0);
  });
});

describe('pristup, šabloni, komentari, podsetnik', () => {
  it('drugi trener ne vidi i ne dodeljuje; klijent ne dodeljuje', async () => {
    const { mina, assign } = await setup();
    const a = await assign();
    const other = await makeApprovedCoach(ctx, 'Drugi');
    expect((await call('GET', `/api/checkins/assignments/${a.id}`, other)).statusCode).toBe(404);
    expect((await call('GET', `/api/checkins/assignments?clientId=${mina.user.id}`, other)).statusCode).toBe(
      404,
    );
    const instance = (await my(mina)).open[0]!;
    expect((await call('GET', `/api/checkins/instances/${instance.id}`, other)).statusCode).toBe(404);
    const r = await call('POST', '/api/checkins/assignments', other, {
      clientId: mina.user.id,
      name: 'X',
      questions: QUESTIONS,
      recurrence: 'DAILY',
      intervalDays: null,
      weekdays: [],
      startDate: today(),
      endDate: null,
    });
    expect(r.statusCode).toBe(404);
    expect((await call('POST', '/api/checkins/assignments', mina, {})).statusCode).toBe(403);
  });

  it('šabloni: CRUD i "sačuvaj kao šablon" pri dodeli', async () => {
    const { coach, assign } = await setup();
    const t = await call('POST', '/api/checkin-templates', coach, { name: 'Nedeljni', questions: QUESTIONS });
    expect(t.statusCode, t.body).toBe(201);
    const bad = await call('POST', '/api/checkin-templates', coach, {
      name: 'Loš',
      questions: [{ type: 'SINGLE', label: 'Samo jedna opcija', options: [{ label: 'A' }] }],
    });
    expect(bad.statusCode).toBe(400);
    await assign({ name: 'Iz dodele', saveAsTemplate: true });
    const list = (await call('GET', '/api/checkin-templates', coach)).json().items as { name: string }[];
    expect(list.map((x) => x.name)).toEqual(['Iz dodele', 'Nedeljni']);
    const id = t.json().id as string;
    const upd = await call('PUT', `/api/checkin-templates/${id}`, coach, {
      name: 'Nedeljni v2',
      questions: QUESTIONS.slice(0, 1),
    });
    expect(upd.json()).toMatchObject({ name: 'Nedeljni v2' });
    expect((await call('DELETE', `/api/checkin-templates/${id}`, coach)).statusCode).toBe(200);
  });

  it('komentari na odgovoru obaveštavaju drugu stranu (P16)', async () => {
    const { coach, mina, assign } = await setup();
    const a = await assign();
    const id = (await my(mina)).open[0]!.id;
    await call('PUT', `/api/checkins/instances/${id}/answers`, mina, { answers: answersFor(a) });
    const r = await call('POST', `/api/checkins/instances/${id}/comments`, coach, {
      body: 'Odlično, nastavi!',
    });
    expect((r.json() as CheckinInstance).comments).toHaveLength(1);
    expect(await notifs(mina, 'CHECKIN_COMMENT')).toHaveLength(1);
    await call('POST', `/api/checkins/instances/${id}/comments`, mina, { body: 'Hvala' });
    expect(await notifs(coach, 'CHECKIN_COMMENT')).toHaveLength(1);
    expect((await my(mina)).recent[0]!.commentCount).toBe(2);
  });

  it('jutarnji podsetnik: samo kad ima šta da se popuni, jednom dnevno, može da se isključi', async () => {
    const { mina, assign } = await setup();
    const now = new Date();
    const at = localTime(new Date(now.getTime() - 60_000), TZ);
    await call('PUT', '/api/checkins/reminder', mina, { time: at });
    expect((await runCheckinJobs(ctx.db, now)).sent).toBe(0); // nema dodele

    const a = await assign();
    expect((await runCheckinJobs(ctx.db, now)).sent).toBe(1);
    expect((await runCheckinJobs(ctx.db, now)).sent).toBe(0);
    expect(await notifs(mina, 'CHECKIN_REMINDER')).toHaveLength(1);

    await ctx.db.clientProfile.update({
      where: { userId: mina.user.id },
      data: { checkinReminderSentOn: null },
    });
    const id = (await my(mina)).open[0]!.id;
    await call('PUT', `/api/checkins/instances/${id}/answers`, mina, { answers: answersFor(a) });
    expect((await runCheckinJobs(ctx.db, now)).sent).toBe(0); // sve popunjeno

    await call('PUT', '/api/checkins/reminder', mina, { time: null });
    expect((await my(mina)).reminderTime).toBeNull();
  });
});
