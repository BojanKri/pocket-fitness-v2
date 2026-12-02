import { describe, expect, it } from 'vitest';
import type { SessionType } from '@pf/contracts';
import {
  isAutoMissed,
  permissions,
  validReschedule,
  type RuleSession,
} from '../src/modules/sessions/rules.js';

/** Sve u Beogradu; 1. dec 2026: UTC+1. Termin 18:00–19:00 lokalno = 17:00–18:00 UTC. */
const TZ = 'Europe/Belgrade';
const COACH = { userId: 'coach' };
const CLIENT = { userId: 'client' };
const OTHER = { userId: 'other' };
const at = (hhmm: string, day = '2026-12-01') => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return new Date(
    Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), h - 1, m),
  );
};

const session = (type: SessionType, over: Partial<RuleSession> = {}): RuleSession => ({
  type,
  status: 'SCHEDULED',
  date: '2026-12-01',
  startAt: at('18:00'),
  endAt: at('19:00'),
  coachId: 'coach',
  clientId: 'client',
  hasPendingRequest: false,
  ...over,
});

const LIVE: SessionType[] = ['IN_PERSON', 'ONLINE_LIVE'];

describe.each(LIVE)('%s (uživo/online)', (type) => {
  it('završava samo trener, tek posle pola termina', () => {
    const s = session(type);
    expect(permissions(s, COACH, at('18:29'), TZ).complete).toBe(false);
    expect(permissions(s, COACH, at('18:30'), TZ).complete).toBe(true);
    expect(permissions(s, CLIENT, at('18:45'), TZ).complete).toBe(false);
  });

  it('otkazuju oba; treći korisnik ništa', () => {
    const s = session(type);
    expect(permissions(s, COACH, at('10:00'), TZ).cancel).toBe(true);
    expect(permissions(s, CLIENT, at('10:00'), TZ).cancel).toBe(true);
    expect(Object.values(permissions(s, OTHER, at('10:00'), TZ)).some(Boolean)).toBe(false);
  });

  it('pomera trener; klijent šalje zahtev (samo jedan na čekanju), trener odgovara', () => {
    const s = session(type);
    expect(permissions(s, COACH, at('10:00'), TZ).reschedule).toBe(true);
    expect(permissions(s, CLIENT, at('10:00'), TZ)).toMatchObject({
      reschedule: false,
      requestReschedule: true,
    });
    const pending = session(type, { hasPendingRequest: true });
    expect(permissions(pending, CLIENT, at('10:00'), TZ).requestReschedule).toBe(false);
    expect(permissions(pending, COACH, at('10:00'), TZ).respondToRequest).toBe(true);
  });

  it('ručno "propušteno": trener, tek posle kraja termina', () => {
    const s = session(type);
    expect(permissions(s, COACH, at('18:59'), TZ).markMissed).toBe(false);
    expect(permissions(s, COACH, at('19:00'), TZ).markMissed).toBe(true);
    expect(permissions(s, CLIENT, at('20:00'), TZ).markMissed).toBe(false);
  });

  it('nikad automatski propušteno', () => {
    expect(isAutoMissed(session(type), at('12:00', '2026-12-05'), TZ)).toBe(false);
  });

  it('propuštenu oba mogu da otkažu ili direktno pomere', () => {
    const s = session(type, { status: 'MISSED' });
    expect(permissions(s, COACH, at('20:00'), TZ)).toMatchObject({
      cancel: true,
      reschedule: true,
      complete: false,
    });
    expect(permissions(s, CLIENT, at('20:00'), TZ)).toMatchObject({
      cancel: true,
      reschedule: true,
      requestReschedule: false,
    });
  });

  it('bez termina: završava od početka dana, propušteno posle kraja dana', () => {
    const s = session(type, { startAt: null, endAt: null });
    expect(permissions(s, COACH, at('00:30'), TZ).complete).toBe(true);
    expect(permissions(s, COACH, at('23:30'), TZ).markMissed).toBe(false);
    expect(permissions(s, COACH, at('00:30', '2026-12-02'), TZ).markMissed).toBe(true);
  });
});

