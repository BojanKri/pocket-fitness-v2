import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Faza 1 – "Gotovo kad": admin odobri trenera, trener pozove klijenta linkom,
 * klijent prođe onboarding, oba vide svoje tabove.
 */
const ADMIN = { email: 'admin@pocket.local', password: process.env.SEED_ADMIN_PASSWORD ?? 'admin12345' };

async function newPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ locale: 'sr-RS', viewport: { width: 390, height: 844 } });
  return ctx.newPage();
}

async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Prijavi se' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

test('trener → odobrenje → pozivnica → klijent → onboarding', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const id = `${Date.now()}-${info.project.name}`;
  const coach = { name: 'Test Trener', email: `trener-${id}@test.local`, password: 'lozinka123' };
  const client = { name: 'Test Klijent', email: `klijent-${id}@test.local`, password: 'lozinka123' };

  // 1. Trener se registruje i čeka odobrenje.
  const c = await newPage(browser);
  await c.goto('/register');
  await c.getByRole('button', { name: /^Trener/ }).click();
  await c.locator('#name').fill(coach.name);
  await c.locator('#email').fill(coach.email);
  await c.locator('#password').fill(coach.password);
  await c.locator('#headline').fill('Trener · Test');
  await c.getByRole('button', { name: 'Napravi nalog' }).click();
  await expect(c).toHaveURL(/\/pending$/);
  await expect(c.getByRole('heading', { name: 'Nalog čeka odobrenje' })).toBeVisible();

  // 2. Admin odobrava.
  const a = await newPage(browser);
  await login(a, ADMIN.email, ADMIN.password);
  await a.goto('/admin/coaches');
  const card = a.locator('article').filter({ hasText: coach.email });
  await card.getByRole('button', { name: 'Odobri' }).click();
  await expect(card).toHaveCount(0);

  // 3. Trener ulazi u aplikaciju i pravi pozivnicu.
  await c.getByRole('button', { name: 'Proveri ponovo' }).click();
  await expect(c).toHaveURL(/\/t\/today$/);
  await expect(c.locator('ion-tab-button').filter({ hasText: 'Kalendar' })).toBeVisible();
  await c.goto('/invites?new=1');
  await c.locator('#forName').fill(client.name);
  await c.getByRole('button', { name: 'Napravi pozivnicu' }).click();
  const link = (await c.getByText(/\/invite\/[A-Z0-9]{8}$/).textContent())!.trim();
  const code = link.split('/').pop()!;

  // 4. Klijent otvara link, pravi nalog i prolazi onboarding.
  const k = await newPage(browser);
  await k.goto(`/invite/${code}`);
  await expect(k.getByRole('heading', { name: new RegExp(`${coach.name} te poziva`) })).toBeVisible();
  await k.getByRole('link', { name: 'Napravi nalog' }).click();
  await expect(k.getByText(`Povezuješ se sa trenerom: ${coach.name}`)).toBeVisible();
  await k.locator('#name').fill(client.name);
  await k.locator('#email').fill(client.email);
  await k.locator('#password').fill(client.password);
  await k.getByRole('button', { name: 'Napravi nalog' }).click();
  await expect(k).toHaveURL(/\/onboarding$/);
  await k.locator('#birthDate').fill('1995-05-20');
  await k.getByText('Ženski').click();
  await k.getByRole('button', { name: 'Dalje' }).click();
  await k.locator('#heightCm').fill('168');
  await k.locator('#startWeightKg').fill('63.5');
  await k.getByRole('button', { name: 'Dalje' }).click();
  await k.getByText('Rekompozicija').click();
  await k.getByRole('button', { name: 'Dalje' }).click();
  await k.getByText('Srednji nivo').click();
  await k.getByRole('button', { name: 'Dalje' }).click();
  await k.locator('#allergies').fill('Kikiriki');
  await k.getByRole('button', { name: 'Završi' }).click();
  await expect(k).toHaveURL(/\/c\/today$/);
  await expect(k.getByText('Tvoj trener', { exact: true })).toBeVisible();
  await expect(k.getByText(coach.name, { exact: true })).toBeVisible();
  for (const tab of ['Danas', 'Trening', 'Ishrana', 'Check-in', 'Profil']) {
    await expect(k.locator('ion-tab-button').filter({ hasText: tab })).toBeVisible();
  }

  // 5. Trener vidi klijenta i notifikaciju.
  await c.goto('/t/clients');
  await expect(c.getByText(client.name, { exact: true })).toBeVisible();
  await c.goto('/notifications');
  await expect(c.getByText(`${client.name} je prihvatio/la tvoju pozivnicu`)).toBeVisible();

  // Podaci iz onboarding-a su sačuvani.
  await k.goto('/my-profile');
  await expect(k.locator('#heightCm')).toHaveValue('168');
  await expect(k.locator('#allergies')).toHaveValue('Kikiriki');
});

test('zaštita ruta: gost ide na prijavu, klijent ne vidi trenerove ekrane', async ({ page }) => {
  await page.goto('/t/clients');
  await expect(page).toHaveURL(/\/login\?next=/);
  await login(page, 'mina@pocket.local', 'demo12345');
  await expect(page).toHaveURL(/\/t\/clients$|\/c\/today$/);
  // ?next vodi na trenerovu rutu, ali guard vraća klijenta na njegov početni ekran.
  await expect(page).toHaveURL(/\/c\/today$/);
  await page.goto('/admin/coaches');
  await expect(page).toHaveURL(/\/c\/today$/);
});

test('notifikacija stiže uživo, bez osvežavanja (SSE)', async ({ browser }, info) => {
  test.setTimeout(90_000);
  const a = await newPage(browser);
  await login(a, ADMIN.email, ADMIN.password);
  await a.goto('/notifications');
  await expect(a.getByRole('heading', { name: 'Notifikacije' }).or(a.locator('ion-title'))).toBeVisible();

  const name = `Uživo ${info.project.name} ${Date.now()}`;
  const c = await newPage(browser);
  await c.goto('/register');
  await c.getByRole('button', { name: /^Trener/ }).click();
  await c.locator('#name').fill(name);
  await c.locator('#email').fill(`uzivo-${Date.now()}-${info.project.name}@test.local`);
  await c.locator('#password').fill('lozinka123');
  await c.getByRole('button', { name: 'Napravi nalog' }).click();
  await expect(c).toHaveURL(/\/pending$/);

  // Admin nije osvežavao stranicu: notifikacija se pojavljuje u listi (i kao toast).
  await expect(a.locator('.pf-list').getByText(`${name} traži nalog trenera`)).toBeVisible({
    timeout: 10_000,
  });
});
