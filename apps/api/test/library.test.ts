import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Exercise, SaveWorkoutBody } from '@pf/contracts';
import {
  closeTestApp,
  createTestApp,
  makeAdmin,
  makeApprovedCoach,
  makeLinkedClient,
  register,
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

const req = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  s: Session,
  payload?: object,
) => ctx.app.inject({ method, url, headers: s.auth, ...(payload ? { payload } : {}) });
const names = (items: Exercise[]) => items.map((e) => e.name).sort();

async function createExercise(s: Session, body: Record<string, unknown>) {
  const r = await req('POST', '/api/exercises', s, body);
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as Exercise;
}

describe('vežbe – ko šta vidi i menja (P19)', () => {
  it('trener: zajedničke + svoje; klijent: zajedničke + od svog trenera; tuđe niko', async () => {
    const admin = await makeAdmin(ctx);
    const a = await makeApprovedCoach(ctx, 'A');
    const b = await makeApprovedCoach(ctx, 'B');
    const clientA = await makeLinkedClient(ctx, a);
    const loner = await register(ctx.app, { role: 'CLIENT' });

    await createExercise(admin, { name: 'Back Squat', muscles: ['QUADS', 'GLUTES'], shared: true });
    await createExercise(a, { name: 'A Special' });
    await createExercise(b, { name: 'B Secret' });

    expect(names((await req('GET', '/api/exercises', a)).json().items)).toEqual(['A Special', 'Back Squat']);
    expect(names((await req('GET', '/api/exercises', b)).json().items)).toEqual(['B Secret', 'Back Squat']);
    expect(names((await req('GET', '/api/exercises', clientA)).json().items)).toEqual([
      'A Special',
      'Back Squat',
    ]);
    expect(names((await req('GET', '/api/exercises', loner)).json().items)).toEqual(['Back Squat']);

    const items = (await req('GET', '/api/exercises', clientA)).json().items as Exercise[];
    expect(items.every((e) => !e.editable)).toBe(true);
    expect(items.find((e) => e.name === 'A Special')!.source).toBe('MINE');

    const secret = (await req('GET', '/api/exercises', b))
      .json()
      .items.find((e: Exercise) => e.name === 'B Secret');
    expect((await req('GET', `/api/exercises/${secret.id}`, a)).statusCode).toBe(404);
    expect((await req('PATCH', `/api/exercises/${secret.id}`, a, { name: 'x' })).statusCode).toBe(404);
  });

  it('samo admin dodaje i menja zajedničke; klijent ne pravi vežbe; trener na čekanju nema pristup', async () => {
    const admin = await makeAdmin(ctx);
    const coach = await makeApprovedCoach(ctx);
    const client = await makeLinkedClient(ctx, coach);
    const pending = await register(ctx.app, { role: 'COACH' });

    expect((await req('POST', '/api/exercises', coach, { name: 'X', shared: true })).statusCode).toBe(403);
    const shared = await createExercise(admin, { name: 'Plank', shared: true });
    expect(shared).toMatchObject({ source: 'SHARED', editable: true });
    expect((await req('PATCH', `/api/exercises/${shared.id}`, coach, { name: 'Moj plank' })).statusCode).toBe(
      403,
    );
    expect(
      (await req('PATCH', `/api/exercises/${shared.id}`, admin, { videoUrl: 'https://youtu.be/abc' })).json()
        .videoUrl,
    ).toBe('https://youtu.be/abc');
    expect((await req('POST', '/api/exercises', client, { name: 'X' })).statusCode).toBe(403);
    expect((await req('GET', '/api/exercises', pending)).json().error.code).toBe('COACH_NOT_APPROVED');
  });

  it('video mora biti http(s) link; prazan naziv nije dozvoljen', async () => {
    const coach = await makeApprovedCoach(ctx);
    const bad = await req('POST', '/api/exercises', coach, { name: 'X', videoUrl: 'javascript:alert(1)' });
    expect(bad.statusCode).toBe(400);
    expect((await req('POST', '/api/exercises', coach, { name: '  ' })).statusCode).toBe(400);
  });

  it('"kopiraj u moju": kopija je izmenjiva, original se skriva iz liste, druga kopija se ne pravi', async () => {
    const admin = await makeAdmin(ctx);
    const coach = await makeApprovedCoach(ctx);
    const shared = await createExercise(admin, {
      name: 'Lat Pulldown',
      muscles: ['LATS'],
      equipment: 'CABLE',
      shared: true,
    });

    const c1 = await req('POST', `/api/exercises/${shared.id}/copy`, coach);
    expect(c1.statusCode).toBe(201);
    expect(c1.json()).toMatchObject({
      name: 'Lat Pulldown',
      source: 'MINE',
      editable: true,
      muscles: ['LATS'],
    });
    const c2 = await req('POST', `/api/exercises/${shared.id}/copy`, coach);
    expect(c2.statusCode).toBe(200);
    expect(c2.json().id).toBe(c1.json().id);

    const all = (await req('GET', '/api/exercises', coach)).json().items as Exercise[];
    expect(all).toHaveLength(1);
    expect(all[0]!.id).toBe(c1.json().id);
    const sharedOnly = (await req('GET', '/api/exercises?source=SHARED', coach)).json().items as Exercise[];
    expect(sharedOnly[0]).toMatchObject({ id: shared.id, myCopyId: c1.json().id });

    // Svoje vežbe se ne kopiraju.
    expect((await req('POST', `/api/exercises/${c1.json().id}/copy`, coach)).statusCode).toBe(403);
  });

  it('arhiviranje i filteri', async () => {
    const coach = await makeApprovedCoach(ctx);
    const e = await createExercise(coach, { name: 'Goblet Squat', muscles: ['QUADS'], pattern: 'SQUAT' });
    await createExercise(coach, { name: 'Hammer Curl', muscles: ['BICEPS'], pattern: 'ISOLATION' });

    expect(names((await req('GET', '/api/exercises?q=gob', coach)).json().items)).toEqual(['Goblet Squat']);
    expect(names((await req('GET', '/api/exercises?muscle=BICEPS', coach)).json().items)).toEqual([
      'Hammer Curl',
    ]);
    expect(names((await req('GET', '/api/exercises?pattern=SQUAT', coach)).json().items)).toEqual([
      'Goblet Squat',
    ]);

    expect((await req('POST', `/api/exercises/${e.id}/archive`, coach)).json().archived).toBe(true);
    expect(names((await req('GET', '/api/exercises', coach)).json().items)).toEqual(['Hammer Curl']);
    expect(names((await req('GET', '/api/exercises?archived=true', coach)).json().items)).toEqual([
      'Goblet Squat',
    ]);
    await req('POST', `/api/exercises/${e.id}/unarchive`, coach);
    expect((await req('GET', '/api/exercises', coach)).json().items).toHaveLength(2);
  });
});

