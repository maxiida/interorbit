'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { UserCircle } from '@phosphor-icons/react';
import type { MdmMemberResult } from '@/components/MemberSearchDropdown';
import { parseMdmList, EmployeeTag } from '@/components/EmployeeMultiSelect';
import MdmMemberDetailModal, { type MemberAccountDetail } from '@/components/MdmMemberDetailModal';
import { fetchUserDetail } from '@/lib/userDetail';

interface Props {
  raw?: string | null;
  names?: string | null;
  vertical?: boolean;
  compact?: boolean;
  maxVisible?: number;
}

const stableKey = (e: MdmMemberResult) => e.code || e.id;
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export default function EmployeeTagList({ raw, names, vertical = false, compact = false, maxVisible = 2 }: Props) {
  const [employees, setEmployees] = useState<MdmMemberResult[]>([]);
  const [detailMember, setDetailMember] = useState<MdmMemberResult | null>(null);
  const [detailAccount, setDetailAccount] = useState<MemberAccountDetail | undefined>(undefined);
  const [showOverflowPopover, setShowOverflowPopover] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({});
  const overflowButtonRef = useRef<HTMLButtonElement | null>(null);
  const popoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const parsed = parseMdmList(raw, names);
    setEmployees(parsed);

    parsed.forEach(emp => {
      const key = stableKey(emp);
      fetchUserDetail(key).then(result => {
        if (result) {
          setEmployees(prev => prev.map(e => stableKey(e) === key ? { ...e, ...result.mdm } : e));
        }
      });
    });
  }, [raw, names]);

  const handleTagClick = async (snapshot: MdmMemberResult) => {
    // Open immediately with the snapshot data for instant feedback
    setDetailMember(snapshot);
    setDetailAccount(undefined);

    // Always fetch fresh from User table — same source as the members page
    const result = await fetchUserDetail(stableKey(snapshot));
    if (result) {
      // Merge: User table data wins over frozen snapshot
      setDetailMember(prev => (prev ? { ...prev, ...result.mdm } : prev));
      setDetailAccount(result.account);
    }
    // If not in Interorbit, keep showing the MDM snapshot, Role/region stay as "-"
  };

  const showPopover = () => {
    if (popoverCloseTimerRef.current) clearTimeout(popoverCloseTimerRef.current);
    setShowOverflowPopover(true);
  };

  const hidePopoverSoon = () => {
    if (popoverCloseTimerRef.current) clearTimeout(popoverCloseTimerRef.current);
    popoverCloseTimerRef.current = setTimeout(() => setShowOverflowPopover(false), 120);
  };

  useEffect(() => () => {
    if (popoverCloseTimerRef.current) clearTimeout(popoverCloseTimerRef.current);
  }, []);

  useIsoLayoutEffect(() => {
    if (!showOverflowPopover || !overflowButtonRef.current) return;

    const syncPosition = () => {
      const rect = overflowButtonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = 240;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
      setPopoverStyle({
        position: 'fixed',
        left: left / zoom,
        top: (rect.bottom + 8) / zoom,
        width: width / zoom,
        zIndex: 10050,
      });
    };

    syncPosition();
    window.addEventListener('resize', syncPosition);
    window.addEventListener('scroll', syncPosition, true);
    return () => {
      window.removeEventListener('resize', syncPosition);
      window.removeEventListener('scroll', syncPosition, true);
    };
  }, [showOverflowPopover]);

  if (!employees.length) return <span>—</span>;

  if (compact) {
    const visibleEmployees = employees.slice(0, maxVisible);
    const hiddenCount = Math.max(0, employees.length - visibleEmployees.length);
    return (
      <>
        <div className="employee-tag-list employee-tag-list--compact">
          {visibleEmployees.map((employee) => (
            <EmployeeTag
              key={stableKey(employee) || employee.name}
              employee={employee}
              onClick={() => { void handleTagClick(employee); }}
            />
          ))}
          {hiddenCount > 0 && (
            <button
              ref={overflowButtonRef}
              type="button"
              className="employee-tag-list__overflow-chip"
              aria-label={`View all ${employees.length} people`}
              onClick={showPopover}
              onMouseEnter={showPopover}
              onMouseLeave={hidePopoverSoon}
            >
              +{hiddenCount}
            </button>
          )}
        </div>
        {showOverflowPopover && hiddenCount > 0 && typeof document !== 'undefined' && createPortal(
          <div
            className="employee-tag-list__popover"
            style={popoverStyle}
            onMouseEnter={showPopover}
            onMouseLeave={hidePopoverSoon}
          >
            {employees.map((employee) => (
              <button
                key={stableKey(employee) || employee.name}
                type="button"
                className="employee-tag-list__popover-item"
                onClick={() => {
                  setShowOverflowPopover(false);
                  void handleTagClick(employee);
                }}
              >
                <span className="employee-tag-list__popover-avatar">
                  {employee.avatar
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={employee.avatar} alt={employee.name} />
                    : <UserCircle className="employee-tag-list__avatar-icon" />}
                </span>
                <span className="employee-tag-list__popover-name">{employee.name}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}
        {detailMember && createPortal(
          <MdmMemberDetailModal
            member={detailMember}
            onClose={() => { setDetailMember(null); setDetailAccount(undefined); }}
            accountDetail={detailAccount}
          />,
          document.body
        )}
      </>
    );
  }

  return (
    <>
      <div style={{ display: 'flex', flexDirection: vertical ? 'column' : 'row', flexWrap: vertical ? 'nowrap' : 'wrap', gap: 4 }}>
        {employees.map((e, index) => (
          <EmployeeTag
            key={stableKey(e)}
            employee={e}
            colorIndex={vertical ? index : undefined}
            onClick={() => { void handleTagClick(e); }}
          />
        ))}
      </div>
      {detailMember && createPortal(
        <MdmMemberDetailModal
          member={detailMember}
          onClose={() => { setDetailMember(null); setDetailAccount(undefined); }}
          accountDetail={detailAccount}
        />,
        document.body
      )}
    </>
  );
}
