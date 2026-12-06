'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { MagnifyingGlass, CircleNotch, UserCircle } from '@phosphor-icons/react';
import { getEmployeeStatus } from '@/lib/employeeStatus';

export interface MdmMemberResult {
  id: string;
  code: string;
  sapEmployeeNumber: string;
  adDomainAccount: string;
  name: string;
  companyEmail: string;
  organization: string;
  organizationName: string;
  company: string;
  companyName: string;
  positionName: string;
  dutyName: string;
  avatar: string;
  employeeStatusName: string;
  leaderName: string;
  mobilePhone: string;
  imUserId: string;
  isOrganLeader: boolean;
  militaryBranchName?: string;   // business unit
  secondaryOrgName?: string;     // level-2 org
  organizationLabel?: string;    // short org label (shown MaintainerOrgTags-style)
  systemAccount?: {
    id: string;
    role: string;
    region: string;
    isActive: boolean;
  };
}

interface Props {
  /** Controlled value — also used as the local-filter keyword */
  value: string;
  onChange: (value: string) => void;
  onSelectMember: (member: MdmMemberResult) => void;
  placeholder?: string;
  style?: CSSProperties;
  inputStyle?: CSSProperties;
}

const DEBOUNCE_MS = 300;
const MIN_CHARS = 1;
export const PEOPLE_SEARCH_PLACEHOLDER = 'Search full name / employee ID / email';

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const HIDDEN_MENU_STYLE: CSSProperties = {
  position: 'fixed',
  left: 0,
  top: 0,
  width: 0,
  zIndex: 10000,
  visibility: 'hidden',
};

