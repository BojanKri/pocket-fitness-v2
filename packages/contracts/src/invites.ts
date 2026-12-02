import { z } from 'zod';

export const InviteStatus = z.enum(['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED']);
export type InviteStatus = z.infer<typeof InviteStatus>;

/** Kod pozivnice: 8 znakova bez dvosmislenih (0/O, 1/I/L). Prikazuje se kao "ABCD-EFGH". */
export const InviteCode = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[A-HJKMNP-Z2-9]{8}$/));

export const CodeParams = z.object({ code: InviteCode });

export const CreateInviteBody = z.object({
  /** Kome je namenjena (samo podsetnik treneru). */
  forName: z.string().trim().max(80).optional(),
});
export type CreateInviteBody = z.input<typeof CreateInviteBody>;

export const Invite = z.object({
  id: z.uuid(),
  code: z.string(),
  forName: z.string().nullable(),
  status: InviteStatus,
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  acceptedAt: z.iso.datetime().nullable(),
  acceptedBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});
export type Invite = z.infer<typeof Invite>;

export const InviteList = z.object({ items: z.array(Invite) });

/** Javni pregled pozivnice (ekran "Marko te poziva"). */
export const InvitePreview = z.object({
  code: z.string(),
  status: InviteStatus,
  expiresAt: z.iso.datetime(),
  coach: z.object({ name: z.string(), headline: z.string().nullable() }),
});
export type InvitePreview = z.infer<typeof InvitePreview>;
export type InviteList = z.infer<typeof InviteList>;
