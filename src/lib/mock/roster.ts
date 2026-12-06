// Shared demo roster: the Members directory, the person popup and the region / office panels all read the same people,
// so names, faces and reporting lines stay consistent everywhere.

import { REGION_LOCAL_OFFICES } from '@/lib/mock/constants';
import { buildAvatar, findMockPerson } from '@/lib/mock/people';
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

const FIRST = ['James', 'Emily', 'Michael', 'Priya', 'Daniel', 'Sofia', 'Kevin', 'Rachel', 'Tom', 'Aisha', 'Brandon', 'Chloe', 'David', 'Elena', 'Felix', 'Grace', 'Hiro', 'Ines', 'Jordan', 'Kara', 'Leo', 'Maya', 'Nate', 'Olga', 'Paul', 'Quinn', 'Rosa', 'Sam', 'Tara', 'Umar', 'Vera', 'Wes', 'Xin', 'Yara', 'Zack', 'Alana', 'Ben', 'Carmen', 'Derek', 'Erin', 'Farah', 'Gabe', 'Hana', 'Ivan', 'Jade', 'Kyle', 'Lena', 'Marco', 'Nina', 'Omar'];
const LAST = ['Carter', 'Chen', 'Rivera', 'Raman', 'Brooks', 'Martinez', 'O’Neil', 'Moore', 'Becker', 'Khan', 'Lee', 'Dubois', 'Kim', 'Novak', 'Hart', 'Ito', 'Silva', 'Park', 'Walsh', 'Gupta', 'Young', 'Diaz', 'Schmidt', 'Adams', 'Baker', 'Cruz', 'Evans', 'Fox', 'Green', 'Hall', 'Jensen', 'Lin', 'Meyer', 'Nash', 'Ortiz', 'Patel', 'Reyes', 'Stone', 'Tran'];
const TITLES = ['Public Affairs Manager', 'Government Relations Lead', 'Communications Specialist', 'Community Relations Manager', 'Policy Analyst', 'Media Relations Manager', 'External Affairs Associate', 'Office Manager', 'Senior Policy Advisor'];
const CONTACTS = ['Elena Lopez · LA County Industry & Technology', 'Sarah Kim · Office of the Governor', 'Laura Bennett · Missouri Business Council', 'Priya Nair · Semiconductor Industry Association', 'Grace Bennett · Orlando Ledger', 'Liam Reed · North Carolina Business Council'];
const ACTIVITY = ['Logged a meeting with', 'Updated the title of', 'Added a new relationship:', 'Logged a call with'];

function buildRoster(known: DirectoryInput[]): DirectoryMember[] {
  const R = seeded(42);
  const pick = <T,>(list: T[]) => list[Math.floor(R() * list.length)];
  const regions = Object.keys(REGION_LOCAL_OFFICES);
  const seen = new Set<string>();
  const people: Array<Omit<DirectoryMember, 'mix' | 'days' | 'recent' | 'email' | 'phone' | 'reportsTo'>> = [];

  // The accounts the demo already has come first, so names match the rest of the app.
  known.forEach((k) => {
    if (seen.has(k.displayName)) return;
    seen.add(k.displayName);
    people.push({
      id: String(k.id),
      name: k.displayName,
      avatar: k.avatar,
      role: roleKey(k.role),
      region: k.region || 'HQ',
      office: k.localOffice || (roleKey(k.role) === 'hq' ? 'HQ' : `${k.region} region`),
      title: k.positionName || pick(TITLES),
      active: k.isActive,
    });
  });
  if (!seen.has('Jason Ward')) {
    seen.add('Jason Ward');
    people.unshift({ id: 'demo-jason', name: 'Jason Ward', role: 'hq', region: 'HQ', office: 'HQ', title: 'Director of Public Affairs', active: true });
  }

  if (!seen.has('Olivia Chen')) {
    seen.add('Olivia Chen');
    people.splice(1, 0, { id: 'demo-olivia', name: 'Olivia Chen', role: 'hq', region: 'HQ', office: 'HQ', title: 'VP, Government Relations', active: true });
  }

  let guard = 0;
  while (people.length < 152 && guard < 5000) {
    guard += 1;
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    if (seen.has(name)) continue;
    seen.add(name);
    const hq = R() < 0.07;
    const region = hq ? 'HQ' : pick(regions);
    const x = R();
    const role: RoleKey = hq ? (x < 0.35 ? 'hq' : 'local') : x < 0.1 ? 'region' : 'local';
    people.push({
      id: `demo-${people.length}`,
      name,
      role,
      region,
      office: hq ? 'HQ' : role === 'region' ? `${region} region` : pick(REGION_LOCAL_OFFICES[region]),
      title: role === 'region' ? 'Regional Director' : pick(TITLES),
      active: R() > 0.06,
    });
  }

  const adminOf: Record<string, string> = {};
  people.forEach((p) => { if (p.role === 'region' && !adminOf[p.region]) adminOf[p.region] = p.name; });

  const result = people.map((p, index) => {
    const owned = Math.floor(R() * (p.role === 'local' ? 18 : 36)) + (index < 4 ? 14 : 0);
    const mix = [0, 0, 0, 0, 0];
    for (let k = 0; k < owned; k += 1) mix[[0, 1, 1, 2, 2, 2, 3, 3, 4][Math.floor(R() * 9)]] += 1;
    const days = p.active ? Math.floor(Math.pow(R(), 3) * 30) : 60 + Math.floor(R() * 90);
    const handle = p.name.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, '.');
    const recent = owned
      ? [0, 1, 2].map((i) => `${ACTIVITY[(index + i) % ACTIVITY.length]} ${CONTACTS[(index * 3 + i) % CONTACTS.length].split(' · ')[0]}`)
      : [];
    return {
      ...p,
      // Same face as everywhere else for known demo people; a stable generated one for the rest of the roster
      avatar: p.avatar || findMockPerson(p.name)?.avatar || buildAvatar(40 + index),
      email: `${handle}@interorbit.demo`,
      phone: `+1 (${200 + (index * 37) % 700}) 555-${String(1000 + (index * 913) % 9000).slice(0, 4)}`,
      mix,
      days,
      recent,
      reportsTo: p.name === 'Olivia Chen' ? 'Robert Hayes' : p.role === 'hq' ? 'Olivia Chen' : p.role === 'region' ? 'Jason Ward' : adminOf[p.region] || 'Jason Ward',
    };
  });
  return result;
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
    id: m.id, code: `EMP${String(Math.abs(Array.from(m.id).reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % 900000 + 100000)}`, sapEmployeeNumber: '', adDomainAccount: '',
    name: m.name, companyEmail: m.email, organization: m.office, organizationName: m.office, company: '', companyName: '', positionName: m.title, dutyName: '',
    avatar: m.avatar || '', employeeStatusName: m.active ? 'Active' : 'Inactive', leaderName: m.reportsTo, mobilePhone: m.phone, imUserId: '', isOrganLeader: false,
    militaryBranchName: 'Public Affairs',
  };
}
