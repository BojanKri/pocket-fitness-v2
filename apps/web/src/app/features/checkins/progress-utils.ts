import type { CheckinAnswer, CheckinProgress, CheckinSchedule, CheckinStatus } from '@pf/contracts';

/**
 * Napredak check-in-a: grupisanje odgovora po danima / nedeljama / mesecima, zbir po pitanju,
 * promena u odnosu na prethodni period i poređenje dva perioda. Čiste funkcije (testirano).
 */
export type Grain = 'day' | 'week' | 'month';
export const GRAINS: Grain[] = ['day', 'week', 'month'];

export type ProgressQuestion = CheckinProgress['questions'][number];
export type ProgressEntry = CheckinProgress['entries'][number];

/** Podrazumevani prikaz prema rasporedu upitnika. */
export function defaultGrain(s: Pick<CheckinSchedule, 'recurrence' | 'intervalDays' | 'weekdays'>): Grain {
  if (s.recurrence === 'DAILY') return 'day';
  if (s.recurrence === 'WEEKDAYS') return s.weekdays.length >= 3 ? 'day' : 'week';
  const n = s.intervalDays ?? 1;
  return n <= 3 ? 'day' : n <= 14 ? 'week' : 'month';
}

const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const DAY = 86_400_000;

/** Početak perioda: dan, ponedeljak te nedelje, prvi u mesecu. */
export function periodStart(date: string, grain: Grain): string {
  if (grain === 'day') return date;
  if (grain === 'month') return `${date.slice(0, 7)}-01`;
  const wd = new Date(utc(date)).getUTCDay() || 7;
  return fromUtc(utc(date) - (wd - 1) * DAY);
}

