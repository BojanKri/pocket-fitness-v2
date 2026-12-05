import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Faza 4 (gotovo kad): klijent jednim dodirom unese obrok iz plana i vidi napredak ka cilju;
 * trener vidi dnevne makroe klijenta. Plus: ručni unos namirnice i trenerov builder plana.
 * Svaki projekat radi na svom danu u prošlosti da se paralelna pokretanja ne sudaraju.
 */
async function newPage(browser: Browser, width: number): Promise<Page> {
  const ctx = await browser.newContext({ locale: 'sr-RS', viewport: { width, height: 844 }, hasTouch: true });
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
const ringValue = async (page: Page) => Number(await active(page).locator('.ring__value').innerText());

async function goBack(page: Page, days: number) {
  for (let i = 0; i < days; i++) {
    const before = await active(page).locator('.day-nav .pf-h3').innerText();
    await active(page).getByRole('button', { name: 'Prethodni dan' }).click();
    await expect(active(page).locator('.day-nav .pf-h3')).not.toHaveText(before);
  }
  await expect(active(page).locator('.ring__value')).toBeVisible();
}

test('klijent jednim dodirom unosi obrok iz plana, vidi napredak; trener vidi iste makroe', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const width = info.project.name.includes('360') ? 360 : 390;
  const daysBack = width === 360 ? 4 : 5;

  // Klijentkinja: dan u prošlosti, čisto stanje za prvi obrok.
  const k = await newPage(browser, width);
  await login(k, 'mina@pocket.local');
  await k.goto('/c/nutrition');
  await expect(active(k).getByText('Plan za danas')).toBeVisible();
  await goBack(k, daysBack);
  const breakfast = active(k).locator('article.meal').first();
  if (await breakfast.getByRole('button', { name: 'Uneto' }).isVisible()) {
    await breakfast.getByRole('button', { name: 'Uneto' }).click();
    await expect(breakfast.getByRole('button', { name: 'Dodaj u dnevnik' })).toBeVisible();
  }
  const before = await ringValue(k);
  const mealKcal = Number(await breakfast.locator('.pf-between strong').first().innerText());
  expect(mealKcal).toBeGreaterThan(0);

  // Jedan dodir → uneto, prsten raste za kalorije obroka.
  await breakfast.getByRole('button', { name: 'Dodaj u dnevnik' }).click();
  await expect(breakfast.getByRole('button', { name: 'Uneto' })).toBeVisible();
  await expect.poll(() => ringValue(k)).toBe(before + mealKcal);
  await expect(active(k).locator('.sum')).toContainText(/Preostalo|Preko cilja/);

  // Ručni unos: Večera → "Jaje (celo)" → porcija "1 jaje".
  await active(k).getByRole('button', { name: 'Dodaj namirnicu' }).click();
  const modal = k.locator('ion-modal').last();
  await modal.getByRole('button', { name: 'Večera', exact: true }).click();
  await modal.locator('input[type=search]').fill('jaje');
  await modal.getByRole('button', { name: /Jaje \(celo\)/ }).click();
  await modal.getByRole('button', { name: '1 jaje' }).click();
  await modal.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(k.getByText('Dodato u dnevnik')).toBeVisible();
  await expect(active(k).locator('.group').filter({ hasText: 'Večera' })).toContainText('Jaje (celo)');
  const clientTotal = await ringValue(k);
  expect(clientTotal).toBeGreaterThan(before + mealKcal);

  // Trener: Klijenti → Mina (profil) → Ishrana → Dnevnik ishrane, isti dan → isti zbir.
  const c = await newPage(browser, width);
  await login(c, 'marko@pocket.local');
  await c.goto('/t/clients');
  await active(c).getByText('Mina Marković').click();
  await c.waitForURL(/\/clients\/[0-9a-f-]{36}(\?.*)?$/);
  await active(c).getByRole('radio', { name: 'Ishrana' }).click();
  await active(c)
    .getByRole('link', { name: /Dnevnik ishrane/ })
    .click();
  await c.waitForURL(/\/clients\/[^/]+\/nutrition$/);
  await expect(active(c).getByText('Pregled dnevnika klijenta')).toBeVisible();
  await goBack(c, daysBack);
  await expect.poll(() => ringValue(c)).toBe(clientTotal);
  await expect(active(c).locator('article.meal').first().getByText('Uneto')).toBeVisible();
  await expect(active(c).getByRole('button', { name: 'Dodaj namirnicu' })).toHaveCount(0);

  // Poništavanje (ponovni dodir) vraća prsten.
  await breakfast.getByRole('button', { name: 'Uneto' }).click();
  await expect.poll(() => ringValue(k)).toBe(clientTotal - mealKcal);
});