describe('šabloni treninga', () => {
  async function setup() {
    const admin = await makeAdmin(ctx);
    const coach = await makeApprovedCoach(ctx);
    const bench = await createExercise(admin, { name: 'Bench Press', shared: true });
    const dip = await createExercise(admin, { name: 'Chest Dip', shared: true });
    const own = await createExercise(coach, { name: 'Moj potisak', videoUrl: 'https://youtu.be/xyz' });
    const body: SaveWorkoutBody = {
      name: 'Push A',
      focuses: ['PUSH', 'UPPER'],
      blocks: [
        { title: 'Aktivacija', items: [{ exercises: [{ exerciseId: own.id, prescription: '2 × 15' }] }] },
        {
          title: 'Glavni deo',
          items: [
            { exercises: [{ exerciseId: bench.id, prescription: '4 × 6 @ RPE 8' }] },
            {
              note: 'bez odmora između',
              exercises: [
                { exerciseId: own.id, prescription: '3 × 10' },
                { exerciseId: dip.id, prescription: '3 × max' },
              ],
            },
          ],
        },
        { title: 'Završnica', items: [] },
      ],
    };
    return { admin, coach, bench, dip, own, body };
  }

  it('čuva blokove, stavke i superset redom; lista ima brojače', async () => {
    const { coach, body } = await setup();
    const created = await req('POST', '/api/workouts', coach, body);
    expect(created.statusCode, created.body).toBe(201);
    const w = created.json();
    expect(w.blocks.map((b: { title: string }) => b.title)).toEqual([
      'Aktivacija',
      'Glavni deo',
      'Završnica',
    ]);
    const superset = w.blocks[1].items[1];
    expect(superset.note).toBe('bez odmora između');
    expect(
      superset.exercises.map((e: { exercise: { name: string }; prescription: string }) => [
        e.exercise.name,
        e.prescription,
      ]),
    ).toEqual([
      ['Moj potisak', '3 × 10'],
      ['Chest Dip', '3 × max'],
    ]);
    expect(w.blocks[0].items[0].exercises[0].exercise.videoUrl).toBe('https://youtu.be/xyz');

    const list = (await req('GET', '/api/workouts', coach)).json().items;
    expect(list).toEqual([
      expect.objectContaining({
        name: 'Push A',
        blockCount: 3,
        exerciseCount: 4,
        focuses: ['PUSH', 'UPPER'],
      }),
    ]);
  });

  it('izmena zamenjuje sadržaj; duplikat; arhiva; brisanje', async () => {
    const { coach, body, bench } = await setup();
    const w = (await req('POST', '/api/workouts', coach, body)).json();
    const put = await req('PUT', `/api/workouts/${w.id}`, coach, {
      name: 'Push A v2',
      blocks: [{ title: 'Sve', items: [{ exercises: [{ exerciseId: bench.id, prescription: '5 × 5' }] }] }],
    });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toMatchObject({ name: 'Push A v2', focuses: [], blocks: [{ title: 'Sve' }] });
    expect(await ctx.db.workoutBlock.count()).toBe(1);

    const copy = await req('POST', `/api/workouts/${w.id}/duplicate`, coach, { name: 'Kopija – Push A v2' });
    expect(copy.statusCode).toBe(201);
    expect(copy.json().blocks[0].items[0].exercises[0].prescription).toBe('5 × 5');

    await req('POST', `/api/workouts/${w.id}/archive`, coach);
    expect(
      (await req('GET', '/api/workouts', coach)).json().items.map((x: { name: string }) => x.name),
    ).toEqual(['Kopija – Push A v2']);
    expect((await req('GET', '/api/workouts?archived=true', coach)).json().items).toHaveLength(1);

    expect((await req('DELETE', `/api/workouts/${w.id}`, coach)).statusCode).toBe(200);
    expect((await req('GET', `/api/workouts/${w.id}`, coach)).statusCode).toBe(404);
  });

  it('tuđe vežbe i tuđi šabloni nisu dostupni; klijent nema pristup šablonima', async () => {
    const { coach, body } = await setup();
    const other = await makeApprovedCoach(ctx, 'Drugi');
    const client = await makeLinkedClient(ctx, coach);
    const w = (await req('POST', '/api/workouts', coach, body)).json();

    const stolen = await req('POST', '/api/workouts', other, body);
    expect(stolen.statusCode).toBe(400);
    expect(stolen.json().error.code).toBe('EXERCISE_NOT_AVAILABLE');
    expect((await req('GET', `/api/workouts/${w.id}`, other)).statusCode).toBe(404);
    expect((await req('PUT', `/api/workouts/${w.id}`, other, { name: 'x', blocks: [] })).statusCode).toBe(
      404,
    );
    expect((await req('GET', '/api/workouts', client)).statusCode).toBe(403);
  });

  it('arhivirana vežba ostaje u šablonu (označena)', async () => {
    const { coach, body, own } = await setup();
    const w = (await req('POST', '/api/workouts', coach, body)).json();
    await req('POST', `/api/exercises/${own.id}/archive`, coach);
    const again = (await req('GET', `/api/workouts/${w.id}`, coach)).json();
    expect(again.blocks[0].items[0].exercises[0].exercise).toMatchObject({
      name: 'Moj potisak',
      archived: true,
    });
  });

  it('validacija: superset do 6 vežbi, stavka mora imati vežbu', async () => {
    const { coach, bench } = await setup();
    const empty = await req('POST', '/api/workouts', coach, {
      name: 'X',
      blocks: [{ title: 'B', items: [{ exercises: [] }] }],
    });
    expect(empty.statusCode).toBe(400);
    const seven = Array.from({ length: 7 }, () => ({ exerciseId: bench.id }));
    expect(
      (
        await req('POST', '/api/workouts', coach, {
          name: 'X',
          blocks: [{ title: 'B', items: [{ exercises: seven }] }],
        })
      ).statusCode,
    ).toBe(400);
  });
});
