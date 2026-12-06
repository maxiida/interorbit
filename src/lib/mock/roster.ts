// Shared demo roster, built from the demo staff list (./people): the Members directory, the person popup and the region / office panels all read the same people,
// so names, faces and reporting lines stay consistent everywhere.

import { buildAvatar, MOCK_PEOPLE, officeLeadOf, regionDirectorOf } from '@/lib/mock/people';
import { MOCK_RECORDS } from '@/lib/mock/records';
import { HELIX_RECORDS } from '@/lib/mock/helixRecords';
import { isRegionRole, normalizeRole } from '@/lib/userRole';
import type { MdmMemberResult } from '@/components/MemberSearchDropdown';

export type RoleKey = 'hq' | 'region' | 'local';

export interface DirectoryInput {
  id: number | string;
  displayName: string;
  role: string;
  region: string;
  localOffice: string;
  isActive: boolean;
  email?: string | null;
  positionName?: string | null;
  mobilePhone?: string | null;
  avatar?: string | null;
  updatedAt?: string;
}

export interface DirectoryMember {
  id: string;
  name: string;
  avatar?: string | null;
  role: RoleKey;
  region: string;
  office: string;
  title: string;
  email: string;
  phone: string;
  active: boolean;
  /** Relationships owned, split by strength 0–4; null when not known (live data). */
  mix: number[] | null;
  /** Days since last sign-in; null when unknown. */
  days: number | null;
  recent: string[];
  reportsTo: string;
}

export function roleKey(role: string): RoleKey {
  const r = normalizeRole(role);
  if (r === 'HQ') return 'hq';
  if (isRegionRole(role)) return 'region';
  return 'local';
}

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const ACTIVITY = ['Logged a meeting with', 'Updated the title of', 'Added a new relationship:', 'Logged a call with'];

/** Contacts the person owns, else contacts held by their office, else by their region. */
function contactsFor(name: string, office: string, region: string): string[] {
  const live = MOCK_RECORDS.concat(HELIX_RECORDS).filter((r) => !r.isDeleted && r.contactName);
  const own = live.filter((r) => r.maintainer.split(',').map((s) => s.trim()).includes(name) || r.connections?.some((c) => c.name === name));
  const pool = own.length ? own : live.filter((r) => r.localOffice === office).length ? live.filter((r) => r.localOffice === office) : live.filter((r) => r.region === region);
  return pool.map((r) => r.contactName);
}

function toMember(p: { id: string; name: string; avatar?: string | null; role: RoleKey; region: string; office: string; title: string; active: boolean; email: string; phone: string; reportsTo: string }, index: number, R: () => number): DirectoryMember {
  const base = p.role === 'local' ? 18 : p.role === 'region' ? 34 : 26;
  const ownedRecords = contactsFor(p.name, p.office, p.region);
  const owned = Math.max(Math.floor(R() * base) + 4, ownedRecords.length);
  const mix = [0, 0, 0, 0, 0];
  for (let k = 0; k < owned; k += 1) mix[[0, 1, 1, 2, 2, 2, 3, 3, 4][Math.floor(R() * 9)]] += 1;
  const days = p.active ? Math.floor(Math.pow(R(), 3) * 30) : 60 + Math.floor(R() * 90);
  const recent = p.active && ownedRecords.length
    ? [0, 1, 2].map((i) => `${ACTIVITY[(index + i) % ACTIVITY.length]} ${ownedRecords[(index + i) % ownedRecords.length]}`)
    : [];
  return { ...p, mix, days, recent };
}

function buildRoster(known: DirectoryInput[]): DirectoryMember[] {
  const R = seeded(42);
  const seen = new Set<string>();
  const people = MOCK_PEOPLE.map((person) => {
    seen.add(person.displayName);
    const role = roleKey(person.role);
    return {
      id: person.id,
      name: person.displayName,
      avatar: person.avatar,
      role,
      region: person.region || 'HQ',
      office: person.localOffice || 'HQ',
      title: person.positionName,
      active: person.isActive,
      email: person.email,
      phone: person.mobilePhone,
      reportsTo: person.leaderName,
    };
  });

  // Accounts the app knows that the demo staff list does not (e.g. created during the session).
  known.forEach((k) => {
    if (seen.has(k.displayName)) return;
    seen.add(k.displayName);
    const role = roleKey(k.role);
    const office = k.localOffice || (role === 'hq' ? 'HQ' : `${k.region} region`);
    people.push({
      id: String(k.id),
      name: k.displayName,
      avatar: k.avatar || buildAvatar(200 + people.length),
      role,
      region: k.region || 'HQ',
      office,
      title: k.positionName || 'Public Affairs Specialist',
      active: k.isActive,
      email: k.email || `${k.displayName.toLowerCase().replace(/[’'.]/g, '').replace(/\s+/g, '.')}@interorbit.example`,
      phone: k.mobilePhone || '',
      reportsTo: role === 'hq' ? 'Jason Ward' : (officeLeadOf(office)?.displayName || regionDirectorOf(k.region)?.displayName || 'Jason Ward'),
    });
  });

  return people.map((p, index) => toMember(p, index, R));
}

let cache: DirectoryMember[] | null = null;

/** Builds (or reuses) the demo roster. Pass the accounts the app already knows so their names come first. */
export function buildDemoRoster(known: DirectoryInput[] = []): DirectoryMember[] {
  if (cache && known.length === 0) return cache;
  const roster = buildRoster(known);
  cache = roster;
  return roster;
}

export function getRoster(): DirectoryMember[] {
  return cache ?? buildDemoRoster([]);
}

export function findRosterMember(name: string): DirectoryMember | undefined {
  return getRoster().find((m) => m.name === name);
}

export function rosterMembers(scope: { region?: string; office?: string }): DirectoryMember[] {
  return getRoster().filter((m) => (!scope.region || m.region === scope.region) && (!scope.office || m.office === scope.office));
}

export function memberToMdm(m: DirectoryMember): MdmMemberResult {
  return {
    id: m.id, code: /^EMP\d+$/.test(m.id) ? m.id : `EMP${String(Math.abs(Array.from(m.id).reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % 900000 + 100000)}`, sapEmployeeNumber: '', adDomainAccount: '',
    name: m.name, companyEmail: m.email, organization: m.office, organizationName: m.office, company: '', companyName: '', positionName: m.title, dutyName: '',
    avatar: m.avatar || '', employeeStatusName: m.active ? 'Active' : 'Inactive', leaderName: m.reportsTo, mobilePhone: m.phone, imUserId: '', isOrganLeader: false,
    militaryBranchName: 'Public Affairs',
  };
}
