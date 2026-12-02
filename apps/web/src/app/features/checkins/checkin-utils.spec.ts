import { describe, expect, it } from 'vitest';
import type { CheckinQuestion } from '@pf/contracts';
import { answerText, draftProblem, fromDrafts, newDraft, scheduleLabel, toDrafts } from './checkin-utils';

const t = (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k);

describe('checkin-utils', () => {
  it('nacrt: problemi redom (bez pitanja, prazan tekst, premalo opcija)', () => {
    expect(draftProblem([])).toEqual({ key: 'checkins.editor.noQuestions', n: 0 });
    const scale = { ...newDraft('SCALE'), label: 'Energija' };
    const choice = { ...newDraft('SINGLE'), label: 'San', options: [{ label: 'Dobar' }, { label: '  ' }] };
    expect(draftProblem([scale, { ...newDraft('TEXT') }])).toEqual({
      key: 'checkins.editor.emptyLabel',
      n: 2,
    });
    expect(draftProblem([scale, choice])).toEqual({ key: 'checkins.editor.fewOptions', n: 2 });
    expect(draftProblem([scale])).toBeNull();
  });

  it('nacrt → ulaz: čuva ključeve, čisti prazne opcije i jedinicu van broja', () => {
    const qs: CheckinQuestion[] = [
      { key: 'k1', type: 'NUMBER', label: ' Težina ', required: true, options: [], unit: 'kg' },
      {
        key: 'k2',
        type: 'MULTI',
        label: 'Bol',
        required: false,
        options: [
          { key: 'o1', label: 'Leđa' },
          { key: 'o2', label: 'Kolena' },
        ],
        unit: null,
      },
    ];
    const drafts = toDrafts(qs);
    drafts[1]!.options.push({ label: '' });
    expect(fromDrafts(drafts)).toEqual([
      { key: 'k1', type: 'NUMBER', label: 'Težina', required: true, options: [], unit: 'kg' },
      {
        key: 'k2',
        type: 'MULTI',
        label: 'Bol',
        required: false,
        options: [
          { key: 'o1', label: 'Leđa' },
          { key: 'o2', label: 'Kolena' },
        ],
        unit: null,
      },
    ]);
  });

  it('odgovor kao tekst', () => {
    const q = (over: Partial<CheckinQuestion>): CheckinQuestion => ({
      key: 'q',
      type: 'TEXT',
      label: 'x',
      required: true,
      options: [
        { key: 'a', label: 'Prvo' },
        { key: 'b', label: 'Drugo' },
      ],
      unit: null,
      ...over,
    });
    expect(answerText(q({ type: 'SCALE' }), 8, 'sr')).toBe('8 / 10');
    expect(answerText(q({ type: 'NUMBER', unit: 'kg' }), 63.45, 'sr')).toBe('63,45 kg');
    expect(answerText(q({ type: 'SINGLE' }), 'b', 'sr')).toBe('Drugo');
    expect(answerText(q({ type: 'MULTI' }), ['a', 'b'], 'sr')).toBe('Prvo, Drugo');
    expect(answerText(q({}), null, 'sr')).toBe('—');
    expect(answerText(q({ type: 'MULTI' }), [], 'sr')).toBe('—');
  });

  it('opis rasporeda', () => {
    expect(scheduleLabel({ recurrence: 'DAILY', intervalDays: null, weekdays: [] }, t, 'sr')).toBe(
      'checkins.schedule.daily',
    );
    expect(scheduleLabel({ recurrence: 'EVERY_N_DAYS', intervalDays: 3, weekdays: [] }, t, 'sr')).toBe(
      'checkins.schedule.everyN:{"n":3}',
    );
    expect(scheduleLabel({ recurrence: 'WEEKDAYS', intervalDays: null, weekdays: [4, 1] }, t, 'en')).toBe(
      'Mon, Thu',
    );
  });
});
