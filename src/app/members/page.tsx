'use client';

import OfficeMap from '@/components/members/OfficeMap';
import { findDemoOffice, findDemoRegion, officeAddress, officesOfRegion } from '@/lib/mock/offices';
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { CaretDown, DotsThree, MagnifyingGlass, PauseCircle, PlayCircle, Trash, UserCircle, X } from '@phosphor-icons/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { flushSync } from 'react-dom';
import { useAuth } from '@/components/AuthProvider';
import DropdownSelect from '@/components/DropdownSelect';
import { ContentMessageState, InlineLoadingState, TableStateRow } from '@/components/StateDisplay';
import { OrbitLogoLoader, LoadingButton, TableSkeleton, startProgress, doneProgress } from '@/components/loading';
import Toast from '@/components/Toast';
import MemberSearchDropdown, { type MdmMemberResult } from '@/components/MemberSearchDropdown';
import { EmployeeTag } from '@/components/EmployeeMultiSelect';
import MdmMemberDetailModal, { type MemberAccountDetail } from '@/components/MdmMemberDetailModal';
import { fetchUserDetail } from '@/lib/userDetail';
import { isRegionRole, normalizeRole, roleLabel } from '@/lib/userRole';
import { REGION_OPTIONS, normalizeRegionName } from '@/lib/constants';
import { taskCenterMockMemberCandidates } from '@/lib/mock/taskCenter';
import MemberDirectory from '@/components/members/MemberDirectory';
import SectionHeader from '@/components/dashboard/shared/SectionHeader';
import PermissionsView from '@/components/members/PermissionsView';

const MoreHorizontal = DotsThree;
const Trash2 = Trash;

type MemberTab = 'all' | 'hq' | 'region' | 'local';

// "all" is the everyday directory. The other three are account setup (create, bind, deactivate),
// grouped behind one "Accounts" switch so day-to-day browsing never needs tab-hopping.
const MEMBER_TABS: Array<{ key: MemberTab; label: string }> = [
  { key: 'all', label: 'Directory' },
  { key: 'hq', label: 'HQ' },
  { key: 'region', label: 'Region admins' },
  { key: 'local', label: 'Local offices' },
];

interface UserDirectoryItem {
  id: number | string;
  username: string;
  displayName: string;
  role: string;
  region: string;
  regionOverride?: string | null;
  hasAnomaly?: boolean;
  localOffice: string;
  currentOrgId?: number | null;
  isActive: boolean;
  email?: string | null;
  employeeId?: string;
  organization?: string;
  company?: string;
  avatar?: string | null;
  positionName?: string | null;
  leaderName?: string | null;
  mobilePhone?: string | null;
  createdAt?: string;
  updatedAt?: string;
  employeeOrg?: {
    organizationLabel?: string;
    militaryBranchName?: string;
    secondaryOrgName?: string;
    derivedRegionName?: string;
    organizationName?: string;
    companyName?: string;
    departmentName?: string;
    employeeStatusName?: string;
  } | null;
  // Graph-sourced extra fields (optional)
  mail?: string;
  jobTitle?: string;
  source?: 'db' | 'graph';
}

