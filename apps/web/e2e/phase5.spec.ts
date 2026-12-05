import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Faza 5 (gotovo kad): dodela → podsetnik → popunjavanje → pregled i trend kod trenera.
 * Svaki projekat koristi svog klijenta (360 → Ana, 390 → Luka); dodela se na kraju završava.
 */
const TZ = 'Europe/Belgrade';

async function newPage(browser: Browser, width: number): Promise<Page> {
  const ctx = await browser.newContext({
    locale: 'sr-RS',
    timezoneId: TZ,
    viewport: { width, height: 844 },
    hasTouch: true,
  });
  return ctx.newPage();
}

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill('demo12345');
  await page.getByRole('button', { name: 'Prijavi se' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

const active = (page: Page) => page.locator('.ion-page:not(.ion-page-hidden)').last();
const nowHHmm = () =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());

test('dodela → podsetnik → popunjavanje → pregled, komentar i trend kod trenera', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(150_000);
  const width = info.project.name.includes('360') ? 360 : 390;
  const client =
    width === 360
      ? { email: 'ana@pocket.local', name: 'Ana Savić' }
      : { email: 'luka@pocket.local', name: 'Luka Petrović' };
  const title = `E2E check-in ${width} ${Date.now()}`;

  // 1. Trener dodeljuje upitnik iz šablona.
  const c = await newPage(browser, width);
  await login(c, 'marko@pocket.local');
  await c.goto('/t/clients');
  await active(c).getByText(client.name).click();
  await c.waitForURL(/\/clients\/[0-9a-f-]{36}(\?.*)?$/);
  await active(c).getByRole('radio', { name: 'Check-in' }).click();
  await active(c).getByRole('link', { name: 'Dodeli' }).first().click();
  await c.waitForURL(/\/checkins\/new/);
  await active(c).getByRole('button', { name: 'Dnevni check-in' }).click();
  await active(c).locator('#cname').fill(title);
  await active(c).locator('ion-buttons').getByRole('button', { name: 'Dodeli' }).click();
  await expect(c.getByText('Check-in je dodeljen klijentu')).toBeVisible();
  await c.waitForURL(/\/checkins\/[0-9a-f-]{36}$/);
  const assignmentUrl = new URL(c.url()).pathname;
  await expect(active(c).getByText('Aktivan')).toBeVisible();

  // 2. Klijent: notifikacija o dodeli.
  const k = await newPage(browser, width);
  await login(k, client.email);
  await k.goto('/notifications');
  await expect(active(k).getByText(`Marko Ilić ti je dodelio/la check-in: ${title}`)).toBeVisible();

  // 3. Podsetnik: klijent ga podesi na "sada", posao se pokrene → notifikacija stiže uživo.
  await k.goto('/c/checkin');
  await active(k)
    .getByRole('button', { name: /Jutarnji podsetnik za check-in/ })
    .click();
  await k.locator('ion-alert input[type=time]').fill(nowHHmm());
  await k.locator('ion-alert').getByRole('button', { name: 'Sačuvaj' }).click();
  await expect(k.getByText('Podsetnik je sačuvan')).toBeVisible();
  const run = await request.post('http://localhost:3000/api/dev/run-checkin-jobs', {
    data: { email: client.email },
  });
  expect(run.ok()).toBe(true);
  expect((await run.json()).sent).toBeGreaterThanOrEqual(1);
  await k.goto('/notifications');
  await expect(
    active(k)
      .getByText(/Check-in za popunjavanje: \d+/)
      .first(),
  ).toBeVisible();

  // 4. Popunjavanje: jedno pitanje po ekranu.
  await k.goto('/c/checkin');
  await active(k).locator('a.open').filter({ hasText: title }).click();
  await k.waitForURL(/\/fill$/);
  const next = () => active(k).getByRole('button', { name: 'Dalje' }).click();
  await expect(active(k).getByRole('button', { name: 'Dalje' })).toBeDisabled(); // obavezno
  await active(k).getByRole('radio', { name: '8' }).click();
  await next();
  await active(k).getByRole('radio', { name: '7' }).click();
  await next();
  await active(k).locator('.number input').fill('64.5');
  await next();
  await active(k).getByRole('radio', { name: 'Uglavnom' }).click();
  await next();
  await active(k).getByRole('button', { name: 'Preskoči' }).click();
  await expect(active(k).getByText('Pregled pre slanja')).toBeVisible();
  await expect(active(k).getByText('64,5 kg')).toBeVisible();
  await active(k).getByRole('button', { name: 'Pošalji' }).click();
  await expect(k.getByText('Check-in je poslat treneru')).toBeVisible();
  await expect(active(k).getByText('Poslato', { exact: true })).toBeVisible();

  // 5. Trener: notifikacija, pregled po danima, odgovor + komentar, trend.
  await c.goto('/notifications');
  await expect(active(c).getByText(`${client.name} je poslao/la check-in: ${title}`).first()).toBeVisible();
  await c.goto(assignmentUrl);
  await expect(active(c).locator('.stats')).toContainText('1poslato');
  await active(c).locator('.pf-list .pf-row').filter({ hasText: 'Poslato' }).first().click();
  await expect(active(c).getByText('Uglavnom')).toBeVisible();
  await active(c).locator('.composer textarea').fill('Bravo, samo tako!');
  await active(c).getByRole('button', { name: 'Pošalji' }).click();
  await expect(active(c).getByText('Bravo, samo tako!')).toBeVisible();
  await c.goto(assignmentUrl);
  await active(c).getByRole('radio', { name: 'Trend' }).click();
  await expect(active(c).locator('pf-trend-chart').filter({ hasText: 'Jutarnja težina' })).toContainText(
    '64,5 kg',
  );
  await expect(active(c).getByText('Trend se vidi posle bar dva odgovora.').first()).toBeVisible();

  // Klijent vidi komentar trenera.
  await k.reload();
  await expect(active(k).getByText('Bravo, samo tako!')).toBeVisible();

  // 6. Čišćenje: trener završava dodelu.
  await active(c).getByRole('button', { name: 'Radnje sa check-in-om' }).click();
  await c.locator('ion-action-sheet').getByRole('button', { name: 'Završi' }).click();
  await c.locator('ion-alert').getByRole('button', { name: 'Završi' }).click();
  await expect(c.getByText('Check-in je završen')).toBeVisible();
  await expect(active(c).getByText('Završen')).toBeVisible();
});

