// `node scripts/screens.mjs` – snimci ekrana glavnih tokova na 390 px (dev stek mora da radi).
// Snimci idu u .data/screens. Ispisuje greške iz konzole browsera.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from './lib/env.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:4200';
const out = join(dataDir, 'screens');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const errors = [];
/** ONLY=4 / 5 / 6 → samo snimci te faze (ONLY=0 → faze 1–3). */
const phase = (n) => !process.env.ONLY || process.env.ONLY === String(n);

async function session({ dark = false, locale = 'sr-RS', width = 390 } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale,
    colorScheme: dark ? 'dark' : 'light',
  });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url()} → ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${page.url()} → ${e.message}`));
  return { ctx, page };
}

async function shot(page, name) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(out, `${name}.png`) });
  console.log(`✓ ${name}`);
}

async function login(page, email, password = 'demo12345') {
  await page.goto(`${BASE}/login`);
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.click('button[type=submit]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
}

// Gost
if (phase(0)) {
  const { ctx, page } = await session();
  await page.goto(`${BASE}/`);
  await page.waitForURL('**/welcome');
  await shot(page, '01-welcome');
  await page.goto(`${BASE}/invite/SARA2345`);
  await page.getByText('Marko Ilić').first().waitFor();
  await shot(page, '02-invite');
  await page.goto(`${BASE}/register`);
  await shot(page, '03-register-role');
  await page.getByText('Trener', { exact: true }).click();
  await shot(page, '04-register-coach');
  await page.goto(`${BASE}/login`);
  await page.click('button[type=submit]');
  await shot(page, '05-login-validation');
  await ctx.close();
}

// Trener
if (phase(0)) {
  const { ctx, page } = await session();
  await login(page, 'marko@pocket.local');
  await shot(page, '10-coach-today');
  await page.goto(`${BASE}/t/clients`);
  await page.getByText('Mina Marković').waitFor();
  await shot(page, '11-coach-clients');
  await page.goto(`${BASE}/invites?new=1`);
  await page.locator('#forName').waitFor();
  await page.fill('#forName', 'Jelena');
  await page.getByRole('button', { name: 'Napravi pozivnicu' }).click();
  await page.getByText('Pozivnica je spremna').waitFor();
  await shot(page, '12-invite-created');
  await page.goto(`${BASE}/t/profile`);
  await shot(page, '13-coach-profile');
  await ctx.close();
}

// Klijent bez trenera, onboarding
if (phase(0)) {
  const { ctx, page } = await session();
  await login(page, 'sara@pocket.local');
  await shot(page, '20-onboarding-1');
  await page.getByRole('button', { name: 'Dalje' }).click();
  await page.getByRole('button', { name: 'Dalje' }).click();
  await shot(page, '21-onboarding-goal');
  await ctx.close();
}

// Klijent sa trenerom (tamna tema)
if (phase(0)) {
  const { ctx, page } = await session({ dark: true });
  await login(page, 'mina@pocket.local');
  await shot(page, '30-client-today-dark');
  await page.goto(`${BASE}/c/profile`);
  await shot(page, '31-client-profile-dark');
  await ctx.close();
}

// Admin
if (phase(0)) {
  const { ctx, page } = await session({ locale: 'en-US' });
  await login(page, 'admin@pocket.local', process.env.SEED_ADMIN_PASSWORD ?? 'admin12345');
  await page.goto(`${BASE}/admin/coaches`);
  await page.getByText('Petar Jović').waitFor();
  await shot(page, '40-admin-requests-en');
  await page.goto(`${BASE}/notifications`);
  await shot(page, '41-notifications-en');
  await ctx.close();
}

// Biblioteka (Faza 2)
if (phase(0)) {
  const { ctx, page } = await session();
  await login(page, 'marko@pocket.local');
  await page.goto(`${BASE}/t/library`);
  await page.getByText('Push A — snaga').waitFor();
  await shot(page, '60-library-workouts');
  await page.getByRole('radio', { name: 'Vežbe' }).click();
  await page.getByText('Arnold Press').first().waitFor();
  await shot(page, '61-library-exercises');
  await page.getByRole('radio', { name: 'Treninzi' }).click();
  await page.getByText('Push A — snaga').click();
  await page.locator('section.block').first().waitFor();
  await shot(page, '62-builder');
  await page
    .locator('.ion-page:not(.ion-page-hidden) section.block')
    .nth(1)
    .locator('.item__main')
    .nth(1)
    .click();
  await page.locator('ion-modal.pf-sheet').getByText('Dodaj u superset').waitFor();
  await shot(page, '63-builder-item-sheet');
  await page.locator('ion-modal.pf-sheet').getByRole('button', { name: 'Gotovo' }).click();
  await page
    .locator('.ion-page:not(.ion-page-hidden) section.block')
    .first()
    .getByRole('button', { name: 'Vežba' })
    .click();
  await page.getByText('Izaberi vežbu').waitFor();
  await shot(page, '64-builder-picker');
  await ctx.close();
}
if (phase(0)) {
  const { ctx, page } = await session({ dark: true });
  await login(page, 'marko@pocket.local');
  await page.goto(`${BASE}/t/library`);
  await page.getByRole('radio', { name: 'Vežbe' }).click();
  await page.getByText('Arnold Press').first().click();
  await page.getByRole('button', { name: /Kopiraj u moje/ }).waitFor();
  await shot(page, '65-exercise-shared-dark');
  await ctx.close();
}

// Kalendar i sesije (Faza 3)
if (phase(0)) {
  const { ctx, page } = await session();
  await login(page, 'marko@pocket.local');
  await shot(page, '70-coach-today-sessions');
  await page.goto(`${BASE}/t/calendar`);
  await page.locator('.timeline').waitFor();
  await page.getByRole('radio', { name: 'Dan' }).click();
  await shot(page, '71-calendar-day');
  await page.getByRole('radio', { name: 'Agenda' }).click();
  await page.locator('.agenda-day').first().waitFor();
  await shot(page, '72-calendar-agenda');
  await page.locator('.month-btn').click();
  await page.locator('.month__day').first().waitFor();
  await shot(page, '73-calendar-month');
  await page.goto(`${BASE}/sessions/new`);
  await page.locator('.types').waitFor();
  await shot(page, '74-new-session');
  await page.goto(`${BASE}/t/calendar`);
  await page.getByRole('radio', { name: 'Agenda' }).click();
  await page
    .locator('.ion-page:not(.ion-page-hidden) .agenda-item')
    .filter({ hasText: 'Mina' })
    .first()
    .click();
  await page.getByText('Push A — snaga').first().waitFor();
  await shot(page, '75-session-detail-coach');
  await ctx.close();
}
if (phase(0)) {
  const { ctx, page } = await session({ dark: true });
  await login(page, 'mina@pocket.local');
  await shot(page, '76-client-today-dark');
  await page.goto(`${BASE}/c/training`);
  await page.locator('.agenda-day').first().waitFor();
  await shot(page, '77-client-training-dark');
  await page.locator('.ion-page:not(.ion-page-hidden) .agenda-item').first().click();
  await page.locator('.wblock').first().waitFor();
  await shot(page, '78-session-detail-client-dark');
  await ctx.close();
}

// Ishrana (Faza 4)
if (phase(4)) {
  const { ctx, page } = await session();
  await login(page, 'mina@pocket.local');
  await page.goto(`${BASE}/c/nutrition`);
  await page.getByText('Plan za danas').waitFor();
  await shot(page, '80-client-nutrition');
  const breakfast = page.locator('.ion-page:not(.ion-page-hidden) article.meal').first();
  if (await breakfast.getByRole('button', { name: 'Uneto' }).isVisible()) {
    await breakfast.getByRole('button', { name: 'Uneto' }).click(); // ponovljeno pokretanje: prvo poništi
  }
  await breakfast.getByRole('button', { name: 'Dodaj u dnevnik' }).click();
  await breakfast.getByRole('button', { name: 'Uneto' }).waitFor();
  await shot(page, '81-client-meal-logged');
  await page.getByRole('button', { name: 'Dodaj namirnicu' }).click();
  await page.getByText('Izaberi namirnicu').waitFor();
  await shot(page, '82-food-picker');
  await page.locator('ion-modal input[type=search]').fill('jaje');
  await page.locator('ion-modal .pf-row').first().click();
  await page.locator('#amt').waitFor();
  await shot(page, '83-amount-form');
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/c/nutrition`);
  await page.getByRole('link', { name: 'Ceo plan' }).click();
  await page.locator('article.meal').first().waitFor();
  await shot(page, '84-plan-client');
  await ctx.close();
}
if (phase(4)) {
  const { ctx, page } = await session();
  await login(page, 'marko@pocket.local');
  await page.goto(`${BASE}/t/clients`);
  await page.getByText('Mina Marković').click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}(\?.*)?$/);
  await page.locator('.ion-page:not(.ion-page-hidden)').getByRole('radio', { name: 'Ishrana' }).click();
  await page
    .locator('.ion-page:not(.ion-page-hidden)')
    .getByRole('link', { name: 'Planovi ishrane' })
    .click();
  await page.getByText('Plan – mišićna masa').waitFor();
  await shot(page, '85-coach-plans');
  await page.getByText('Plan – mišićna masa').click();
  await page.locator('section.targets').waitFor();
  await shot(page, '86-plan-builder');
  await page.mouse.wheel(0, 900);
  await shot(page, '87-plan-builder-scrolled');
  await page.goto(`${BASE}/t/clients`);
  await page.getByText('Mina Marković').click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}(\?.*)?$/);
  await page.locator('.ion-page:not(.ion-page-hidden)').getByRole('radio', { name: 'Ishrana' }).click();
  await page
    .locator('.ion-page:not(.ion-page-hidden)')
    .getByRole('link', { name: /Dnevnik ishrane/ })
    .click();
  await page.locator('pf-macro-summary').waitFor();
  await shot(page, '88-coach-client-day');
  await page.goto(`${BASE}/t/library`);
  await page.getByRole('radio', { name: 'Namirnice' }).click();
  await page.locator('pf-food-list .pf-row').first().waitFor();
  await shot(page, '89-library-foods');
  await page.goto(`${BASE}/foods/new`);
  await page.locator('#nameEn').waitFor();
  await shot(page, '90-food-new');
  await ctx.close();
}

