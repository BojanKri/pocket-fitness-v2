import type { ExerciseTarget, TargetSet } from '@pf/contracts';

/** Strukturisano propisivanje vežbe: pomoćne funkcije za sastavljač i sesiju. */

export const blankSet = (s: Partial<TargetSet> = {}): TargetSet => ({
  reps: null,
  repsMax: null,
  seconds: null,
  kg: null,
  warmup: false,
  ...s,
});

export const newTarget = (sets: TargetSet[], mode: ExerciseTarget['mode'] = 'REPS'): ExerciseTarget => ({
  mode,
  sets,
  rpe: null,
  restSec: null,
  tempo: null,
});

const sameSet = (a: TargetSet, b: TargetSet) =>
  a.reps === b.reps &&
  a.repsMax === b.repsMax &&
  a.seconds === b.seconds &&
  a.kg === b.kg &&
  a.warmup === b.warmup;

/** Sve serije iste (i bez zagrevanja) → prikaz "3 × 10". */
export const isUniform = (t: ExerciseTarget) => t.sets.every((s) => !s.warmup && sameSet(s, t.sets[0]!));

/** Broj: "60", "62,5" → 62.5; prazno/neispravno → null. */
export function parseNum(v: string, int = false): number | null {
  const s = v.trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return null;
  return int ? Math.round(n) : Math.round(n * 100) / 100;
}

/** Ponavljanja kao tekst: "8" · "8-12" · "" (= max). */
export function parseReps(v: string): Pick<TargetSet, 'reps' | 'repsMax'> | null {
  const s = v.trim().toLowerCase();
  if (!s || s === 'max') return { reps: null, repsMax: null };
  const m = /^(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?$/.exec(s);
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : null;
  if (a < 1 || a > 200 || (b !== null && (b <= a || b > 200))) return null;
  return { reps: a, repsMax: b };
}

export const repsText = (s: Pick<TargetSet, 'reps' | 'repsMax'>) =>
  s.reps === null ? '' : s.repsMax ? `${s.reps}–${s.repsMax}` : `${s.reps}`;

export const fmtKg = (n: number, lang = 'sr') =>
  new Intl.NumberFormat(lang === 'sr' ? 'sr-Latn-RS' : 'en-GB', { maximumFractionDigits: 2 }).format(n);

/** Sekunde → "45 s" · "1:30" · "2 min". */
export function fmtSeconds(sec: number): string {
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m}:${String(s).padStart(2, '0')}` : `${m} min`;
}

export interface TargetLabels {
  max: string;
  rest: string;
  tempo: string;
  warmup: string;
}

/** Jedna serija: "8–12 × 60 kg" · "max" · "30 s". */
export function setText(s: TargetSet, mode: ExerciseTarget['mode'], l: TargetLabels, lang = 'sr') {
  const what = mode === 'TIME' ? (s.seconds ? fmtSeconds(s.seconds) : '–') : repsText(s) || l.max;
  return s.kg !== null ? `${what} × ${fmtKg(s.kg, lang)} kg` : what;
}

/**
 * Glavni red: "3 × 8–12 @ 60 kg"; zagrevanje ide ispred ("Z 5 × 50 kg + 4 × 5 @ 80 kg");
 * različite radne serije se nabrajaju ("10 × 40 kg · 8 × 50 kg").
 */
export function setsText(t: ExerciseTarget, l: TargetLabels, lang = 'sr'): string {
  const warm = t.sets.filter((s) => s.warmup);
  const work = t.sets.filter((s) => !s.warmup);
  const first = work[0];
  let workText = '';
  if (first && work.every((s) => sameSet(s, first))) {
    const what =
      t.mode === 'TIME' ? (first.seconds ? fmtSeconds(first.seconds) : '–') : repsText(first) || l.max;
    workText = `${work.length} × ${what}${first.kg !== null ? ` @ ${fmtKg(first.kg, lang)} kg` : ''}`;
  } else {
    workText = work.map((s) => setText(s, t.mode, l, lang)).join(' · ');
  }
  const warmText = warm.map((s) => `${l.warmup} ${setText(s, t.mode, l, lang)}`).join(' · ');
  return [warmText, workText].filter(Boolean).join(' + ');
}

/** Dodatno: "RPE 8 · odmor 2 min · tempo 3010". */
export function extrasText(t: ExerciseTarget, l: TargetLabels, lang = 'sr'): string {
  return [
    t.rpe !== null ? `RPE ${fmtKg(t.rpe, lang)}` : '',
    t.restSec ? `${l.rest} ${fmtSeconds(t.restSec)}` : '',
    t.tempo ? `${l.tempo} ${t.tempo}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export const targetText = (t: ExerciseTarget, l: TargetLabels, lang = 'sr') =>
  [setsText(t, l, lang), extrasText(t, l, lang)].filter(Boolean).join(' · ');

/**
 * Stari slobodan tekst → cilj, kad se ceo tekst može razumeti:
 * "5 × 5", "3x8-10", "3 × max", "4 × 8 @ 60 kg", "30 s", "3 × 45 s".
 */
export function parsePrescription(text: string): ExerciseTarget | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  const time = /^(?:(\d{1,2}) ?[x×] ?)?(\d{1,4}) ?(?:s|sek|sec)$/.exec(s);
  if (time) {
    const n = time[1] ? Number(time[1]) : 1;
    const sec = Number(time[2]);
    if (n < 1 || n > 12 || sec < 1 || sec > 3600) return null;
    return newTarget(
      Array.from({ length: n }, () => blankSet({ seconds: sec })),
      'TIME',
    );
  }
  const m =
    /^(\d{1,2}) ?[x×] ?(max|\d{1,3}(?: ?[-–] ?\d{1,3})?)(?: ?(?:@|x|×) ?(\d{1,4}(?:[.,]\d{1,2})?) ?kg)?$/.exec(
      s,
    );
  if (!m) return null;
  const n = Number(m[1]);
  const reps = parseReps(m[2]!.replace(/ /g, ''));
  const kg = m[3] ? parseNum(m[3]) : null;
  if (n < 1 || n > 12 || !reps || (kg !== null && kg > 1000)) return null;
  return newTarget(Array.from({ length: n }, () => blankSet({ ...reps, kg })));
}

/** Cilj vežbe: strukturisan, ili razumljiv stari tekst. */
export const effectiveTarget = (e: { target: ExerciseTarget | null; prescription: string }) =>
  e.target ?? parsePrescription(e.prescription);

/** Oznake za tekst cilja iz prevoda (`target.*`). */
export const targetLabels = (tr: (key: string) => string): TargetLabels => ({
  max: tr('target.max'),
  rest: tr('target.restShort'),
  tempo: tr('target.tempoShort'),
  warmup: tr('target.warmupShort'),
});
