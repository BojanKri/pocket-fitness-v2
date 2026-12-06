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

describe('propisane serije, dnevnik serija i ocena', () => {
  /** Šablon sa strukturisanim propisivanjem: bench 2 serije, dip bez cilja. */
  async function targetTemplate(coach: Session, admin: Session) {
    const ex = async (name: string) =>
      (await call('POST', '/api/exercises', admin, { name, shared: true })).json().id as string;
    const squat = await ex('Squat');
    const plank = await ex('Plank');
    const r = await call('POST', '/api/workouts', coach, {
      name: 'Noge',
      blocks: [
        {
          title: 'Glavni',
          items: [
            {
              exercises: [
                {
                  exerciseId: squat,
                  prescription: 'pauza dole',
                  target: {
                    mode: 'REPS',
                    sets: [
                      { reps: 5, kg: 80 },
                      { reps: 5, kg: 80 },
                    ],
                    rpe: 8,
                    restSec: 120,
                    tempo: '3010',
                  },
                },
              ],
            },
            { exercises: [{ exerciseId: plank }] },
          ],
        },
      ],
    });
    expect(r.statusCode, r.body).toBe(201);
    return { id: r.json().id as string, squat, plank };
  }

  const keysOf = (d: SessionDetail) => d.workout!.blocks[0]!.items.map((i) => i.exercises[0]!.key);

  it('šablon čuva cilj; kopija u sesiji ga nosi; duplikat i "sačuvaj kao šablon" takođe', async () => {
    const { admin, coach, mina } = await setup();
    const t = await targetTemplate(coach, admin);
    const w = (await call('GET', `/api/workouts/${t.id}`, coach)).json();
    expect(w.blocks[0].items[0].exercises[0]).toMatchObject({
      prescription: 'pauza dole',
      target: {
        mode: 'REPS',
        sets: [
          { reps: 5, repsMax: null, seconds: null, kg: 80, warmup: false },
          { reps: 5, kg: 80 },
        ],
        rpe: 8,
        restSec: 120,
        tempo: '3010',
      },
    });
    expect(w.blocks[0].items[1].exercises[0].target).toBeNull();

    const dup = await call('POST', `/api/workouts/${t.id}/duplicate`, coach, { name: 'Noge 2' });
    const dw = (await call('GET', `/api/workouts/${dup.json().id}`, coach)).json();
    expect(dw.blocks[0].items[0].exercises[0].target.sets).toHaveLength(2);

    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'SELF_GUIDED',
      date: today(),
      workoutTemplateId: t.id,
    });
    const d = (await call('GET', `/api/sessions/${s!.id}`, mina)).json() as SessionDetail;
    expect(d.workout!.blocks[0]!.items[0]!.exercises[0]!.target).toMatchObject({ rpe: 8, restSec: 120 });
    expect(d).toMatchObject({
      sets: [],
      previous: {},
      feedback: null,
      can: { logSets: true, feedback: false },
    });

    const saved = await call('POST', `/api/sessions/${s!.id}/save-as-template`, coach, { name: 'Kopija' });
    const sw = (await call('GET', `/api/workouts/${saved.json().id}`, coach)).json();
    expect(sw.blocks[0].items[0].exercises[0].target.tempo).toBe('3010');
  });

  it('klijent upisuje serije; sve propisane → vežba čekirana; poništena serija → nije', async () => {
    const { admin, coach, mina } = await setup();
    const t = await targetTemplate(coach, admin);
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'SELF_GUIDED',
      date: today(),
      workoutTemplateId: t.id,
    });
    const url = `/api/sessions/${s!.id}/sets`;
    const [squat, plank] = keysOf((await call('GET', `/api/sessions/${s!.id}`, mina)).json());
    // Samostalni trening: trener ne upisuje.
    expect(
      (await call('PUT', url, coach, { exerciseKey: squat, setIndex: 0, done: true, reps: 5, kg: 80 }))
        .statusCode,
    ).toBe(403);
    expect((await call('PUT', url, mina, { exerciseKey: 'nema', setIndex: 0, done: true })).statusCode).toBe(
      404,
    );

    let d = (
      await call('PUT', url, mina, { exerciseKey: squat, setIndex: 0, done: true, reps: 5, kg: 80 })
    ).json() as SessionDetail;
    expect(d.sets).toEqual([{ exerciseKey: squat, setIndex: 0, reps: 5, seconds: null, kg: 80 }]);
    expect(d.checks).toEqual([]);
    d = (
      await call('PUT', url, mina, { exerciseKey: squat, setIndex: 1, done: true, reps: 4, kg: 82.5 })
    ).json();
    expect(d.checks).toEqual([squat]);
    expect(d.progress.done).toBe(1);
    // Izmena upisane serije ne menja čekiranje.
    d = (
      await call('PUT', url, mina, { exerciseKey: squat, setIndex: 1, done: true, reps: 5, kg: 82.5 })
    ).json();
    expect(d.sets[1]).toMatchObject({ reps: 5, kg: 82.5 });
    expect(d.checks).toEqual([squat]);
    d = (await call('PUT', url, mina, { exerciseKey: squat, setIndex: 1, done: false })).json();
    expect(d.checks).toEqual([]);
    expect(d.sets).toHaveLength(1);

    // Vežba bez cilja: serije se upisuju, čekira se ručno.
    d = (await call('PUT', url, mina, { exerciseKey: plank, setIndex: 0, done: true, seconds: 60 })).json();
    expect(d.sets.find((x) => x.exerciseKey === plank)).toMatchObject({ seconds: 60 });
    expect(d.checks).toEqual([]);

    // Promena treninga briše upisane serije.
    const edited = await call('PATCH', `/api/sessions/${s!.id}`, coach, { workoutTemplateId: t.id });
    expect(edited.json().sets).toEqual([]);
  });

  it('istovremeni upisi poslednjih serija → vežba je čekirana', async () => {
    const { admin, coach, mina } = await setup();
    const t = await targetTemplate(coach, admin);
    const [s] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'SELF_GUIDED',
      date: today(),
      workoutTemplateId: t.id,
    });
    const [squat] = keysOf((await call('GET', `/api/sessions/${s!.id}`, mina)).json());
    const log = (setIndex: number) =>
      call('PUT', `/api/sessions/${s!.id}/sets`, mina, {
        exerciseKey: squat,
        setIndex,
        done: true,
        reps: 5,
        kg: 80,
      });
    const rs = await Promise.all([log(0), log(1)]);
    expect(rs.map((r) => r.statusCode)).toEqual([200, 200]);
    const d = (await call('GET', `/api/sessions/${s!.id}`, mina)).json() as SessionDetail;
    expect(d.sets).toHaveLength(2);
    expect(d.checks).toEqual([squat]);
  });

  it('uživo: i trener upisuje serije; "prošli put" iz ranije sesije', async () => {
    const { admin, coach, mina, luka } = await setup();
    const t = await targetTemplate(coach, admin);
    const [first] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'IN_PERSON',
      date: today(),
      workoutTemplateId: t.id,
    });
    const [squat1] = keysOf((await call('GET', `/api/sessions/${first!.id}`, coach)).json());
    const log = (who: Session, id: string, key: string, setIndex: number, kg: number) =>
      call('PUT', `/api/sessions/${id}/sets`, who, { exerciseKey: key, setIndex, done: true, reps: 5, kg });
    expect((await log(coach, first!.id, squat1!, 0, 80)).statusCode).toBe(200);
    expect((await log(mina, first!.id, squat1!, 1, 85)).statusCode).toBe(200);

    // Ista vežba za Luku ne ulazi u Minin "prošli put".
    const [lukas] = await schedule(coach, {
      clientIds: [luka.user.id],
      type: 'IN_PERSON',
      date: today(),
      workoutTemplateId: t.id,
    });
    const [lukaSquat] = keysOf((await call('GET', `/api/sessions/${lukas!.id}`, coach)).json());
    await log(coach, lukas!.id, lukaSquat!, 0, 120);

    const [next] = await schedule(coach, {
      clientIds: [mina.user.id],
      type: 'SELF_GUIDED',
      date: addDaysToDate(today(), 7),
      workoutTemplateId: t.id,
    });
    const d = (await call('GET', `/api/sessions/${next!.id}`, mina)).json() as SessionDetail;
    const [squat2, plank2] = keysOf(d);
    expect(d.previous[squat2!]).toEqual({
      date: today(),
      sets: [
        { setIndex: 0, reps: 5, seconds: null, kg: 80 },
        { setIndex: 1, reps: 5, seconds: null, kg: 85 },
      ],
    });
    expect(d.previous[plank2!]).toBeUndefined();
    // Buduća sesija se još ne upisuje.
    expect(d.can.logSets).toBe(false);
  });

  it('korišćene težine: po vežbi i treningu, period; poslednje težine; pristup', async () => {
    const { admin, coach, mina, luka } = await setup();
    const other = await makeApprovedCoach(ctx, 'Drugi');
    const t = await targetTemplate(coach, admin);
    const session = async () => {
      const [s] = await schedule(coach, {
        clientIds: [mina.user.id],
        type: 'SELF_GUIDED',
        date: today(),
        workoutTemplateId: t.id,
      });
      const [squat] = keysOf((await call('GET', `/api/sessions/${s!.id}`, mina)).json());
      return { id: s!.id, squat: squat! };
    };
    const log = (id: string, key: string, setIndex: number, kg: number, reps = 5) =>
      call('PUT', `/api/sessions/${id}/sets`, mina, { exerciseKey: key, setIndex, done: true, reps, kg });

    // Stariji trening (pre 10 dana): 80, 82,5; noviji (danas): 85 × 5, 85 × 4.
    const old = await session();
    await log(old.id, old.squat, 0, 80);
    await log(old.id, old.squat, 1, 82.5);
    await ctx.db.trainingSession.update({
      where: { id: old.id },
      data: { date: new Date(`${addDaysToDate(today(), -10)}T00:00:00Z`) },
    });
    const now = await session();
    await log(now.id, now.squat, 0, 85);
    await log(now.id, now.squat, 1, 85, 4);

    const all = (await call('GET', `/api/sessions/weights?clientId=${mina.user.id}`, coach)).json();
    expect(all.client).toEqual({ id: mina.user.id, name: 'Mina' });
    expect(all.items).toHaveLength(1);
    expect(all.items[0]).toMatchObject({
      exerciseId: t.squat,
      name: 'Squat',
      sessions: [
        {
          sessionId: now.id,
          date: today(),
          sets: [
            { setIndex: 0, reps: 5, kg: 85 },
            { setIndex: 1, reps: 4, kg: 85 },
          ],
        },
        { sessionId: old.id, date: addDaysToDate(today(), -10), sets: [{ kg: 80 }, { kg: 82.5 }] },
      ],
    });
    const recent = await call(
      'GET',
      `/api/sessions/weights?clientId=${mina.user.id}&from=${addDaysToDate(today(), -5)}`,
      coach,
    );
    expect(recent.json().items[0].sessions).toHaveLength(1);

    // Klijent vidi svoje (bez clientId); tuđe ne.
    expect((await call('GET', '/api/sessions/weights', mina)).json().items).toHaveLength(1);
    expect((await call('GET', `/api/sessions/weights?clientId=${luka.user.id}`, mina)).statusCode).toBe(404);
    expect((await call('GET', `/api/sessions/weights?clientId=${mina.user.id}`, other)).statusCode).toBe(404);
    expect((await call('GET', '/api/sessions/weights', coach)).statusCode).toBe(400);

    // Poslednje težine za izabrane vežbe (pri zakazivanju).
    const last = await call(
      'GET',
      `/api/sessions/last-sets?clientId=${mina.user.id}&exerciseIds=${t.squat},${t.plank}`,
      coach,
    );
    expect(last.json().items).toEqual({
      [t.squat]: {
        date: today(),
        sets: [
          { setIndex: 0, reps: 5, seconds: null, kg: 85 },
          { setIndex: 1, reps: 4, seconds: null, kg: 85 },
        ],
      },
    });
    expect(
      (await call('GET', `/api/sessions/last-sets?clientId=${mina.user.id}&exerciseIds=x`, coach)).statusCode,
    ).toBe(400);
  });

  it('ocena: samo klijent, posle završetka; trener obavešten jednom', async () => {
    const { coach, mina } = await setup();
    const [s] = await schedule(coach, { clientIds: [mina.user.id], type: 'SELF_GUIDED', date: today() });
    const url = `/api/sessions/${s!.id}/feedback`;
    expect((await call('PUT', url, mina, { rpe: 7 })).statusCode).toBe(403);
    await call('POST', `/api/sessions/${s!.id}/complete`, mina);
    expect((await call('PUT', url, coach, { rpe: 7 })).statusCode).toBe(403);
    expect((await call('PUT', url, mina, { rpe: 11 })).statusCode).toBe(400);
    const d = (
      await call('PUT', url, mina, { rpe: 8, feeling: 4, durationMin: 55, note: 'Teško ali dobro' })
    ).json() as SessionDetail;
    expect(d.feedback).toMatchObject({ rpe: 8, feeling: 4, durationMin: 55, note: 'Teško ali dobro' });
    expect((await notes(coach))[0]).toMatchObject({
      type: 'SESSION_FEEDBACK',
      data: { clientName: 'Mina', rpe: 8, variant: 'byClient' },
    });
    // Ispravka ocene: bez nove notifikacije, isto vreme ocene.
    const again = (await call('PUT', url, mina, { rpe: 9 })).json() as SessionDetail;
    expect(again.feedback).toMatchObject({ rpe: 9, feeling: null, at: d.feedback!.at });
    expect((await notes(coach)).filter((n) => n.type === 'SESSION_FEEDBACK')).toHaveLength(1);
    expect((await call('GET', `/api/sessions/${s!.id}`, coach)).json().feedback.rpe).toBe(9);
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