// Check-in (Faza 5)
if (phase(5)) {
  const { ctx, page } = await session();
  await login(page, 'mina@pocket.local');
  await page.goto(`${BASE}/c/checkin`);
  await page.getByText('Za popunjavanje').waitFor();
  await shot(page, '100-client-checkins');
  await page.locator('.ion-page:not(.ion-page-hidden) a.open').last().click();
  await page.locator('.scale button').first().waitFor();
  await shot(page, '101-fill-scale');
  await page.locator('.scale button').nth(7).click();
  await page.getByRole('button', { name: 'Dalje' }).click();
  await page.locator('.scale button').nth(6).click();
  await page.getByRole('button', { name: 'Dalje' }).click();
  await page.locator('.number input').fill('63.4');
  await shot(page, '102-fill-number');
  await page.getByRole('button', { name: 'Dalje' }).click();
  await page.locator('.choices button').first().click();
  await shot(page, '103-fill-choice');
  await page.getByRole('button', { name: 'Dalje' }).click();
  await page.getByRole('button', { name: 'Preskoči' }).click();
  await page.getByText('Pregled pre slanja').waitFor();
  await shot(page, '104-fill-review');
  await ctx.close();
}
if (phase(5)) {
  const { ctx, page } = await session();
  await login(page, 'marko@pocket.local');
  await page.goto(`${BASE}/t/clients`);
  await page.getByText('Mina Marković').click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}(\?.*)?$/);
  await page.locator('.ion-page:not(.ion-page-hidden)').getByRole('radio', { name: 'Check-in' }).click();
  await page.getByText('Dnevni check-in').first().waitFor();
  await shot(page, '105-coach-client-checkins');
  await page.getByText('Dnevni check-in').first().click();
  await page.locator('.stats').waitFor();
  await shot(page, '106-assignment-answers');
  await page.getByRole('radio', { name: 'Trend' }).click();
  await page.locator('pf-trend-chart svg').first().waitFor();
  await page
    .locator('pf-trend-chart svg')
    .first()
    .hover({ position: { x: 200, y: 60 } });
  await shot(page, '107-assignment-trend');
  await page.getByRole('radio', { name: 'Odgovori' }).click();
  await page
    .locator('.ion-page:not(.ion-page-hidden) .pf-list .pf-row')
    .filter({ hasText: 'Poslato' })
    .first()
    .click();
  await page.locator('.qa').first().waitFor();
  await shot(page, '108-response-coach');
  await page.goto(`${BASE}/t/clients`);
  await page.getByText('Ana Savić').click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}(\?.*)?$/);
  await page.locator('.ion-page:not(.ion-page-hidden)').getByRole('radio', { name: 'Check-in' }).click();
  await page.locator('.ion-page:not(.ion-page-hidden)').getByRole('link', { name: 'Dodeli' }).first().click();
  await page.getByText('Iz šablona').waitFor();
  await page.getByRole('button', { name: 'Dnevni check-in' }).click();
  await shot(page, '109-assign');
  await page.mouse.wheel(0, 2000);
  await shot(page, '110-assign-schedule');
  await page.goto(`${BASE}/t/library`);
  await page.getByRole('radio', { name: 'Check-in' }).click();
  await page.getByText('Nedeljni pregled').waitFor();
  await shot(page, '111-library-checkin-templates');
  await ctx.close();
}

