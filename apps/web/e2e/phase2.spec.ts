import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Faza 2 – "Gotovo kad": trener na telefonu napravi šablon sa 3 bloka za < 2 minuta;
 * klijent pusti video vežbe.
 */
async function newPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({
    locale: 'sr-RS',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  return ctx.newPage();
}

async function login(page: Page, email: string, password = 'demo12345') {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Prijavi se' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

/** Vidljiva (aktivna) Ionic stranica – prethodne ostaju skrivene u DOM-u. */
const active = (page: Page) => page.locator('.ion-page:not(.ion-page-hidden)').last();

async function addExercise(page: Page, block: string, search: string, preset: string) {
  await page
    .locator('section.block')
    .filter({ hasText: block })
    .getByRole('button', { name: 'Vežba' })
    .click();
  const picker = page.locator('ion-modal').filter({ hasText: 'Izaberi vežbu' });
  await picker.getByRole('searchbox').fill(search);
  await picker
    .getByRole('button', { name: new RegExp(search, 'i') })
    .first()
    .click();
  const editor = page.locator('ion-modal.pf-sheet');
  await editor.getByRole('button', { name: preset, exact: true }).click();
  await editor.getByRole('button', { name: 'Gotovo' }).click();
  await expect(editor).toBeHidden();
}

test('trener: šablon sa 3 bloka i supersetom za manje od 2 minuta; klijent gleda video', async ({
  browser,
}, info) => {
  test.setTimeout(180_000);
  const stamp = `${Date.now()}-${info.project.name}`;
  const exName = `E2E Goblet ${stamp}`;
  const workoutName = `E2E Push ${stamp}`;

  const c = await newPage(browser);
  await login(c, 'marko@pocket.local');

  // Trener dodaje svoju vežbu sa video linkom.
  await c.goto('/exercises/new');
  await c.locator('#name').fill(exName);
  await c.getByRole('button', { name: 'Kvadriceps' }).click();
  await c.locator('#videoUrl').fill('https://youtu.be/AbCdEfGhIjK');
  await expect(c.locator('iframe[src*="youtube-nocookie.com/embed/AbCdEfGhIjK"]')).toBeAttached();
  await c.getByRole('button', { name: 'Sačuvaj' }).click();
  await expect(c).toHaveURL(/\/exercises\/[0-9a-f-]{36}$/);

  // Šablon: meri se vreme od otvaranja do sačuvanog šablona.
  const started = Date.now();
  await c.goto('/workouts/new');
  await c.locator('#wname').fill(workoutName);
  await c.getByRole('button', { name: 'Push', exact: true }).click();
  await c.getByRole('button', { name: /Dodaj osnovne blokove/ }).click();
  await expect(c.locator('section.block')).toHaveCount(3);

  await addExercise(c, 'Zagrevanje', 'Band Pull-Apart', '3 × 12');
  await addExercise(c, 'Glavni deo', 'Barbell Bench Press', '5 × 5');
  await addExercise(c, 'Glavni deo', 'Incline Dumbbell Press', '3 × 10');
  // Superset: druga vežba u istoj stavci.
  await c
    .locator('section.block')
    .filter({ hasText: 'Glavni deo' })
    .getByText('Incline Dumbbell Press')
    .click();
  const editor = c.locator('ion-modal.pf-sheet');
  await editor.getByRole('button', { name: 'Dodaj u superset' }).click();
  const picker = c.locator('ion-modal').filter({ hasText: 'Izaberi vežbu' });
  await picker.getByRole('searchbox').fill(exName);
  await picker.getByRole('button', { name: new RegExp(exName) }).click();
  await editor.getByRole('button', { name: '3 × max', exact: true }).last().click();
  await editor.getByRole('button', { name: 'Gotovo' }).click();
  await addExercise(c, 'Završnica', 'Triceps Pushdown', '3 × 12');

  await c.getByRole('button', { name: 'Sačuvaj' }).click();
  await expect(c).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
  const seconds = (Date.now() - started) / 1000;
  console.log(`[${info.project.name}] šablon sa 3 bloka sačuvan za ${seconds.toFixed(1)} s`);
  expect(seconds).toBeLessThan(120);

  const main = active(c).locator('section.block').filter({ hasText: 'Glavni deo' });
  await expect(main.getByText('Superset')).toBeVisible();
  await expect(main.getByText('3 × max')).toBeVisible();

  // Šablon je u biblioteci.
  await c.goto('/t/library');
  await expect(active(c).getByText(workoutName)).toBeVisible();
  await expect(active(c).getByText('Blokovi: 3 · Vežbe: 5').first()).toBeVisible();

  // Klijent (Mina, Markova klijentkinja) pušta video vežbe.
  const k = await newPage(browser);
  await login(k, 'mina@pocket.local');
  await k.goto('/c/training');
  await active(k).getByText('Biblioteka vežbi').click();
  await expect(k).toHaveURL(/\/exercises$/);
  await active(k).getByRole('searchbox').fill(exName);
  await active(k)
    .getByRole('button', { name: new RegExp(exName) })
    .click();
  await expect(k).toHaveURL(/\/exercises\/[0-9a-f-]{36}$/);
  await expect(active(k).locator('iframe[src*="youtube-nocookie.com/embed/AbCdEfGhIjK"]')).toBeVisible();
  await expect(active(k).getByText('Od trenera')).toBeVisible();
  // Klijent ne može da menja.
  await expect(active(k).getByRole('link', { name: 'Izmeni' })).toHaveCount(0);
});

test('nesačuvane izmene traže potvrdu pre izlaska', async ({ browser }) => {
  test.setTimeout(90_000);
  const c = await newPage(browser);
  await login(c, 'marko@pocket.local');
  await c.goto('/t/library');
  await expect(active(c).getByRole('heading', { name: 'Biblioteka' })).toBeVisible();
  await c.goto('/workouts/new');
  await expect(c.locator('#wname')).toBeVisible({ timeout: 20_000 });
  await c.locator('#wname').fill('Nesačuvano');
  await c.locator('ion-back-button').click();
  const alert = c.locator('ion-alert');
  await expect(alert.getByText('Izmene nisu sačuvane')).toBeVisible();
  await alert.getByRole('button', { name: 'Nastavi' }).click();
  await expect(c).toHaveURL(/\/workouts\/new$/);
});
