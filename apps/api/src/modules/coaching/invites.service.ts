import type { Invite as InviteDto, InviteStatus } from '@pf/contracts';
import type { Db, Prisma } from '../../db.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import { inviteCode } from '../../lib/crypto.js';
import { addDays, iso, isoOrNull } from '../../lib/time.js';
import { notify } from '../notifications/service.js';

export const INVITE_VALID_DAYS = 7;

type Tx = Prisma.TransactionClient;

interface InviteRow {
  id: string;
  code: string;
  forName: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED';
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  acceptedBy?: { id: string; name: string } | null;
}

export function inviteStatus(inv: Pick<InviteRow, 'status' | 'expiresAt'>, now = new Date()): InviteStatus {
  if (inv.status === 'PENDING' && inv.expiresAt <= now) return 'EXPIRED';
  return inv.status;
}

export function toInviteDto(inv: InviteRow): InviteDto {
  return {
    id: inv.id,
    code: inv.code,
    forName: inv.forName,
    status: inviteStatus(inv),
    createdAt: iso(inv.createdAt),
    expiresAt: iso(inv.expiresAt),
    acceptedAt: isoOrNull(inv.acceptedAt),
    acceptedBy: inv.acceptedBy ?? null,
  };
}

export async function createInvite(db: Db, coachId: string, forName?: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = inviteCode();
    const clash = await db.invite.findUnique({ where: { code }, select: { id: true } });
    if (clash) continue;
    return db.invite.create({
      data: { code, coachId, forName: forName || null, expiresAt: addDays(new Date(), INVITE_VALID_DAYS) },
      include: { acceptedBy: { select: { id: true, name: true } } },
    });
  }
  throw new AppError(500, 'INTERNAL', 'Could not generate invite code');
}

/** Pozivnica koja se može prihvatiti: postoji, nije iskorišćena/poništena/istekla, trener je odobren. */
export async function findUsableInvite(db: Db | Tx, code: string) {
  const invite = await db.invite.findUnique({
    where: { code },
    include: { coach: { select: { id: true, name: true, coachProfile: { select: { status: true } } } } },
  });
  if (!invite || invite.coach.coachProfile?.status !== 'APPROVED') {
    throw new AppError(400, 'INVITE_INVALID', 'Invite is not valid');
  }
  const status = inviteStatus(invite);
  if (status === 'EXPIRED') throw new AppError(400, 'INVITE_EXPIRED', 'Invite has expired');
  if (status !== 'PENDING') throw new AppError(400, 'INVITE_INVALID', 'Invite was already used or revoked');
  return invite;
}

/** Povezuje klijenta sa trenerom iz pozivnice. Poziva se unutar transakcije. */
export async function acceptInvite(tx: Tx, code: string, clientId: string, clientName: string) {
  const invite = await findUsableInvite(tx, code);

  const active = await tx.coachClient.findFirst({
    where: { clientId, status: 'ACTIVE' },
    select: { id: true },
  });
  if (active) throw conflict('You already have a coach', 'ALREADY_HAS_COACH');

  const claimed = await tx.invite.updateMany({
    where: { id: invite.id, status: 'PENDING' },
    data: { status: 'ACCEPTED', acceptedAt: new Date(), acceptedById: clientId },
  });
  if (claimed.count === 0) throw new AppError(400, 'INVITE_INVALID', 'Invite was already used or revoked');

  const link = await tx.coachClient.create({
    data: { coachId: invite.coachId, clientId, inviteId: invite.id },
  });
  await notify(tx, [invite.coachId], 'INVITE_ACCEPTED', { clientId, clientName });
  return { link, coach: { id: invite.coach.id, name: invite.coach.name } };
}

export async function revokeInvite(db: Db, coachId: string, inviteId: string) {
  const invite = await db.invite.findFirst({ where: { id: inviteId, coachId } });
  if (!invite) throw notFound('Invite not found');
  if (inviteStatus(invite) !== 'PENDING') throw conflict('Only pending invites can be revoked');
  return db.invite.update({
    where: { id: invite.id },
    data: { status: 'REVOKED', revokedAt: new Date() },
    include: { acceptedBy: { select: { id: true, name: true } } },
  });
}
