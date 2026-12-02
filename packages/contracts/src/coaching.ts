import { z } from 'zod';

export const CoachClientStatus = z.enum(['ACTIVE', 'ENDED']);
export type CoachClientStatus = z.infer<typeof CoachClientStatus>;

export const ClientListQuery = z.object({ status: CoachClientStatus.default('ACTIVE') });

export const ClientSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  status: CoachClientStatus,
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
});
export type ClientSummary = z.infer<typeof ClientSummary>;

export const ClientList = z.object({ items: z.array(ClientSummary) });
export type ClientList = z.infer<typeof ClientList>;
