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
import { MagnifyingGlass, CircleNotch, UserCircle, X, Plus } from '@phosphor-icons/react';
import { PEOPLE_SEARCH_PLACEHOLDER, type MdmMemberResult } from '@/components/MemberSearchDropdown';
import MdmMemberDetailModal, { type MemberAccountDetail } from '@/components/MdmMemberDetailModal';
import { fetchUserDetail } from '@/lib/userDetail';
import { getEmployeeStatus, isResigned } from '@/lib/employeeStatus';
import { sortEmployeeSearchResults } from '@/lib/employeeSearch';
import { COOL_TAG_PALETTE } from '@/lib/tagColors';

interface Props {
  label: string;
  required?: boolean;
  error?: boolean;
  disabled?: boolean;
  value: MdmMemberResult[];
  onChange: (employees: MdmMemberResult[]) => void;
  maxCount?: number;
  placeholder?: string;
}

const DEBOUNCE_MS = 300;

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const HIDDEN_MENU_STYLE: CSSProperties = {
  position: 'fixed',
  left: 0,
  top: 0,
  width: 0,
  zIndex: 10000,
  visibility: 'hidden',
};

const stableEmployeeKey = (employee: MdmMemberResult) => employee.code || employee.id;

function parseStoredNames(raw: string | undefined | null): string[] {
  if (!raw || !raw.trim()) return [];
  const t = raw.trim();
  try {
    const parsed: unknown = JSON.parse(t);
    if (Array.isArray(parsed)) {
      return (parsed as Array<{ name?: string; displayName?: string; code?: string; id?: string }>)
        .map((item) => item.name || item.displayName || item.code || item.id || '')
        .filter(Boolean);
    }
  } catch { /* not JSON */ }
  return t.split('/').map((s) => s.trim()).filter(Boolean);
}

/** Normalize legacy MDM records that may have only organizationName/companyName (old format without codes). */
function normalizeMdmMember(m: Record<string, unknown>): MdmMemberResult {
  return {
    ...(m as unknown as MdmMemberResult),
    organization: ((m.organization) as string) || '',
    organizationName: ((m.organizationName) as string) || '',
    company: ((m.company) as string) || '',
    companyName: ((m.companyName) as string) || '',
  };
}

/** Parse stored codes and optional names into MdmMemberResult[]. */
export function parseMdmList(raw: string | undefined | null, nameRaw?: string | null): MdmMemberResult[] {
  if (!raw || !raw.trim()) return [];
  const t = raw.trim();
  try {
    const parsed: unknown = JSON.parse(t);
    if (Array.isArray(parsed)) return (parsed as Array<Record<string, unknown>>).map(normalizeMdmMember);
  } catch { /* not JSON */ }
  const names = parseStoredNames(nameRaw);
  const parts = t.split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return [];
  return parts.map((part, index) => ({
    id: part, code: part, sapEmployeeNumber: '', adDomainAccount: '',
    name: names[index] || part,
    companyEmail: '', organization: '', organizationName: '', company: '', companyName: '',
    positionName: '', dutyName: '',
    avatar: '', employeeStatusName: '', leaderName: '',
    mobilePhone: '', imUserId: '', isOrganLeader: false,
  }));
}

/** Serialize MdmMemberResult[] back to a JSON string (or '' when empty). */
export function serializeMdmList(list: MdmMemberResult[]): string {
  return list.length > 0 ? JSON.stringify(list) : '';
}

