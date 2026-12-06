'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Icon as LucideIcon } from '@phosphor-icons/react';
import {
  ChartBar,
  CaretLeft,
  CaretLineLeft,
  CaretRight,
  CaretUp,
  Buildings,
  ClipboardText,
  GearSix,
  Megaphone,
  ListChecks,
  Strategy,
  SignOut,
  UserCircle,
  Users,
} from '@phosphor-icons/react';
import { useAuth } from './AuthProvider';
import { fetchUserDetail } from '@/lib/userDetail';
import MdmMemberDetailModal from './MdmMemberDetailModal';
import SettingsModal from './SettingsModal';
import type { MemberAccountDetail } from './MdmMemberDetailModal';
import type { MdmMemberResult } from './MemberSearchDropdown';
import { isRegionRole, roleLabel } from '@/lib/userRole';
import { ANNOUNCEMENTS_ENABLED } from '@/lib/featureFlags';
import { getUnreadAnnouncementCount, subscribeAnnouncementReadChange } from '@/lib/announcementRead';
import { useMockRole } from './MockRoleContext';
import { MOCK_ROLES, MOCK_ROLE_USERNAME, MOCK_DEMO_PASSWORD } from '@/lib/mockRole';

const BarChart3 = ChartBar;
const ChevronLeft = CaretLeft;
const SidebarCollapse = CaretLineLeft;
const ChevronRight = CaretRight;
const ChevronUp = CaretUp;
const ClipboardList = ClipboardText;
const HqRelationIcon = Buildings;
const LogOut = SignOut;
const PlaybookIcon = Strategy;
const ApprovalChecklist = ListChecks;
const UserCircle2 = UserCircle;
const GearIcon = GearSix;


/**
 * On wide screens globals.css sets zoom on html (--app-zoom: 0.94 from 1500px, 0.9 from 1900px, 0.85 from 2400px).
 * getBoundingClientRect() returns viewport coordinates "after" zoom, but a portal-to-body
 * position:fixed element still reads top/left in html's own "unzoomed" coordinates —
 * so plugging in rect values directly lands at top × zoom:
 * the lower the item, the bigger the offset (barely visible on the first icon, most visible on the avatar at the bottom).
 * So divide rect coordinates back into unzoomed space before positioning.
 */
function getRootZoom(): number {
  if (typeof window === 'undefined') return 1;
  const root = document.documentElement;
  const declared = parseFloat(window.getComputedStyle(root).zoom as string);
  if (Number.isFinite(declared) && declared > 0) return declared;
  // Fallback: if the browser lacks zoom, the ratio of rect width to layout width is the actual zoom factor
  const measured = root.getBoundingClientRect().width / root.clientWidth;
  return Number.isFinite(measured) && measured > 0 ? measured : 1;
}

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

interface SidebarProps {
  collapsed: boolean;
  onCollapse: () => void;
  onExpand: () => void;
}

interface SidebarTooltipState {
  label: string;
  top: number;
  left: number;
}

interface SidebarAccountMenuPosition {
  left: number;
  bottom: number;
  width: number;
}

// The account card is narrow: shorten long job titles ("Director of Public Affairs" -> "Dir. Public Affairs").
// The full title stays in the tooltip and in the account popup.
const TITLE_ABBREVIATIONS: Array<[RegExp, string]> = [
  [/\bSenior Vice President\b/gi, 'SVP'],
  [/\bExecutive Vice President\b/gi, 'EVP'],
  [/\bVice President\b/gi, 'VP'],
  [/\bManaging Director\b/gi, 'MD'],
  [/\bDirector\b/gi, 'Dir.'],
  [/\bManager\b/gi, 'Mgr.'],
  [/\bSenior\b/gi, 'Sr.'],
  [/\bAssistant\b/gi, 'Asst.'],
  [/\bGovernment\b/gi, 'Gov.'],
  [/\b(of|for)\s+/gi, ''],
];

function shortTitle(title: string) {
  if (!title || title.length <= 18) return title;
  return TITLE_ABBREVIATIONS.reduce((t, [re, rep]) => t.replace(re, rep), title).replace(/\s{2,}/g, ' ').trim();
}

