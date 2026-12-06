# Pocket Fitness v2

Trener zakazuje treninge i planove ishrane, klijent na telefonu vidi šta danas trenira, jede i popunjava.
Plan i odluke: `../pocket-fitness/docs/PLAN-IZRADE.md`; analiza starog sistema: `../pocket-fitness/docs/ANALIZA-I-SPEC.md`.

## Struktura

```
apps/api            Fastify 5 + Prisma 7 (Postgres) + Zod
apps/web            Angular 22 + Ionic 9 PWA (zoneless, signali, Transloco EN/SR)
packages/contracts  Zod šeme i tipovi koje dele API i web
scripts/            lokalna baza (embedded-postgres) i `npm run dev`
.data/              lokalna baza, test baza i "poslati" mejlovi (nije u gitu)
```

## Pokretanje (lokalno, bez Docker-a i admin prava)

```bash
npm install
npm run dev          # baza + migracije (+ seed pri prvom startu) + API + web
```

- **Aplikacija: http://localhost:4200** (na telefonu kao PWA posle tunela – Faza 1/7)
- API: http://localhost:3000/api · Swagger: http://localhost:3000/api/docs (web ga zove preko proxy-ja `/api`)
- Lokalni mejlovi (reset lozinke): http://localhost:3000/api/dev/mailbox
- `apps/api/.env` se pravi iz `.env.example` pri prvom pokretanju.

Ostale komande:

| Komanda                                                 | Šta radi                                                                                                   |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `npm run db`                                            | samo lokalni Postgres (port 54329)                                                                         |
| `npm run db:reset`                                      | briše lokalnu bazu, migracije + seed                                                                       |
| `npm run db:migrate`                                    | nova migracija posle izmene `schema.prisma` (baza mora da radi)                                            |
| `npm test`                                              | API testovi (zasebna test baza, port 54339) + web unit testovi (Vitest)                                    |
| `npm run e2e`                                           | Playwright e2e na 360 i 390 px (dev stek mora da radi)                                                     |
| `npm run screens`                                       | snimci glavnih ekrana u `.data/screens`                                                                    |
| `npm run icons`                                         | PWA ikonice (PNG) iz `apps/web/public/icons/*.svg`                                                         |
| `npm run preview`                                       | produkcioni build sa service worker-om na http://localhost:4300 (Web Push radi samo ovde, ne u `ng serve`) |
| `npm run tunnel`                                        | privremeni HTTPS link za test na telefonu (javni režim bez /api/dev i /api/docs; Ctrl+C gasi)              |
| `npm run lint` · `npm run format` · `npm run typecheck` | kvalitet koda                                                                                              |

## Demo nalozi (seed)

| Nalog                                              | Lozinka                         | Uloga                                        |
| -------------------------------------------------- | ------------------------------- | -------------------------------------------- |
| admin@pocket.local                                 | `SEED_ADMIN_PASSWORD` iz `.env` | trener + admin                               |
| marko@pocket.local                                 | demo12345                       | trener (klijenti Mina, Luka, Ana; 3 šablona) |
| petar@pocket.local                                 | demo12345                       | trener koji čeka odobrenje                   |
| sara@pocket.local                                  | demo12345                       | klijent bez trenera; pozivnica `SARA2345`    |
| mina@ · luka@ · ana@ · jovan@ · ivana@pocket.local | demo12345                       | klijenti                                     |

## Web – struktura

```
apps/web/src/app/
  core/      api (tipizirani klijent iz @pf/contracts), auth (sesija, interceptor, guard-ovi), i18n, theme, platform (mreža, instalacija, deljenje), notifications
  ui/        dizajn sistem: icon, avatar, empty-state, segmented, field-error, password-input, brand, offline-banner
  features/  auth, invite, client, coach, admin, profile, notifications, shared (tabovi, "uskoro")
apps/web/src/styles/  _tokens.scss (boje/tema iz dizajna), _base.scss (Ionic), _components.scss (pf-btn, pf-card, pf-list…)
apps/web/public/i18n/ sr.json, en.json
```

## Biblioteka treninga

- Vežbe: zajednička biblioteka (ownerId = null, održava admin) + trenerove; klijent vidi zajedničke i vežbe svog trenera, samo za čitanje.
- "Kopiraj u moju" pravi trenerovu kopiju zajedničke vežbe; originalna se tada ne prikazuje duplo.
- Šablon: blokovi → stavke → vežbe (2+ vežbe u stavci = superset).
- Propisivanje po vežbi (`target`, JSON): ponavljanja (ili raspon / max) ili vreme, broj serija, kg, RPE, odmor, tempo; iste za sve serije ili različite po seriji (zagrevanje). Slobodan tekst (`prescription`) je napomena. Stari tekst tipa „4 × 8 @ 60 kg“ se pri otvaranju u sastavljaču sam pretvara u serije (`library/target.ts`).
- Video je samo link; web ugrađuje YouTube (nocookie), Vimeo, Loom i Dailymotion, sve ostalo prikazuje kao link.
- e2e upisuje test podatke ("E2E …") u lokalnu bazu; `npm run db:reset` vraća čist seed.