export default function MemberSearchDropdown({
  value,
  onChange,
  onSelectMember,
  placeholder = PEOPLE_SEARCH_PLACEHOLDER,
  style,
  inputStyle,
}: Props) {
  const [results, setResults] = useState<MdmMemberResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>(HIDDEN_MENU_STYLE);

  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Sync dropdown position to the input rect
  const syncPosition = useCallback(() => {
    if (!inputRef.current) return;
    const rect = inputRef.current.getBoundingClientRect();
    const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
    const estimatedMenuHeight = 400;
    const openUpward = rect.bottom + estimatedMenuHeight > window.innerHeight - 20 && rect.top > estimatedMenuHeight;
    const visualMenuWidth = Math.min(Math.max(rect.width, 320), window.innerWidth - 24);
    const visualLeft = Math.max(12, Math.min(rect.left, window.innerWidth - visualMenuWidth - 12));
    setMenuStyle({
      position: 'fixed',
      left: visualLeft / zoom,
      top: (openUpward ? Math.max(12, rect.top - estimatedMenuHeight - 6) : rect.bottom + 6) / zoom,
      width: visualMenuWidth / zoom,
      zIndex: 10000,
      visibility: 'visible',
    });
  }, []);

  // Re-sync position while open
  useIsoLayoutEffect(() => {
    if (!open) return;
    syncPosition();
    window.addEventListener('resize', syncPosition);
    window.addEventListener('scroll', syncPosition, true);
    return () => {
      window.removeEventListener('resize', syncPosition);
      window.removeEventListener('scroll', syncPosition, true);
    };
  }, [open, syncPosition]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (inputRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const doSearch = useCallback(async (q: string) => {
    // Cancel any in-flight request
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setLoading(true);
    setError('');
    setOpen(true);
    setActiveIndex(-1);

    try {
      const res = await fetch(`/api/members/mdm-search?q=${encodeURIComponent(q)}`, {
        signal: ctrl.signal,
      });
      const json = await res.json();
      if (!res.ok) throw new Error((json as { error?: string }).error || 'Search failed');
      setResults((json as { data: MdmMemberResult[] }).data ?? []);
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Search error. Try again.');
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    onChange(q);
    setActiveIndex(-1);

    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (q.trim().length < MIN_CHARS) {
      setResults([]);
      setOpen(false);
      setError('');
      setLoading(false);
      abortRef.current?.abort();
      return;
    }

    debounceRef.current = setTimeout(() => {
      void doSearch(q.trim());
    }, DEBOUNCE_MS);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open || results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      const selected = results[activeIndex];
      if (selected) {
        onSelectMember(selected);
        setOpen(false);
      }
    }
  };

  const handleSelect = (member: MdmMemberResult) => {
    onSelectMember(member);
    setOpen(false);
  };

  const showDropdown = open && value.trim().length >= MIN_CHARS;

  return (
    <>
      <style>{`
        @keyframes member-search-spin-centered {
          from { transform: translateY(-50%) rotate(0deg); }
          to { transform: translateY(-50%) rotate(360deg); }
        }

        @keyframes member-search-spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
      <div style={{ position: 'relative', ...style }}>
        {loading ? (
          <CircleNotch
            className="h-4 w-4"
            style={{
              position: 'absolute',
              left: 12,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--brand-400)',
              zIndex: 1,
              animation: 'member-search-spin-centered 0.65s linear infinite',
            }}
          />
        ) : (
          <MagnifyingGlass
            className="h-4 w-4"
            style={{
              position: 'absolute',
              left: 12,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-dim)',
              zIndex: 1,
            }}
          />
        )}
        <input
          ref={inputRef}
          type="text"
          className="form-input"
          style={{ paddingLeft: 36, width: '100%', ...inputStyle }}
          placeholder={placeholder}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (value.trim().length >= MIN_CHARS && (results.length > 0 || error)) {
              setOpen(true);
            }
          }}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
        />
      </div>

      {showDropdown &&
        typeof document !== 'undefined' &&
        createPortal(
          <div ref={menuRef} style={menuStyle} role="listbox" aria-label="Member search results">
            <div
              className="account-menu-surface dropdown-menu-surface"
              style={{
                maxHeight: 400,
                overflowY: 'auto',
              }}
            >
              {/* Loading skeleton */}
              {loading && results.length === 0 && (
                <div
                  style={{
                    padding: '20px 16px',
                    textAlign: 'center',
                    color: 'var(--text-dim)',
                    fontSize: 13,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                  }}
                >
                  <CircleNotch
                    className="h-4 w-4"
                    style={{ animation: 'member-search-spin 0.65s linear infinite', flexShrink: 0 }}
                  />
                  Searching...
                </div>
              )}

              {/* Error state */}
              {!loading && error && (
                <div
                  style={{
                    padding: '16px',
                    color: 'var(--error)',
                    fontSize: 13,
                    textAlign: 'center',
                    lineHeight: 1.6,
                  }}
                >
                  {error}
                </div>
              )}

              {/* Empty state */}
              {!loading && !error && results.length === 0 && (
                <div
                  style={{
                    padding: '20px 16px',
                    textAlign: 'center',
                    color: 'var(--text-dim)',
                    fontSize: 13,
                  }}
                >
                  No matching members
                </div>
              )}

              {/* Result list */}
              {results.map((member, index) => (
                <MemberResultItem
                  key={member.id || `${member.name}-${index}`}
                  member={member}
                  active={index === activeIndex}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => handleSelect(member)}
                />
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

// ─── Sub-component: single search result row ────────────────────────────────

function MemberResultItem({
  member,
  active,
  onMouseEnter,
  onClick,
}: {
  member: MdmMemberResult;
  active: boolean;
  onMouseEnter: () => void;
  onClick: () => void;
}) {
  const status = getEmployeeStatus(member);
  const isActive = status === 'active';
  const isResignedStatus = status === 'resigned';

  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      className="account-menu-item"
      style={{
        gap: 12,
        padding: '10px 12px',
        textAlign: 'left',
        background: active ? 'transparent' : undefined,
        color: active ? 'var(--text-primary)' : undefined,
      }}
    >
      {/* Avatar */}
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: 12,
          flexShrink: 0,
          overflow: 'hidden',
          background: 'rgba(111,165,255,0.12)',
          border: '1px solid rgba(111,165,255,0.18)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {member.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={member.avatar}
            alt={member.name}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <UserCircle style={{ color: 'var(--brand-400)', fontSize: 22 }} />
        )}
      </div>

      {/* Info block */}
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* Row 1: name + status */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>
            {member.name}
          </span>
          {member.employeeStatusName && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                flexShrink: 0,
                borderRadius: 999,
                padding: '2px 8px',
                color: isActive ? 'var(--success)' : isResignedStatus ? 'var(--text-dim)' : 'var(--text-secondary)',
                background: isActive ? 'var(--success-soft)' : 'var(--surface-2)',
                border: `1px solid ${isActive ? 'rgba(34,197,94,0.24)' : 'var(--border-default)'}`,
              }}
            >
              {isResignedStatus ? 'Left Company' : member.employeeStatusName}
            </span>
          )}
        </div>

        {/* Row 2: org · position */}
        {(member.organizationName || member.positionName) && (
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-secondary)',
              marginTop: 3,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {[member.organizationName, member.positionName].filter(Boolean).join(' · ')}
          </div>
        )}

        {/* Row 3: email · code */}
        {(member.companyEmail || member.code) && (
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-dim)',
              marginTop: 2,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {[member.companyEmail, member.code].filter(Boolean).join(' · ')}
          </div>
        )}
      </div>
    </button>
  );
}