test('trener sastavlja plan ishrane (varijanta, obrok, namirnica) i briše ga', async ({ browser }, info) => {
  test.setTimeout(120_000);
  const width = info.project.name.includes('360') ? 360 : 390;
  const name = `E2E plan ${width} ${Date.now()}`;
  const c = await newPage(browser, width);
  await login(c, 'marko@pocket.local');
  await c.goto('/t/clients');
  await active(c).getByText('Ana Savić').click();
  await c.waitForURL(/\/clients\/[0-9a-f-]{36}(\?.*)?$/);
  await active(c).getByRole('radio', { name: 'Ishrana' }).click();
  await active(c).getByRole('link', { name: 'Planovi ishrane' }).click();
  await c.waitForURL(/\/clients\/[^/]+\/meal-plans$/);
  await active(c).getByRole('link', { name: 'Novi plan' }).first().click();
  await c.waitForURL(/\/meal-plans\/new/);

  await active(c).locator('#pname').fill(name);
  // Obrok sa podrazumevanim nazivom (Doručak).
  await active(c).getByRole('button', { name: '+ Dodaj obrok' }).click();
  await c.locator('ion-alert').getByRole('button', { name: 'Sačuvaj' }).click();
  await expect(active(c).locator('article.meal')).toHaveCount(1);
  await active(c).locator('article.meal').getByRole('button', { name: 'Namirnica' }).click();
  const modal = c.locator('ion-modal').last();
  await modal.locator('input[type=search]').fill('ovsene');
  await modal.getByRole('button', { name: /Ovsene pahuljice/ }).click();
  await modal.locator('#amt').fill('80');
  await modal.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(active(c).locator('article.meal')).toContainText('Ovsene pahuljice');
  await expect(active(c).locator('article.meal')).toContainText('80 g');

  await active(c).getByRole('button', { name: 'Sačuvaj' }).click();
  await expect(c.getByText('Plan je dodeljen klijentu')).toBeVisible();
  await c.waitForURL(/\/meal-plans\/[0-9a-f-]{36}$/);
  await expect(active(c).getByText('Aktivan')).toBeVisible();

  // Brisanje (čišćenje).
  await active(c).getByRole('button', { name: 'Radnje sa planom' }).click();
  await c.locator('ion-action-sheet').getByRole('button', { name: 'Obriši' }).click();
  await c.locator('ion-alert').getByRole('button', { name: 'Obriši' }).click();
  await expect(c.getByText('Plan je obrisan')).toBeVisible();
  await c.waitForURL(/\/meal-plans$/);
  await expect(active(c).getByText(name)).toHaveCount(0);
});

test('trener vodi svoju ishranu: Danas → Moja ishrana → namirnica, voda, sopstveni cilj', async ({
  browser,
}, info) => {
  test.setTimeout(90_000);
  const width = info.project.name.includes('360') ? 360 : 390;
  const daysBack = width === 360 ? 6 : 7;

  const c = await newPage(browser, width);
  await login(c, 'marko@pocket.local');
  await c.goto('/t/today');
  await active(c)
    .getByRole('link', { name: /Moja ishrana/ })
    .click();
  await c.waitForURL(/\/my-nutrition$/);
  await expect(active(c).getByText('Moja ishrana')).toBeVisible();
  // Trener nema plan ni podsetnik – samo dnevnik.
  await expect(active(c).getByText('Plan za danas')).toHaveCount(0);
  await expect(active(c).getByText('Jutarnji podsetnik')).toHaveCount(0);

  // Sopstveni cilj važi od danas → prsten pokazuje "/ kcal". (Oba projekta dele Marka, pa 2700 ili 2750.)
  const kcal = width === 360 ? '2700' : '2750';
  await active(c).getByRole('button', { name: 'Postavi cilj' }).click();
  const inputs = c.locator('ion-alert input');
  for (const [i, v] of [kcal, '180', '300', '80'].entries()) await inputs.nth(i).fill(v);
  await c.locator('ion-alert').getByRole('button', { name: 'Sačuvaj' }).click();
  await expect(active(c).locator('.ring__unit')).toContainText(/\/ 27(00|50)/);

  await goBack(c, daysBack);
  const before = await ringValue(c);

  // Ručni unos: Ručak → "Jaje (celo)" → porcija "1 jaje".
  await active(c).getByRole('button', { name: 'Dodaj namirnicu' }).click();
  const modal = c.locator('ion-modal').last();
  await modal.getByRole('button', { name: 'Ručak', exact: true }).click();
  await modal.locator('input[type=search]').fill('jaje');
  await modal.getByRole('button', { name: /Jaje \(celo\)/ }).click();
  await modal.getByRole('button', { name: '1 jaje' }).click();
  await modal.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(c.getByText('Dodato u dnevnik')).toBeVisible();
  await expect(active(c).locator('.group').filter({ hasText: 'Ručak' })).toContainText('Jaje (celo)');
  await expect.poll(() => ringValue(c)).toBeGreaterThan(before);

  // Voda +250 ml.
  const water = active(c).locator('.water strong');
  const ml = parseInt(await water.innerText(), 10);
  await active(c).getByRole('button', { name: '+250 ml' }).click();
  await expect(water).toHaveText(`${ml + 250} ml`);
});