## Sesije (kalendar)

- Tipovi: uživo, online uživo (link za poziv), samostalni. Jedan klijent po sesiji; zakazivanje za više klijenata pravi više sesija.
- Pravila statusa su u `apps/api/src/modules/sessions/rules.ts` (čiste funkcije + testovi); API vraća `can` za svaku sesiju.
- Sesija čuva kopiju treninga (izmena šablona ne menja zakazane sesije); vežbe imaju stabilne ključeve za čekiranje.
- Dnevnik serija (`SessionSetLog`): `PUT /api/sessions/:id/sets` – upisuje klijent, kod uživo/online i trener (`can.logSets`). Kad su upisane sve propisane serije, vežba se sama čekira. Detalj sesije vraća `sets` i `previous` („prošli put“: ista vežba iz poslednje ranije sesije klijenta).
- Ocena posle treninga: `PUT /api/sessions/:id/feedback` (klijent, posle završetka) – težina 1–10, osećaj 1–5, trajanje, napomena; trener dobija `SESSION_FEEDBACK` samo prvi put.
- Web: serije su unapred popunjene (propisano → prošli put), upis je jedan dodir; posle serije tajmer odmora (propisani ili 90 s, vibracija na kraju).
- Korišćene težine (`sessions/weights.ts`): `GET /api/sessions/weights?clientId&from` – po vežbi treninzi sa upisanim serijama (od najnovijeg); `GET /api/sessions/last-sets?clientId&exerciseIds` – poslednje serije po vežbi (kartica „Poslednje težine“ pri zakazivanju). Klijent vidi samo svoje (bez `clientId`), trener samo svoje klijente; otkazane sesije se ne računaju. Web: `/clients/:id/weights` (trener) i `/my-weights` (klijent), period 4 ned. / 8 ned. / 3 mes. / sve.
- Poslovi svakog minuta (`sessions/jobs.ts`): samostalni posle 23:59 → propušteno, podsetnik klijentu 30 min pre, treneru "Označi ishod" 24 h posle.

## Ishrana

- Namirnice: zajednička baza (ownerId = null, EN + SR naziv, `prisma/seed-data/foods.ts`) + trenerove + lične klijentove. Vrednosti su na 100 g / 100 ml; UH bez vlakana.
- Plan ishrane: varijante dana → obroci → opcije → namirnice, čuvano kao JSON sa stabilnim ključevima (`nutrition/plan-service.ts`); namirnice se razrešavaju pri čitanju. Klijent ima najviše jedan aktivan plan.
- Varijanta dana: izabrana → TRAINING ako klijent tog dana ima sesiju → REST → prva.
- Cilj: cilj trenera → cilj varijante iz aktivnog plana → sopstveni cilj klijenta.
- Unos u dnevnik čuva kopiju vrednosti (izmena namirnice ili plana ne menja istoriju). „Dodaj u dnevnik“ iz plana je jedan dodir; ponovni dodir poništava.
- Jutarnji podsetnik: `nutrition/jobs.ts` (u minutnom poslu sesija), u zoni klijenta, samo uz aktivan plan.
- Trener vodi i svoju ishranu (`/my-nutrition`, ulaz sa Danas i iz Profila): `/api/nutrition/*` bez `clientId` = sopstveni dan (dnevnik, voda, sopstveni cilj, „Kopiraj juče“); bez plana i podsetnika. Sa `clientId` trener dan klijenta samo gleda.

## Check-in

