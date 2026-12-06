import type { PrismaClient } from '@prisma/client';
import { FIELD_LABELS } from '@/lib/constants';

export interface AuditChangeEntry {
  label: string;
  old: string;
  new: string;
  oldDisplay?: string;
  newDisplay?: string;
}

const AUDIT_LABEL_OVERRIDES: Record<string, string> = {
  targetCategoryId: 'Target List',
};

function getLabel(field: string): string {
  return AUDIT_LABEL_OVERRIDES[field] || FIELD_LABELS[field] || field;
}

const DISPLAY_FIELDS = new Set(['maintainer', 'filler', 'targetCategoryId']);

// ---------------------------------------------------------------------------
// normalizeChanges - reads both the new and old formats
// ---------------------------------------------------------------------------

function isRichEntry(val: unknown): val is AuditChangeEntry {
  return typeof val === 'object' && val !== null && 'new' in val;
}

export function normalizeChanges(raw: unknown): Record<string, AuditChangeEntry> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, AuditChangeEntry> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (isRichEntry(val)) {
      result[key] = { ...val, label: val.label || getLabel(key) };
    } else {
      result[key] = { label: getLabel(key), old: '', new: String(val ?? '') };
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// extractNewValues - extracts the raw new values when an approval writes back
// ---------------------------------------------------------------------------

export function extractNewValues(changes: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(changes)) {
    if (isRichEntry(val)) {
      result[key] = val.new;
    } else {
      result[key] = val;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// resolveDisplayValue - resolves readable names for maintainer/filler/targetCategoryId only
// ---------------------------------------------------------------------------

interface PersonInput {
  id?: string;
  code?: string;
  name?: string;
  displayName?: string;
}

function splitList(raw: string): string[] {
  return raw.split(/[,,;\s]+/).map((s) => s.trim()).filter(Boolean);
}

async function resolveUidsToNames(
  prisma: PrismaClient,
  rawValue: string,
): Promise<string> {
  if (!rawValue.trim()) return '';

  const t = rawValue.trim();

  // Prefer parsing the JSON array format [{"code":"E12345","name":"John Doe"}]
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

        // Use the name when present; look up the User table when it is missing
        const missing = people.filter((p) => !p.name).map((p) => p.uid);
        const nameMap = new Map<string, string>();
        if (missing.length) {
          const users = await prisma.user.findMany({
            where: { id: { in: missing } },
            select: { id: true, displayName: true },
          });
          for (const u of users) nameMap.set(u.id, u.displayName);
        }

        return people
          .map((p) => p.name || nameMap.get(p.uid) || p.uid)
          .join(', ');
      }
    } catch {
      // fall through
    }
  }

  // Comma-separated UID string
  const uids = splitList(t);
  if (!uids.length) return '';

  const users = await prisma.user.findMany({
    where: { id: { in: uids } },
    select: { id: true, displayName: true },
  });
  const nameMap = new Map(users.map((u) => [u.id, u.displayName]));

  return uids.map((uid) => nameMap.get(uid) || uid).join(', ');
}

async function resolveDisplayValue(
  field: string,
  rawValue: string | null | undefined,
  prisma: PrismaClient,
): Promise<string | undefined> {
  if (rawValue === null || rawValue === undefined || rawValue === '') return undefined;

  if (field === 'maintainer' || field === 'filler') {
    const display = await resolveUidsToNames(prisma, rawValue);
    return display || undefined;
  }

  if (field === 'targetCategoryId') {
    const id = Number(rawValue);
    if (Number.isNaN(id)) return undefined;
    const cat = await prisma.targetCategory.findUnique({
      where: { id },
      select: { name: true },
    });
    return cat?.name || undefined;
  }

  return undefined;
}

// ---------------------------------------------------------------------------
// buildAuditChanges - builds the full audit changes on write changes
// ---------------------------------------------------------------------------

export interface BuildAuditHints {
  maintainerNames?: string;
  fillerNames?: string;
}

export async function buildAuditChanges(
  existingRecord: Record<string, unknown>,
  newValues: Record<string, unknown>,
  prisma: PrismaClient,
  hints?: BuildAuditHints,
): Promise<Record<string, AuditChangeEntry>> {
  const result: Record<string, AuditChangeEntry> = {};

  for (const [field, newVal] of Object.entries(newValues)) {
    if (newVal === undefined) continue;

    const oldVal = existingRecord[field];
    const oldStr = String(oldVal ?? '');
    const newStr = String(newVal ?? '');

    if (oldStr === newStr) continue;

    const entry: AuditChangeEntry = {
      label: getLabel(field),
      old: oldStr,
      new: newStr,
    };

    if (DISPLAY_FIELDS.has(field)) {
      // old display
      const oldDisplay = await resolveDisplayValue(field, oldStr || null, prisma);
      if (oldDisplay) entry.oldDisplay = oldDisplay;

      // new display - prefer hints (names the caller already resolved)
      if (field === 'maintainer' && hints?.maintainerNames) {
        entry.newDisplay = hints.maintainerNames;
      } else if (field === 'filler' && hints?.fillerNames) {
        entry.newDisplay = hints.fillerNames;
      } else {
        const newDisplay = await resolveDisplayValue(field, newStr || null, prisma);
        if (newDisplay) entry.newDisplay = newDisplay;
      }
    }

    result[field] = entry;
  }

  return result;
}