export function periodEnd(start: string, grain: Grain): string {
  if (grain === 'day') return start;
  if (grain === 'week') return fromUtc(utc(start) + 6 * DAY);
  const d = new Date(utc(start));
  return fromUtc(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
}

export interface Period {
  key: string;
  start: string;
  end: string;
  entries: ProgressEntry[];
  /** Rokovi u periodu (do danas). */
  due: number;
  submitted: number;
  late: number;
  missed: number;
  /** Još može da se pošalje (danas ili u roku za kašnjenje). */
  open: number;
}

/** Periodi koji imaju bar jedan rok, od najnovijeg ka najstarijem. */
export function buildPeriods(entries: ProgressEntry[], grain: Grain): Period[] {
  const map = new Map<string, Period>();
  for (const e of entries) {
    const start = periodStart(e.date, grain);
    let p = map.get(start);
    if (!p) {
      p = {
        key: start,
        start,
        end: periodEnd(start, grain),
        entries: [],
        due: 0,
        submitted: 0,
        late: 0,
        missed: 0,
        open: 0,
      };
      map.set(start, p);
    }
    p.entries.push(e);
    p.due++;
    if (e.status === 'SUBMITTED') {
      p.submitted++;
      if (e.late) p.late++;
    } else if (e.status === 'MISSED') p.missed++;
    else p.open++;
  }
  return [...map.values()].sort((a, b) => b.start.localeCompare(a.start));
}

export type Cell =
  | { kind: 'empty' }
  /** Broj ili skala: vrednost dana, odnosno prosek perioda; `delta` prema prethodnom periodu sa vrednošću. */
  | { kind: 'num'; value: number; n: number; delta: number | null }
  /** Izbor: opcije po broju izbora (opadajuće); `n` = broj odgovora u periodu. */
  | { kind: 'choice'; options: { key: string; label: string; count: number }[]; n: number }
  | { kind: 'text'; n: number; texts: { date: string; text: string; instanceId: string }[] };

const round1 = (x: number) => Math.round(x * 10) / 10;

const answerOf = (e: ProgressEntry, key: string): CheckinAnswer | undefined =>
  e.status === 'SUBMITTED' ? (e.answers?.[key] ?? undefined) : undefined;

/** Zbir jednog pitanja u periodu (bez promene – nju dodaje `buildTable`). */
export function cellOf(q: ProgressQuestion, p: Period): Cell {
  if (q.type === 'NUMBER' || q.type === 'SCALE') {
    const vals = p.entries.map((e) => answerOf(e, q.key)).filter((v): v is number => typeof v === 'number');
    if (!vals.length) return { kind: 'empty' };
    return {
      kind: 'num',
      value: round1(vals.reduce((s, v) => s + v, 0) / vals.length),
      n: vals.length,
      delta: null,
    };
  }
  if (q.type === 'TEXT') {
    const texts = p.entries.flatMap((e) => {
      const v = answerOf(e, q.key);
      return typeof v === 'string' && v.trim()
        ? [{ date: e.date, text: v.trim(), instanceId: e.instanceId }]
        : [];
    });
    return texts.length ? { kind: 'text', n: texts.length, texts } : { kind: 'empty' };
  }
  const counts = new Map<string, number>();
  let n = 0;
  for (const e of p.entries) {
    const v = answerOf(e, q.key);
    const keys = typeof v === 'string' ? [v] : Array.isArray(v) ? v : [];
    if (v === undefined || v === null) continue;
    n++;
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  if (!n) return { kind: 'empty' };
  const label = (k: string) => q.options.find((o) => o.key === k)?.label ?? '?';
  const order = (k: string) => q.options.findIndex((o) => o.key === k);
  const options = [...counts.entries()]
    .map(([key, count]) => ({ key, label: label(key), count }))
    .sort((a, b) => b.count - a.count || order(a.key) - order(b.key));
  return { kind: 'choice', options, n };
}

export interface ProgressTable {
  periods: Period[];
  rows: { q: ProgressQuestion; cells: Cell[] }[];
}

export function buildTable(progress: CheckinProgress, grain: Grain): ProgressTable {
  const periods = buildPeriods(progress.entries, grain);
  const rows = progress.questions.map((q) => {
    const cells = periods.map((p) => cellOf(q, p));
    // Promena: prema sledećem starijem periodu koji ima vrednost.
    let older: number | null = null;
    for (let i = cells.length - 1; i >= 0; i--) {
      const c = cells[i]!;
      if (c.kind !== 'num') continue;
      if (older !== null) c.delta = round1(c.value - older);
      older = c.value;
    }
    return { q, cells };
  });
  return { periods, rows };
}

/** Periodi sa bar jednim poslatim odgovorom – kandidati za poređenje. */
export const answeredPeriods = (t: ProgressTable) => t.periods.filter((p) => p.submitted > 0);

/** Podrazumevano poređenje: najstariji i najnoviji period sa odgovorima ("od početka do sada"). */
export function defaultCompare(t: ProgressTable): { from: string; to: string } | null {
  const ps = answeredPeriods(t);
  return ps.length >= 2 ? { from: ps.at(-1)!.key, to: ps[0]!.key } : null;
}

export interface CompareRow {
  q: ProgressQuestion;
  from: Cell;
  to: Cell;
  /** Samo za broj i skalu. */
  diff: number | null;
}

export function compare(t: ProgressTable, fromKey: string, toKey: string): CompareRow[] {
  const i = t.periods.findIndex((p) => p.key === fromKey);
  const j = t.periods.findIndex((p) => p.key === toKey);
  if (i < 0 || j < 0) return [];
  return t.rows.map(({ q, cells }) => {
    const from = cells[i]!;
    const to = cells[j]!;
    return {
      q,
      from,
      to,
      diff: from.kind === 'num' && to.kind === 'num' ? round1(to.value - from.value) : null,
    };
  });
}

/** Broj sa najviše jednom decimalom, lokalno (zarez u sr). */
export function fmtNum(x: number, lang: string): string {
  return new Intl.NumberFormat(lang === 'sr' ? 'sr-Latn' : 'en', { maximumFractionDigits: 1 }).format(x);
}

/** "+1,3" / "−0,4" / "0". */
export function fmtDelta(x: number, lang: string): string {
  if (x === 0) return '0';
  return `${x > 0 ? '+' : '−'}${fmtNum(Math.abs(x), lang)}`;
}

/** Tekst ćelije za tabelu i PDF. Dan: tačan odgovor; nedelja/mesec: prosek ili "Opcija 5/7". */
/** `maxOptions`: koliko najčešćih izbora (tabela 1, poređenje 2). */
export function cellText(c: Cell, grain: Grain, lang: string, maxOptions = 1): string {
  switch (c.kind) {
    case 'empty':
      return '—';
    case 'num':
      return fmtNum(c.value, lang);
    case 'text':
      return grain === 'day' ? c.texts[0]!.text : `${c.n} ×`;
    case 'choice':
      if (grain === 'day') return c.options.map((o) => o.label).join(', ');
      return c.options
        .slice(0, maxOptions)
        .map((o) => `${o.label} ${o.count}/${c.n}`)
        .join(' · ');
  }
}

const dm = (d: string) => `${+d.slice(8, 10)}.${+d.slice(5, 7)}.`;

/** Naslov kolone: "sub 5. dec" / "30.11.–6.12." / "dec 2026". */
export function periodLabel(p: Pick<Period, 'start' | 'end'>, grain: Grain, lang: string): string {
  const locale = lang === 'sr' ? 'sr-Latn' : 'en-GB';
  const date = new Date(`${p.start}T12:00:00Z`);
  if (grain === 'day')
    return new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(date);
  if (grain === 'week') return `${dm(p.start)}–${dm(p.end)}`;
  return new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

/** Status dana za red "Popunjeno" kod prikaza po danima. */
export function dayStatus(p: Period): CheckinStatus | 'LATE_SUBMITTED' {
  const e = p.entries[0]!;
  return e.status === 'SUBMITTED' && e.late ? 'LATE_SUBMITTED' : e.status;
}
