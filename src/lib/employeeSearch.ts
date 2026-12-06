// Employee search keyword normalization and unified ranking
// Principle: never filter, only rank. People who clearly left go last; active/unknown go first.
import { isResigned } from './employeeStatus';

export function normalizeKeyword(raw: string): string {
  return raw
    .replace(/\s+/g, '')
    .replace(/　/g, '')
    .trim()
    .toLowerCase();
}

export type KeywordKind = 'email' | 'code' | 'name';

export function detectKeywordKind(k: string): KeywordKind {
  const v = k.trim();
  if (v.includes('@')) return 'email';
  if (/^[a-z0-9_\-.]+$/i.test(v) && /\d/.test(v)) return 'code';
  return 'name';
}

export interface RankableEmployee {
  name?: string;
  code?: string;
  sapEmployeeNumber?: string;
  adDomainAccount?: string;
  companyEmail?: string;
  employeeStatusName?: string | null;
}

// 6 6-tier ranking (smaller numbers rank higher):
//   not left: exact (1) / contains (2) / other(3)
//   clearly left: exact (11) / contains (12) / other(13)
// unknown is treated the same as not left, without demotion
export function rankEmployeeSearchResult(emp: RankableEmployee, keyword: string): number {
  const k = normalizeKeyword(keyword);
  const base = isResigned(emp) ? 10 : 0;

  const idFields = [emp.code, emp.sapEmployeeNumber, emp.adDomainAccount, emp.companyEmail]
    .map((s) => (s ?? '').toLowerCase());
  const name = (emp.name ?? '').toLowerCase();

  const exactMatch =
    idFields.some((v) => v && v === k) || (name && name === k);
  const partialMatch =
    (name && name.includes(k)) || idFields.some((v) => v && v.includes(k));

  if (exactMatch) return base + 1;
  if (partialMatch) return base + 2;
  return base + 3;
}

export function sortEmployeeSearchResults<T extends RankableEmployee>(
  list: T[],
  keyword: string,
): T[] {
  return [...list].sort((a, b) => {
    const ra = rankEmployeeSearchResult(a, keyword);
    const rb = rankEmployeeSearchResult(b, keyword);
    if (ra !== rb) return ra - rb;
    return (a.name ?? '').localeCompare(b.name ?? '', 'en-US');
  });
}