interface MemberRow {
  id: number | string;
  displayName: string;
  region: string;
  regionOverride?: string | null;
  hasAnomaly?: boolean;
  localOffice: string;
  currentOrgId?: number | null;
  isActive: boolean;
  permissionLabel: string;
  role: string;
  username?: string;
  email?: string | null;
  employeeId?: string;
  organization?: string;
  company?: string;
  organizationLabel?: string;
  militaryBranchName?: string;
  derivedRegionName?: string;
  organizationName?: string;
  companyName?: string;
  employeeStatusName?: string;
  positionName?: string | null;
  avatar?: string | null;
  leaderName?: string | null;
  mobilePhone?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

// REGION account (region-level account)
interface RegionUser {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  region: string;
  role?: string;
  isActive: boolean;
  avatar?: string | null;
  positionName?: string | null;
}

interface OrgDictItem {
  id: number | null;
  region: string;
  orgName: string;
  sortOrder: number;
  isActive: boolean;
  source?: 'dashboard' | 'orgDict';
}

interface RegionLocalOrgRow extends OrgDictItem {
  accounts: MemberRow[];
}

interface RegionDashboardOrgResponse {
  organizations?: Array<{
    name: string;
    kind: 'office' | 'ma';
    total: number;
  }>;
}

function regionUserToMdmResult(account: RegionUser): MdmMemberResult {
  return {
    id: account.id,
    code: account.id,
    sapEmployeeNumber: account.id,
    adDomainAccount: account.username,
    name: account.displayName,
    companyEmail: account.email || '',
    organization: '',
    organizationName: '',
    company: '',
    companyName: '',
    positionName: account.positionName || '',
    dutyName: '',
    avatar: account.avatar || '',
    employeeStatusName: '',
    leaderName: '',
    mobilePhone: '',
    imUserId: '',
    isOrganLeader: false,
    militaryBranchName: '',
    organizationLabel: '',
  };
}

function buildRegionMemberRow(account: RegionUser): MemberRow {
  return {
    id: account.id,
    displayName: account.displayName,
    region: account.region,
    localOffice: '',
    isActive: account.isActive,
    permissionLabel: roleLabel('REGION'),
    role: 'REGION',
    username: account.username,
    email: account.email,
    employeeId: account.id,
    organization: '',
    company: '',
    regionOverride: null,
    hasAnomaly: false,
    currentOrgId: null,
    positionName: account.positionName || '',
    avatar: account.avatar || null,
    organizationLabel: '',
    militaryBranchName: '',
    derivedRegionName: '',
    organizationName: '',
    companyName: '',
    employeeStatusName: '',
    leaderName: '',
    mobilePhone: '',
  };
}

function MemberActionConfirmModal({
  title,
  description,
  confirmLabel,
  confirmTone,
  loading,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  confirmTone: 'primary' | 'danger';
  loading: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ width: 'min(420px, 94vw)' }} onClick={(event) => event.stopPropagation()}>
        <h3 style={{ margin: '0 0 12px', fontSize: 16, color: 'var(--text-primary)' }}>{title}</h3>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.8 }}>{description}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading}>Cancel</button>
          <LoadingButton loading={loading} className={`btn ${confirmTone === 'danger' ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>
            {confirmLabel}
          </LoadingButton>
        </div>
      </div>
    </div>
  );
}

const permissionBadge = (isRegionLevel: boolean): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '4px 10px',
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 600,
  color: isRegionLevel ? 'var(--brand-400)' : 'var(--text-secondary)',
  background: isRegionLevel ? 'rgba(111, 165, 255, 0.12)' : 'var(--surface-2)',
  border: isRegionLevel ? '1px solid rgba(111, 165, 255, 0.24)' : '1px solid var(--border-default)',
});

const statusBadge = (isActive: boolean): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '4px 10px',
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 600,
  color: isActive ? 'var(--success)' : 'var(--text-secondary)',
  background: isActive ? 'var(--success-soft)' : 'var(--surface-2)',
  border: isActive ? '1px solid rgba(34, 197, 94, 0.24)' : '1px solid var(--border-default)',
});


const ORG_TAG_COLORS: ReadonlyArray<CSSProperties> = [
  { color: '#2563eb', background: 'rgba(37, 99, 235, 0.12)', border: '1px solid rgba(37, 99, 235, 0.24)' },
  { color: '#059669', background: 'rgba(5, 150, 105, 0.12)', border: '1px solid rgba(5, 150, 105, 0.24)' },
  { color: '#c2410c', background: 'rgba(194, 65, 12, 0.12)', border: '1px solid rgba(194, 65, 12, 0.24)' },
  { color: 'var(--brand-400)', background: 'rgba(54, 124, 247, 0.12)', border: '1px solid rgba(54, 124, 247, 0.24)' },
  { color: '#be123c', background: 'rgba(190, 18, 60, 0.12)', border: '1px solid rgba(190, 18, 60, 0.24)' },
  { color: '#0f766e', background: 'rgba(15, 118, 110, 0.12)', border: '1px solid rgba(15, 118, 110, 0.24)' },
];

function orgTagStyle(label: string): CSSProperties {
  let hash = 0;
  for (let i = 0; i < label.length; i += 1) hash = (hash + label.charCodeAt(i) * (i + 1)) % ORG_TAG_COLORS.length;
  return {
    display: 'inline-flex',
    alignItems: 'center',
    maxWidth: 180,
    padding: '4px 10px',
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 600,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    ...ORG_TAG_COLORS[hash],
  };
}

function OrganizationTags({ value }: { value?: string }) {
  const labels = (value || '').split(',').map((item) => item.trim()).filter(Boolean);
  if (!labels.length) return <span style={{ color: 'var(--text-dim)' }}>--</span>;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {labels.map((label) => (
        <span key={label} style={orgTagStyle(label)} title={label}>{label}</span>
      ))}
    </div>
  );
}


function AccountAddLoadingNotice({ message }: { message: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '10px 12px',
        borderRadius: 10,
        border: '1px solid rgba(54, 124, 247, 0.24)',
        background: 'rgba(54, 124, 247, 0.08)',
        color: 'var(--text-secondary)',
        fontSize: 12,
      }}
    >
      <span className="loading-spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />
      <span>{message}</span>
    </div>
  );
}

function waitForNextPaint() {
  if (typeof window === 'undefined') return Promise.resolve();
  return new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}


function memberToMdmResult(member: MemberRow): MdmMemberResult {
  return {
    id: String(member.id),
    code: member.employeeId || String(member.id),
    sapEmployeeNumber: member.employeeId || String(member.id),
    adDomainAccount: member.username || '',
    name: member.displayName,
    companyEmail: member.email || '',
    organization: member.organization || '',
    organizationName: member.organizationName || member.organizationLabel || '',
    company: member.company || '',
    companyName: member.companyName || '',
    positionName: member.positionName || '',
    dutyName: '',
    avatar: member.avatar || '',
    employeeStatusName: member.employeeStatusName || '',
    leaderName: member.leaderName || '',
    mobilePhone: member.mobilePhone || '',
    imUserId: '',
    isOrganLeader: false,
    militaryBranchName: member.militaryBranchName || '',
    organizationLabel: member.organizationLabel || '',
  };
}

function buildMockMembers(scopeRegion: string): MemberRow[] {
  return taskCenterMockMemberCandidates
    .filter((item) => normalizeRegionName(item.region) === normalizeRegionName(scopeRegion))
    .slice(0, 6)
    .map((item, index) => ({
      id: `mock-${scopeRegion}-${index}`,
      displayName: item.displayName,
      region: item.region,
      localOffice: item.localOffice,
      currentOrgId: null,
      isActive: index !== 2,
      role: 'LOCAL',
      permissionLabel: roleLabel('LOCAL'),
      organizationLabel: item.localOffice,
      militaryBranchName: '--',
    }));
}

function isMdmMemberInSystem(members: MemberRow[], mdmMember: MdmMemberResult) {
  if (mdmMember.systemAccount) return true;
  const code = (mdmMember.code || mdmMember.id).trim();
  if (!code) return false;
  return members.some((member) => String(member.id) === code || member.employeeId === code);
}

function isMdmMemberActive(mdmMember: MdmMemberResult) {
  return mdmMember.systemAccount?.isActive === true;
}

const MAX_LOCAL_ACCOUNTS_PER_ORG = 3;

function hasLocalAccountInOrg(users: UserDirectoryItem[], userId: string, org: OrgDictItem) {
  return users.some((item) => (
    String(item.id) === userId
    && normalizeRole(item.role) === 'LOCAL'
    && item.isActive
    && normalizeRegionName(item.region) === normalizeRegionName(org.region)
    && (item.currentOrgId === org.id || item.localOffice === org.orgName)
  ));
}

function hasRegionAccount(users: RegionUser[], userId: string, region: string) {
  return users.some((item) => (
    String(item.id) === userId
    && normalizeRegionName(item.region) === normalizeRegionName(region)
    && item.isActive
    && (!item.role || isRegionRole(item.role))
  ));
}

export default function MembersPage() {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [treeQuery, setTreeQuery] = useState('');
  const [scopeRegion, setScopeRegion] = useState('California');
  const [users, setUsers] = useState<UserDirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [keyword, setKeyword] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [dataSource, setDataSource] = useState<'db' | 'graph' | 'mock'>('db');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [memberMenu, setMemberMenu] = useState<{ member: MemberRow; top: number; left: number } | null>(null);
  const [pendingMemberAction, setPendingMemberAction] = useState<{ member: MemberRow; action: 'pause' | 'resume' | 'delete'  } | null>(null);
  const [memberActionTarget, setMemberActionTarget] = useState<string | null>(null);
  const [mdmDetailMember, setMdmDetailMember] = useState<MdmMemberResult | null>(null);
  const [addRegionKeyword, setAddRegionKeyword] = useState('');
  const [memberDetailMdm, setMemberDetailMdm] = useState<MdmMemberResult | null>(null);
  const [memberDetailAccount, setMemberDetailAccount] = useState<MemberAccountDetail | undefined>(undefined);
  const [mdmAddSubmitting, setMdmAddSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<MemberTab>('all');
  // Two extra pages share the view switch with Directory and Accounts
  const [extraView, setExtraView] = useState<'org' | 'perm' | null>(null);
  const [lastAccountTab, setLastAccountTab] = useState<MemberTab>('local');
  // The office picked in the Accounts tree (null = the region itself)
  const [accOfficeKey, setAccOfficeKey] = useState<string | null>(null);
  // Every region's offices for the tree, and which regions are unfolded there
  const [treeOrgs, setTreeOrgs] = useState<Array<{ id: number | null; region: string; orgName: string; isActive: boolean }>>([]);
  const dirParam = `${searchParams.get('dirRegion') ?? ''}|${searchParams.get('dirOffice') ?? ''}`;
  const [expandedRegions, setExpandedRegions] = useState<Set<string>>(() => new Set(['California']));
  const [extraRegions, setExtraRegions] = useState<string[]>([]);
  const [addRegionOpen, setAddRegionOpen] = useState(false);
  const [newRegionName, setNewRegionName] = useState('');
  // Region-level accounts (REGION)
  const [regionUsers, setRegionUsers] = useState<RegionUser[]>([]);
  const [regionUsersLoading, setRegionUsersLoading] = useState(false);
  const [showAddRegionToRegion, setShowAddRegionToRegion] = useState<string | null>(null);
  const [addRegionSelectedMember, setAddRegionSelectedMember] = useState<MdmMemberResult | null>(null);
  const [addRegionPassword, setAddRegionPassword] = useState('');
  const [addRegionSubmitting, setAddRegionSubmitting] = useState(false);
  // Show the credentials dialog after a successful create
  const [createdCredentials, setCreatedCredentials] = useState<{ username: string; password: string; displayName: string } | null>(null);
  const [orgDictItems, setOrgDictItems] = useState<OrgDictItem[]>([]);
  const [orgDictLoading, setOrgDictLoading] = useState(false);
  const [showAddLocalToOrg, setShowAddLocalToOrg] = useState<OrgDictItem | null>(null);
  const [addLocalKeyword, setAddLocalKeyword] = useState('');
  const [addLocalSelectedMember, setAddLocalSelectedMember] = useState<MdmMemberResult | null>(null);
  const [addLocalSubmitting, setAddLocalSubmitting] = useState(false);
  const [pendingLocalAdd, setPendingLocalAdd] = useState<{
    userId: string;
    targetOrgId: number | null;
    targetOrgName: string;
    displayName: string;
    message: string;
  } | null>(null);
  const [showCreateOrgModal, setShowCreateOrgModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [createOrgSubmitting, setCreateOrgSubmitting] = useState(false);
  const [editOrgTarget, setEditOrgTarget] = useState<OrgDictItem | null>(null);
  const [editOrgName, setEditOrgName] = useState('');
  const [editOrgSubmitting, setEditOrgSubmitting] = useState(false);
  const [deleteOrgTarget, setDeleteOrgTarget] = useState<OrgDictItem | null>(null);
  const [deleteOrgSubmitting, setDeleteOrgSubmitting] = useState(false);
  const [orgChangeReason, setOrgChangeReason] = useState('');
  const isRegionUser = isRegionRole(user?.role);
  const [orgActionMenu, setOrgActionMenu] = useState<{ org: RegionLocalOrgRow; top: number; left: number } | null>(null);
  // Unassigned region dialog
  const [anomalyMember, setAnomalyMember] = useState<MemberRow | null>(null);
  const [anomalyConfirming, setAnomalyConfirming] = useState(false);
  // Cross-region confirmation dialog (POST 409 CROSS_ZONE_CONFIRM_REQUIRED)
  const [crossZoneConfirm, setCrossZoneConfirm] = useState<{ mdmRegion: string; operatorRegion: string; pendingPayload: Record<string, unknown> } | null>(null);
  const [crossZoneSubmitting, setCrossZoneSubmitting] = useState(false);

  useEffect(() => {
    if (!user) return;

    if (user.role === 'LOCAL') {
      router.replace('/');
      return;
    }

    setScopeRegion(
      normalizeRegionName(
        user.role === 'HQ'
          ? (user.region || 'California')
          : (user.effectiveRegion || user.region || 'California'),
      ),
    );
  }, [user, router]);

  useEffect(() => {
    if (!user || user.role === 'LOCAL') return;
    setActiveTab((current) => {
      if (user.role === 'HQ') return current;
      return current === 'hq' ? 'all' : current;
    });
  }, [user]);

  const loadUsers = useCallback(async () => {
    if (!user || user.role === 'LOCAL') return [];
    setLoading(true);
    setLoadError(null);
    startProgress();
    try {
      const query = user.role === 'HQ'
        ? '?includeInactive=1'
        : '?includeInactive=1';
      const dbRes = await fetch(`/api/users${query}`, { cache: 'no-store' });
      if (dbRes.ok) {
        const payload = await dbRes.json();
        const dbUsers: UserDirectoryItem[] = Array.isArray(payload) ? payload : [];
        setUsers(dbUsers);
        setDataSource('db');
        return dbUsers;
      }

      setUsers([]);
      setDataSource(user.isMock ? 'mock' : 'db');
      setLoadError('Failed to load; please try again later');
      return [];
    } catch {
      setUsers([]);
      setDataSource(user.isMock ? 'mock' : 'db');
      setLoadError('Failed to load; please try again later');
      return [];
    } finally {
      setLoading(false);
      doneProgress();
    }
    // Independent of scopeRegion: the API takes no region for HQ, and region filtering happens in visibleMembers,
    // so switching the region view needs no refetch.
  }, [user]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers, reloadKey]);

  // Load REGION users for region accounts tab
  const loadRegionUsers = useCallback(async () => {
    if (!user || (user.role !== 'HQ' && !isRegionRole(user.role))) return [];
    setRegionUsersLoading(true);
    try {
      const query = user.role === 'HQ'
        ? '/api/users?role=REGION&includeInactive=1'
        : '/api/users?role=REGION&includeInactive=1';
      const res = await fetch(query, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const nextRegionUsers: RegionUser[] = Array.isArray(data) ? data : [];
        setRegionUsers(nextRegionUsers);
        return nextRegionUsers;
      }
      return [];
    } catch {
      return [];
    } finally {
      setRegionUsersLoading(false);
    }
  }, [user]);

  useEffect(() => {
    // The region panel (admins + offices) also shows on the Local tab until an office is picked.
    if ((activeTab === 'region' || activeTab === 'local') && regionUsers.length === 0) void loadRegionUsers();
  }, [activeTab, loadRegionUsers, regionUsers.length]);

  const loadOrgDict = useCallback(async () => {
    if (!user || user.role === 'LOCAL') return [];
    setOrgDictLoading(true);
    try {
      const res = await fetch(`/api/org-dict?region=${encodeURIComponent(scopeRegion)}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const nextOrgDictItems: OrgDictItem[] = Array.isArray(data) ? data : [];
        setOrgDictItems(nextOrgDictItems);
        return nextOrgDictItems;
      }
      return [];
    } catch {
      setOrgDictItems([]);
      return [];
    } finally {
      setOrgDictLoading(false);
    }
  }, [scopeRegion, user]);

  useEffect(() => {
    if (!user || user.role === 'LOCAL') return;
    if (activeTab !== 'local' && activeTab !== 'region') return;
    void loadOrgDict();
  }, [activeTab, loadOrgDict, scopeRegion, user]);

  useEffect(() => {
    setExpandedRegions((cur) => (cur.has(scopeRegion) ? cur : new Set(cur).add(scopeRegion)));
  }, [scopeRegion]);

  useEffect(() => {
    if (!user || (user.role !== 'HQ' && !isRegionRole(user.role))) return;
    if (extraView || activeTab === 'all' || treeOrgs.length > 0) return;
    let alive = true;
    (async () => {
      try {
        const response = await fetch('/api/org-dict?all=1', { cache: 'no-store' });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(payload)) return;
        let rows = payload as typeof treeOrgs;
        // Demo sessions list offices per region only, so ask region by region
        if (rows.length > 0 && rows.every((row) => !row.region)) {
          const lists = await Promise.all(REGION_OPTIONS.map(async (region) => {
            const r = await fetch(`/api/org-dict?all=1&region=${encodeURIComponent(region)}`, { cache: 'no-store' });
            const list = await r.json().catch(() => []);
            return Array.isArray(list) ? list.map((row: typeof treeOrgs[number]) => ({ ...row, region })) : [];
          }));
          rows = lists.flat();
        }
        if (alive) setTreeOrgs(rows);
      } catch { /* the tree falls back to the selected region's offices */ }
    })();
    return () => { alive = false; };
  }, [user, extraView, activeTab, treeOrgs.length]);

  const members = useMemo<MemberRow[]>(() => {
    const liveMembers = users
      .filter((item) => normalizeRole(item.role) === 'LOCAL' || isRegionRole(item.role) || item.role === 'HQ' || item.source === 'graph')
      .map((item) => ({
        id: item.id,
        displayName: item.displayName,
        region: normalizeRegionName(item.region),
        localOffice: item.localOffice || (item.source === 'graph' ? (item.jobTitle || '') : ''),
        currentOrgId: item.currentOrgId ?? null,
        isActive: item.isActive,
        role: item.source === 'graph' ? 'LOCAL' : item.role,
        permissionLabel: item.source === 'graph' ? 'Office' : roleLabel(item.role),
        username: item.username,
        email: item.email ?? item.mail ?? null,
        employeeId: (item as UserDirectoryItem).employeeId || String(item.id),
        organization: item.organization || '',
        company: item.company || '',
        regionOverride: item.regionOverride ? normalizeRegionName(item.regionOverride) : null,
        hasAnomaly: item.hasAnomaly ?? false,
        organizationLabel: item.employeeOrg?.organizationLabel || '',
        militaryBranchName: item.employeeOrg?.militaryBranchName || '',
        derivedRegionName: item.employeeOrg?.derivedRegionName || '',
        organizationName: item.employeeOrg?.organizationName || item.employeeOrg?.secondaryOrgName || '',
        companyName: item.employeeOrg?.companyName || '',
        employeeStatusName: item.employeeOrg?.employeeStatusName || '',
        positionName: item.positionName ?? '',
        avatar: item.avatar ?? null,
        leaderName: item.leaderName ?? '',
        mobilePhone: item.mobilePhone ?? '',
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      }));

    // The demo API serves a full roster; the built-in list is only a fallback.
    return user?.isMock && !liveMembers.length ? buildMockMembers(scopeRegion) : liveMembers;
  }, [scopeRegion, users, user?.isMock]);

  const visibleMembers = useMemo(() => {
    if (user?.role !== 'HQ') return members;
    if (activeTab === 'hq') return members.filter((member) => member.role === 'HQ');
    if (activeTab === 'local') return members.filter((member) => member.role !== 'HQ' && !isRegionRole(member.role) && (normalizeRegionName(member.region) === normalizeRegionName(scopeRegion) || member.hasAnomaly));
    return members;
  }, [activeTab, members, scopeRegion, user?.role]);
  const accountsByOffice = useMemo(() => {
    const counts: Record<string, number> = {};
    users.forEach((item) => {
      if (normalizeRole(item.role) !== 'LOCAL' || !item.localOffice) return;
      counts[item.localOffice] = (counts[item.localOffice] || 0) + 1;
    });
    return counts;
  }, [users]);

  const availableTabs = user?.role === 'HQ'
    ? MEMBER_TABS
    : MEMBER_TABS.filter((tab) => tab.key !== 'hq');
  const scopedRegionAccounts = useMemo(() => (
    regionUsers.filter((item) => {
      if (normalizeRegionName(item.region) !== normalizeRegionName(scopeRegion)) return false;
      if (item.role && !isRegionRole(item.role)) return false;
      return user?.role === 'HQ' ? true : item.isActive;
    })
  ), [regionUsers, scopeRegion, user?.role]);
  const regionLocalOrgRows = useMemo<RegionLocalOrgRow[]>(() => (
    orgDictItems.map((org) => ({
      ...org,
      accounts: members.filter((member) => (
        normalizeRole(member.role) === 'LOCAL'
        && normalizeRegionName(member.region) === normalizeRegionName(org.region)
        && member.isActive
        && (member.currentOrgId === org.id || member.localOffice === org.orgName)
      )),
    }))
  ), [members, orgDictItems]);
  useEffect(() => {
    if (dirParam !== '|') { setExtraView(null); setActiveTab('all'); }
  }, [dirParam]);

  // HQ has its own node at the top of the tree, so it is not listed again as a region
  const treeRegions = user?.role === 'HQ' ? [...REGION_OPTIONS.filter((r) => r !== 'HQ'), ...extraRegions] : [scopeRegion];
  const selectedOffice = activeTab === 'local' && accOfficeKey
    ? regionLocalOrgRows.find((org) => String(org.id ?? org.orgName) === accOfficeKey) ?? null
    : null;
  const showMemberListLoading = loading && users.length === 0;
  const showRegionUsersLoading = regionUsersLoading && regionUsers.length === 0;
  const showOrgDictLoading = orgDictLoading && orgDictItems.length === 0;
  const showOrganizationColumn = user?.role !== 'HQ' || activeTab !== 'hq';

  useEffect(() => {
    if (!pendingLocalAdd || !addLocalSubmitting) return;

    const targetRow = regionLocalOrgRows.find((org) => (
      org.id === pendingLocalAdd.targetOrgId || org.orgName === pendingLocalAdd.targetOrgName
    ));
    const accountVisible = targetRow?.accounts.some((account) => (
      String(account.id) === pendingLocalAdd.userId || account.employeeId === pendingLocalAdd.userId
    ));
    if (!accountVisible) return;

    let cancelled = false;
    let attempts = 0;
    const finishWhenDomVisible = () => {
      if (cancelled) return;
      attempts += 1;
      const rows = Array.from(document.querySelectorAll<HTMLTableRowElement>('.members-local-account-row'));
      const targetDomRow = rows.find((row) => (
        row.dataset.orgId === String(pendingLocalAdd.targetOrgId ?? '')
        || row.dataset.orgName === pendingLocalAdd.targetOrgName
      ));
      const rowText = targetDomRow?.textContent || '';
      const domVisible = rowText.includes(pendingLocalAdd.displayName) || rowText.includes(pendingLocalAdd.userId);

      if (!domVisible && attempts < 30) {
        window.requestAnimationFrame(finishWhenDomVisible);
        return;
      }

      setToast({ message: pendingLocalAdd.message, type: 'success' });
      setShowAddLocalToOrg(null);
      setAddLocalSelectedMember(null);
      setAddLocalKeyword('');
      setAddLocalSubmitting(false);
      setPendingLocalAdd(null);
    };

    window.requestAnimationFrame(finishWhenDomVisible);

    return () => {
      cancelled = true;
    };
  }, [addLocalSubmitting, pendingLocalAdd, regionLocalOrgRows]);

  const executeMemberAction = async (member: MemberRow, action: 'pause' | 'resume' | 'delete' ) => {
    if (dataSource !== 'db' || String(member.id).startsWith('mock-')) {
      // Graph / mock members don't have a DB record — management operations not yet supported
      const sourceLabel = dataSource === 'graph' ? 'AAD directory members' : 'Sample members';
      setToast({ message: `${sourceLabel} don't support this action yet (sync them to the database first)`, type: 'error' });
      setMemberMenu(null);
      return false;
    }

    setMemberActionTarget(String(member.id));
    try {
      const response = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: member.id,
          action,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Something went wrong');
      }

      setUsers((current) => current.filter((item) => (action === 'delete' ? item.id !== member.id : true)).map((item) => {
        if (item.id !== member.id) return item;
        if (action === 'resume' || action === 'pause') return { ...item, isActive: action === 'resume' };
        return item;
      }));
      setRegionUsers((current) => current
        .filter((item) => {
          if (item.id !== member.id) return true;
          return action !== 'delete';
        })
        .map((item) => {
          if (item.id !== member.id) return item;
          if (action === 'resume' || action === 'pause') return { ...item, isActive: action === 'resume' };
          return item;
        }));
      setMemberMenu(null);
      setToast({ message: payload.message || 'Done', type: 'success' });
      return true;
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Something went wrong', type: 'error' });
      return false;
    } finally {
      setMemberActionTarget(null);
    }
  };

  const handleMemberAction = (member: MemberRow, action: 'pause' | 'resume' | 'delete' ) => {
    if (action === 'pause' || action === 'delete') {
      setPendingMemberAction({ member, action });
      setMemberMenu(null);
      return;
    }

    void executeMemberAction(member, action);
  };

  const confirmMemberAction = async () => {
    if (!pendingMemberAction) return;
    const { member, action } = pendingMemberAction;
    setPendingMemberAction(null);
    await executeMemberAction(member, action);
  };

  // Confirm claim: set the employee's regionOverride to the operator's region and refresh relationship statuses
  const handleConfirmClaim = async () => {
    if (!anomalyMember || !user) return;
    const claimRegion = user.role === 'HQ' ? scopeRegion : (user.effectiveRegion || user.region);
    setAnomalyConfirming(true);
    try {
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: anomalyMember.id, action: 'setRegionOverride', regionOverride: claimRegion }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Something went wrong');
      setToast({ message: `Assigned ${anomalyMember.displayName} to ${claimRegion}; relationship statuses are updating`, type: 'success' });
      setAnomalyMember(null);
      setReloadKey((k) => k + 1);
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Something went wrong', type: 'error' });
    } finally {
      setAnomalyConfirming(false);
    }
  };

  // Resend the create request after cross-region confirmation
  const handleConfirmCrossZone = async () => {
    if (!crossZoneConfirm) return;
    setCrossZoneSubmitting(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...crossZoneConfirm.pendingPayload, confirmedCrossZone: true }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Couldn’t add');
      await Promise.all([loadUsers(), loadOrgDict()]);
      setToast({ message: payload.message || 'Member added', type: 'success' });
      setCrossZoneConfirm(null);
      setMdmDetailMember(null);
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Couldn’t add', type: 'error' });
    } finally {
      setCrossZoneSubmitting(false);
    }
  };

  const handleAddMdmMemberToSystem = async () => {
    if (!mdmDetailMember) return;
    if (isMdmMemberActive(mdmDetailMember)) {
      setToast({ message: 'This account is already active', type: 'error' });
      return;
    }
    const mdmCode = mdmDetailMember.code || mdmDetailMember.id;
    const targetRole = user?.role === 'HQ' && activeTab === 'hq' ? 'HQ' : 'LOCAL';
    setMdmAddSubmitting(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: targetRole,
          id: mdmCode,
          username: mdmDetailMember.adDomainAccount,
          email: mdmDetailMember.companyEmail,
          displayName: mdmDetailMember.name,
          localOffice: mdmDetailMember.organizationName,
          region: scopeRegion,
          organization: mdmDetailMember.organization,
          company: mdmDetailMember.company,
          // MDM profile fields
          sapEmployeeNumber: mdmDetailMember.sapEmployeeNumber,
          adDomainAccount: mdmDetailMember.adDomainAccount,
          positionName: mdmDetailMember.positionName,
          dutyName: mdmDetailMember.dutyName,
          avatar: mdmDetailMember.avatar,
          employeeStatusName: mdmDetailMember.employeeStatusName,
          leaderName: mdmDetailMember.leaderName,
          mobilePhone: mdmDetailMember.mobilePhone,
          imUserId: mdmDetailMember.imUserId,
          isOrganLeader: mdmDetailMember.isOrganLeader,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        // Cross-region case: show a confirmation, then resend once the user confirms
        if (res.status === 409 && payload.error === 'CROSS_ZONE_CONFIRM_REQUIRED') {
          setCrossZoneConfirm({
            mdmRegion: payload.mdmRegion,
            operatorRegion: payload.operatorRegion,
            pendingPayload: {
              role: targetRole,
              id: mdmCode,
              username: mdmDetailMember.adDomainAccount,
              email: mdmDetailMember.companyEmail,
              displayName: mdmDetailMember.name,
              localOffice: mdmDetailMember.organizationName,
              region: scopeRegion,
              organization: mdmDetailMember.organization,
              company: mdmDetailMember.company,
              sapEmployeeNumber: mdmDetailMember.sapEmployeeNumber,
              adDomainAccount: mdmDetailMember.adDomainAccount,
              positionName: mdmDetailMember.positionName,
              dutyName: mdmDetailMember.dutyName,
              avatar: mdmDetailMember.avatar,
              employeeStatusName: mdmDetailMember.employeeStatusName,
              leaderName: mdmDetailMember.leaderName,
              mobilePhone: mdmDetailMember.mobilePhone,
              imUserId: mdmDetailMember.imUserId,
              isOrganLeader: mdmDetailMember.isOrganLeader,
            },
          });
          setMdmAddSubmitting(false);
          return;
        }
        throw new Error(payload.error || 'Couldn’t add');
      }
      if (payload.created === false) {
        setToast({ message: payload.message || 'Already a member', type: 'error' });
        return;
      }
      if (payload.user) {
        const createdUser: UserDirectoryItem = {
          ...payload.user,
          employeeId: mdmCode,
          organization: mdmDetailMember.organization,
          company: mdmDetailMember.company,
          email: mdmDetailMember.companyEmail,
          employeeOrg: {
            organizationLabel: targetRole === 'HQ' ? '' : mdmDetailMember.organizationName,
            militaryBranchName: '',
            secondaryOrgName: mdmDetailMember.organizationName,
            derivedRegionName: payload.user.region || scopeRegion,
            organizationName: mdmDetailMember.organizationName,
            companyName: mdmDetailMember.companyName,
            employeeStatusName: mdmDetailMember.employeeStatusName,
          },
        };
        const optimisticUser = createdUser;
        setUsers((current) => [optimisticUser, ...current.filter((item) => item.id !== optimisticUser.id)]);
      }
      await Promise.all(targetRole === 'LOCAL' ? [loadUsers(), loadOrgDict()] : [loadUsers()]);
      setToast({ message: payload.message || (targetRole === 'HQ' ? 'HQ account added' : 'Member added to the system'), type: 'success' });
      setMdmDetailMember(null);
      setKeyword('');
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Couldn’t add', type: 'error' });
    } finally {
      setMdmAddSubmitting(false);
    }
  };

  const handleRegionAccountClick = (account: RegionUser) => {
    const snapshot = regionUserToMdmResult(account);
    setMemberDetailMdm(snapshot);
    setMemberDetailAccount({
      role: 'REGION',
      roleLabel: roleLabel('REGION'),
      region: account.region,
      isActive: account.isActive,
    });
    fetchUserDetail(account.id).then((result) => {
      if (result) {
        setMemberDetailMdm((prev) => (prev ? { ...prev, ...result.mdm } : prev));
        setMemberDetailAccount(result.account);
      }
    });
  };

  // Add a region account (REGION) via MDM search
  const handleAddRegionUser = async () => {
    if (!addRegionSelectedMember || !showAddRegionToRegion) return;
    const existingAccount = addRegionSelectedMember.systemAccount;
    if (existingAccount?.isActive && isRegionRole(existingAccount?.role)) {
      setToast({ message: 'Already a region admin', type: 'error' });
      return;
    }
    const mdmCode = (addRegionSelectedMember.code || addRegionSelectedMember.id).trim();
    if (!mdmCode) {
      setToast({ message: 'Could not get the employee ID', type: 'error' });
      return;
    }
    setAddRegionSubmitting(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'REGION',
          id: mdmCode,
          username: (addRegionSelectedMember.adDomainAccount || addRegionSelectedMember.companyEmail?.split('@')[0] || '').trim(),
          email: (addRegionSelectedMember.companyEmail || '').trim(),
          displayName: addRegionSelectedMember.name,
          region: showAddRegionToRegion,
          password: addRegionPassword.trim() || undefined,
          organization: addRegionSelectedMember.organization,
          company: addRegionSelectedMember.company,
          // MDM profile fields
          sapEmployeeNumber: addRegionSelectedMember.sapEmployeeNumber,
          adDomainAccount: addRegionSelectedMember.adDomainAccount,
          positionName: addRegionSelectedMember.positionName,
          dutyName: addRegionSelectedMember.dutyName,
          avatar: addRegionSelectedMember.avatar,
          employeeStatusName: addRegionSelectedMember.employeeStatusName,
          leaderName: addRegionSelectedMember.leaderName,
          mobilePhone: addRegionSelectedMember.mobilePhone,
          imUserId: addRegionSelectedMember.imUserId,
          isOrganLeader: addRegionSelectedMember.isOrganLeader,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Couldn’t add');

      const newUser: RegionUser = {
        id: payload.user.id,
        username: payload.user.username,
        displayName: payload.user.displayName,
        email: payload.user.email ?? null,
        region: payload.user.region,
        isActive: payload.user.isActive,
        avatar: payload.user.avatar ?? null,
      };
      setRegionUsers((prev) => [...prev.filter((u) => u.id !== newUser.id), newUser]);
      const refreshedRegionUsers = await loadRegionUsers();
      const finalRegionUsers = hasRegionAccount(refreshedRegionUsers, String(newUser.id), newUser.region)
        ? refreshedRegionUsers
        : [newUser, ...refreshedRegionUsers.filter((item) => item.id !== newUser.id)];

      flushSync(() => {
        setRegionUsers(finalRegionUsers);
        setShowAddRegionToRegion(null);
        setAddRegionSelectedMember(null);
        setAddRegionKeyword('');
        setAddRegionPassword('');
        setAddRegionSubmitting(false);
        if (payload.initialPassword) {
          setCreatedCredentials({ username: payload.user.username, password: payload.initialPassword, displayName: payload.user.displayName });
        } else {
          setToast({ message: payload.message || 'Region admin added', type: 'success' });
        }
      });
      await waitForNextPaint();
      return;
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Couldn’t add', type: 'error' });
    } finally {
      setAddRegionSubmitting(false);
    }
  };

  const handleAddLocalUser = async () => {
    if (!addLocalSelectedMember || !showAddLocalToOrg) return;
    if (isMdmMemberActive(addLocalSelectedMember)) {
      setToast({ message: 'This account is already active', type: 'error' });
      return;
    }
    const mdmCode = (addLocalSelectedMember.code || addLocalSelectedMember.id).trim();
    if (!mdmCode) {
      setToast({ message: 'Could not get the employee ID', type: 'error' });
      return;
    }

    setAddLocalSubmitting(true);
    let keepLoadingUntilVisible = false;
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'LOCAL',
          id: mdmCode,
          username: addLocalSelectedMember.adDomainAccount,
          email: addLocalSelectedMember.companyEmail,
          displayName: addLocalSelectedMember.name,
          localOffice: showAddLocalToOrg.orgName,
          currentOrgId: showAddLocalToOrg.id,
          region: showAddLocalToOrg.region,
          organization: addLocalSelectedMember.organization,
          company: addLocalSelectedMember.company,
          sapEmployeeNumber: addLocalSelectedMember.sapEmployeeNumber,
          adDomainAccount: addLocalSelectedMember.adDomainAccount,
          positionName: addLocalSelectedMember.positionName,
          dutyName: addLocalSelectedMember.dutyName,
          avatar: addLocalSelectedMember.avatar,
          employeeStatusName: addLocalSelectedMember.employeeStatusName,
          leaderName: addLocalSelectedMember.leaderName,
          mobilePhone: addLocalSelectedMember.mobilePhone,
          imUserId: addLocalSelectedMember.imUserId,
          isOrganLeader: addLocalSelectedMember.isOrganLeader,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Couldn’t create account');
      if (payload.created === false && payload.message === 'This employee is already a member') {
        setToast({ message: payload.message, type: 'error' });
        return;
      }

      let createdUser: UserDirectoryItem | null = null;
      if (payload.user) {
        const createdUserFromPayload: UserDirectoryItem = {
          ...payload.user,
          employeeId: mdmCode,
          organization: addLocalSelectedMember.organization,
          company: addLocalSelectedMember.company,
          email: addLocalSelectedMember.companyEmail,
          currentOrgId: showAddLocalToOrg.id,
          employeeOrg: {
            organizationLabel: showAddLocalToOrg.orgName,
            militaryBranchName: '',
            secondaryOrgName: showAddLocalToOrg.orgName,
            derivedRegionName: payload.user.region || showAddLocalToOrg.region,
            organizationName: showAddLocalToOrg.orgName,
            companyName: addLocalSelectedMember.companyName,
            employeeStatusName: addLocalSelectedMember.employeeStatusName,
          },
        };
        createdUser = createdUserFromPayload;
        setUsers((current) => [createdUserFromPayload, ...current.filter((item) => item.id !== createdUserFromPayload.id)]);
      }

      const targetOrg = showAddLocalToOrg;
      const [refreshedUsers] = await Promise.all([loadUsers(), loadOrgDict()]);
      const finalUsers = createdUser && !hasLocalAccountInOrg(refreshedUsers, String(createdUser.id), targetOrg)
        ? [createdUser, ...refreshedUsers.filter((item) => item.id !== createdUser.id)]
        : refreshedUsers;

      flushSync(() => {
        setUsers(finalUsers);
        if (createdUser) {
          setPendingLocalAdd({
            userId: String(createdUser.id),
            targetOrgId: targetOrg.id,
            targetOrgName: targetOrg.orgName,
            displayName: createdUser.displayName,
            message: payload.message || 'Local account created',
          });
        }
      });
      if (createdUser) {
        keepLoadingUntilVisible = true;
      } else {
        setToast({ message: payload.message || 'Local account created', type: 'success' });
        setShowAddLocalToOrg(null);
        setAddLocalSelectedMember(null);
        setAddLocalKeyword('');
        setAddLocalSubmitting(false);
      }
      return;
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Couldn’t create account', type: 'error' });
    } finally {
      if (!keepLoadingUntilVisible) setAddLocalSubmitting(false);
    }
  };

  const handleCreateOrg = async () => {
    const orgName = newOrgName.trim();
    if (!orgName) {
      setToast({ message: 'Enter an office name', type: 'error' });
      return;
    }

    if (isRegionUser) {
      const reason = orgChangeReason.trim();
      if (!reason) {
        setToast({ message: 'Enter a reason for the change', type: 'error' });
        return;
      }
      setCreateOrgSubmitting(true);
      try {
        const response = await fetch('/api/org-dict-request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'create', region: scopeRegion, orgName, reason }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Couldn’t submit');
        setToast({ message: 'Sent to HQ for approval', type: 'success' });
        setShowCreateOrgModal(false);
        setNewOrgName('');
        setOrgChangeReason('');
      } catch (error) {
        setToast({ message: error instanceof Error ? error.message : 'Couldn’t submit', type: 'error' });
      } finally {
        setCreateOrgSubmitting(false);
      }
      return;
    }

    setCreateOrgSubmitting(true);
    try {
      const response = await fetch('/api/org-dict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          region: scopeRegion,
          orgName,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Couldn’t add');

      setToast({ message: 'Office added', type: 'success' });
      setShowCreateOrgModal(false);
      setNewOrgName('');
      await loadOrgDict();
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Couldn’t add', type: 'error' });
    } finally {
      setCreateOrgSubmitting(false);
    }
  };

  const openEditOrgModal = (org: OrgDictItem) => {
    setEditOrgTarget(org);
    setEditOrgName(org.orgName);
  };

  const handleEditOrg = async () => {
    const orgName = editOrgName.trim();
    if (!editOrgTarget?.id) {
      setToast({ message: 'Invalid office', type: 'error' });
      return;
    }
    if (!orgName) {
      setToast({ message: 'Enter an office name', type: 'error' });
      return;
    }

    if (isRegionUser) {
      const reason = orgChangeReason.trim();
      if (!reason) {
        setToast({ message: 'Enter a reason for the change', type: 'error' });
        return;
      }
      setEditOrgSubmitting(true);
      try {
        const response = await fetch('/api/org-dict-request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'update', region: scopeRegion, orgDictId: editOrgTarget.id, newOrgName: orgName, reason }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Couldn’t submit');
        setToast({ message: 'Edit sent to HQ for approval', type: 'success' });
        setEditOrgTarget(null);
        setEditOrgName('');
        setOrgChangeReason('');
      } catch (error) {
        setToast({ message: error instanceof Error ? error.message : 'Couldn’t submit', type: 'error' });
      } finally {
        setEditOrgSubmitting(false);
      }
      return;
    }

    setEditOrgSubmitting(true);
    try {
      const response = await fetch(`/api/org-dict/${editOrgTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orgName }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Couldn’t save changes');

      setToast({ message: 'Office renamed', type: 'success' });
      setUsers((current) => current.map((item) => (
        item.currentOrgId === editOrgTarget.id
          ? { ...item, localOffice: orgName }
          : item
      )));
      setEditOrgTarget(null);
      setEditOrgName('');
      await loadOrgDict();
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Couldn’t save changes', type: 'error' });
    } finally {
      setEditOrgSubmitting(false);
    }
  };

  const handleDeleteOrg = async () => {
    if (!deleteOrgTarget) return;

    if (isRegionUser) {
      const reason = orgChangeReason.trim();
      if (!reason) {
        setToast({ message: 'Enter a reason for the change', type: 'error' });
        return;
      }
      setDeleteOrgSubmitting(true);
      try {
        const response = await fetch('/api/org-dict-request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'delete', region: scopeRegion, orgDictId: deleteOrgTarget.id, reason }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Couldn’t submit');
        setToast({ message: 'Deactivation sent to HQ for approval', type: 'success' });
        setDeleteOrgTarget(null);
        setOrgChangeReason('');
      } catch (error) {
        setToast({ message: error instanceof Error ? error.message : 'Couldn’t submit', type: 'error' });
      } finally {
        setDeleteOrgSubmitting(false);
      }
      return;
    }

    setDeleteOrgSubmitting(true);
    try {
      const response = await fetch(`/api/org-dict/${deleteOrgTarget.id}`, {
        method: 'DELETE',
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Couldn’t delete');

      setToast({ message: `Deleted office "${deleteOrgTarget.orgName}"`, type: 'success' });
      setDeleteOrgTarget(null);
      await loadOrgDict();
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Couldn’t delete', type: 'error' });
    } finally {
      setDeleteOrgSubmitting(false);
    }
  };

  if (!user || user.role === 'LOCAL') return null;

  return (
    <div className="region-black-theme members-page">
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <style dangerouslySetInnerHTML={{ __html: `
        .members-page {
          position: relative;
          flex: 0 0 auto;
          min-height: 100%;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }

        .members-page > * {
          position: relative;
          z-index: 1;
        }

        .members-page.region-black-theme {
          --surface-1: rgba(17, 27, 42, 0.22);
          --surface-2: rgba(24, 38, 59, 0.16);
          --surface-3: rgba(42, 66, 101, 0.12);
          --border-default: rgba(255, 255, 255, 0.08);
          --border-strong: rgba(255, 255, 255, 0.14);
          --brand-400: #367CF7;
        }

        .members-page.region-black-theme .card,
        .members-page.region-black-theme .members-hero {
          background: var(--surface-1) !important;
          border: 1px solid rgba(255, 255, 255, 0.04) !important;
          box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.015), 0 18px 42px rgba(3, 8, 18, 0.14);
        }

        .members-page.region-black-theme .card {
          overflow: hidden;
        }

        .members-page.region-black-theme .table-headline {
          background: transparent;
          border-bottom: 1px solid rgba(255,255,255,0.05);
        }

        .members-page.region-black-theme .data-table thead th,
        .members-page.region-black-theme .data-table tbody td {
          background-color: transparent;
        }

        .members-page.region-black-theme .data-table tbody tr:hover {
          background: rgba(255, 255, 255, 0.05) !important;
        }

        .members-hero {
          margin-bottom: 18px;
          padding: 24px 32px;
          border-radius: 20px;
          display: flex;
          flex-direction: column;
          flex-shrink: 0;
          gap: 16px;
        }

        .members-hero__top {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 24px;
        }

        .members-hero__title {
          margin: 0;
          color: var(--text-primary);
          font-size: clamp(20px, 3.5vw, 24px);
          line-height: 1.1;
          font-weight: 800;
          letter-spacing: -0.03em;
        }

        .members-hero__description {
          margin-top: 4px;
          max-width: 760px;
          color: var(--text-secondary);
          font-size: 13px;
          line-height: 1.6;
        }

        .members-hero__filter {
          display: flex;
          justify-content: flex-end;
        }

        .members-hero__filter .form-label {
          color: rgba(248, 250, 252, 0.6);
        }

        .members-view-switch {
          display: inline-flex;
          flex: none;
          padding: 3px;
          border: 1px solid var(--border-default);
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.03);
        }

        .members-view-switch button {
          height: 30px;
          padding: 0 14px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: var(--text-secondary);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.16s ease, color 0.16s ease;
        }

        .members-view-switch button:hover {
          color: var(--text-primary);
        }

        .members-view-switch button.is-active {
          background: rgba(54, 124, 247, 0.22);
          color: #fff;
        }

        .members-hero__subtabs {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-wrap: wrap;
          padding-top: 12px;
          border-top: 1px solid var(--border-default);
        }

        .members-hero__subtabs-label {
          margin-right: 8px;
          color: var(--text-tertiary, var(--text-dim));
          font-size: 12.5px;
        }

        @media (max-width: 720px) {
          .members-hero__top {
            flex-direction: column;
            gap: 12px;
          }

          .members-hero__title {
            font-size: 24px;
          }

          .members-hero__filter {
            width: 100%;
            min-width: 0;
          }

          .members-hero__tabs {
            overflow-x: auto;
            flex-wrap: nowrap;
            padding-bottom: 2px;
          }
        }
      ` }} />

      <section className="members-hero dashboard-panel panel-section">
        <div className="members-hero__top">
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 className="members-hero__title">Members</h1>
            <div className="members-hero__description">
              {user.role === 'HQ'
                ? 'Manage members, roles, offices and account status.'
                : 'Manage this region\'s member accounts, offices, access scope and status.'}
            </div>
          </div>

          {(user.role === 'HQ' || isRegionRole(user.role)) && (
            <div className="members-view-switch" role="tablist" aria-label="View">
              <button
                type="button"
                role="tab"
                aria-selected={!extraView && activeTab === 'all'}
                className={!extraView && activeTab === 'all' ? 'is-active' : ''}
                onClick={() => { setExtraView(null); setActiveTab('all'); }}
              >
                Directory
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={!extraView && activeTab !== 'all'}
                className={!extraView && activeTab !== 'all' ? 'is-active' : ''}
                onClick={() => { setExtraView(null); setActiveTab(availableTabs.some((t) => t.key === lastAccountTab) ? lastAccountTab : 'local'); }}
              >
                Accounts
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={extraView === 'perm'}
                className={extraView === 'perm' ? 'is-active' : ''}
                onClick={() => setExtraView('perm')}
              >
                Permissions
              </button>
            </div>
          )}

        </div>

      </section>

      {(user.role === 'HQ' || isRegionRole(user.role)) && !extraView && activeTab !== 'all' && (
        <div className="acc-ws">
          <aside className="acc-tree" aria-label="Regions and offices">
            <div className="acc-tree__bar">
              <button
                type="button"
                className="acc-tool"
                onClick={() => setExpandedRegions(expandedRegions.size >= treeRegions.length ? new Set() : new Set(treeRegions))}
              >
                {expandedRegions.size >= treeRegions.length ? 'Collapse all' : 'Expand all'}
              </button>
            </div>
            <label className="acc-search">
              <MagnifyingGlass size={13} />
              <input value={treeQuery} onChange={(e) => setTreeQuery(e.target.value)} placeholder="Search region or office" aria-label="Search regions and offices" />
              {treeQuery && <button type="button" onClick={() => setTreeQuery('')} aria-label="Clear search"><X size={12} /></button>}
            </label>
            {user.role === 'HQ' && (!treeQuery.trim() || 'hq'.includes(treeQuery.trim().toLowerCase())) && (
              <button type="button" className={`acc-node${activeTab === 'hq' ? ' is-on' : ''}`} onClick={() => { setActiveTab('hq'); setLastAccountTab('hq'); }}>
                <span className="acc-node__name">HQ</span>
              </button>
            )}
            {treeRegions.filter((region) => {
              const q = treeQuery.trim().toLowerCase();
              if (!q) return true;
              return region.toLowerCase().includes(q) || treeOrgs.some((o) => normalizeRegionName(o.region) === normalizeRegionName(region) && o.orgName.toLowerCase().includes(q));
            }).map((region) => {
              const q = treeQuery.trim().toLowerCase();
              const open = expandedRegions.has(region) || Boolean(q);
              const regionOn = activeTab !== 'hq' && normalizeRegionName(region) === normalizeRegionName(scopeRegion) && !selectedOffice;
              const offices = treeOrgs.filter((o) => normalizeRegionName(o.region) === normalizeRegionName(region) && o.isActive);
              const allRows = offices.length || treeOrgs.length ? offices : (normalizeRegionName(region) === normalizeRegionName(scopeRegion) ? regionLocalOrgRows.map((o) => ({ id: o.id, region: o.region, orgName: o.orgName, isActive: true })) : []);
              const rows = q && !region.toLowerCase().includes(q) ? allRows.filter((o) => o.orgName.toLowerCase().includes(q)) : allRows;
              return (
                <div key={region}>
                  <div className="acc-row">
                    <button
                      type="button"
                      className="acc-fold"
                      aria-label={`${open ? 'Collapse' : 'Expand'} ${region}`}
                      aria-expanded={open}
                      onClick={() => setExpandedRegions((cur) => { const next = new Set(cur); if (!next.delete(region)) next.add(region); return next; })}
                    ><CaretDown size={12} className={`acc-node__caret${open ? ' is-open' : ''}`} /></button>
                    <button
                      type="button"
                      className={`acc-node${regionOn ? ' is-on' : ''}`}
                      onClick={() => {
                        setScopeRegion(region); setActiveTab('region'); setLastAccountTab('region'); setAccOfficeKey(null);
                        setExpandedRegions((cur) => new Set(cur).add(region));
                      }}
                    >
                      <span className="acc-node__name">{region}</span>
                      <span className="acc-node__n">{rows.length}</span>
                    </button>
                  </div>
                  {open && (
                    <div className="acc-children">
                      {rows.map((org) => {
                        const key = String(org.id ?? org.orgName);
                        const on = selectedOffice && String(selectedOffice.id ?? selectedOffice.orgName) === key && normalizeRegionName(scopeRegion) === normalizeRegionName(region);
                        return (
                          <button
                            key={`${region}-${key}`}
                            type="button"
                            className={`acc-node acc-node--office${on ? ' is-on' : ''}`}
                            onClick={() => { setScopeRegion(region); setActiveTab('local'); setLastAccountTab('local'); setAccOfficeKey(key); }}
                          >
                            <span className="acc-node__name">{org.orgName}</span>
                            <span className="acc-node__n">{accountsByOffice[org.orgName] || 0}</span>
                          </button>
                        );
                      })}
                      <button type="button" className="acc-add" onClick={() => { setScopeRegion(region); setShowCreateOrgModal(true); setNewOrgName(''); }}>+ Add office</button>
                    </div>
                  )}
                </div>
              );
            })}
            {user.role === 'HQ' && (
              <button type="button" className="acc-add acc-add--region" onClick={() => { setNewRegionName(''); setAddRegionOpen(true); }}>+ Add region</button>
            )}
          </aside>

          <div className="acc-main">
            {activeTab === 'hq' && user.role === 'HQ' && (
              <>
                      {user.role === 'HQ' && !extraView && activeTab === 'hq' && (showMemberListLoading ? (
                        <div className="card members-loading-card members-loading-card--standalone">
                          <OrbitLogoLoader size={56} />
                        </div>
                      ) : loadError && users.length === 0 ? (
                        <ContentMessageState
                          title="Couldn’t load"
                          description={loadError}
                          tone="error"
                          actionLabel="Reload"
                          onAction={() => { void loadUsers(); }}
                        />
                      ) : (
                        <div className={`card members-local-accounts-card${(showOrgDictLoading || showMemberListLoading) ? ' members-loading-card' : ''}`} style={{ padding: 0 }}>
                          <div className="table-headline">
                            <div>
                              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Member List</div>
                              <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-secondary)' }}>
                                Showing {visibleMembers.length} members in your access scope
                                {dataSource === 'graph' && (
                                  <span style={{ marginLeft: 8, color: 'var(--brand-400)', fontWeight: 600 }}>
                                    · Source: Microsoft Graph (AAD directory)
                                  </span>
                                )}
                              </div>
                            </div>
                            <MemberSearchDropdown
                              value={keyword}
                              onChange={setKeyword}
                              onSelectMember={setMdmDetailMember}
                              placeholder="Search name / employee ID / email"
                              style={{ width: 320, maxWidth: '100%' }}
                            />
                          </div>

                          <div style={{ overflowX: 'auto' }}>
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>Name</th>
                                  {showOrganizationColumn && <th>Office</th>}
                                  <th>Access</th>
                                  <th>Status</th>
                                  <th style={{ width: 96, textAlign: 'center' }}>Actions</th>
                                </tr>
                              </thead>
                              <tbody className="io-stagger">
                                {visibleMembers.length === 0 ? (
                                  <TableStateRow
                                    colSpan={showOrganizationColumn ? 5 : 4}
                                    mode="empty"
                                    title="No members"
                                    description="No matching members."
                                  />
                                ) : (
                                  visibleMembers.map((member) => (
                                    <tr
                                      key={String(member.id)}
                                      onClick={() => {
                                        const snapshot = memberToMdmResult(member);
                                        setMemberDetailMdm(snapshot);
                                        setMemberDetailAccount({
                                          role: member.role,
                                          roleLabel: member.permissionLabel,
                                          region: member.region,
                                          isActive: member.isActive,
                                        });
                                        const code = member.employeeId || String(member.id);
                                        fetchUserDetail(code).then(result => {
                                          if (result) {
                                            setMemberDetailMdm(prev => prev ? { ...prev, ...result.mdm } : prev);
                                            setMemberDetailAccount(result.account);
                                          }
                                        });
                                      }}
                                      style={{ cursor: 'pointer', ...(!member.isActive ? { opacity: 0.46, filter: 'grayscale(0.18)' } : undefined) }}
                                    >
                                      <td>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                          <span
                                            style={{
                                              width: 34,
                                              height: 34,
                                              borderRadius: 12,
                                              flexShrink: 0,
                                              overflow: 'hidden',
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              background: 'rgba(111, 165, 255, 0.12)',
                                              color: 'var(--brand-400)',
                                            }}
                                          >
                                            {member.avatar
                                              // eslint-disable-next-line @next/next/no-img-element
                                              ? <img src={member.avatar} alt={member.displayName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                              : <UserCircle className="h-4 w-4" />}
                                          </span>
                                          <div>
                                            <div style={{ fontWeight: 600 }}>{member.displayName}</div>
                                            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>{member.positionName || member.militaryBranchName || '--'}</div>
                                          </div>
                                        </div>
                                      </td>
                                      {showOrganizationColumn && <td><OrganizationTags value={member.organizationLabel} /></td>}
                                      <td><span style={permissionBadge(isRegionRole(member.role) || member.role === 'HQ')}>{member.permissionLabel}</span></td>
                                      <td>
                                        {member.isActive && member.hasAnomaly ? (
                                          <span
                                            role="button"
                                            tabIndex={0}
                                            style={{
                                              display: 'inline-flex', alignItems: 'center', gap: 6,
                                              padding: '4px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                                              color: '#c2410c', background: 'rgba(194, 65, 12, 0.1)',
                                              border: '1px solid rgba(194, 65, 12, 0.3)', cursor: 'pointer',
                                            }}
                                            onClick={(e) => { e.stopPropagation(); setAnomalyMember(member); }}
                                            onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setAnomalyMember(member); } }}
                                          >
                                            Unassigned region
                                          </span>
                                        ) : (
                                          <span style={statusBadge(member.isActive)}>{member.isActive ? 'Active' : 'Deactivated'}</span>
                                        )}
                                      </td>
                                      <td>
                                        <div style={{ display: 'flex', justifyContent: 'center' }}>
                                          <button
                                            type="button"
                                            className="btn btn-secondary btn-sm"
                                            disabled={memberActionTarget === String(member.id)}
                                            onClick={(event) => {
                                              event.stopPropagation();
                                              const rect = event.currentTarget.getBoundingClientRect();
                                              const menuH = 200;
                                              const openUp = rect.bottom + menuH > window.innerHeight - 20 && rect.top > menuH;
                                              setMemberMenu((current) => (
                                                current?.member.id === member.id
                                                  ? null
                                                  : {
                                                    member,
                                                    top: openUp ? rect.top - menuH - 6 : rect.bottom + 6,
                                                    left: Math.max(12, rect.right - 180),
                                                  }
                                              ));
                                            }}
                                          >
                                            <MoreHorizontal className="h-4 w-4" />
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
              </>
            )}

            {activeTab !== 'hq' && !selectedOffice && (
              <>
              <section className="dashboard-panel panel-section acc-panel">
                <SectionHeader
                  title={scopeRegion}
                  subtitle="Region admins and offices. Pick an office on the left to manage its accounts."
                  emphasis="section"
                  border={false}
                />
                {findDemoRegion(scopeRegion) && (
                  <div className="ri-card acc-card acc-loc acc-loc--region">
                    <OfficeMap region={scopeRegion} />
                    <div>
                      <b>{scopeRegion}</b>
                      <span>{officesOfRegion(scopeRegion).length} offices · {findDemoRegion(scopeRegion)!.timeZoneLabel} · Hub: {findDemoRegion(scopeRegion)!.hub.replace(/ Office$/, '')}</span>
                      <p>{findDemoRegion(scopeRegion)!.about}</p>
                    </div>
                  </div>
                )}
                <div className="ri-card acc-card">
                  <div className="acc-sec__head">
                    <b>Region admins</b>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setShowAddRegionToRegion(scopeRegion); setAddRegionSelectedMember(null); setAddRegionKeyword(''); setAddRegionPassword(''); }}>+ Add</button>
                  </div>
                  {showRegionUsersLoading ? (
                    <div style={{ minHeight: 80, display: 'grid', placeItems: 'center' }}><OrbitLogoLoader size={32} /></div>
                  ) : scopedRegionAccounts.length === 0 ? (
                    <div className="acc-empty">No region admins yet</div>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {scopedRegionAccounts.map((account) => (
                        <EmployeeTag
                          key={account.id}
                          employee={regionUserToMdmResult(account)}
                          onClick={() => handleRegionAccountClick(account)}
                          onRemove={memberActionTarget === String(account.id) ? undefined : () => handleMemberAction(buildRegionMemberRow(account), 'delete')}
                        />
                      ))}
                    </div>
                  )}
                </div>
                <div className="acc-sec__head acc-sec__head--offices">
                  <b>Offices <span>{regionLocalOrgRows.length}</span></b>
                  <span>Open an office to rename it or manage its accounts.</span>
                </div>
                <div className="acc-office-list">
                  {showOrgDictLoading ? (
                    <div style={{ minHeight: 80, display: 'grid', placeItems: 'center' }}><OrbitLogoLoader size={32} /></div>
                  ) : regionLocalOrgRows.length === 0 ? (
                    <div className="acc-empty">No offices in this region yet</div>
                  ) : regionLocalOrgRows.map((org) => (
                    <div key={String(org.id ?? org.orgName)} className="ri-card acc-office acc-office--row">
                      <div className="acc-office__head">
                        <button type="button" className="acc-office__name" onClick={() => { setActiveTab('local'); setAccOfficeKey(String(org.id ?? org.orgName)); }}>
                          <b>{org.orgName}</b>
                          <span>{org.accounts.length === 0 ? 'No accounts' : `${org.accounts.length} ${org.accounts.length === 1 ? 'account' : 'accounts'}`}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={org.accounts.length >= MAX_LOCAL_ACCOUNTS_PER_ORG}
                          onClick={() => { setShowAddLocalToOrg(org); setAddLocalSelectedMember(null); setAddLocalKeyword(''); }}
                        >+ Add user</button>
                      </div>
                      <div className="acc-office__people">
                      {org.accounts.length === 0 && <span className="acc-office__none">No accounts yet</span>}
                      {org.accounts.map((member) => (
                        <div
                          key={String(member.id)}
                          className={`acc-person${member.isActive ? '' : ' is-off'}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            setMemberDetailMdm(memberToMdmResult(member));
                            setMemberDetailAccount({ role: member.role, roleLabel: member.permissionLabel, region: member.region, isActive: member.isActive });
                            fetchUserDetail(member.employeeId || String(member.id)).then((result) => {
                              if (result) {
                                setMemberDetailMdm((prev) => prev ? { ...prev, ...result.mdm } : prev);
                                setMemberDetailAccount(result.account);
                              }
                            });
                          }}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLElement).click(); }}
                        >
                          <span className="acc-person__av">
                            {member.avatar
                              // eslint-disable-next-line @next/next/no-img-element
                              ? <img src={member.avatar} alt="" />
                              : <UserCircle className="h-4 w-4" />}
                          </span>
                          <span className="acc-person__who"><b>{member.displayName}</b><em>{member.positionName || member.militaryBranchName || '--'}</em></span>
                          <span style={statusBadge(member.isActive)}>{member.isActive ? 'Active' : 'Deactivated'}</span>
                        </div>
                      ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
              </>
            )}

            {activeTab !== 'hq' && selectedOffice && (
              <div className="dashboard-panel acc-panel acc-panel--table">
                <div className="table-headline">
                  <div className="acc-loc">
                    {findDemoOffice(selectedOffice.orgName) && <OfficeMap office={findDemoOffice(selectedOffice.orgName)} />}
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{selectedOffice.orgName}</div>
                      <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-secondary)' }}>{selectedOffice.region || scopeRegion} · {Math.min(selectedOffice.accounts.length, MAX_LOCAL_ACCOUNTS_PER_ORG)} of {MAX_LOCAL_ACCOUNTS_PER_ORG} accounts</div>
                      {findDemoOffice(selectedOffice.orgName) && <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-dim)' }}>{officeAddress(findDemoOffice(selectedOffice.orgName)!)}</div>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={selectedOffice.accounts.length >= MAX_LOCAL_ACCOUNTS_PER_ORG}
                      title={selectedOffice.accounts.length >= MAX_LOCAL_ACCOUNTS_PER_ORG ? `An office can have at most ${MAX_LOCAL_ACCOUNTS_PER_ORG} users` : 'Add user'}
                      onClick={() => { setShowAddLocalToOrg(selectedOffice); setAddLocalSelectedMember(null); setAddLocalKeyword(''); }}
                    >+ Add user</button>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={!selectedOffice.id} onClick={() => openEditOrgModal(selectedOffice)}>Rename</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDeleteOrgTarget(selectedOffice)}>Delete</button>
                  </div>
                </div>
                {selectedOffice.accounts.length === 0 ? (
                  <div className="acc-empty" style={{ padding: '28px 20px' }}>No accounts yet. Use “Add user” to give someone access to this office.</div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="data-table">
                      <thead><tr><th>Name</th><th>Access</th><th>Status</th><th style={{ width: 96, textAlign: 'center' }}>Actions</th></tr></thead>
                      <tbody>
                        {selectedOffice.accounts.map((member) => (
                          <tr
                            key={String(member.id)}
                            style={{ cursor: 'pointer' }}
                            onClick={() => {
                              setMemberDetailMdm(memberToMdmResult(member));
                              setMemberDetailAccount({ role: member.role, roleLabel: member.permissionLabel, region: member.region, isActive: member.isActive });
                              fetchUserDetail(member.employeeId || String(member.id)).then((result) => {
                                if (result) {
                                  setMemberDetailMdm((prev) => prev ? { ...prev, ...result.mdm } : prev);
                                  setMemberDetailAccount(result.account);
                                }
                              });
                            }}
                          >
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <span style={{ width: 34, height: 34, borderRadius: 12, flexShrink: 0, overflow: 'hidden', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(111, 165, 255, 0.12)', color: 'var(--brand-400)' }}>
                                  {member.avatar
                                    // eslint-disable-next-line @next/next/no-img-element
                                    ? <img src={member.avatar} alt={member.displayName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                    : <UserCircle className="h-4 w-4" />}
                                </span>
                                <div>
                                  <div style={{ fontWeight: 600 }}>{member.displayName}</div>
                                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>{member.positionName || member.militaryBranchName || '--'}</div>
                                </div>
                              </div>
                            </td>
                            <td><span style={permissionBadge(false)}>{member.permissionLabel}</span></td>
                            <td><span style={statusBadge(member.isActive)}>{member.isActive ? 'Active' : 'Deactivated'}</span></td>
                            <td>
                              <div style={{ display: 'flex', justifyContent: 'center' }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={memberActionTarget === String(member.id)}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    const rect = event.currentTarget.getBoundingClientRect();
                                    const menuH = 200;
                                    const openUp = rect.bottom + menuH > window.innerHeight - 20 && rect.top > menuH;
                                    setMemberMenu((current) => (current?.member.id === member.id ? null : { member, top: openUp ? rect.top - menuH - 6 : rect.bottom + 6, left: Math.max(12, rect.right - 180) }));
                                  }}
                                ><MoreHorizontal className="h-4 w-4" /></button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {(user.role === 'HQ' || isRegionRole(user.role)) && !extraView && activeTab === 'all' && (showMemberListLoading ? (
        <div className="card members-loading-card members-loading-card--standalone">
          <OrbitLogoLoader size={56} />
        </div>
      ) : (
        <MemberDirectory
          members={members}
          demo={Boolean(user.isMock)}
          lockedRegion={user.role === 'HQ' ? undefined : scopeRegion}
          onAction={async (id, action) => {
            const row = members.find((m) => String(m.id) === id);
            if (!row) return false;
            return executeMemberAction(row, action);
          }}
        />
      ))}

      {/* Unassigned region claim dialog */}
      {anomalyMember && (
        <div className="modal-overlay" onClick={() => setAnomalyMember(null)}>
          <div className="modal-content" style={{ width: 'min(480px, 95vw)', padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--modal-surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 700, fontSize: 16 }}>Unassigned Region — {anomalyMember.displayName}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAnomalyMember(null)}><X className="h-4 w-4" /></button>
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                Some relationships under this employee have an owner region that differs from the relationship's region.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 16px', fontSize: 13 }}>
                <span style={{ color: 'var(--text-secondary)' }}>MDM region</span>
                <span style={{ fontWeight: 600 }}>{anomalyMember.derivedRegionName || 'No org mapping found'}</span>
                <span style={{ color: 'var(--text-secondary)' }}>Interorbit region</span>
                <span style={{ fontWeight: 600 }}>{user?.role === 'HQ' ? scopeRegion : (user?.effectiveRegion || user?.region || '—')}</span>
                {anomalyMember.regionOverride && (
                  <>
                    <span style={{ color: 'var(--text-secondary)' }}>MDM original region</span>
                    <span style={{ fontWeight: 600 }}>{anomalyMember.region || '—'}</span>
                    <span style={{ color: 'var(--text-secondary)' }}>Claimed region</span>
                    <span style={{ fontWeight: 600, color: 'var(--brand-400)' }}>{anomalyMember.regionOverride}</span>
                  </>
                )}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-dim)', background: 'var(--modal-surface-2)', borderRadius: 8, padding: '10px 14px', marginTop: 4 }}>
                "Confirm claim" assigns this employee to the current region ({user?.role === 'HQ' ? scopeRegion : (user?.effectiveRegion || user?.region)}), and related relationship statuses update automatically.
                "No" means going to the relationship list to transfer or remove this employee from those relationships.
              </div>
            </div>
            <div style={{ padding: '14px 24px', borderTop: '1px solid var(--border-default)', display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setAnomalyMember(null)}>No, handle relationships</button>
              <button type="button" className="btn btn-primary" disabled={anomalyConfirming} onClick={handleConfirmClaim}>
                {anomalyConfirming ? 'Processing…' : 'Confirm claim'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cross-region create confirmation dialog */}
      {crossZoneConfirm && (
        <div className="modal-overlay" onClick={() => setCrossZoneConfirm(null)}>
          <div className="modal-content" style={{ width: 'min(440px, 95vw)', padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--modal-surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 700, fontSize: 16 }}>Claim employee from another region</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCrossZoneConfirm(null)}><X className="h-4 w-4" /></button>
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                This employee's MDM region is<strong style={{ margin: '0 4px' }}>{crossZoneConfirm.mdmRegion}</strong>.
                Claim to<strong style={{ margin: '0 4px' }}>{crossZoneConfirm.operatorRegion}</strong>?
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-dim)', background: 'var(--modal-surface-2)', borderRadius: 8, padding: '10px 14px' }}>
                Once claimed, the employee appears in the member list for{crossZoneConfirm.operatorRegion}. If MDM sync later changes the region, it updates automatically.
              </div>
            </div>
            <div style={{ padding: '14px 24px', borderTop: '1px solid var(--border-default)', display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setCrossZoneConfirm(null)}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={crossZoneSubmitting} onClick={handleConfirmCrossZone}>
                {crossZoneSubmitting ? 'Creating…' : 'Confirm claim'}
              </button>
            </div>
          </div>
        </div>
      )}

      {memberMenu && (
        <>
          <button
            type="button"
            aria-label="Close member menu"
            onClick={() => setMemberMenu(null)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1000,
              border: 'none',
              background: 'transparent',
              padding: 0,
              cursor: 'default',
            }}
          />
          <div
            className="account-menu-surface dropdown-menu-surface"
            style={{
              position: 'fixed',
              top: memberMenu.top,
              left: memberMenu.left,
              zIndex: 1001,
              width: 180,
            }}
          >
            <button
              type="button"
              className="sidebar-account-menu-item"
              style={{ width: '100%' }}
              onClick={() => {
                const m = memberMenu.member;
                const snapshot = memberToMdmResult(m);
                setMemberDetailMdm(snapshot);
                setMemberDetailAccount({ role: m.role, roleLabel: m.permissionLabel, region: m.region, isActive: m.isActive });
                const code = m.employeeId || String(m.id);
                fetchUserDetail(code).then(result => {
                  if (result) {
                    setMemberDetailMdm(prev => prev ? { ...prev, ...result.mdm } : prev);
                    setMemberDetailAccount(result.account);
                  }
                });
                setMemberMenu(null);
              }}
            >
              <UserCircle className="h-4 w-4" />
              <span>Details</span>
            </button>

            <button
              type="button"
              className="sidebar-account-menu-item"
              style={{ width: '100%' }}
              onClick={() => handleMemberAction(memberMenu.member, memberMenu.member.isActive ? 'pause' : 'resume')}
            >
              {memberMenu.member.isActive ? <PauseCircle className="h-4 w-4" /> : <PlayCircle className="h-4 w-4" />}
              <span>{memberMenu.member.isActive ? 'Suspend' : 'Restore'}</span>
            </button>

            <button
              type="button"
              className="sidebar-account-menu-item sidebar-account-menu-item--danger"
              style={{ width: '100%' }}
              onClick={() => handleMemberAction(memberMenu.member, 'delete')}
            >
              <Trash2 className="h-4 w-4" />
              <span>Delete</span>
            </button>
          </div>
        </>
      )}

      {orgActionMenu && (
        <>
          <button
            type="button"
            aria-label="Close office menu"
            onClick={() => setOrgActionMenu(null)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1000,
              border: 'none',
              background: 'transparent',
              padding: 0,
              cursor: 'default',
            }}
          />
          <div
            className="account-menu-surface dropdown-menu-surface"
            style={{
              position: 'fixed',
              top: orgActionMenu.top,
              left: orgActionMenu.left,
              zIndex: 1001,
              width: 180,
            }}
          >
            <button
              type="button"
              className="sidebar-account-menu-item"
              style={{ width: '100%', opacity: orgActionMenu.org.accounts.length >= MAX_LOCAL_ACCOUNTS_PER_ORG ? 0.55 : 1 }}
              disabled={orgActionMenu.org.accounts.length >= MAX_LOCAL_ACCOUNTS_PER_ORG}
              title={orgActionMenu.org.accounts.length >= MAX_LOCAL_ACCOUNTS_PER_ORG ? `An office can have at most ${MAX_LOCAL_ACCOUNTS_PER_ORG} users` : 'Add user'}
              onClick={() => {
                setShowAddLocalToOrg(orgActionMenu.org);
                setAddLocalSelectedMember(null);
                setAddLocalKeyword('');
                setOrgActionMenu(null);
              }}
            >
              <span>Add user</span>
            </button>

            <button
              type="button"
              className="sidebar-account-menu-item"
              style={{ width: '100%', opacity: orgActionMenu.org.accounts.length === 0 ? 0.55 : 1 }}
              disabled={orgActionMenu.org.accounts.length === 0}
              title={orgActionMenu.org.accounts.length === 0 ? 'No users to remove from this office' : 'Remove user'}
              onClick={() => {
                if (orgActionMenu.org.accounts.length > 0) {
                  setPendingMemberAction({ member: orgActionMenu.org.accounts[0], action: 'delete' });
                }
                setOrgActionMenu(null);
              }}
            >
              <span>Remove user</span>
            </button>

            <button
              type="button"
              className="sidebar-account-menu-item"
              style={{ width: '100%', opacity: orgActionMenu.org.id ? 1 : 0.55 }}
              disabled={!orgActionMenu.org.id}
              title={orgActionMenu.org.id ? 'Rename' : 'This office has no directory ID'}
              onClick={() => {
                openEditOrgModal(orgActionMenu.org);
                setOrgActionMenu(null);
              }}
            >
              <span>Rename</span>
            </button>

            <button
              type="button"
              className="sidebar-account-menu-item sidebar-account-menu-item--danger"
              style={{ width: '100%' }}
              onClick={() => {
                setDeleteOrgTarget(orgActionMenu.org);
                setOrgActionMenu(null);
              }}
            >
              <span>Delete office</span>
            </button>
          </div>
        </>
      )}

      {pendingMemberAction && (
        <MemberActionConfirmModal
          title={{
            pause: 'Suspend access?',
            delete: 'Delete member?',
            resume: 'Restore access?',
          }[pendingMemberAction.action]}
          description={{
            pause: `Once suspended, "${pendingMemberAction.member.displayName}" is greyed out and can no longer add relationships.`,
            delete: `Deleting "${pendingMemberAction.member.displayName}" removes them from the system permanently. This cannot be undone. Continue?`,
            resume: `Restore member access for "${pendingMemberAction.member.displayName}"?`,
          }[pendingMemberAction.action]}
          confirmLabel={{
            pause: 'Suspend',
            delete: 'Delete',
            resume: 'Restore',
          }[pendingMemberAction.action]}
          confirmTone={pendingMemberAction.action === 'delete' ? 'danger' : 'primary'}
          loading={memberActionTarget === String(pendingMemberAction.member.id)}
          onClose={() => setPendingMemberAction(null)}
          onConfirm={confirmMemberAction}
        />
      )}


      {mdmDetailMember && (
        <>
          <MdmMemberDetailModal
            member={mdmDetailMember}
            onClose={() => setMdmDetailMember(null)}
            isInSystem={isMdmMemberInSystem(members, mdmDetailMember)}
            isSystemAccountActive={isMdmMemberActive(mdmDetailMember)}
            onAddToSystem={handleAddMdmMemberToSystem}
            addingToSystem={mdmAddSubmitting}
          />
        </>
      )}

      {memberDetailMdm && (
        <MdmMemberDetailModal
          member={memberDetailMdm}
          onClose={() => { setMemberDetailMdm(null); setMemberDetailAccount(undefined); }}
          accountDetail={memberDetailAccount}
        />
      )}

      {/* Credentials dialog after create */}
      {createdCredentials && (
        <div className="modal-overlay" onClick={() => setCreatedCredentials(null)}>
          <div className="modal-content" style={{ width: 'min(420px, 95vw)', padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--modal-surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Region admin created</div>
              <button type="button" onClick={() => setCreatedCredentials(null)} className="modal-close-btn">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Record these credentials and hand them over securely. They are shown only once.</div>
              <div style={{ background: 'var(--modal-surface-2)', border: '1px solid var(--border-default)', borderRadius: 10, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8 }}><span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Name</span><span style={{ fontSize: 13, fontWeight: 600 }}>{createdCredentials.displayName}</span></div>
                <div style={{ display: 'flex', gap: 8 }}><span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Username</span><code style={{ fontSize: 13, fontWeight: 600, fontFamily: 'monospace' }}>{createdCredentials.username}</code></div>
                <div style={{ display: 'flex', gap: 8 }}><span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Password</span><code style={{ fontSize: 13, fontWeight: 600, fontFamily: 'monospace' }}>{createdCredentials.password}</code></div>
              </div>
              <button type="button" className="btn btn-primary" style={{ marginTop: 4 }} onClick={() => setCreatedCredentials(null)}>I've saved them, close</button>
            </div>
          </div>
        </div>
      )}

      {(user.role === 'HQ' || isRegionRole(user.role)) && extraView === 'perm' && <PermissionsView />}

      {/* Add region account dialog */}
      {showAddRegionToRegion && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (addRegionSubmitting) return;
            setShowAddRegionToRegion(null);
            setAddRegionSelectedMember(null);
            setAddRegionKeyword('');
            setAddRegionPassword('');
          }}
        >
          <div className="modal-content" style={{ width: 'min(480px, 95vw)', padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--modal-surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Add Region Admin</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Add a region admin for "{showAddRegionToRegion}"</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (addRegionSubmitting) return;
                  setShowAddRegionToRegion(null);
                  setAddRegionSelectedMember(null);
                  setAddRegionKeyword('');
                  setAddRegionPassword('');
                }}
                className="modal-close-btn"
                disabled={addRegionSubmitting}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Search employees (MDM)</label>
                <MemberSearchDropdown
                  value={addRegionKeyword}
                  onChange={setAddRegionKeyword}
                  onSelectMember={(member) => setAddRegionSelectedMember(member)}
                  style={{ width: '100%' }}
                />
              </div>

              {addRegionSelectedMember && (
                <>
                  <div style={{ background: 'var(--modal-surface-2)', border: '1px solid var(--border-default)', borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Name</span>
                      <span style={{ fontSize: 13, fontWeight: 600 }}>{addRegionSelectedMember.name}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Employee ID</span>
                      <code style={{ fontSize: 13 }}>{addRegionSelectedMember.code || addRegionSelectedMember.id || '--'}</code>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Username</span>
                      <code style={{ fontSize: 13 }}>{addRegionSelectedMember.adDomainAccount || addRegionSelectedMember.companyEmail?.split('@')[0] || '--'}</code>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Email</span>
                      <span style={{ fontSize: 13 }}>{addRegionSelectedMember.companyEmail || '--'}</span>
                    </div>
                  </div>
                  {user?.role === 'HQ' && (
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label">Initial password (optional)</label>
                      <input
                        className="form-input"
                        type="text"
                        placeholder="Leave blank to allow SSO sign-in only"
                        value={addRegionPassword}
                        onChange={(e) => setAddRegionPassword(e.target.value)}
                      />
                    </div>
                  )}
                </>
              )}

              {addRegionSubmitting && (
                <AccountAddLoadingNotice message="Adding region admin…" />
              )}

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => { setShowAddRegionToRegion(null); setAddRegionSelectedMember(null); setAddRegionKeyword(''); setAddRegionPassword(''); }}
                  disabled={addRegionSubmitting}
                >
                  Cancel
                </button>
                <LoadingButton
                  loading={addRegionSubmitting}
                  loadingText="Adding…"
                  className="btn btn-primary"
                  onClick={handleAddRegionUser}
                  disabled={addRegionSubmitting || !addRegionSelectedMember}
                >
                  Add
                </LoadingButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {showAddLocalToOrg && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (addLocalSubmitting) return;
            setShowAddLocalToOrg(null);
            setAddLocalSelectedMember(null);
            setAddLocalKeyword('');
          }}
        >
          <div className="modal-content" style={{ width: 'min(480px, 95vw)', padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--modal-surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Create Local Account</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Create an account for "{showAddLocalToOrg.orgName}"</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (addLocalSubmitting) return;
                  setShowAddLocalToOrg(null);
                  setAddLocalSelectedMember(null);
                  setAddLocalKeyword('');
                }}
                className="modal-close-btn"
                disabled={addLocalSubmitting}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Search employees (MDM)</label>
                <MemberSearchDropdown
                  value={addLocalKeyword}
                  onChange={setAddLocalKeyword}
                  onSelectMember={(member) => setAddLocalSelectedMember(member)}
                  style={{ width: '100%' }}
                />
              </div>

              {addLocalSelectedMember && (
                <div style={{ background: 'var(--modal-surface-2)', border: '1px solid var(--border-default)', borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Name</span>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{addLocalSelectedMember.name}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Employee ID</span>
                    <code style={{ fontSize: 13 }}>{addLocalSelectedMember.code || addLocalSelectedMember.id || '--'}</code>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Username</span>
                    <code style={{ fontSize: 13 }}>{addLocalSelectedMember.adDomainAccount || '--'}</code>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 64 }}>Email</span>
                    <span style={{ fontSize: 13 }}>{addLocalSelectedMember.companyEmail || '--'}</span>
                  </div>
                </div>
              )}

              {addLocalSubmitting && (
                <AccountAddLoadingNotice message="Creating account…" />
              )}

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => { setShowAddLocalToOrg(null); setAddLocalSelectedMember(null); setAddLocalKeyword(''); }}
                  disabled={addLocalSubmitting}
                >
                  Cancel
                </button>
                <LoadingButton
                  loading={addLocalSubmitting}
                  loadingText="Creating…"
                  className="btn btn-primary"
                  onClick={handleAddLocalUser}
                  disabled={addLocalSubmitting || !addLocalSelectedMember}
                >
                  Create
                </LoadingButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {addRegionOpen && (
        <div className="modal-overlay modal-overlay--soft" onClick={() => setAddRegionOpen(false)}>
          <div className="modal-content" style={{ width: 'min(440px, 95vw)', padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--modal-surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Add Region</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>A region groups offices and has its own admins</div>
              </div>
              <button type="button" onClick={() => setAddRegionOpen(false)} className="modal-close-btn"><X className="h-5 w-5" /></button>
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Region name</label>
                <input
                  className="form-input"
                  autoFocus
                  placeholder="e.g. Mountain West"
                  value={newRegionName}
                  onChange={(e) => setNewRegionName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    const name = newRegionName.trim();
                    if (!name || treeRegions.includes(name)) return;
                    setExtraRegions((cur) => [...cur, name]); setAddRegionOpen(false);
                    setToast({ message: `${name} added. Add its offices and a region admin next`, type: 'success' });
                  }}
                />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setAddRegionOpen(false)}>Cancel</button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!newRegionName.trim() || treeRegions.includes(newRegionName.trim())}
                  onClick={() => {
                    const name = newRegionName.trim();
                    setExtraRegions((cur) => [...cur, name]); setAddRegionOpen(false);
                    setToast({ message: `${name} added. Add its offices and a region admin next`, type: 'success' });
                  }}
                >Add</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showCreateOrgModal && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (createOrgSubmitting) return;
            setShowCreateOrgModal(false);
            setNewOrgName('');
          }}
        >
          <div className="modal-content" style={{ width: 'min(500px, 95vw)', padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--modal-surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Add Office</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Add an office to "{scopeRegion}"</div>
              </div>
              <button
                type="button"
                onClick={() => { if (!createOrgSubmitting) { setShowCreateOrgModal(false); setNewOrgName(''); } }}
                className="modal-close-btn"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              {isRegionUser ? (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.7, background: 'rgba(54, 124, 247, 0.08)', border: '1px solid rgba(54, 124, 247, 0.24)', borderRadius: 10, padding: '12px 14px' }}>
                  Region admins must submit a request to add an office; it takes effect after HQ approval.
                </div>
              ) : (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.7, background: 'var(--modal-surface-2)', border: '1px solid var(--border-default)', borderRadius: 10, padding: '12px 14px' }}>
                  Before adding an office, talk with HQ and get explicit approval on its scope, management boundaries and account plan.
                </div>
              )}
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Office name</label>
                <input
                  className="form-input"
                  type="text"
                  placeholder="Enter an office name"
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                />
              </div>
              {isRegionUser && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Reason for change <span style={{ color: 'var(--error)' }}>*</span></label>
                  <textarea
                    className="form-textarea"
                    rows={3}
                    placeholder="Why is this office needed?"
                    value={orgChangeReason}
                    onChange={(e) => setOrgChangeReason(e.target.value)}
                    style={{ minHeight: 80 }}
                  />
                </div>
              )}
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => { setShowCreateOrgModal(false); setNewOrgName(''); setOrgChangeReason(''); }}
                  disabled={createOrgSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleCreateOrg}
                  disabled={createOrgSubmitting || !newOrgName.trim() || (isRegionUser && !orgChangeReason.trim())}
                >
                  {createOrgSubmitting ? 'Submitting...' : isRegionUser ? 'Submit Request' : 'Add'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editOrgTarget && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (editOrgSubmitting) return;
            setEditOrgTarget(null);
            setEditOrgName('');
          }}
        >
          <div className="modal-content" style={{ width: 'min(500px, 95vw)', padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border-default)', background: 'var(--modal-surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Rename</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Rename "{editOrgTarget.orgName}"</div>
              </div>
              <button
                type="button"
                onClick={() => { if (!editOrgSubmitting) { setEditOrgTarget(null); setEditOrgName(''); } }}
                className="modal-close-btn"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              {isRegionUser ? (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.7, background: 'rgba(54, 124, 247, 0.08)', border: '1px solid rgba(54, 124, 247, 0.24)', borderRadius: 10, padding: '12px 14px' }}>
                  Region admins must submit a request to rename an office; it takes effect after HQ approval.
                </div>
              ) : (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.7, background: 'var(--modal-surface-2)', border: '1px solid var(--border-default)', borderRadius: 10, padding: '12px 14px' }}>
                  Before renaming an office, talk with HQ and get explicit approval on its scope, management boundaries and historical data.
                </div>
              )}
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Office name</label>
                <input
                  className="form-input"
                  type="text"
                  placeholder="Enter an office name"
                  value={editOrgName}
                  onChange={(e) => setEditOrgName(e.target.value)}
                />
              </div>
              {isRegionUser && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Reason for change <span style={{ color: 'var(--error)' }}>*</span></label>
                  <textarea
                    className="form-textarea"
                    rows={3}
                    placeholder="Why rename this office?"
                    value={orgChangeReason}
                    onChange={(e) => setOrgChangeReason(e.target.value)}
                    style={{ minHeight: 80 }}
                  />
                </div>
              )}
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => { setEditOrgTarget(null); setEditOrgName(''); setOrgChangeReason(''); }}
                  disabled={editOrgSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleEditOrg}
                  disabled={editOrgSubmitting || !editOrgName.trim() || (isRegionUser && !orgChangeReason.trim())}
                >
                  {editOrgSubmitting ? 'Submitting...' : isRegionUser ? 'Submit Request' : 'Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {deleteOrgTarget && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (!deleteOrgSubmitting) setDeleteOrgTarget(null);
          }}
        >
          <div className="modal-content" style={{ width: 'min(500px, 95vw)' }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 12px', fontSize: 16, color: 'var(--text-primary)' }}>{isRegionUser ? 'Request Office Deactivation' : 'Delete Office?'}</h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.8 }}>
              You are about to {isRegionUser ? 'request deactivation of' : 'delete'} the office "{deleteOrgTarget.orgName}".
            </p>
            {isRegionUser ? (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.7, background: 'rgba(54, 124, 247, 0.08)', border: '1px solid rgba(54, 124, 247, 0.24)', borderRadius: 10, padding: '12px 14px', marginBottom: 12 }}>
                Region admins must submit a request to deactivate an office; it takes effect after HQ approval.
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.8 }}>
                Before deleting an office, contact HQ and get explicit approval, so its scope, historical data and future responsibilities are settled.
              </p>
            )}
            {isRegionUser && (
              <div className="form-group" style={{ marginTop: 12, marginBottom: 0 }}>
                <label className="form-label">Reason for change <span style={{ color: 'var(--error)' }}>*</span></label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  placeholder="Why deactivate this office?"
                  value={orgChangeReason}
                  onChange={(e) => setOrgChangeReason(e.target.value)}
                  style={{ minHeight: 80 }}
                />
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className="btn btn-secondary" onClick={() => { setDeleteOrgTarget(null); setOrgChangeReason(''); }} disabled={deleteOrgSubmitting}>Cancel</button>
              <button type="button" className={isRegionUser ? 'btn btn-primary' : 'btn btn-danger'} onClick={handleDeleteOrg} disabled={deleteOrgSubmitting || (isRegionUser && !orgChangeReason.trim())}>
                {deleteOrgSubmitting ? 'Submitting...' : isRegionUser ? 'Submit Request' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