export default function Sidebar({ collapsed, onCollapse, onExpand }: SidebarProps) {
  const pathname = usePathname();
  const { user, logout, refresh } = useAuth();
  const { mockRole, mockRoleLabel, cycleMockRole, effectiveRole } = useMockRole();
  const [menuOpen, setMenuOpen] = useState(false);
  const [selfAvatar, setSelfAvatar] = useState<string>('');
  const [selfPosition, setSelfPosition] = useState<string>('');
  const [selfDetailOpen, setSelfDetailOpen] = useState<{ mdm: MdmMemberResult; account: MemberAccountDetail } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [unreadAnnouncementCount, setUnreadAnnouncementCount] = useState(0);
  const [hqRelationCount, setHqRelationCount] = useState(0);
  const [hasMemberAnomaly, setHasMemberAnomaly] = useState(false);
  // Requests waiting for this person's review, shown as a number on Approvals
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const [tooltip, setTooltip] = useState<SidebarTooltipState | null>(null);
  const [accountMenuPosition, setAccountMenuPosition] = useState<SidebarAccountMenuPosition | null>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const announcementsFetchInFlightRef = useRef(false);
  const memberAnomaliesFetchInFlightRef = useRef(false);

  // Only demo accounts get the role-switcher; real users (including AAD) have locked roles.
  const showRoleSwitcher = Boolean(user?.isMock);

  // Demo roles are separate demo accounts: step to the next one and swap the signed-in person with it.
  const switchDemoPersona = async (dir: 'prev' | 'next') => {
    const idx = MOCK_ROLES.indexOf(mockRole);
    const next = MOCK_ROLES[(idx + (dir === 'next' ? 1 : -1) + MOCK_ROLES.length) % MOCK_ROLES.length];
    try {
      const res = await fetch('/api/local-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: MOCK_ROLE_USERNAME[next], password: MOCK_DEMO_PASSWORD }),
      });
      if (res.ok) {
        cycleMockRole(dir);
        await refresh();
        return;
      }
    } catch { /* fall back to a plain role switch */ }
    cycleMockRole(dir);
  };

  // Compute navRole early so useEffect hooks can reference it.
  // When user is null the effects are gated by the !user guard anyway.
  const navRole = showRoleSwitcher ? effectiveRole : (user?.role ?? 'LOCAL');
  const navIsRegionRole = isRegionRole(navRole);
  const userId = user?.id ?? '';

  // The sidebar width starts changing the moment it collapses/expands, so any visible tooltip is misplaced; hide it
  useEffect(() => {
    setTooltip(null);
  }, [collapsed]);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    fetch('/api/approvals')
      .then(response => (response.ok ? response.json() : null))
      .then(payload => {
        if (!alive || !payload) return;
        const lists = [payload.updateRequests, payload.deleteRequests, payload.transferRequests];
        setPendingApprovalCount(lists.reduce((n, list) => n + (Array.isArray(list) ? list.filter((item: { status?: string }) => item.status === 'pending').length : 0), 0));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [user]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        accountTriggerRef.current?.contains(target)
        || accountMenuRef.current?.contains(target)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  useEffect(() => {
    if (!menuOpen) {
      setAccountMenuPosition(null);
      return;
    }

    const syncAccountMenuPosition = () => {
      const trigger = accountTriggerRef.current;
      if (!trigger) return;

      // Same as the tooltip: convert rect back to unzoomed coordinates before handing it to position:fixed
      const zoom = getRootZoom();
      const rect = trigger.getBoundingClientRect();
      const triggerLeft = rect.left / zoom;
      const triggerTop = rect.top / zoom;
      const shellRight = (sidebarRef.current?.getBoundingClientRect().right ?? rect.right) / zoom;
      const viewportWidth = window.innerWidth / zoom;
      const viewportHeight = window.innerHeight / zoom;
      const desiredWidth = collapsed ? 210 : Math.max(rect.width / zoom, 220);
      const maxLeft = Math.max(12, viewportWidth - desiredWidth - 12);
      const nextLeft = collapsed ? shellRight + 12 : triggerLeft;

      setAccountMenuPosition({
        left: Math.min(Math.max(12, nextLeft), maxLeft),
        bottom: Math.max(12, viewportHeight - triggerTop + 10),
        width: desiredWidth,
      });
    };

    syncAccountMenuPosition();
    window.addEventListener('resize', syncAccountMenuPosition);
    window.addEventListener('scroll', syncAccountMenuPosition, true);
    return () => {
      window.removeEventListener('resize', syncAccountMenuPosition);
      window.removeEventListener('scroll', syncAccountMenuPosition, true);
    };
  }, [collapsed, menuOpen]);

  // Demo sessions have no real employee ID, so they are looked up by name.
  const profileKey = String((user?.isMock ? user.displayName : user?.id) || '');

  // Read cached avatar + position before first paint to avoid flash on refresh
  useLayoutEffect(() => {
    if (!profileKey) return;
    try {
      const cached = sessionStorage.getItem(`interorbit_self_profile_${profileKey}`);
      if (cached) {
        const { avatar, positionName } = JSON.parse(cached) as { avatar: string; positionName: string };
        if (avatar) setSelfAvatar(avatar);
        if (positionName) setSelfPosition(positionName);
      }
    } catch {}
  }, [profileKey]);

  // Fetch fresh avatar + position from User table and update cache
  useEffect(() => {
    if (!profileKey) return;
    const cacheKey = `interorbit_self_profile_${profileKey}`;
    fetchUserDetail(profileKey).then(result => {
      if (result) {
        const avatar = result.mdm.avatar || '';
        const positionName = result.mdm.positionName || '';
        if (avatar) setSelfAvatar(avatar);
        if (positionName) setSelfPosition(positionName);
        try { sessionStorage.setItem(cacheKey, JSON.stringify({ avatar, positionName })); } catch {}
      }
    });
  }, [profileKey]);

  // HQ relationships entry: shown only if this user actually owns or created some HQ relationships.
  // Demo accounts use mock data and skip this check.
  useEffect(() => {
    if (!userId || user?.isMock) {
      setHqRelationCount(0);
      return;
    }

    let disposed = false;
    fetch('/api/records?scope=hq&page=1&pageSize=1', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!disposed && data) setHqRelationCount(Number(data.total) || 0);
      })
      .catch(() => { });

    return () => { disposed = true; };
  }, [userId, user?.isMock]);

  useEffect(() => {
    if (!ANNOUNCEMENTS_ENABLED || !userId) {
      setUnreadAnnouncementCount(0);
      announcementsFetchInFlightRef.current = false;
      return;
    }

    let disposed = false;

    const syncUnreadAnnouncements = async () => {
      if (announcementsFetchInFlightRef.current) return;
      announcementsFetchInFlightRef.current = true;

      try {
        const response = await fetch('/api/announcements?summary=1', { cache: 'no-store' });
        if (!response.ok) return;
        const data = await response.json();
        const announcements = Array.isArray(data) ? data : [];
        if (!disposed) {
          setUnreadAnnouncementCount(getUnreadAnnouncementCount(userId, announcements));
        }
      } catch {
      } finally {
        announcementsFetchInFlightRef.current = false;
      }
    };

    void syncUnreadAnnouncements();
    const timer = setInterval(syncUnreadAnnouncements, 30000);
    const unsubscribe = subscribeAnnouncementReadChange(() => { void syncUnreadAnnouncements(); });

    return () => {
      disposed = true;
      clearInterval(timer);
      unsubscribe();
      announcementsFetchInFlightRef.current = false;
    };
  }, [userId]);

  useEffect(() => {
    if (!userId || !navIsRegionRole) {
      setHasMemberAnomaly(false);
      memberAnomaliesFetchInFlightRef.current = false;
      return;
    }

    let disposed = false;

    const fetchMemberAnomalies = async () => {
      if (memberAnomaliesFetchInFlightRef.current) return;
      memberAnomaliesFetchInFlightRef.current = true;

      try {
        const response = await fetch('/api/users?includeInactive=1', { cache: 'no-store' });
        if (!response.ok) return;
        const data = await response.json();
        if (!disposed) {
          setHasMemberAnomaly(Array.isArray(data) && data.some((item: { hasAnomaly?: boolean }) => item.hasAnomaly));
        }
      } catch {
      } finally {
        memberAnomaliesFetchInFlightRef.current = false;
      }
    };

    void fetchMemberAnomalies();
    const timer = setInterval(fetchMemberAnomalies, 30000);

    return () => {
      disposed = true;
      clearInterval(timer);
      memberAnomaliesFetchInFlightRef.current = false;
    };
  }, [userId, navIsRegionRole]);

  if (!user) return null;

  const dashboardLabel = 'Dashboard';

  const workspaceItems: NavItem[] = [
    { href: '/', label: dashboardLabel, icon: BarChart3 },
    { href: '/records', label: 'Relationships', icon: ClipboardList },
  ];

  if (hqRelationCount > 0) {
    workspaceItems.push({ href: '/records/hq', label: 'Unassigned', icon: HqRelationIcon });
  }

  // Every role has the AI Advisor; its answers only draw on the relationships that role can see
  const aiAssistantItems: NavItem[] = [{ href: '/ai-analysis', label: 'AI Advisor', icon: PlaybookIcon }];

  const workflowItems: NavItem[] = [];
  if (navIsRegionRole || navRole === 'HQ') {
    workflowItems.push({ href: '/approvals', label: 'Approvals', icon: ApprovalChecklist });
    if (navRole === 'HQ' && ANNOUNCEMENTS_ENABLED) workflowItems.push({ href: '/announcements', label: 'Announcements', icon: Megaphone });
    workflowItems.push({ href: '/members', label: 'Members', icon: Users });
  }

  const navItems = [
    ...workspaceItems,
    ...aiAssistantItems,
    ...workflowItems,
  ];

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/';
    // /records/hq is its own entry and should not highlight "Relationships"
    if (href === '/records') return pathname === '/records' || (pathname.startsWith('/records/') && pathname !== '/records/hq');
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const accountMenuItems = [
    { label: 'Account', icon: UserCircle2 },
    { label: 'Settings', icon: GearIcon },
  ];

  // Vertically, measure the center of each row's icon (no assumptions about row height or count);
  // horizontally, pin to the sidebar's right edge, so every tooltip sits in one column, centered on its icon.
  const showTooltip = (event: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>, label: string) => {
    if (!collapsed) return;
    const host = event.currentTarget;
    const anchor = host.querySelector<HTMLElement>('.sidebar-dock-visual') ?? host;
    const rect = anchor.getBoundingClientRect();
    const shellRight = sidebarRef.current?.getBoundingClientRect().right ?? host.getBoundingClientRect().right;
    const zoom = getRootZoom();
    setTooltip({
      label,
      top: (rect.top + rect.height / 2) / zoom,
      left: shellRight / zoom + 12,
    });
  };

  const hideTooltip = () => setTooltip(current => (current ? null : current));

  const handleAccountTriggerClick = () => {
    hideTooltip();
    setMenuOpen(current => !current);
  };

  return (
    <>
    <aside ref={sidebarRef} className={`sidebar-shell ${collapsed ? 'sidebar-shell--collapsed' : ''}`}>
      {/* Both brand variants stay in the DOM and CSS switches between them, so expanding never remounts or refetches the large logo */}
      <div className="sidebar-brand">
        <div className="sidebar-icon-tooltip-group">
          <button
            type="button"
            className="sidebar-brand-toggle sidebar-dock-target"
            aria-label="Expand sidebar"
            tabIndex={collapsed ? 0 : -1}
            onClick={onExpand}
            onMouseEnter={(event) => showTooltip(event, 'Expand sidebar')}
            onMouseLeave={hideTooltip}
            onFocus={(event) => showTooltip(event, 'Expand sidebar')}
            onBlur={hideTooltip}
          >
            <span className="sidebar-dock-visual">
              <img className="sidebar-brand-logo-image sidebar-brand-logo-image--icon" src="/logo-mark.svg" alt="Interorbit" />
            </span>
          </button>
        </div>
        <Link href="/" className="sidebar-brand-logo" aria-label="Back to dashboard" tabIndex={collapsed ? -1 : 0}>
          <span className="sidebar-brand-lockup">
            <img className="sidebar-brand-logo-image sidebar-brand-logo-image--icon" src="/logo-mark.svg" alt="" />
            <span className="sidebar-brand-logo-text">Interorbit</span>
          </span>
        </Link>
        <button
          type="button"
          className="sidebar-collapse-btn"
          aria-label="Collapse sidebar"
          tabIndex={collapsed ? -1 : 0}
          onClick={onCollapse}
        >
          <SidebarCollapse className="h-4 w-4" />
        </button>
      </div>

      <div className="sidebar-nav">
        {navItems.map(item => {
          const Icon = item.icon;
          const showDashboardBadge =
            item.href === '/' &&
            navIsRegionRole &&
            unreadAnnouncementCount > 0;
          const showMemberAnomalyBadge =
            item.href === '/members' &&
            navIsRegionRole &&
            hasMemberAnomaly;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`sidebar-link sidebar-dock-target ${isActive(item.href) ? 'sidebar-link--active' : ''}`}
              onMouseEnter={(event) => showTooltip(event, item.label)}
              onMouseLeave={hideTooltip}
              onFocus={(event) => showTooltip(event, item.label)}
              onBlur={hideTooltip}
            >
              <span className="sidebar-link-icon sidebar-dock-visual">
                <Icon className="h-4 w-4" aria-hidden="true" />
                {showDashboardBadge && (
                  <span className="sidebar-link-badge" role="status" aria-label="Unread announcements" />
                )}
                {item.href === '/approvals' && pendingApprovalCount > 0 && (
                  <span className="sidebar-link-badge" role="status" aria-label={`${pendingApprovalCount} waiting for review`} />
                )}
                {showMemberAnomalyBadge && (
                  <span className="sidebar-link-badge" role="status" aria-label="Members with unassigned regions" />
                )}
              </span>
              <span className="sidebar-link-label">{item.label}</span>
            </Link>
          );
        })}
      </div>

      <div className="sidebar-user">
        <button
          type="button"
          ref={accountTriggerRef}
          className={`sidebar-account-trigger sidebar-dock-target ${menuOpen ? 'sidebar-account-trigger--open' : ''}`}
          onClick={handleAccountTriggerClick}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onMouseEnter={(event) => showTooltip(event, user.displayName)}
          onMouseLeave={hideTooltip}
          onFocus={(event) => showTooltip(event, user.displayName)}
          onBlur={hideTooltip}
        >
          <span className="sidebar-account-avatar sidebar-dock-visual">
            {selfAvatar
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={selfAvatar} alt={user.displayName} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} />
              : <UserCircle className="h-5 w-5" />}
          </span>
          <span className="sidebar-account-meta">
            <span className="sidebar-account-name">{user.displayName}</span>
            <span className="sidebar-account-org" title={selfPosition || undefined}>
              {shortTitle(selfPosition) || [user.region, user.localOffice].filter(Boolean).join(' · ') || (user.role === 'HQ' ? 'HQ' : 'Unassigned')}
            </span>
          </span>
          <span className="sidebar-account-chevron-wrap" aria-hidden="true">
            <ChevronUp className={`h-4 w-4 sidebar-account-chevron ${menuOpen ? 'sidebar-account-chevron--open' : ''}`} />
          </span>
        </button>
      </div>
    </aside>
    {settingsOpen && createPortal(
      <SettingsModal role={navRole} onClose={() => setSettingsOpen(false)} />,
      document.body
    )}
    {selfDetailOpen && createPortal(
      <MdmMemberDetailModal
        member={selfDetailOpen.mdm}
        accountDetail={selfDetailOpen.account}
        onClose={() => setSelfDetailOpen(null)}
      />,
      document.body
    )}
    {menuOpen && accountMenuPosition && createPortal(
      <div
        ref={accountMenuRef}
        className="sidebar-account-menu dropdown-menu-surface"
        role="menu"
        aria-label="Account menu"
        style={accountMenuPosition}
      >
        {showRoleSwitcher && (
          <div className="sidebar-mock-role-row">
            <span className="sidebar-mock-role-label">Simulated role</span>
            <div className="sidebar-mock-role-switcher">
              <button
                type="button"
                className="sidebar-mock-role-btn"
                onClick={() => void switchDemoPersona('prev')}
                aria-label="Previous role"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <span className="sidebar-mock-role-value">{mockRoleLabel}</span>
              <button
                type="button"
                className="sidebar-mock-role-btn"
                onClick={() => void switchDemoPersona('next')}
                aria-label="Next role"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        {accountMenuItems.map(item => {
          const Icon = item.icon;
          const handleClick =
            item.label === 'Account' ? () => {
              setMenuOpen(false);
              // Same key as the avatar lookup: demo sessions are found by name, real users by ID.
              fetchUserDetail(profileKey).then(result => {
                if (result) {
                  setSelfDetailOpen(result);
                } else {
                  setSelfDetailOpen({
                    mdm: {
                      id: String(user.id), code: String(user.id), sapEmployeeNumber: '',
                      adDomainAccount: user.username, name: user.displayName,
                      companyEmail: '', organization: '', organizationName: user.localOffice || '',
                      company: '', companyName: '', positionName: selfPosition,
                      dutyName: '', avatar: selfAvatar,
                      employeeStatusName: '', leaderName: '', mobilePhone: '', imUserId: '',
                      isOrganLeader: false,
                    },
                    account: { role: user.role, roleLabel: roleLabel(user.role), region: user.region, isActive: true },
                  });
                }
              });
            }
            : item.label === 'Settings' ? () => {
              setMenuOpen(false);
              setSettingsOpen(true);
            }
            : undefined;
          return (
            <button key={item.label} type="button" className="sidebar-account-menu-item" role="menuitem" onClick={handleClick}>
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          className="sidebar-account-menu-item sidebar-account-menu-item--danger"
          role="menuitem"
          onClick={logout}
        >
          <LogOut className="h-4 w-4" />
          <span>Sign out</span>
        </button>
      </div>,
      document.body
    )}
    {collapsed && tooltip && createPortal(
      <div
        className="sidebar-floating-tooltip"
        role="tooltip"
        style={{ top: tooltip.top, left: tooltip.left }}
      >
        {tooltip.label}
      </div>,
      document.body
    )}
    </>
  );
}
