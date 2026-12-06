import type { PrismaClient } from '@prisma/client';
import { sameEmployeeCode } from './employeeCode';
import { getDirectoryProvider } from '@/server/directory';


// ─── Shared types ──────────────────────────────────────────────────────────────

export interface OrgCompany {
  organization: string;
  company: string;
  organizationName?: string;
  companyName?: string;
  departmentName?: string;
  department?: string;
  employeeStatusName?: string;
  /** Which tier this org data came from: json/mdm means MDM recognizes the employee ID; user only means an Interorbit account exists */
  source?: 'json' | 'user' | 'mdm';
}

// ─── Level 1: extract from the client's MDM JSON organization/company ───────────────────

interface PersonJson {
  id?: string;
  code?: string;
  ID?: string;
  Code?: string;
  organization?: string;
  Organization?: string;
  organizationName?: string;
  OrganizationName?: string;
  company?: string;
  Company?: string;
  companyName?: string;
  CompanyName?: string;
  department?: string;
  Department?: string;
  departmentName?: string;
  DepartmentName?: string;
  employeeStatusName?: string;
  EmployeeStatusName?: string;
  [key: string]: unknown;
}

function text(value: unknown): string {
  return String(value ?? '').trim();
}

export function extractOrgFromJson(raw: string | undefined): Map<string, OrgCompany> {
  const map = new Map<string, OrgCompany>();
  if (!raw || !raw.trim().startsWith('[')) return map;
  try {
    const arr = JSON.parse(raw) as PersonJson[];
    if (!Array.isArray(arr)) return map;
    for (const p of arr) {
      const uid = text(p.code || p.id || p.Code || p.ID);
      if (!uid) continue;
      const org = text(p.organization || p.Organization);
      const comp = text(p.company || p.Company);
      const organizationName = text(p.organizationName || p.OrganizationName);
      const companyName = text(p.companyName || p.CompanyName);
      const department = text(p.department || p.Department);
      const departmentName = text(p.departmentName || p.DepartmentName || department);
      const employeeStatusName = text(p.employeeStatusName || p.EmployeeStatusName);
      if (org || comp || organizationName || companyName || departmentName || department || employeeStatusName) {
        map.set(uid, {
          source: 'json',
          organization: org,
          company: comp,
          organizationName,
          companyName,
          departmentName,
          department,
          employeeStatusName,
        });
      }
    }
  } catch { /* not JSON */ }
  return map;
}

// ─── Level 3: MDM API fallback ────────────────────────────────────────────────

interface MdmEmployee {
  Code?: unknown;
  SAPEmployeeNumber?: unknown;
  Organization?: unknown;
  OrganizationName?: unknown;
  Company?: unknown;
  CompanyName?: unknown;
  Department?: unknown;
  DepartmentName?: unknown;
  EmployeeStatusName?: unknown;
  [key: string]: unknown;
}

async function queryOrgCompanyFromMdm(uid: string, exact: boolean): Promise<OrgCompany | null> {
  const provider = getDirectoryProvider();
  if (!provider.isConfigured('employee')) return null;
  try {
    const page = await provider.query({
      entity: 'employee',
      filters: [{ field: 'Code', op: exact ? '=' : 'LIKE', value: exact ? uid : `%${uid}%` }],
      pageSize: 5,
      timeoutMs: 5000,
      silent: true,
    });
    const list = page.rows as MdmEmployee[];
    // LIKE A LIKE query also returns people whose employee ID contains these digits; only accept an exact ID match,
    // and treat anything else as not found: better to fail than to attach a relationship to the wrong person.
    const item = list.find((entry) =>
      sameEmployeeCode(String(entry.Code ?? ''), uid)
      || sameEmployeeCode(String(entry.SAPEmployeeNumber ?? ''), uid),
    );
    if (!item) return null;
    return {
      organization: text(item.Organization),
      company: text(item.Company),
      organizationName: text(item.OrganizationName),
      companyName: text(item.CompanyName),
      departmentName: text(item.DepartmentName ?? item.Department),
      department: text(item.Department),
      employeeStatusName: text(item.EmployeeStatusName),
    };
  } catch {
    return null;
  }
}

export async function fetchOrgCompanyFromMdm(uid: string): Promise<OrgCompany | null> {
  const exactResult = await queryOrgCompanyFromMdm(uid, true);
  if (exactResult && (exactResult.organization || exactResult.company)) return exactResult;
  return queryOrgCompanyFromMdm(uid, false);
}

// ─── Three-tier combined lookup ──────────────────────────────────────────────────────────

export interface ResolveOrgCompanyOptions {
  maintainerRaw?: string;
  skipMdmApi?: boolean;
  cache?: Map<string, OrgCompany>;
  mdmConcurrency?: number;
}

export async function resolveOrgCompanyBatch(
  prisma: PrismaClient,
  uids: string[],
  options?: ResolveOrgCompanyOptions,
): Promise<Map<string, OrgCompany>> {
  const result = new Map<string, OrgCompany>();
  if (!uids.length) return result;

  const cache = options?.cache;
  let pending = uids.slice();

  // Level 0: cache
  if (cache) {
    const remaining: string[] = [];
    for (const uid of pending) {
      const cached = cache.get(uid);
      if (cached) {
        result.set(uid, cached);
      } else {
        remaining.push(uid);
      }
    }
    pending = remaining;
  }

  // Level 1: MDM JSON from frontend
  if (options?.maintainerRaw && pending.length > 0) {
    const jsonMap = extractOrgFromJson(options.maintainerRaw);
    const remaining: string[] = [];
    for (const uid of pending) {
      const oc = jsonMap.get(uid);
      if (oc) {
        result.set(uid, oc);
        cache?.set(uid, oc);
      } else {
        remaining.push(uid);
      }
    }
    pending = remaining;
  }

  // Level 2: User table
  if (pending.length > 0) {
    const users = await prisma.user.findMany({
      where: { id: { in: pending } },
      select: { id: true, organization: true, company: true },
    });
    const foundSet = new Map(users.filter((u) => u.organization || u.company).map((u) => [u.id, u]));
    const remaining: string[] = [];
    for (const uid of pending) {
      const u = foundSet.get(uid);
      if (u) {
        const oc: OrgCompany = { organization: u.organization || '', company: u.company || '', source: 'user' };
        result.set(uid, oc);
        cache?.set(uid, oc);
      } else {
        remaining.push(uid);
      }
    }
    pending = remaining;
  }

  // Level 3: MDM API (concurrent with limit)
  if (pending.length > 0 && !options?.skipMdmApi) {
    const mdmConcurrency = Math.max(1, options?.mdmConcurrency ?? 10);
    for (let i = 0; i < pending.length; i += mdmConcurrency) {
      const chunk = pending.slice(i, i + mdmConcurrency);
      const results_chunk = await Promise.all(chunk.map(async (uid) => ({ uid, oc: await fetchOrgCompanyFromMdm(uid) })));
      for (const { uid, oc } of results_chunk) {
        if (oc && (oc.organization || oc.company)) {
          result.set(uid, { ...oc, source: 'mdm' });
          cache?.set(uid, { ...oc, source: 'mdm' });
        } else {
          cache?.set(uid, { organization: '', company: '' });
        }
      }
    }
  }

  return result;
}
