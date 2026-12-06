import type { PrismaClient } from '@prisma/client';
import { getDirectoryProvider } from '@/server/directory';


interface PersonInput {
  id?: string;
  code?: string;
  name?: string;
  displayName?: string;
}

interface ParsedPerson {
  uid: string;
  name: string;
}

interface ParsedPeopleFieldResult {
  uids: string;
  names: string;
  unmatchedUids: string[];
}

interface MdmEmployee {
  Code?: unknown;
  Name?: unknown;
  [key: string]: unknown;
}

interface BatchResolvePeopleNamesOptions {
  mdmConcurrency?: number;
}

// INITIAL_IMPORT_TOOL_START
// Excel initial imports paste several employee IDs; common separators are accepted.
export function splitList(raw: string): string[] {
  return raw.split(/[,,;\s]+/).map((s) => s.trim()).filter(Boolean)
    .map((s) => /^\d+$/.test(s) ? s.padStart(8, '0') : s);
}
// INITIAL_IMPORT_TOOL_END

async function queryMdmName(uid: string, exact: boolean): Promise<string> {
  const provider = getDirectoryProvider();
  if (!provider.isConfigured('employee')) return '';

  try {
    const page = await provider.query({
      entity: 'employee',
      filters: [{ field: 'Code', op: exact ? '=' : 'LIKE', value: exact ? uid : `%${uid}%` }],
      pageSize: 5,
      timeoutMs: 5000,
      silent: true,
    });
    const list = page.rows as MdmEmployee[];
    const exactMatch = list.find((item) => String(item.Code ?? '').trim() === uid);
    const item = exactMatch || list[0];
    return item ? String(item.Name ?? '').trim() : '';
  } catch {
    return '';
  }
}

async function fetchNameFromMdm(uid: string): Promise<string> {
  const exactName = await queryMdmName(uid, true);
  if (exactName) return exactName;
  return queryMdmName(uid, false);
}

async function resolveMissingNames(
  prisma: PrismaClient,
  people: ParsedPerson[],
): Promise<ParsedPerson[]> {
  return (await resolveMissingNamesDetailed(prisma, people)).people;
}

// INITIAL_IMPORT_TOOL_START
// Return unmatched employee IDs for the initial Excel import, used for import warnings; does not change how people fields are stored.
async function resolveMissingNamesDetailed(
  prisma: PrismaClient,
  people: ParsedPerson[],
): Promise<{ people: ParsedPerson[]; unmatchedUids: string[] }> {
  const missing = people.filter((p) => !p.name || p.name === p.uid).map((p) => p.uid);
  if (!missing.length) return { people, unmatchedUids: [] };

  const users = await prisma.user.findMany({
    where: { id: { in: missing } },
    select: { id: true, displayName: true },
  });
  const nameMap = new Map(users.map((u) => [u.id, u.displayName]));

  const stillMissing = missing.filter((uid) => !nameMap.get(uid));
  const mdmPairs = await Promise.all(stillMissing.map(async (uid) => [uid, await fetchNameFromMdm(uid)] as const));
  for (const [uid, name] of mdmPairs) {
    if (name) nameMap.set(uid, name);
  }

  const unmatchedUids: string[] = [];
  const resolvedPeople = people.map((p) => {
    const resolvedName = nameMap.get(p.uid) || p.name || p.uid;
    if (resolvedName === p.uid) unmatchedUids.push(p.uid);
    return { uid: p.uid, name: resolvedName };
  });

  return { people: resolvedPeople, unmatchedUids };
}
// INITIAL_IMPORT_TOOL_END

export async function parsePeopleField(
  prisma: PrismaClient,
  raw: string | undefined,
): Promise<{ uids: string; names: string }> {
  if (!raw || !raw.trim()) return { uids: '', names: '' };

  const t = raw.trim();
  if (t.startsWith('[')) {
    try {
      const arr = JSON.parse(t) as PersonInput[];
      if (Array.isArray(arr)) {
        const people = arr
          .map((u) => ({
            uid: String(u.code || u.id || '').trim(),
            name: String(u.name || u.displayName || '').trim(),
          }))
          .filter((p) => p.uid);
        const resolved = await resolveMissingNames(prisma, people);
        return {
          uids: resolved.map((p) => p.uid).join(','),
          names: resolved.map((p) => p.name).join(' / '),
        };
      }
    } catch {
      // fall through to comma-separated IDs
    }
  }

  const people = splitList(t).map((uid) => ({ uid, name: '' }));
  const resolved = await resolveMissingNames(prisma, people);
  return {
    uids: resolved.map((p) => p.uid).join(','),
    names: resolved.map((p) => p.name).join(' / '),
  };
}

// INITIAL_IMPORT_TOOL_START
// Initial import only: keep the maintainer/filler ID lists and report MDM/local user mismatches to the import summary.
export async function parsePeopleFieldForInitialImport(
  prisma: PrismaClient,
  raw: string | undefined,
): Promise<ParsedPeopleFieldResult> {
  if (!raw || !raw.trim()) return { uids: '', names: '', unmatchedUids: [] };

  const t = raw.trim();
  if (t.startsWith('[')) {
    try {
      const arr = JSON.parse(t) as PersonInput[];
      if (Array.isArray(arr)) {
        const people = arr
          .map((u) => ({
            uid: String(u.code || u.id || '').trim(),
            name: String(u.name || u.displayName || '').trim(),
          }))
          .filter((p) => p.uid);
        const resolved = await resolveMissingNamesDetailed(prisma, people);
        return {
          uids: resolved.people.map((p) => p.uid).join(','),
          names: resolved.people.map((p) => p.name).join(' / '),
          unmatchedUids: resolved.unmatchedUids,
        };
      }
    } catch {
      // fall through to separated employee IDs
    }
  }

  const people = splitList(t).map((uid) => ({ uid, name: '' }));
  const resolved = await resolveMissingNamesDetailed(prisma, people);
  return {
    uids: resolved.people.map((p) => p.uid).join(','),
    names: resolved.people.map((p) => p.name).join(' / '),
    unmatchedUids: resolved.unmatchedUids,
  };
}
// INITIAL_IMPORT_TOOL_END

// INITIAL_IMPORT_TOOL_START
export async function batchResolvePeopleNames(
  prisma: PrismaClient,
  uids: string[],
  options?: BatchResolvePeopleNamesOptions,
): Promise<Map<string, string>> {
  const nameMap = new Map<string, string>();
  if (!uids.length) return nameMap;

  const users = await prisma.user.findMany({
    where: { id: { in: uids } },
    select: { id: true, displayName: true },
  });
  for (const u of users) {
    if (u.displayName) nameMap.set(u.id, u.displayName);
  }

  const stillMissing = uids.filter((uid) => !nameMap.has(uid));
  const concurrency = Math.max(1, options?.mdmConcurrency ?? 10);
  for (let i = 0; i < stillMissing.length; i += concurrency) {
    const chunk = stillMissing.slice(i, i + concurrency);
    const results = await Promise.all(chunk.map(async (uid) => [uid, await fetchNameFromMdm(uid)] as const));
    for (const [uid, name] of results) {
      if (name) nameMap.set(uid, name);
    }
  }

  return nameMap;
}
// INITIAL_IMPORT_TOOL_END

export function extractDisplayNames(raw: string | null | undefined): string {
  if (!raw) return '';
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      return (arr as PersonInput[])
        .map((p) => p.name || p.displayName || p.code || p.id || '')
        .filter(Boolean)
        .join(' / ');
    }
  } catch {
    // old and current format: plain display name string
  }
  return raw;
}
