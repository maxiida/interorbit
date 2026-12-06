import type { PrismaClient } from '@prisma/client';
import { fetchMdmEmployeeByCode, isMdmConfigured } from '@/lib/mdm';
import { nowLocal } from '@/lib/appTime';

interface PersonInput {
  id?: string;
  code?: string;
  name?: string;
  displayName?: string;
  companyEmail?: string;
  organization?: string;
  organizationName?: string;
  company?: string;
  companyName?: string;
  sapEmployeeNumber?: string;
  adDomainAccount?: string;
  positionName?: string;
  dutyName?: string;
  avatar?: string;
  employeeStatusName?: string;
  leaderName?: string;
  mobilePhone?: string;
  imUserId?: string;
  isOrganLeader?: boolean;
}

export class EnsureInactiveUsersError extends Error {
  constructor(message: string, public readonly affectedUids: string[] = []) {
    super(message);
    this.name = 'EnsureInactiveUsersError';
  }
}

function parseRawToPersonList(raw: string | undefined | null): PersonInput[] {
  if (!raw?.trim()) return [];
  const text = raw.trim();
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed as PersonInput[];
  } catch { /* not JSON */ }
  return text.split(/[,,;\s]+/)
    .map((uid) => uid.trim())
    .filter(Boolean)
    .map((uid) => ({ id: uid, code: uid }));
}

function hasUsableProfile(person: PersonInput): boolean {
  return Boolean(person.name || person.displayName || person.organization || person.company || person.organizationName || person.companyName);
}

async function hydratePersonFromMdm(uid: string, person: PersonInput): Promise<PersonInput | null> {
  if (hasUsableProfile(person)) return person;
  if (!isMdmConfigured()) return null;
  const mdm = await fetchMdmEmployeeByCode(uid, { silent: true }).catch(() => null);
  if (!mdm) return null;
  return {
    ...person,
    id: mdm.id || uid,
    code: mdm.code || uid,
    name: mdm.name,
    companyEmail: mdm.companyEmail,
    organization: mdm.organization,
    organizationName: mdm.organizationName,
    company: mdm.company,
    companyName: mdm.companyName,
    sapEmployeeNumber: mdm.sapEmployeeNumber,
    adDomainAccount: mdm.adDomainAccount,
    positionName: mdm.positionName,
    dutyName: mdm.dutyName,
    avatar: mdm.avatar,
    employeeStatusName: mdm.employeeStatusName,
    leaderName: mdm.leaderName,
    mobilePhone: mdm.mobilePhone,
    imUserId: mdm.imUserId,
    isOrganLeader: mdm.isOrganLeader,
  };
}

async function resolveUniqueUserFields(
  prisma: PrismaClient,
  uid: string,
  preferredUsername: string,
  preferredEmail?: string,
): Promise<{ username: string; email: string | null }> {
  const usernameCandidates = Array.from(new Set([
    preferredUsername,
    uid,
    `mdm_${uid}`,
    `inactive_${uid}`,
  ].map((value) => value.trim()).filter(Boolean)));

  const existing = await prisma.user.findMany({
    where: {
      OR: [
        { username: { in: usernameCandidates } },
        ...(preferredEmail ? [{ email: preferredEmail }] : []),
      ],
    },
    select: { username: true, email: true },
  });

  const usedUsernames = new Set(existing.map((u) => u.username));
  const username = usernameCandidates.find((candidate) => !usedUsernames.has(candidate));
  if (!username) {
    throw new EnsureInactiveUsersError(`Cannot generate a unique username for employee ${uid}`, [uid]);
  }

  const email = preferredEmail && !existing.some((u) => u.email === preferredEmail)
    ? preferredEmail
    : null;

  return { username, email };
}

function buildProfileData(person: PersonInput) {
  return {
    organization: person.organization || person.organizationName || undefined,
    company: person.company || person.companyName || undefined,
    localOffice: person.organizationName || person.organization || undefined,
    sapEmployeeNumber: person.sapEmployeeNumber || undefined,
    adDomainAccount: person.adDomainAccount || undefined,
    positionName: person.positionName || undefined,
    dutyName: person.dutyName || undefined,
    avatar: person.avatar || undefined,
    employeeStatusName: person.employeeStatusName || undefined,
    leaderName: person.leaderName || undefined,
    mobilePhone: person.mobilePhone || undefined,
    imUserId: person.imUserId || undefined,
    isOrganLeader: person.isOrganLeader,
  };
}