describe('SELF_GUIDED (samostalni)', () => {
  it('završavaju klijent i trener, od početka termina', () => {
    const s = session('SELF_GUIDED');
    expect(permissions(s, CLIENT, at('17:59'), TZ).complete).toBe(false);
    expect(permissions(s, CLIENT, at('18:00'), TZ).complete).toBe(true);
    expect(permissions(s, COACH, at('18:00'), TZ).complete).toBe(true);
  });

  it('bez termina: bilo kad tog dana', () => {
    const s = session('SELF_GUIDED', { startAt: null, endAt: null });
    expect(permissions(s, CLIENT, at('00:01'), TZ).complete).toBe(true);
    expect(permissions(s, CLIENT, at('23:00', '2026-11-30'), TZ).complete).toBe(false);
  });

  it('pomeraju klijent i trener direktno (bez zahteva)', () => {
    const s = session('SELF_GUIDED');
    expect(permissions(s, CLIENT, at('10:00'), TZ)).toMatchObject({
      reschedule: true,
      requestReschedule: false,
    });
    expect(permissions(s, COACH, at('10:00'), TZ).reschedule).toBe(true);
  });

  it('automatski propušteno posle 23:59 po zoni klijenta', () => {
    const s = session('SELF_GUIDED', { startAt: null, endAt: null });
    expect(isAutoMissed(s, at('23:59'), TZ)).toBe(false);
    expect(isAutoMissed(s, at('00:00', '2026-12-02'), TZ)).toBe(true);
    expect(isAutoMissed({ ...s, status: 'COMPLETED' }, at('12:00', '2026-12-03'), TZ)).toBe(false);
    // Ista sesija za klijenta u Njujorku je još "danas".
    expect(isAutoMissed(s, at('00:00', '2026-12-02'), 'America/New_York')).toBe(false);
  });

  it('ručno "propušteno": trener, od početka termina', () => {
    const s = session('SELF_GUIDED');
    expect(permissions(s, COACH, at('17:00'), TZ).markMissed).toBe(false);
    expect(permissions(s, COACH, at('18:00'), TZ).markMissed).toBe(true);
    expect(permissions(s, CLIENT, at('22:00'), TZ).markMissed).toBe(false);
  });
});

describe('zajedničko', () => {
  it('završena/otkazana sesija: nema promene statusa', () => {
    for (const status of ['COMPLETED', 'CANCELLED'] as const) {
      const p = permissions(session('IN_PERSON', { status }), COACH, at('20:00'), TZ);
      expect(p).toMatchObject({
        complete: false,
        cancel: false,
        reschedule: false,
        markMissed: false,
        edit: false,
      });
      expect(p.comment).toBe(true);
    }
  });

  it('čekiranje vežbi: samo klijent, od početka dana, i posle završetka', () => {
    const s = session('IN_PERSON');
    expect(permissions(s, CLIENT, at('23:00', '2026-11-30'), TZ).check).toBe(false);
    expect(permissions(s, CLIENT, at('08:00'), TZ).check).toBe(true);
    expect(permissions(s, COACH, at('08:00'), TZ).check).toBe(false);
    expect(permissions({ ...s, status: 'COMPLETED' }, CLIENT, at('20:00'), TZ).check).toBe(true);
    expect(permissions({ ...s, status: 'CANCELLED' }, CLIENT, at('20:00'), TZ).check).toBe(false);
  });

  it('novi termin: u budućnosti; propuštena najranije sutra', () => {
    const now = at('12:00');
    expect(validReschedule('SCHEDULED', { date: '2026-12-01', startAt: at('13:00') }, now, TZ)).toBe(true);
    expect(validReschedule('SCHEDULED', { date: '2026-12-01', startAt: at('11:00') }, now, TZ)).toBe(false);
    expect(validReschedule('SCHEDULED', { date: '2026-12-01', startAt: null }, now, TZ)).toBe(true);
    expect(validReschedule('SCHEDULED', { date: '2026-11-30', startAt: null }, now, TZ)).toBe(false);
    expect(validReschedule('MISSED', { date: '2026-12-01', startAt: at('20:00') }, now, TZ)).toBe(false);
    expect(validReschedule('MISSED', { date: '2026-12-02', startAt: null }, now, TZ)).toBe(true);
  });
});
