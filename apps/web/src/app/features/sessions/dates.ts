/** Datumi kao "YYYY-MM-DD" u lokalnoj zoni uređaja (korisnik i klijent su po pravilu u istoj zoni). */

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const todayStr = () => toDateStr(new Date());

export function fromDateStr(s: string): Date {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

export function addDays(s: string, n: number): string {
  const d = fromDateStr(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

/** Ponedeljak nedelje u kojoj je datum. */
export function weekStart(s: string): string {
  const d = fromDateStr(s);
  return addDays(s, -((d.getDay() + 6) % 7));
}

export const weekDays = (s: string) => Array.from({ length: 7 }, (_, i) => addDays(weekStart(s), i));

/** 6 nedelja (42 dana) za mesečni prikaz, od ponedeljka. */
export function monthGrid(s: string): { date: string; inMonth: boolean }[] {
  const first = `${s.slice(0, 7)}-01`;
  const start = weekStart(first);
  return Array.from({ length: 42 }, (_, i) => {
    const date = addDays(start, i);
    return { date, inMonth: date.slice(0, 7) === s.slice(0, 7) };
  });
}

export const addMonths = (s: string, n: number) => {
  const d = fromDateStr(`${s.slice(0, 7)}-01`);
  d.setMonth(d.getMonth() + n);
  return toDateStr(d);
};

const loc = (lang: string) => (lang === 'sr' ? 'sr-Latn-RS' : 'en-GB');

export const fmtTime = (iso: string, lang: string) =>
  new Intl.DateTimeFormat(loc(lang), { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

export const fmtDay = (
  s: string,
  lang: string,
  opts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' },
) => new Intl.DateTimeFormat(loc(lang), opts).format(fromDateStr(s));

export const fmtMonth = (s: string, lang: string) => {
  const m = new Intl.DateTimeFormat(loc(lang), { month: 'long', year: 'numeric' }).format(fromDateStr(s));
  // sr-Latn dodaje tačku posle godine ("2026.") – u naslovu je ne želimo.
  return (m.charAt(0).toUpperCase() + m.slice(1)).replace(/\.$/, '');
};

/** Jedno slovo dana u nedelji (P U S Č P S N / M T W T F S S). */
export const dowLetter = (s: string, lang: string) =>
  new Intl.DateTimeFormat(loc(lang), { weekday: 'narrow' }).format(fromDateStr(s)).toUpperCase();

/** "HH:mm" + datum → ISO trenutak (lokalna zona uređaja). */
export function combine(date: string, time: string): string {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const d = fromDateStr(date);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}

export const minutesOfDay = (iso: string) => {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
};