- Šablon (trener) → dodela klijentu sa rasporedom (svaki dan / na N dana / dani u nedelji, početak + opcioni kraj). Dodela ima svoju kopiju pitanja; poslat odgovor čuva pitanja na koja je odgovoreno.
- Pravila (`checkins/rules.ts`): rok do 23:59 → 2 dana „kasni“ → propušteno, u zoni klijenta; status se računa pri čitanju.
- Instance se prave do „danas“ (`ensureInstances` – minutni posao i pri čitanju). Pauza ne pravi propuštene: nastavak kreće od danas.
- Trend: `GET /api/checkins/assignments/:id/trend` – serije za skalu i broj, po ključu pitanja.
- Jutarnji podsetnik: `checkins/jobs.ts`; lokalno ga okida `POST /api/dev/run-checkin-jobs` (e2e).
- Napredak (samo trener): `GET /api/checkins/assignments/:id/progress` – svi rokovi do danas sa statusom i odgovorima; uklonjena pitanja sa odgovorima ostaju (`removed`), opcije su unija po ključu (`mergeQuestions`). Grupisanje po danima / nedeljama (pon–ned) / mesecima, prosek, učestalost izbora, promena i poređenje dva perioda su na webu (`checkins/progress-utils.ts`); podrazumevani prikaz prema rasporedu. Ulaz: profil klijenta → Check-in → „Napredak“ (`/checkins/:id?tab=progress`).
- PDF napretka pravi se u pregledaču (`checkins/progress-pdf.ts`, pdfmake + Roboto). `apps/web/scripts/vendor.mjs` (pokreću ga `dev` i `build`) kopira biblioteku u `public/vendor/pdfmake` (nije u gitu) – učitava se tek na klik i ne ulazi u prefetch service worker-a. Na telefonu se nudi deljenje, inače preuzimanje.

## Danas i profil klijenta

- Trener: `GET /api/coach/attention` – zahtevi za pomeranje, sesije bez ishoda, novi check-in odgovori (`coachSeenAt`), klijenti neaktivni 3+ dana (`User.lastActiveAt`, osvežava se u `authenticate` najviše na 10 min).
- Profil klijenta: `GET /api/coach/clients/:id` (profil, statistika 30 dana, aktivni plan) i `PUT …/notes` (privatne napomene na vezi trener–klijent).
- Web čita resurse preko `valueOf(resource)` (`ui/resource.ts`) – `resource.value()` baca grešku kad je resurs u stanju greške.
- e2e: `tablet-768` projekat pokreće samo `phase6.spec.ts`; taj spec pravi novog trenera i klijenta preko API-ja (u lokalnoj bazi ostaju `e2e-…@pocket.local` nalozi – `npm run db:reset` ih briše).

## Notifikacije

- In-app: tabela `Notification`; `notify()` posle upisa radi `pg_notify`, pa se isporuka dešava tek posle commit-a.
- Uživo: `/api/events` (Server-Sent Events); web se povezuje fetch-om sa tokenom i sam se ponovo povezuje.
- Web Push: VAPID ključevi u `apps/api/.env` (`npm run dev` ih generiše ako fale); tekst na jeziku primaoca; istekle pretplate se brišu.
- iPhone: push samo iz aplikacije dodate na početni ekran (iOS 16.4+).

## Test hosting (Render, besplatno)

Privremeno, za test sa nekoliko korisnika. Konfiguracija je u `render.yaml` (Blueprint): jedan web servis služi i aplikaciju i API, plus besplatna Postgres baza.

- **Build:** `npm ci --include=dev` → Prisma klijent → web (`ng build`) → API bundle (`apps/api/scripts/build.mjs`, esbuild).
- **Start:** `prisma migrate deploy` → `dist/seed-prod.js` (admin iz `SEED_ADMIN_*` + zajednička biblioteka, bez demo naloga) → `dist/server.js`.
- **Web:** API služi `WEB_DIR` (`plugins/web.ts`); sve što nije `/api` i nije fajl vraća `index.html`.
- **Push:** VAPID ključevi se generišu pri prvom startu i čuvaju u bazi (`SystemSetting`); kontakt je javni URL servisa.
- **Ograničenja besplatnog plana:** servis zaspi posle 15 min bez saobraćaja (buđenje ~1 min) → spoljni pinger na `/api/health` na 10 min; baza se briše 30 dana posle pravljenja; mejlovi se ne šalju (zaboravljena lozinka ne radi).

Prvo podizanje: Render → **New → Blueprint** → repozitorijum → uneti `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (min. 8 znakova), `SEED_ADMIN_NAME` → **Apply**. Svaki push na `main` ponovo pravi i podiže servis.

Lokalna provera produkcijskog build-a: `npm run build && npm run build -w @pf/api`, zatim `dist/server.js` sa `NODE_ENV=production` i `WEB_DIR`.

## Napomene

- npm 12 blokira install skripte; odobrene su samo potrebne (`allowScripts` u `package.json`).
- Lokalna baza se inicijalizuje u UTF-8 (podrazumevano na Windows-u je WIN1252, pa srpska slova ne bi radila).
- Parcijalni unique indeks "jedan aktivni trener po klijentu" je ručno dodat u prvu migraciju; Prisma ga ne dira.
