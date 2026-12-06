import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Trening (korak A): trener propisuje serije u šablonu → klijent upisuje urađene serije
 * (popunjeno unapred, tajmer odmora) i ocenjuje trening → trener vidi plan, urađeno i ocenu.
 * Svaki projekat koristi svog klijenta (360 → Ana, 390 → Luka).
 */
async function newPage(browser: Browser, width: number): Promise<Page> {
  const ctx = await browser.newContext({
    locale: 'sr-RS',
    timezoneId: 'Europe/Belgrade',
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
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(new Date());

test('propisane serije → klijent upisuje serije i ocenu → trener vidi', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const width = info.project.name.includes('360') ? 360 : 390;
  const client =
    width === 360
      ? { email: 'ana@pocket.local', name: 'Ana Savić' }
      : { email: 'luka@pocket.local', name: 'Luka Petrović' };
  const stamp = `${width}-${Date.now()}`;
  const workoutName = `E2E Snaga ${stamp}`;
  const title = `E2E serije ${stamp}`;

  // 1. Trener: šablon sa propisanim serijama (4 × 8 @ 60 kg, RPE 8, odmor 1:30).
  const c = await newPage(browser, width);
  await login(c, 'marko@pocket.local');
  await c.goto('/workouts/new');
  await c.locator('#wname').fill(workoutName);
  await c.getByRole('button', { name: /Dodaj osnovne blokove/ }).click();
  await c
    .locator('section.block')
    .filter({ hasText: 'Glavni deo' })
    .getByRole('button', { name: 'Vežba' })
    .click();
  const picker = c.locator('ion-modal').filter({ hasText: 'Izaberi vežbu' });
  await picker.getByRole('searchbox').fill('Barbell Bench Press');
  await picker
    .getByRole('button', { name: /Barbell Bench Press/ })
    .first()
    .click();
  const editor = c.locator('ion-modal.pf-sheet');
  await editor.getByRole('button', { name: '4 × 8', exact: true }).click();
  await expect(editor.getByRole('group', { name: 'Serije' }).locator('output')).toHaveText('4');
  const kg = editor.getByLabel('Kg', { exact: true });
  await kg.fill('60');
  await kg.blur();
  await editor.getByLabel('RPE').selectOption('8');
  await editor.getByLabel('Odmor').selectOption('90');
  await editor.locator('#rx0').fill('pauza na grudima');
  await editor.getByRole('button', { name: 'Gotovo' }).click();
  await expect(editor).toBeHidden();
  const main = active(c).locator('section.block').filter({ hasText: 'Glavni deo' });
  await expect(main.getByText('4 × 8 @ 60 kg · RPE 8 · odmor 1:30')).toBeVisible();
  await expect(main.getByText('pauza na grudima')).toBeVisible();
  await c.getByRole('button', { name: 'Sačuvaj' }).click();
  await expect(c).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);

  // 2. Trener zakazuje samostalni trening za danas.
  await c.goto(`/sessions/new?date=${today()}`);
  await c.getByRole('button', { name: client.name }).click();
  await c.getByRole('radio', { name: 'Samostalni', exact: true }).click();
  await c.getByText('Bez tačnog vremena (ceo dan)').click();
  await c.getByRole('button', { name: 'Dalje' }).click();
  await c.getByText(workoutName).click();
  await c.locator('#stitle').fill(title);
  await c.getByRole('button', { name: 'Dalje' }).click();
  await c.getByRole('button', { name: 'Zakaži' }).click();
  await expect(c.getByText('Zakazano sesija: 1')).toBeVisible();

  // 3. Klijent otvara trening: 4 serije, unapred popunjeno 8 × 60.
  const k = await newPage(browser, width);
  await login(k, client.email);
  await k.goto('/notifications');
  await active(k)
    .getByText(new RegExp(`zakazao/la trening: ${title}`))
    .first()
    .click();
  const page = active(k);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByText('4 × 8 @ 60 kg')).toBeVisible();
  const sets = page.getByRole('group', { name: 'Serije: Barbell Bench Press' });
  await expect(sets.getByRole('checkbox')).toHaveCount(4);
  await expect(sets.getByLabel('Ponavljanja, serija 1')).toHaveValue('8');
  await expect(sets.getByLabel('Kg, serija 1')).toHaveValue('60');

  // Serija 1 → tajmer odmora (1:30) → preskoči.
  await sets.getByRole('checkbox', { name: 'Serija 1 urađena' }).click();
  const timer = k.getByRole('timer');
  await expect(timer).toContainText(/1:(30|29|28)/);
  await timer.getByRole('button', { name: 'Preskoči' }).click();
  await expect(timer).toBeHidden();

  // Serija 2: 7 ponavljanja sa 62,5 kg; serije 3 i 4 kako je propisano → vežba je urađena.
  await sets.getByLabel('Ponavljanja, serija 2').fill('7');
  await sets.getByLabel('Kg, serija 2').fill('62,5');
  await sets.getByRole('checkbox', { name: 'Serija 2 urađena' }).click();
  await sets.getByRole('checkbox', { name: 'Serija 3 urađena' }).click();
  await sets.getByRole('checkbox', { name: 'Serija 4 urađena' }).click();
  await expect(sets.getByRole('checkbox', { name: 'Serija 4 urađena' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByRole('checkbox', { name: 'Urađeno: Barbell Bench Press' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await timer.getByRole('button', { name: 'Preskoči' }).click();

  // 4. Završava trening i ocenjuje ga.
  await page.getByRole('button', { name: 'Završi trening' }).click();
  await expect(k.getByText('Trening je završen')).toBeVisible();
  const fb = page.locator('section.fb');
  await expect(fb.getByRole('heading', { name: 'Kako je prošao trening?' })).toBeVisible();
  await expect(fb.getByRole('button', { name: 'Pošalji ocenu' })).toBeDisabled();
  await fb
    .getByRole('radiogroup', { name: /Koliko je bilo teško/ })
    .getByRole('radio', { name: '8' })
    .click();
  await fb.getByRole('radio', { name: 'Dobro' }).click();
  await fb.getByLabel('Trajanje (nije obavezno)').fill('50');
  await fb.getByRole('textbox', { name: 'Napomena za trenera' }).fill('Druga serija teška');
  await fb.getByRole('button', { name: 'Pošalji ocenu' }).click();
  await expect(k.getByText('Ocena je poslata treneru')).toBeVisible();
  await expect(fb).toContainText('8/10');
  await expect(fb.getByRole('button', { name: 'Izmeni ocenu' })).toBeVisible();

  // 5. Trener: notifikacija o oceni → plan, urađeno i ocena.
  await c.goto('/notifications');
  const note = active(c).getByText(`${client.name} je ocenio/la trening: ${title} (težina 8/10)`);
  await expect(note).toBeVisible();
  await note.click();
  const cp = active(c);
  await expect(cp.getByRole('heading', { name: title })).toBeVisible();
  await expect(cp.getByText('4 × 8 @ 60 kg')).toBeVisible();
  await expect(cp.locator('.done-line')).toHaveText('Urađeno: 8 × 60 · 7 × 62,5 · 8 × 60 · 8 × 60 kg');
  const cfb = cp.locator('section.fb');
  await expect(cfb.getByRole('heading', { name: 'Ocena klijenta' })).toBeVisible();
  await expect(cfb).toContainText('8/10');
  await expect(cfb).toContainText('Dobro');
  await expect(cfb).toContainText('50 min');
  await expect(cfb).toContainText('Druga serija teška');
  // Trener ne menja ocenu i ne upisuje serije samostalnog treninga.
  await expect(cfb.getByRole('button')).toHaveCount(0);
  await expect(cp.getByRole('checkbox', { name: /^Serija/ })).toHaveCount(0);

  // 6. Trener: profil klijenta → Treninzi → Korišćene težine.
  const line = '60 × 8 · 62,5 × 7 · 60 × 8 · 60 × 8';
  await c.goto('/t/clients');
  await active(c).getByText(client.name).click();
  await c.waitForURL(/\/clients\/[0-9a-f-]{36}(\?.*)?$/);
  await active(c).getByRole('radio', { name: 'Treninzi' }).click();
  await active(c)
    .getByRole('link', { name: /Korišćene težine/ })
    .click();
  await c.waitForURL(/\/clients\/[0-9a-f-]{36}\/weights$/);
  const wp = active(c);
  await expect(wp.getByText(client.name)).toBeVisible();
  await expect(wp.getByRole('radio', { name: '4 ned.' })).toHaveAttribute('aria-checked', 'true');
  const bench = wp.getByRole('article', { name: 'Barbell Bench Press' });
  await expect(bench).toContainText(line);
  await expect(bench).toContainText(/Najviše: \d+(,\d+)? kg/);

  // 7. Zakazivanje istog treninga: "Poslednje težine" za tog klijenta.
  await c.goto(`/sessions/new?date=${today()}`);
  await c.getByRole('button', { name: client.name }).click();
  await c.getByRole('radio', { name: 'Samostalni', exact: true }).click();
  await c.getByText('Bez tačnog vremena (ceo dan)').click();
  await c.getByRole('button', { name: 'Dalje' }).click();
  await c.getByText(workoutName).click();
  const last = c.getByRole('region', { name: `Poslednje težine: ${client.name}` });
  await expect(last).toContainText('Plan: 4 × 8 @ 60 kg');
  await expect(last).toContainText(`Poslednje `);
  await expect(last).toContainText(line);

  // 8. Klijent: Trening → Moje težine.
  await k.goto('/c/training');
  await active(k)
    .getByRole('link', { name: /Moje težine/ })
    .click();
  await k.waitForURL(/\/my-weights$/);
  await expect(active(k).getByRole('article', { name: 'Barbell Bench Press' })).toContainText(line);
});
