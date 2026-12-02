import type {
  CheckinAnswer,
  CheckinQuestion,
  CheckinQuestionInput,
  CheckinSchedule,
  CheckinStatus,
  QuestionType,
} from '@pf/contracts';
import { fmtDay } from '../sessions/dates';

type T = (key: string, params?: Record<string, unknown>) => string;

/** Nacrt pitanja u editoru (ključevi se čuvaju da bi trend pratio isto pitanje). */
export interface QuestionDraft {
  key?: string;
  type: QuestionType;
  label: string;
  required: boolean;
  options: { key?: string; label: string }[];
  unit: string;
}

export const QUESTION_TYPES: QuestionType[] = ['SCALE', 'NUMBER', 'SINGLE', 'MULTI', 'TEXT'];

export const isChoice = (t: QuestionType) => t === 'SINGLE' || t === 'MULTI';

export const toDrafts = (qs: CheckinQuestion[]): QuestionDraft[] =>
  qs.map((q) => ({
    key: q.key,
    type: q.type,
    label: q.label,
    required: q.required,
    options: q.options.map((o) => ({ key: o.key, label: o.label })),
    unit: q.unit ?? '',
  }));

export const newDraft = (type: QuestionType): QuestionDraft => ({
  type,
  label: '',
  required: true,
  options: isChoice(type) ? [{ label: '' }, { label: '' }] : [],
  unit: '',
});

export function fromDrafts(ds: QuestionDraft[]): CheckinQuestionInput[] {
  return ds.map((d) => ({
    ...(d.key ? { key: d.key } : {}),
    type: d.type,
    label: d.label.trim(),
    required: d.required,
    options: isChoice(d.type)
      ? d.options
          .filter((o) => o.label.trim())
          .map((o) => ({ ...(o.key ? { key: o.key } : {}), label: o.label.trim() }))
      : [],
    unit: d.type === 'NUMBER' ? d.unit.trim() || null : null,
  }));
}

/** Prvi problem u nacrtu (i18n ključ + broj pitanja) ili null. */
export function draftProblem(ds: QuestionDraft[]): { key: string; n: number } | null {
  if (!ds.length) return { key: 'checkins.editor.noQuestions', n: 0 };
  for (const [i, d] of ds.entries()) {
    if (!d.label.trim()) return { key: 'checkins.editor.emptyLabel', n: i + 1 };
    if (isChoice(d.type) && d.options.filter((o) => o.label.trim()).length < 2)
      return { key: 'checkins.editor.fewOptions', n: i + 1 };
  }
  return null;
}

// ---------- Prikaz ----------

export const STATUS_CLASS: Record<CheckinStatus, string> = {
  PENDING: 'pf-pill--accent',
  LATE: '',
  SUBMITTED: 'pf-pill--ok',
  // Propušteno je žuto, kao i kod sesija (§12.4).
  MISSED: 'pf-pill--warn',
};

export const statusKey = (status: CheckinStatus, late: boolean) =>
  status === 'SUBMITTED' && late ? 'checkins.status.SUBMITTED_LATE' : `checkins.status.${status}`;

/** Ponedeljak 2026-11-30 → kratki nazivi dana na jeziku korisnika (1 = pon … 7 = ned). */
export const weekdayName = (iso: number, lang: string, style: 'short' | 'long' = 'short') =>
  fmtDay(`2026-11-${String(29 + iso).padStart(2, '0')}`, lang, { weekday: style });

export function scheduleLabel(
  s: Pick<CheckinSchedule, 'recurrence' | 'intervalDays' | 'weekdays'>,
  t: T,
  lang: string,
) {
  if (s.recurrence === 'DAILY') return t('checkins.schedule.daily');
  if (s.recurrence === 'EVERY_N_DAYS') return t('checkins.schedule.everyN', { n: s.intervalDays });
  return [...s.weekdays]
    .sort()
    .map((d) => weekdayName(d, lang))
    .join(', ');
}

export const shortDate = (d: string, lang: string) =>
  fmtDay(d, lang, { weekday: 'short', day: 'numeric', month: 'short' });

export function fmtNumber(n: number, lang: string) {
  return new Intl.NumberFormat(lang === 'sr' ? 'sr-Latn-RS' : 'en-GB', { maximumFractionDigits: 2 }).format(
    n,
  );
}

/** Odgovor kao tekst za prikaz ("—" kad nije odgovoreno). */
export function answerText(q: CheckinQuestion, a: CheckinAnswer | undefined, lang: string): string {
  if (a === null || a === undefined || (Array.isArray(a) && !a.length)) return '—';
  const label = (k: string) => q.options.find((o) => o.key === k)?.label ?? k;
  switch (q.type) {
    case 'SINGLE':
      return label(String(a));
    case 'MULTI':
      return (a as string[]).map(label).join(', ');
    case 'SCALE':
      return `${a} / 10`;
    case 'NUMBER':
      return `${fmtNumber(Number(a), lang)}${q.unit ? ` ${q.unit}` : ''}`;
    default:
      return String(a);
  }
}