export async function ensureInactiveUsersFromRaw(
  prisma: PrismaClient,
  ...rawFields: (string | undefined | null)[]
): Promise<void> {
  const allPeople: PersonInput[] = [];
  for (const raw of rawFields) {
    allPeople.push(...parseRawToPersonList(raw));
  }
  if (!allPeople.length) return;

  const uidToPerson = new Map<string, PersonInput>();
  for (const p of allPeople) {
    const uid = String(p.code || p.id || '').trim();
    if (uid && !uidToPerson.has(uid)) uidToPerson.set(uid, p);
  }
  if (!uidToPerson.size) return;

  const uniqueUids = Array.from(uidToPerson.keys());
  const existingUsers = await prisma.user.findMany({
    where: { id: { in: uniqueUids } },
    select: { id: true, displayName: true, avatar: true, employeeStatusName: true },
  });
  const existingMap = new Map(existingUsers.map((u) => [u.id, u]));

  // Users that already exist with a full displayName need no MDM call; only fill in the ones missing data
  const needsMdm = uniqueUids.filter((uid) => {
    const ex = existingMap.get(uid);
    return !ex || !ex.displayName || ex.displayName === uid;
  });

  const HYDRATE_CONCURRENCY = 8;
  const hydratedMap = new Map<string, PersonInput>();
  for (let i = 0; i < needsMdm.length; i += HYDRATE_CONCURRENCY) {
    const chunk = needsMdm.slice(i, i + HYDRATE_CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async (uid) => {
        const person = await hydratePersonFromMdm(uid, uidToPerson.get(uid)!) ?? uidToPerson.get(uid)!;
        return [uid, person] as const;
      }),
    );
    for (const [uid, person] of results) hydratedMap.set(uid, person);
  }

  for (const uid of uniqueUids) {
    const existing = existingMap.get(uid);
    const person = hydratedMap.get(uid) ?? uidToPerson.get(uid)!;
    const name = String(person.name || person.displayName || '').trim();

    if (existing) {
      if (!hydratedMap.has(uid)) continue;
      const updates: Record<string, unknown> = {};
      if ((!existing.displayName || existing.displayName === uid) && name && name !== uid) {
        updates.displayName = name;
      }
      const profile = buildProfileData(person);
      if (profile.avatar && !existing.avatar) updates.avatar = profile.avatar;
      if (profile.employeeStatusName && !existing.employeeStatusName) updates.employeeStatusName = profile.employeeStatusName;
      if (profile.organization && profile.organization !== 'undefined') updates.organization = profile.organization;
      if (profile.company && profile.company !== 'undefined') updates.company = profile.company;
      if (profile.sapEmployeeNumber) updates.sapEmployeeNumber = profile.sapEmployeeNumber;
      if (profile.adDomainAccount) updates.adDomainAccount = profile.adDomainAccount;
      if (profile.positionName) updates.positionName = profile.positionName;
      if (profile.dutyName) updates.dutyName = profile.dutyName;
      if (profile.leaderName) updates.leaderName = profile.leaderName;
      if (profile.mobilePhone) updates.mobilePhone = profile.mobilePhone;
      if (profile.imUserId) updates.imUserId = profile.imUserId;
      if (profile.localOffice) updates.localOffice = profile.localOffice;

      if (Object.keys(updates).length > 0) {
        updates.mdmSyncedAt = nowLocal();
        await prisma.user.update({ where: { id: uid }, data: updates });
      }
      continue;
    }

    // New User: even if MDM returns no name, use the name from the client or the employee ID as a placeholder
    const displayName = (name && name !== uid) ? name : uid;
    const email = person.companyEmail || undefined;
    const adDomain = person.adDomainAccount || undefined;
    const { username, email: uniqueEmail } = await resolveUniqueUserFields(prisma, uid, adDomain || uid, email);

    await prisma.user.create({
      data: {
        id: uid,
        username,
        displayName,
        role: 'LOCAL',
        isActive: false,
        email: uniqueEmail,
        organization: person.organization || person.organizationName || '',
        company: person.company || person.companyName || '',
        localOffice: person.organizationName || person.organization || '',
        sapEmployeeNumber: person.sapEmployeeNumber || null,
        adDomainAccount: adDomain || null,
        positionName: person.positionName || null,
        dutyName: person.dutyName || null,
        avatar: person.avatar || null,
        employeeStatusName: person.employeeStatusName || null,
        leaderName: person.leaderName || null,
        mobilePhone: person.mobilePhone || null,
        imUserId: person.imUserId || null,
        isOrganLeader: person.isOrganLeader ?? false,
        mdmSyncedAt: nowLocal(),
      },
    });

    if (displayName === uid) {
      console.warn(`[ensureInactiveUsers] UID=${uid} has no usable name; wrote the User row with the employee ID as a placeholder`);
    }
  }
}
