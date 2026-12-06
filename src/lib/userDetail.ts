import type { MdmMemberResult } from '@/components/MemberSearchDropdown';
import type { MemberAccountDetail } from '@/components/MdmMemberDetailModal';
import { roleLabel, safeOrgName } from '@/lib/userRole';

export interface UserDetailResult {
  mdm: MdmMemberResult;
  account: MemberAccountDetail;
}

// Module-level cache shared across all components.
const cache = new Map<string, Promise<UserDetailResult | null>>();

// Batching: collect codes within a microtask, fire one request.
let pendingBatch: { code: string; resolve: (v: UserDetailResult | null) => void }[] = [];
let batchScheduled = false;

function mapUserToResult(u: Record<string, any>): UserDetailResult {
  const companyName = safeOrgName(u.employeeOrg?.companyName) || '';
  const organizationName =
    safeOrgName(u.employeeOrg?.organizationName) ||
    safeOrgName(u.employeeOrg?.departmentName) ||
    safeOrgName(u.employeeOrg?.secondaryOrgName) ||
    safeOrgName(u.employeeOrg?.militaryBranchName) ||
    safeOrgName(u.localOffice) ||
    '';

  const mdm: MdmMemberResult = {
    id: u.id,
    code: u.employeeCode || u.id,
    sapEmployeeNumber: u.sapEmployeeNumber ?? '',
    adDomainAccount: u.adDomainAccount ?? '',
    name: u.displayName,
    companyEmail: u.email ?? '',
    organization: u.organization ?? '',
    organizationName,
    company: u.company ?? '',
    companyName,
    positionName: u.positionName ?? '',
    dutyName: u.dutyName ?? '',
    avatar: u.avatar ?? '',
    employeeStatusName: u.employeeOrg?.employeeStatusName || u.employeeStatusName || '',
    leaderName: u.leaderName ?? '',
    mobilePhone: u.mobilePhone ?? '',
    imUserId: u.imUserId ?? '',
    isOrganLeader: u.isOrganLeader ?? false,
    militaryBranchName: u.employeeOrg?.militaryBranchName || '',
    secondaryOrgName: safeOrgName(u.employeeOrg?.secondaryOrgName) || '',
    organizationLabel: u.employeeOrg?.organizationLabel || '',
  };

  const account: MemberAccountDetail = {
    role: u.role,
    roleLabel: u.role ? roleLabel(u.role) : undefined,
    region: u.region,
    isActive: u.isActive,
  };

  return { mdm, account };
}

function flushBatch() {
  batchScheduled = false;
  const batch = pendingBatch;
  pendingBatch = [];
  if (!batch.length) return;

  const ids = batch.map(b => b.code);
  const url = `/api/users?ids=${encodeURIComponent(ids.join(','))}`;

  fetch(url)
    .then(r => (r.ok ? r.json() : []))
    .then((json: any[]) => {
      const list = Array.isArray(json) ? json : [];
      const byId = new Map<string, UserDetailResult>();
      for (const u of list) {
        byId.set(u.id, mapUserToResult(u));
      }
      for (const item of batch) {
        item.resolve(byId.get(item.code) ?? null);
      }
    })
    .catch(() => {
      for (const item of batch) item.resolve(null);
    });
}

/**
 * Fetch user detail with automatic batching.
 * Calls within the same microtask are merged into a single /api/users?ids=... request.
 */
export function fetchUserDetail(code: string): Promise<UserDetailResult | null> {
  if (cache.has(code)) return cache.get(code)!;

  const p = new Promise<UserDetailResult | null>((resolve) => {
    pendingBatch.push({ code, resolve });
    if (!batchScheduled) {
      batchScheduled = true;
      queueMicrotask(flushBatch);
    }
  });

  cache.set(code, p);
  return p;
}
