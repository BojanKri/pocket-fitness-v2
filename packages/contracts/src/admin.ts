import { z } from 'zod';
import { CoachStatus } from './auth.js';

export const CoachRequestQuery = z.object({ status: CoachStatus.default('PENDING') });

export const CoachRequest = z.object({
  userId: z.uuid(),
  name: z.string(),
  email: z.string(),
  headline: z.string().nullable(),
  status: CoachStatus,
  createdAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
});
export type CoachRequest = z.infer<typeof CoachRequest>;

export const CoachRequestList = z.object({ items: z.array(CoachRequest) });

export const RejectCoachBody = z.object({ reason: z.string().trim().max(500).optional() });
export type CoachRequestList = z.infer<typeof CoachRequestList>;