export default function EmployeeMultiSelect({
  label,
  required = false,
  error = false,
  disabled = false,
  value,
  onChange,
  maxCount = 5,
  placeholder = PEOPLE_SEARCH_PLACEHOLDER,
}: Props) {
  const [keyword, setKeyword] = useState('');
  const [results, setResults] = useState<MdmMemberResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>(HIDDEN_MENU_STYLE);
  const [detailMember, setDetailMember] = useState<MdmMemberResult | null>(null);
  const [detailAccount, setDetailAccount] = useState<MemberAccountDetail | undefined>(undefined);
  const [searching, setSearching] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const valueRef = useRef(value);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const syncPosition = useCallback(() => {
    if (!inputRef.current) return;
    const rect = inputRef.current.getBoundingClientRect();
    const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
    const estimatedMenuHeight = 300;
    const openUpward = rect.bottom + estimatedMenuHeight > window.innerHeight - 20 && rect.top > estimatedMenuHeight;
    const visualMenuWidth = Math.min(Math.max(rect.width, 280), window.innerWidth - 24);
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

  useEffect(() => {
    if (!open && !searching) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (boxRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
      setSearching(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, searching]);

  useEffect(() => {
    if (searching) inputRef.current?.focus();
  }, [searching]);

  useEffect(() => {
    const missingDetails = value
      .map(stableEmployeeKey)
      .filter(Boolean)
      .filter((key, index, keys) => keys.indexOf(key) === index);
    if (!missingDetails.length) return;

    let cancelled = false;
    missingDetails.forEach((key) => {
      void fetchUserDetail(key).then((result) => {
        if (cancelled || !result) return;
        const current = valueRef.current;
        let changed = false;
        const next = current.map((employee) => {
          if (stableEmployeeKey(employee) !== key) return employee;
          const merged = { ...employee, ...result.mdm };
          if (merged.avatar !== employee.avatar || merged.organizationName !== employee.organizationName || merged.positionName !== employee.positionName) {
            changed = true;
          }
          return merged;
        });
        if (changed) onChange(next);
      });
    });

    return () => {
      cancelled = true;
    };
  }, [value, onChange]);

  const doSearch = useCallback(
    async (q: string) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setSearchError('');
      setOpen(true);
      setActiveIndex(-1);

      const selectedKeys = new Set(value.map(stableEmployeeKey));
      const filterSelected = (list: MdmMemberResult[]) =>
        list.filter((r) => !selectedKeys.has(stableEmployeeKey(r)));
      const encodedQ = encodeURIComponent(q);

      // Fire MDM request in parallel (slow); abort errors re-thrown, other failures → []
      const mdmPromise = fetch(`/api/members/search?q=${encodedQ}&fallbackMdm=true`, { signal: ctrl.signal })
        .then((r) => r.json() as Promise<{ data?: MdmMemberResult[] }>)
        .then((j) => filterSelected(j.data ?? []))
        .catch((err) => {
          if ((err as { name?: string }).name === 'AbortError') throw err;
          return [] as MdmMemberResult[];
        });

      try {
        // Local DB results arrive first → show immediately
        const localRes = await fetch(`/api/members/search?q=${encodedQ}`, { signal: ctrl.signal });
        const localJson = await localRes.json() as { data?: MdmMemberResult[]; error?: string };
        if (!localRes.ok) throw new Error(localJson.error ?? 'Search failed');
        const localData = filterSelected(localJson.data ?? []);
        setResults(localData);
        if (localData.length > 0) setLoading(false);

        // MDM results merge in when ready
        const mdmData = await mdmPromise;
        if (mdmData.length > 0) {
          setResults((prev) => {
            const existingIds = new Set(prev.map((r) => r.code || r.id));
            const fresh = mdmData.filter((r) => !existingIds.has(r.code || r.id));
            if (!fresh.length) return prev;
            return sortEmployeeSearchResults([...prev, ...fresh], q).slice(0, 20);
          });
        }
        setLoading(false);
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return;
        setSearchError(err instanceof Error ? err.message : 'Search error');
        setResults([]);
        setLoading(false);
      }
    },
    [value],
  );

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    setKeyword(q);
    setActiveIndex(-1);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (q.trim().length < 1) {
      setResults([]);
      setOpen(false);
      setSearchError('');
      setLoading(false);
      abortRef.current?.abort();
      return;
    }
    setLoading(true);
    debounceRef.current = setTimeout(() => void doSearch(q.trim()), DEBOUNCE_MS);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { setOpen(false); setSearching(false); return; }
    if (!open || results.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIndex((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIndex((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      const sel = results[activeIndex];
      if (sel) addEmployee(sel);
    }
  };

  const addEmployee = (emp: MdmMemberResult) => {
    if (value.length >= maxCount) return;
    if (value.some((e) => stableEmployeeKey(e) === stableEmployeeKey(emp))) return;
    onChange([...value, emp]);
    setKeyword('');
    setResults([]);
    setOpen(false);
    setSearching(false);
  };

  const removeEmployee = (idx: number) => onChange(value.filter((_, i) => i !== idx));

  const atMax = value.length >= maxCount;
  const showDropdown = open && keyword.trim().length >= 1;
  const showError = error && value.length === 0;
  // Plus icon only appears once at least one person is added; with no tags yet, the box is always a search input.
  const effectiveSearching = searching || (value.length === 0 && !disabled && !atMax);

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
      <div className="form-group">
        <label className="form-label">
          {label}
          {required && <span style={{ color: 'var(--error)', marginLeft: 2 }}>*</span>}
        </label>

        {/* Unified box: shows selected tags + add button, or switches to a search input */}
        <div
          ref={boxRef}
          className="form-input"
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 6,
            minHeight: 40,
            padding: effectiveSearching ? '4px 4px' : '6px 6px',
            ...(showError ? { borderColor: 'var(--error)' } : {}),
          }}
        >
          {!effectiveSearching && (
            <>
              {value.map((emp, idx) => (
                <EmployeeTag
                  key={`${emp.code || emp.id || emp.name}-${idx}`}
                  employee={emp}
                  onRemove={disabled ? undefined : () => removeEmployee(idx)}
                  onClick={() => {
                    setDetailMember(emp);
                    setDetailAccount(undefined);
                    const key = stableEmployeeKey(emp);
                    if (key) {
                      void fetchUserDetail(key).then(result => {
                        if (result) {
                          setDetailMember(prev => (prev ? { ...prev, ...result.mdm } : prev));
                          setDetailAccount(result.account);
                        }
                      });
                    }
                  }}
                />
              ))}
              {!disabled && !atMax && (
                <button
                  type="button"
                  onClick={() => setSearching(true)}
                  aria-label={`Add ${label}`}
                  title={`Add ${label}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    border: '1px dashed var(--border-default)',
                    background: 'transparent',
                    color: 'var(--text-dim)',
                    cursor: 'pointer',
                    flexShrink: 0,
                    marginLeft: value.length > 0 ? 0 : undefined,
                  }}
                >
                  <Plus className="h-4 w-4" />
                </button>
              )}
              {value.length === 0 && (
                <span style={{ fontSize: 13, color: 'var(--text-dim)' }}>{placeholder}</span>
              )}
            </>
          )}

          {effectiveSearching && (
            <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
              {loading ? (
                <CircleNotch
                  className="h-4 w-4"
                  style={{
                    position: 'absolute', left: 10, top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--brand-400)', zIndex: 1,
                    animation: 'member-search-spin-centered 0.65s linear infinite',
                  }}
                />
              ) : (
                <MagnifyingGlass
                  className="h-4 w-4"
                  style={{
                    position: 'absolute', left: 10, top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-dim)', zIndex: 1,
                  }}
                />
              )}
              <input
                ref={inputRef}
                type="text"
                style={{
                  width: '100%',
                  paddingLeft: 32,
                  paddingRight: 28,
                  fontSize: 13,
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  color: 'var(--text-primary)',
                  height: 28,
                }}
                placeholder={placeholder}
                value={keyword}
                onChange={handleChange}
                onKeyDown={handleKeyDown}
                onFocus={() => {
                  if (keyword.trim().length >= 1 && (results.length > 0 || searchError)) setOpen(true);
                }}
                autoComplete="off"
              />
              {searching && value.length > 0 && (
                <button
                  type="button"
                  onClick={() => { setSearching(false); setKeyword(''); setResults([]); setOpen(false); }}
                  aria-label="Cancel search"
                  style={{
                    position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'none', border: 'none', padding: 4, cursor: 'pointer',
                    color: 'var(--text-dim)',
                  }}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {showError && (
          <div style={{ fontSize: 11, color: 'var(--error)', marginTop: 4 }}>
            Search and add {label}
          </div>
        )}

        {atMax && !disabled && !effectiveSearching && (
          <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>
            Up to {maxCount} people. Remove one first to make changes
          </div>
        )}
      </div>

      {/* Dropdown portal */}
      {showDropdown &&
        typeof document !== 'undefined' &&
        createPortal(
          <div ref={menuRef} style={menuStyle} role="listbox" aria-label="Employee search results">
            <div
              className="account-menu-surface dropdown-menu-surface"
              style={{
                maxHeight: 300,
                overflowY: 'auto',
              }}
            >
              {loading && results.length === 0 && (
                <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-dim)', fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                  <CircleNotch className="h-4 w-4" style={{ animation: 'member-search-spin 0.65s linear infinite' }} />
                  Searching...
                </div>
              )}
              {!loading && searchError && (
                <div style={{ padding: '14px', color: 'var(--error)', fontSize: 13, textAlign: 'center' }}>
                  {searchError}
                </div>
              )}
              {!loading && !searchError && results.length === 0 && (
                <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-dim)', fontSize: 13 }}>
                  <div>No matching employees</div>
                </div>
              )}
              {results.map((emp, index) => (
                <button
                  key={emp.id || index}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  onClick={() => addEmployee(emp)}
                  onMouseEnter={() => setActiveIndex(index)}
                  className="account-menu-item"
                  style={{
                    gap: 10,
                    padding: '8px 10px',
                    textAlign: 'left',
                    background: index === activeIndex ? 'transparent' : undefined,
                    color: index === activeIndex ? 'var(--text-primary)' : undefined,
                  }}
                >
                  <div style={{ width: 32, height: 32, borderRadius: '50%', flexShrink: 0, overflow: 'hidden', background: 'rgba(111,165,255,0.12)', border: '1px solid rgba(111,165,255,0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {emp.avatar
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={emp.avatar} alt={emp.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      : <UserCircle style={{ color: 'var(--brand-400)', fontSize: 18 }} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontWeight: 700, fontSize: 13 }}>{emp.name}</span>
                      {emp.employeeStatusName && (() => {
                        const s = getEmployeeStatus(emp);
                        const activeBadge = s === 'active';
                        const resignedBadge = s === 'resigned';
                        return (
                          <span style={{
                            fontSize: 10, fontWeight: 600, borderRadius: 999, padding: '1px 6px', flexShrink: 0,
                            color: activeBadge ? 'var(--success)' : 'var(--text-dim)',
                            background: activeBadge ? 'var(--success-soft)' : 'var(--surface-2)',
                            border: `1px solid ${activeBadge ? 'rgba(34,197,94,0.24)' : 'var(--border-default)'}`,
                          }}>
                            {resignedBadge ? 'Left Company' : emp.employeeStatusName}
                          </span>
                        );
                      })()}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {[emp.organizationName, emp.positionName].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}

      {detailMember && (
        <MdmMemberDetailModal
          member={detailMember}
          onClose={() => { setDetailMember(null); setDetailAccount(undefined); }}
          accountDetail={detailAccount}
        />
      )}
    </>
  );
}

// ── Tag chip ─────────────────────────────────────────────────────────────────

const TAG_PALETTE = COOL_TAG_PALETTE;

export function EmployeeTag({
  employee,
  onRemove,
  onClick,
}: {
  employee: MdmMemberResult;
  onRemove?: () => void;
  onClick: () => void;
  colorIndex?: number;
}) {
  const resigned = isResigned(employee);
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '0 10px 0 4px',
        height: 26,
        boxSizing: 'border-box',
        borderRadius: 999,
        border: '1px solid var(--border-default)',
        background: 'var(--surface-2)',
        maxWidth: 220,
      }}
    >
      {/* Mini avatar */}
      <div style={{ width: 20, height: 20, borderRadius: '50%', flexShrink: 0, overflow: 'hidden', background: 'rgba(111,165,255,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {employee.avatar
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={employee.avatar} alt={employee.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          : <UserCircle style={{ color: 'var(--brand-400)', fontSize: 13 }} />}
      </div>
      {/* Name — click opens detail */}
      <button
        type="button"
        onClick={onClick}
        title={[employee.organizationName, employee.positionName].filter(Boolean).join(' · ') || employee.name}
        style={{
          background: 'none', border: 'none', padding: 0, cursor: 'pointer',
          color: '#fff',
          fontSize: 12, fontWeight: 600,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          maxWidth: 120,
        }}
      >
        {employee.name}
      </button>
      {resigned && (
        <span style={{
          fontSize: 10, fontWeight: 600, color: 'var(--text-dim)',
          background: 'var(--surface-1)', border: '1px solid var(--border-default)',
          borderRadius: 6, padding: '1px 4px', flexShrink: 0,
        }}>
          Left company
        </span>
      )}
      {/* Remove × */}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${employee.name}`}
          style={{
            background: 'none', border: 'none', padding: 0, cursor: 'pointer',
            color: 'var(--text-dim)', display: 'flex', alignItems: 'center', flexShrink: 0,
            lineHeight: 1,
          }}
        >
          <X style={{ fontSize: 11 }} />
        </button>
      )}
    </div>
  );
}
