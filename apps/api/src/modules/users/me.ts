import type { Me } from '@pf/contracts';
import type { Db } from '../../db.js';
import { notFound } from '../../lib/errors.js';

export async function loadMe(db: Db, userId: string): Promise<Me> {
  const user = await db.user.findUnique({
    where: { id: userId },
    include: {
      coachProfile: { select: { status: true } },
      clientProfile: { select: { onboardingCompletedAt: true, onboardingSkippedAt: true } },
      coachLinks: {
        where: { status: 'ACTIVE' },
        select: { coach: { select: { id: true, name: true } } },
        take: 1,
      },
    },
  });
  if (!user) throw notFound('User not found');
  const isClient = user.role === 'CLIENT';
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    isAdmin: user.isAdmin,
    locale: user.locale,
    timezone: user.timezone,
    theme: user.theme,
    plan: user.plan,
    coachStatus: user.coachProfile?.status ?? null,
    coach: isClient ? (user.coachLinks[0]?.coach ?? null) : null,
    onboardingDone:
      !isClient || !!(user.clientProfile?.onboardingCompletedAt || user.clientProfile?.onboardingSkippedAt),
  };
}
