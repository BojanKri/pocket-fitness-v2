import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * Faza 6 (gotovo kad): "dan trenera" i "dan klijenta" na 360 / 390 / 768 px.
 * Svaki test pravi svog (novog) trenera i klijenta preko API-ja, pa su testovi nezavisni
 * od seed podataka i od drugih projekata koji rade paralelno.
 */
const API = 'http://localhost:3000/api';
const TZ = 'Europe/Belgrade';
const PASSWORD = 'demo12345';

type Who = { token: string; id: string; email: string; name: string };

async function call<T = unknown>(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  who?: Who,
  data?: object,
) {
  const r = await request.fetch(`${API}${path}`, {
    method,
    headers: who ? { authorization: `Bearer ${who.token}` } : {},
    ...(data ? { data } : {}),
  });
  expect(r.ok(), `${method} ${path}: ${r.status()} ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
}

async function register(request: APIRequestContext, body: Record<string, unknown>): Promise<Who> {
  const r = await call<{ accessToken: string; user: { id: string } }>(
    request,
    'POST',
    '/auth/register',
    undefined,
    {
      password: PASSWORD,
      locale: 'sr',
      timezone: TZ,
      ...body,
    },
  );
  return { token: r.accessToken, id: r.user.id, email: String(body['email']), name: String(body['name']) };
}

const localDate = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
};

/** Novi trener (odobren) + klijent povezan pozivnicom + današnja sesija, check-in i plan ishrane. */
async function setupPair(request: APIRequestContext, tag: string) {
  const stamp = `${tag}-${Date.now()}`;
  const coach = await register(request, {
    role: 'COACH',
    name: `Trener ${stamp}`,
    email: `e2e-coach-${stamp}@pocket.local`,
  });
  const admin = await call<{ accessToken: string; user: { id: string } }>(
    request,
    'POST',
    '/auth/login',
    undefined,
    {
      email: 'admin@pocket.local',
      password: process.env['SEED_ADMIN_PASSWORD'] ?? 'admin12345',
    },
  );
  const adminWho: Who = { token: admin.accessToken, id: admin.user.id, email: '', name: '' };
  await call(request, 'POST', `/admin/coach-requests/${coach.id}/approve`, adminWho);
  const invite = await call<{ code: string }>(request, 'POST', '/coach/invites', coach, {
    forName: 'Klijent',
  });
  const client = await register(request, {
    role: 'CLIENT',
    name: `Klijent ${tag}`,
    email: `e2e-client-${stamp}@pocket.local`,
    inviteCode: invite.code,
  });
  await call(request, 'POST', '/me/client-profile/skip-onboarding', client);

  // Današnji termin (za 3 h) i sutrašnji (za zahtev za pomeranje).
  const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
  const [today] = (
    await call<{ items: { id: string }[] }>(request, 'POST', '/sessions', coach, {
      clientIds: [client.id],
      type: 'IN_PERSON',
      date: localDate(0),
      startAt: inHours(3),
      durationMin: 60,
      title: `Snaga ${tag}`,
    })
  ).items;
  const [tomorrow] = (
    await call<{ items: { id: string }[] }>(request, 'POST', '/sessions', coach, {
      clientIds: [client.id],
      type: 'IN_PERSON',
      date: localDate(1),
      startAt: inHours(26),
      durationMin: 60,
      title: `Kardio ${tag}`,
    })
  ).items;

  const checkin = await call<{ id: string; questions: { key: string }[] }>(
    request,
    'POST',
    '/checkins/assignments',
    coach,
    {
      clientId: client.id,
      name: `Dnevni ${tag}`,
      questions: [{ type: 'SCALE', label: 'Energija danas' }],
      recurrence: 'DAILY',
      intervalDays: null,
      weekdays: [],
      startDate: localDate(0),
      endDate: null,
    },
  );

  const oats = (await call<{ items: { id: string }[] }>(request, 'GET', '/foods?q=Ovsene', coach)).items[0]!;
  await call(request, 'POST', '/meal-plans', coach, {
    clientId: client.id,
    name: `Plan ${tag}`,
    variants: [
      {
        name: 'Svaki dan',
        kind: 'ANY',
        targets: { kcal: 2000, protein: 140, carbs: 220, fat: 60 },
        meals: [
          { name: 'Doručak', options: [{ items: [{ foodId: oats.id, amount: 100 }] }] },
          { name: 'Ručak', options: [{ items: [{ foodId: oats.id, amount: 50 }] }] },
        ],
      },
    ],
  });
  return { coach, client, today: today!.id, tomorrow: tomorrow!.id, checkin, tag };
}

async function newPage(
  browser: Browser,
  info: { project: { use: { viewport?: { width: number; height: number } | null } } },
) {
  const viewport = info.project.use.viewport ?? { width: 390, height: 844 };
  const ctx = await browser.newContext({ locale: 'sr-RS', timezoneId: TZ, viewport, hasTouch: true });
  return ctx.newPage();
}

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Prijavi se' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

const active = (page: Page) => page.locator('.ion-page:not(.ion-page-hidden)').last();
const ring = async (page: Page) => Number(await active(page).locator('.ring__value').innerText());
const tagOf = (name: string) => name.replace(/^[a-z]+-/, '');

test('dan klijenta: Danas → obrok jednim dodirom, voda, check-in, trening', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const p = await setupPair(request, `k${tagOf(info.project.name)}`);
  const k = await newPage(browser, info);
  await login(k, p.client.email);
  await k.waitForURL(/\/c\/today/);

  // Današnji trening, check-in i plan su na Danas.
  await expect(active(k).getByText(`Snaga ${p.tag}`)).toBeVisible();
  await expect(active(k).locator('a.checkin')).toContainText(`Dnevni ${p.tag}`);
  await expect(active(k).getByText('Plan za danas: Svaki dan')).toBeVisible();
  expect(await ring(k)).toBe(0);

  // Obrok iz plana jednim dodirom (i poništavanje).
  const breakfast = active(k).getByRole('button', { name: 'Unesi obrok: Doručak' });
  await breakfast.click();
  await expect(active(k).getByRole('button', { name: 'Poništi unos: Doručak' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect.poll(() => ring(k)).toBeGreaterThan(300);
  const afterMeal = await ring(k);

  // Voda +250 (ostaje posle osvežavanja).
  await active(k).getByRole('button', { name: '+250 ml' }).click();
  await expect(active(k).getByText('250 ml')).toBeVisible();

  // Check-in sa Danas.
  await active(k).locator('a.checkin').click();
  await k.waitForURL(/\/fill$/);
  await active(k).getByRole('radio', { name: '8' }).click();
  await active(k).getByRole('button', { name: 'Dalje' }).click();
  await active(k).getByRole('button', { name: 'Pošalji' }).click();
  await expect(k.getByText('Check-in je poslat treneru')).toBeVisible();

  await k.goto('/c/today');
  await expect(active(k).locator('a.checkin')).toHaveCount(0);
  await expect(active(k).getByText('250 ml')).toBeVisible();
  expect(await ring(k)).toBe(afterMeal);

  // Trening se otvara sa Danas.
  await active(k).getByText(`Snaga ${p.tag}`).click();
  await k.waitForURL(/\/sessions\/[0-9a-f-]{36}$/);
  await expect(active(k).getByRole('heading', { name: `Snaga ${p.tag}` })).toBeVisible();
});

test('dan trenera: traži pažnju, vremenska linija, profil klijenta sa napomenama', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const p = await setupPair(request, `t${tagOf(info.project.name)}`);
  // Klijent: poslao check-in i traži pomeranje sutrašnjeg termina.
  const instance = (await call<{ open: { id: string }[] }>(request, 'GET', '/checkins/my', p.client))
    .open[0]!;
  await call(request, 'PUT', `/checkins/instances/${instance.id}/answers`, p.client, {
    answers: { [p.checkin.questions[0]!.key]: 6 },
  });
  await call(request, 'POST', `/sessions/${p.tomorrow}/reschedule-requests`, p.client, {
    date: localDate(2),
    message: 'Može prekosutra?',
  });

  const c = await newPage(browser, info);
  await login(c, p.coach.email);
  await c.waitForURL(/\/t\/today/);
  const attention = active(c).locator('section').filter({ hasText: 'Traži pažnju' });
  await expect(attention.getByText(`Zahtev za pomeranje: ${p.client.name}`)).toBeVisible();
  await expect(attention.getByText(`${p.client.name} je poslao/la check-in`)).toBeVisible();

  // Vremenska linija: današnji termin sa vremenom i oznakom "sledeće".
  const timeline = active(c).locator('ol.timeline');
  await expect(timeline.getByText(`${p.client.name} · Snaga ${p.tag}`)).toBeVisible();
  await expect(timeline.getByText('sledeće')).toBeVisible();

  // Otvoren odgovor nestaje iz "traži pažnju".
  await attention.getByText(`${p.client.name} je poslao/la check-in`).click();
  await c.waitForURL(/\/checkins\/responses\//);
  await expect(active(c).getByText('6 / 10')).toBeVisible();
  await c.goto('/t/today');
  await expect(active(c).getByText(`Zahtev za pomeranje: ${p.client.name}`)).toBeVisible();
  await expect(active(c).getByText(`${p.client.name} je poslao/la check-in`)).toHaveCount(0);

  // Prihvatanje zahteva ga skida sa liste.
  await active(c).getByText(`Zahtev za pomeranje: ${p.client.name}`).click();
  await c.waitForURL(/\/sessions\//);
  await active(c).getByRole('button', { name: 'Prihvati' }).click();
  await expect(active(c).getByText('Može prekosutra?')).toHaveCount(0);
  await c.goto('/t/today');
  await expect(active(c).getByText('Sve je pod kontrolom – ništa ne čeka na tebe.')).toBeVisible();

  // Profil klijenta: napomene, treninzi, ishrana, check-in.
  await c.goto('/t/clients');
  await active(c).getByText(p.client.name).click();
  await c.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
  await expect(active(c).locator('.stats')).toBeVisible();
  await active(c).locator('#notes').fill('Voli jutarnje termine.');
  await active(c).getByRole('button', { name: 'Sačuvaj' }).click();
  await expect(c.getByText('Napomene su sačuvane')).toBeVisible();
  await c.reload();
  await expect(active(c).locator('#notes')).toHaveValue('Voli jutarnje termine.');

  await active(c).getByRole('radio', { name: 'Treninzi' }).click();
  await expect(active(c).getByText(`${p.client.name} · Snaga ${p.tag}`)).toBeVisible();
  await active(c).getByRole('radio', { name: 'Ishrana' }).click();
  await expect(active(c).locator('pf-macro-summary')).toBeVisible();
  await expect(active(c).getByText(`Plan ${p.tag}`)).toBeVisible();
  await active(c).getByRole('radio', { name: 'Check-in' }).click();
  await expect(active(c).getByText(`Dnevni ${p.tag}`)).toBeVisible();
  await expect(c).toHaveURL(/tab=checkins/);
});