// Danas i profil klijenta (Faza 6)
for (const dark of [false, true]) {
  if (!phase(6)) break;
  const sfx = dark ? '-dark' : '';
  const { ctx, page } = await session({ dark });
  await login(page, 'marko@pocket.local');
  await page.getByText('Traži pažnju').waitFor();
  await page.waitForTimeout(500);
  await shot(page, `120-coach-today${sfx}`);
  await page.mouse.wheel(0, 800);
  await shot(page, `121-coach-today-timeline${sfx}`);
  await page.goto(`${BASE}/t/clients`);
  await page.getByText('Mina Marković').click();
  await page.locator('.stats').waitFor();
  await shot(page, `122-client-profile${sfx}`);
  if (!dark) {
    await page.mouse.wheel(0, 900);
    await shot(page, '123-client-profile-notes');
    for (const [tab, name] of [
      ['Treninzi', '124-client-profile-training'],
      ['Ishrana', '125-client-profile-nutrition'],
      ['Check-in', '126-client-profile-checkins'],
    ]) {
      await page.locator('.ion-page:not(.ion-page-hidden)').getByRole('radio', { name: tab }).click();
      await page.waitForTimeout(600);
      await page.mouse.wheel(0, -2000);
      await shot(page, name);
    }
  }
  await ctx.close();
}
for (const dark of [false, true]) {
  if (!phase(6)) break;
  const sfx = dark ? '-dark' : '';
  const { ctx, page } = await session({ dark });
  await login(page, 'mina@pocket.local');
  await page.locator('pf-macro-summary').waitFor();
  await shot(page, `127-client-today${sfx}`);
  await page.mouse.wheel(0, 900);
  await shot(page, `128-client-today-nutrition${sfx}`);
  await ctx.close();
}
if (phase(6)) {
  const { ctx, page } = await session({ width: 768 });
  await login(page, 'marko@pocket.local');
  await page.getByText('Traži pažnju').waitFor();
  await shot(page, '129-coach-today-768');
  await ctx.close();
}

await browser.close();
if (errors.length) {
  console.log(`\nGreške u konzoli (${errors.length}):`);
  for (const e of [...new Set(errors)]) console.log(`  ${e}`);
} else {
  console.log('\nBez grešaka u konzoli.');
}
