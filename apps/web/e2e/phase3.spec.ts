import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Faza 3: zakazivanje → klijent vidi uživo → zahtev za pomeranje → trener prihvata →
 * komentari uživo → čekiranje vežbi (trener vidi napredak).
 */
async function newPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({
    locale: 'sr-RS',
    viewport: { width: 390, height: 844 },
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
const isoDate = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('zakazivanje, zahtev za pomeranje, komentari i čekiranje – uživo između trenera i klijenta', async ({
  browser,
}, info) => {
  test.setTimeout(180_000);
  const title = `E2E sesija ${info.project.name} ${Date.now()}`;
  const c = await newPage(browser);
  const k = await newPage(browser);
  await login(c, 'marko@pocket.local');
  await login(k, 'mina@pocket.local');
  await k.goto('/notifications');

  // 1. Trener zakazuje: Mina, uživo, prekosutra, ceo dan, Push A.
  await c.goto(`/sessions/new?date=${isoDate(2)}`);
  await c.getByRole('button', { name: 'Mina Marković' }).click();
  await c.getByRole('radio', { name: 'Uživo', exact: true }).click();
  await c.getByText('Bez tačnog vremena (ceo dan)').click();
  await c.getByRole('button', { name: 'Dalje' }).click();
  await c.getByText('Push A — snaga').click();
  await c.locator('#stitle').fill(title);
  await c.getByRole('button', { name: 'Dalje' }).click();
  await expect(c.getByText('Mina Marković', { exact: true })).toBeVisible();
  await c.getByRole('button', { name: 'Zakaži' }).click();
  await expect(c.getByText('Zakazano sesija: 1')).toBeVisible();

  // 2. Klijentkinja vidi notifikaciju bez osvežavanja i otvara sesiju.
  const notif = active(k).getByText(new RegExp(`zakazao/la trening: ${title}`));
  await expect(notif).toBeVisible({ timeout: 15_000 });
  await notif.click();
  await expect(active(k).getByRole('heading', { name: title })).toBeVisible();

  // 3. Zahtev za pomeranje (uživo → ne može direktno).
  await active(k).getByRole('button', { name: 'Zatraži pomeranje' }).click();
  const sheet = k.locator('ion-modal.pf-sheet').filter({ hasText: 'Zatraži novi termin' });
  await sheet.locator('#wdate').fill(isoDate(3));
  await sheet.locator('#wmsg').fill('Može dan kasnije?');
  await sheet.getByRole('button', { name: 'Pošalji zahtev' }).click();
  await expect(active(k).getByText('Čeka se odgovor trenera')).toBeVisible();

  // 4. Trener: "Traži pažnju" → prihvata.
  await c.goto('/t/today');
  await expect(active(c).getByText('Zahtev za pomeranje: Mina Marković').first()).toBeVisible();
  // Paralelni testovi dele naloge – otvaramo baš ovu sesiju.
  await c.goto(new URL(k.url()).pathname);
  await expect(active(c).getByText('Može dan kasnije?')).toBeVisible();
  await active(c).getByRole('button', { name: 'Prihvati' }).click();
  await expect(active(c).getByText('Zahtev za pomeranje', { exact: true })).toHaveCount(0);

  // 5. Klijentkinjin ekran se osvežava sam: zahtev nestaje.
  await expect(active(k).getByText('Čeka se odgovor trenera')).toHaveCount(0, { timeout: 15_000 });

  // 6. Komentar uživo: klijentkinja piše, trener vidi bez osvežavanja.
  await active(k).getByRole('textbox', { name: 'Napiši komentar…' }).fill('Važi, hvala!');
  await active(k).getByRole('button', { name: 'Pošalji' }).click();
  await expect(active(c).getByText('Važi, hvala!')).toBeVisible({ timeout: 15_000 });

  // 7. Čekiranje (ceo dan u budućnosti → još nije dan treninga: čekiranje nije dozvoljeno).
  await expect(active(k).getByRole('checkbox')).toHaveCount(0);
});

test('trener: kalendar (dan/agenda), filter i mesečni izbor', async ({ browser }) => {
  test.setTimeout(90_000);
  const c = await newPage(browser);
  await login(c, 'marko@pocket.local');
  await c.goto('/t/calendar');
  await active(c).getByRole('radio', { name: 'Agenda' }).click();
  await expect(active(c).locator('.agenda-day').first()).toBeVisible();
  await active(c).locator('pf-chip-select').getByRole('button', { name: 'Samostalni', exact: true }).click();
  await expect(active(c).locator('.agenda-item').filter({ hasText: 'Luka Petrović' }).first()).toBeVisible();
  await active(c).locator('.month-btn').click();
  const month = c.locator('ion-modal.pf-sheet');
  await month.getByRole('button', { name: 'Danas' }).click();
  await expect(month).toBeHidden();
  await active(c).getByRole('radio', { name: 'Dan' }).click();
  await expect(active(c).locator('.timeline')).toBeVisible();
});

test('klijent čekira vežbu u današnjem treningu, trener vidi isti napredak', async ({ browser }, info) => {
  // Koristi zajedničku seed sesiju – jedna veličina ekrana je dovoljna (izbegava sudar paralelnih testova).
  test.skip(info.project.name !== 'mobile-390', 'shared seed data');
  test.setTimeout(90_000);
  const k = await newPage(browser);
  await login(k, 'mina@pocket.local');
  await active(k)
    .locator('pf-session-card')
    .filter({ hasText: 'Push A — snaga' })
    .first()
    .locator('a.card')
    .click();
  const box = active(k)
    .getByRole('checkbox', { name: /^Urađeno: / })
    .first();
  await expect(box).toBeVisible();
  const before = await box.getAttribute('aria-checked');
  await box.click();
  await expect(box).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
  const progress = (await active(k)
    .getByText(/^\d+\/\d+ urađeno$/)
    .first()
    .textContent())!.trim();

  const c = await newPage(browser);
  await login(c, 'marko@pocket.local');
  await c.goto(new URL(k.url()).pathname);
  await expect(active(c).getByText(progress).first()).toBeVisible();
  // Trener ne čekira vežbu umesto klijenta (uživo sme da upisuje serije).
  await expect(active(c).getByRole('checkbox', { name: /^Urađeno: / })).toHaveCount(0);
});