test('trend sa istorijom: grafik, krstić i prikaz kao tabela', async ({ browser }, info) => {
  test.skip(info.project.name !== 'mobile-390', 'zajednički seed podaci');
  const c = await newPage(browser, 390);
  await login(c, 'marko@pocket.local');
  await c.goto('/t/clients');
  await active(c).getByText('Mina Marković').click();
  await c.waitForURL(/\/clients\/[0-9a-f-]{36}(\?.*)?$/);
  await active(c).getByRole('radio', { name: 'Check-in' }).click();
  await active(c)
    .locator('.card')
    .filter({ hasText: 'Dnevni check-in' })
    .first()
    .locator('a.card__main')
    .click();
  await active(c).getByRole('radio', { name: 'Trend' }).click();
  const chart = active(c).locator('pf-trend-chart').filter({ hasText: 'Jutarnja težina' });
  const svg = chart.locator('svg');
  await expect(svg).toBeVisible();
  await svg.focus();
  await c.keyboard.press('ArrowLeft');
  await expect(chart.locator('.tip')).toBeVisible();
  await chart.getByRole('button', { name: 'Prikaži kao tabelu' }).click();
  await expect(chart.locator('table tbody tr')).not.toHaveCount(0);
});

test('napredak: profil klijenta → Napredak, dani/nedelje, poređenje i PDF', async ({ browser }, info) => {
  test.setTimeout(90_000);
  const width = info.project.name.includes('360') ? 360 : 390;
  const c = await newPage(browser, width);
  // Bez deljenja (telefon bi ponudio share sheet) – PDF se preuzima.
  await c.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true });
  });
  await login(c, 'marko@pocket.local');
  await c.goto('/t/clients');
  await active(c).getByText('Mina Marković').click();
  await c.waitForURL(/\/clients\/[0-9a-f-]{36}(\?.*)?$/);
  await active(c).getByRole('radio', { name: 'Check-in' }).click();
  await active(c)
    .locator('.card')
    .filter({ hasText: 'Dnevni check-in' })
    .first()
    .getByRole('link', { name: 'Napredak' })
    .click();
  await c.waitForURL(/\/checkins\/[0-9a-f-]{36}\?tab=progress$/);
  const page = active(c);
  await expect(page.getByRole('radio', { name: 'Napredak' })).toHaveAttribute('aria-checked', 'true');

  // Dnevni upitnik → podrazumevano po danima; propušten dan je označen.
  await expect(page.getByRole('radio', { name: 'Dani' })).toHaveAttribute('aria-checked', 'true');
  const grid = page.locator('table.grid');
  await expect(grid.getByRole('rowheader', { name: /Jutarnja težina/ })).toBeVisible();
  await expect(grid.locator('tr.fill')).toContainText('Propušteno');

  // Poređenje od početka do sada: težina ima razliku.
  const cmp = page.locator('.cmp');
  await expect(cmp.getByRole('columnheader', { name: 'Razlika' })).toBeVisible();
  await expect(cmp.locator('tr').filter({ hasText: 'Jutarnja težina' }).locator('td.diff')).toHaveText(
    /^([−+]\d+(,\d)?|0)$/,
  );

  // Po nedeljama: kolone su nedelje (pon–ned), popunjenost "x/y".
  await page.getByRole('radio', { name: 'Nedelje' }).click();
  await expect(grid.locator('thead th').nth(1)).toHaveText(/^\s*\d{1,2}\.\d{1,2}\.–\d{1,2}\.\d{1,2}\.\s*$/);
  await expect(grid.locator('tr.fill td').first()).toContainText('/');

  // PDF se preuzima.
  const download = c.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^napredak-mina-markovic-dnevni-check-in-\d{4}-\d{2}-\d{2}\.pdf$/);
  const path = await file.path();
  const { readFileSync } = await import('node:fs');
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(20_000);
});
