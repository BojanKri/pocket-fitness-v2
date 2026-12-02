import { z } from 'zod';
import { CheckinInstanceSummary } from './checkins.js';
import { ClientProfile } from './client-profile.js';
import { CoachClientStatus } from './coaching.js';
import { SessionSummary } from './sessions.js';

const Person = z.object({ id: z.uuid(), name: z.string() });

/** Broj dana bez aktivnosti posle kog trener dobija upozorenje (Faza 6). */
export const INACTIVE_DAYS = 3;

// ---------- "Traži pažnju" (trener) ----------

export const AttentionItem = z.discriminatedUnion('kind', [
  /** Klijent traži pomeranje termina. */
  z.object({ kind: z.literal('RESCHEDULE'), session: SessionSummary }),
  /** Termin uživo/online je prošao, a ishod nije označen. */
  z.object({ kind: z.literal('OUTCOME'), session: SessionSummary }),
  /** Novi odgovor na check-in (trener ga još nije otvorio). */
  z.object({ kind: z.literal('CHECKIN'), instance: CheckinInstanceSummary }),
  /** Klijent nije bio aktivan INACTIVE_DAYS+ dana. */
  z.object({
    kind: z.literal('INACTIVE'),
    client: Person,
    lastActiveAt: z.iso.datetime().nullable(),
    days: z.number().int(),
  }),
]);
export type AttentionItem = z.infer<typeof AttentionItem>;

export const CoachAttention = z.object({ items: z.array(AttentionItem) });
export type CoachAttention = z.infer<typeof CoachAttention>;

// ---------- Profil klijenta kod trenera ----------

export const ClientStats = z.object({
  /** Poslednjih 30 dana. */
  sessionsCompleted: z.number().int(),
  sessionsMissed: z.number().int(),
  sessionsUpcoming: z.number().int(),
  checkinsSubmitted: z.number().int(),
  checkinsMissed: z.number().int(),
  /** Dani sa unosom u dnevnik ishrane (poslednjih 7). */
  foodLogDays7: z.number().int(),
});
export type ClientStats = z.infer<typeof ClientStats>;

export const ClientDetail = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  timezone: z.string(),
  status: CoachClientStatus,
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  lastActiveAt: z.iso.datetime().nullable(),
  profile: ClientProfile.nullable(),
  /** Privatne napomene trenera (P17). */
  notes: z.string().nullable(),
  stats: ClientStats,
  activePlan: Person.nullable(),
  activeCheckins: z.number().int(),
});
export type ClientDetail = z.infer<typeof ClientDetail>;

export const CoachNotesBody = z.object({ notes: z.string().trim().max(5000).nullable() });
export type CoachNotesBody = z.infer<typeof CoachNotesBody>;
