/**
 * Kalendarski dani u vremenskoj zoni korisnika. Datumi su "YYYY-MM-DD"; trenuci su Date (UTC).
 * Pravila sesija ("do 23:59", "od sutra", "početak dana") uvek se računaju u zoni klijenta.
 */

const partsFmt = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = partsFmt.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    partsFmt.set(tz, f);
  }
  return f;
}

function parts(instant: Date, tz: string) {
  const p = Object.fromEntries(
    fmt(tz)
      .formatToParts(instant)
      .map((x) => [x.type, x.value]),
  );
  return {
    y: Number(p['year']),
    m: Number(p['month']),
    d: Number(p['day']),
    h: Number(p['hour']),
    min: Number(p['minute']),
    s: Number(p['second']),
  };
}

/** Lokalni datum trenutka u zoni. */
export function localDate(instant: Date, tz: string): string {
  const p = parts(instant, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** Lokalno vreme "HH:mm" trenutka u zoni. */
export function localTime(instant: Date, tz: string): string {
  const p = parts(instant, tz);
  return String(p.h).padStart(2, '0') + ':' + String(p.min).padStart(2, '0');
}

/** Pomeraj zone u ms (lokalno − UTC) u datom trenutku. */
function offsetMs(instant: Date, tz: string): number {
  const p = parts(instant, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Trenutak lokalne ponoći (početak dana) u zoni; ispravno i oko prelaska na letnje/zimsko vreme. */
export function startOfLocalDay(date: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetMs(new Date(guess), tz);
  t = guess - offsetMs(new Date(t), tz);
  return new Date(t);
}

export function addDaysToDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Kraj lokalnog dana = početak sledećeg. */
export const endOfLocalDay = (date: string, tz: string) => startOfLocalDay(addDaysToDate(date, 1), tz);

/** "YYYY-MM-DD" ↔ @db.Date kolona (ponoć UTC). */
export const dateToDb = (date: string) => new Date(`${date}T00:00:00.000Z`);
export const dbToDate = (d: Date) => d.toISOString().slice(0, 10);
