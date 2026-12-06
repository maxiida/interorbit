import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { resolveEntraIdentity } from '@/lib/authIdentity';

type EntraIdentityInput = {
  email?: unknown;
  preferred_username?: unknown;
  upn?: unknown;
};

export async function findActiveUserByEntraIdentity<T extends Prisma.UserSelect>(
  input: EntraIdentityInput,
  select: T,
): Promise<Prisma.UserGetPayload<{ select: T }> | null> {
  const identity = resolveEntraIdentity(input);

  if (identity.raw?.includes('@')) {
    const byEmail = await prisma.user.findFirst({
      where: { email: identity.raw, isActive: true },
      select,
    });
    if (byEmail) return byEmail;
  }

  if (identity.account) {
    const byUsername = await prisma.user.findFirst({
      where: { username: identity.account, isActive: true },
      select,
    });
    if (byUsername) return byUsername;
  }

  const adAccountCandidates = Array.from(new Set(
    [identity.raw, identity.account].filter((value): value is string => Boolean(value)),
  ));
  for (const candidate of adAccountCandidates) {
    const byAdDomainAccount = await prisma.user.findFirst({
      where: { adDomainAccount: candidate, isActive: true },
      select,
    });
    if (byAdDomainAccount) return byAdDomainAccount;
  }

  return null;
}
