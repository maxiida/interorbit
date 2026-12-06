'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  UserCircle,
  Envelope,
  Phone,
  Buildings,
  Flag,
  IdentificationCard,
  UserCircleGear,
  MapPin,
  Copy,
  CaretRight,
  CaretLeft,
} from '@phosphor-icons/react';
import type { MdmMemberResult } from '@/components/MemberSearchDropdown';
import { safeOrgName } from '@/lib/userRole';
import { useRouter } from 'next/navigation';
import OfficePanel from '@/components/members/OfficePanel';
import { HQ_OFFICE } from '@/lib/mock/offices';
import { findRosterMember, memberToMdm } from '@/lib/mock/roster';
import { RELATIONSHIP_STRENGTHS, STRENGTH_COLORS } from '@/lib/relationshipModel';

export interface MemberAccountDetail {
  role?: string;
  roleLabel?: string;
  region?: string;
  isActive?: boolean;
}

interface Props {
  member: MdmMemberResult;
  onClose: () => void;
  isInSystem?: boolean;
  isSystemAccountActive?: boolean;
  onAddToSystem?: () => void;
  addingToSystem?: boolean;
  accountDetail?: MemberAccountDetail;
}

export default function MdmMemberDetailModal({
  member: baseMember,
  onClose,
  isInSystem,
  isSystemAccountActive,
  onAddToSystem,
  addingToSystem,
  accountDetail,
}: Props) {
  // Following "Manager" opens that person's profile in the same popup, with a back button
  const [trail, setTrail] = useState<MdmMemberResult[]>([]);
  const [openingManager, setOpeningManager] = useState(false);
  const [managerError, setManagerError] = useState('');
  const member = trail[trail.length - 1] ?? baseMember;
  // Office and Region open as a right column of this popup, never as a second popup
  const [panel, setPanel] = useState<{ kind: 'office' | 'region'; name: string; fromRegion?: boolean } | null>(null);
  // The column keeps showing its last content while it folds shut, so closing animates too
  const lastPanel = useRef(panel);
  if (panel) lastPanel.current = panel;
  const shownPanel = panel ?? lastPanel.current;
  const isBase = trail.length === 0;
  const router = useRouter();
  const openPerson = (person: MdmMemberResult) => { setPanel(null); setTrail(current => [...current, person]); };
  const openByName = (name: string) => {
    const hit = findRosterMember(name);
    if (hit) openPerson(memberToMdm(hit));
  };
  // Live records may not carry a manager; fall back to the roster so every profile shows one
  const leaderName = member.leaderName?.trim() || (() => { const hit = findRosterMember(member.name); return hit && hit.name === member.name ? hit.reportsTo : ''; })();
  const openManager = async () => {
    const name = leaderName;
    if (!name || openingManager) return;
    const local = findRosterMember(name);
    if (local) { openPerson(memberToMdm(local)); return; }
    setOpeningManager(true);
    setManagerError('');
    try {
      const response = await fetch(`/api/members/mdm-search?q=${encodeURIComponent(name)}`);
      const payload = await response.json().catch(() => null);
      const list: MdmMemberResult[] = Array.isArray(payload?.data) ? payload.data : [];
      const found = list.find(item => item.name === name) ?? list[0];
      if (!response.ok || !found) throw new Error('not found');
      setTrail(current => [...current, found]);
    } catch {
      setManagerError('This profile can’t be opened');
    } finally {
      setOpeningManager(false);
    }
  };

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const isActive = member.employeeStatusName === 'Active' || (isBase && accountDetail?.isActive === true);
  const rosterHit = findRosterMember(member.name);
  const safeOrg = safeOrgName(member.organizationName) || rosterHit?.office || '';
  const rawRegion = (isBase ? accountDetail?.region : undefined) || member.systemAccount?.region || rosterHit?.region || '';
  // HQ is its own region in the demo, working out of the San Jose headquarters
  const regionName = rawRegion;
  const officeLabel = safeOrg === 'HQ' ? `HQ · ${HQ_OFFICE.city}` : safeOrg;
  const manager = leaderName ? findRosterMember(leaderName) : null;
  const managerTitle = manager?.title || EXEC_TITLES[leaderName];
  const mix = rosterHit && rosterHit.name === member.name ? rosterHit.mix : null;

  if (typeof document === 'undefined') return null;
  // Rendered on <body> so page panels (position + z-index) can never sit on top of it
  return createPortal(
    <div className="modal-overlay mdm-overlay" onClick={onClose}>
      <div className={`mdm-dialog${panel ? ' mdm-dialog--split' : ''}`} onClick={(e) => e.stopPropagation()}>
      <div
        className="mdm-card"
        style={{ width: 'min(460px, 92vw)', maxWidth: 'none', padding: 0, position: 'relative' }}
      >
        <div style={{ width: '100%', minWidth: 0, borderRadius: 16, overflow: 'hidden' }}>
        {/* ── Header ── */}
        <div
          style={{
            padding: '22px 18px 18px 22px',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
          }}
        >
          {!isBase && (
            <button type="button" className="modal-close-btn" onClick={() => setTrail(current => current.slice(0, -1))} aria-label="Back" style={{ alignSelf: 'flex-start', flexShrink: 0 }}>
              <CaretLeft className="h-4 w-4" />
            </button>
          )}
          {/* Avatar */}
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              flexShrink: 0,
              overflow: 'hidden',
              background: 'var(--modal-surface-3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {member.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={member.avatar} alt={member.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <UserCircle style={{ color: 'var(--brand-400)', fontSize: 32 }} />
            )}
          </div>

          {/* Name + duty + role tag */}
          <div style={{ flex: 1, minWidth: 0 }}>
            {/* Row 1: name + active tag */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-primary)' }}>
                {member.name}
              </span>
              {member.employeeStatusName && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    borderRadius: 999,
                    padding: '2px 8px',
                    color: isActive ? 'var(--success)' : 'var(--text-dim)',
                    background: isActive ? 'var(--success-soft)' : 'var(--surface-2)',
                    border: `1px solid ${isActive ? 'rgba(34,197,94,0.24)' : 'var(--border-default)'}`,
                  }}
                >
                  {member.employeeStatusName}
                </span>
              )}
            </div>

            {/* Row 2: position + role type tag */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3, flexWrap: 'wrap' }}>
              {member.positionName && (
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  {member.positionName}
                </span>
              )}
            </div>
          </div>

          {/* Close button */}
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close"
            style={{ alignSelf: 'flex-start', flexShrink: 0 }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* ── Body ── */}
        <div className="mdm-body" style={{ padding: '6px 22px 0', paddingBottom: isBase && onAddToSystem !== undefined ? 6 : 22, display: 'flex', flexDirection: 'column', gap: 24 }}>

          {/* Section 1: Org and position */}
          <InfoSection title="Org and position">
            <InfoRow icon={<Flag />} label="Business unit" value={member.militaryBranchName || '-'} />
            <InfoRow
              icon={<UserCircleGear />}
              label="Reports to"
              value={leaderName || 'Not set'}
              prefix={manager?.avatar ? <img src={manager.avatar} alt="" className="mdm-mini-av" /> : null}
              note={managerTitle}
              onOpen={leaderName && !EXEC_TITLES[leaderName] ? openManager : undefined}
              openBusy={openingManager}
              error={managerError}
            />
            <InfoRow icon={<Buildings />} label="Office" value={officeLabel || 'Not assigned'} onOpen={safeOrg ? () => setPanel({ kind: 'office', name: safeOrg }) : undefined} />
            <InfoRow icon={<MapPin />} label="Region" value={regionName || 'Not assigned'} onOpen={regionName ? () => setPanel({ kind: 'region', name: regionName }) : undefined} />
          </InfoSection>

          {/* Section 2: Contact */}
          <InfoSection title="Contact">
            <InfoRow icon={<Envelope />} label="Work email" value={member.companyEmail || '-'} copyable />
            <InfoRow icon={<Phone />} label="Mobile" value={member.mobilePhone || '-'} copyable />
            <InfoRow icon={<IdentificationCard />} label="Employee ID" value={member.code || '-'} copyable />
          </InfoSection>

          {mix && <OwnedSummary mix={mix} name={member.name} onViewAll={() => { onClose(); router.push(`/records?keyword=${encodeURIComponent(member.name)}`); }} />}
        </div>

        {/* ── Footer: Add to system ── */}
        {isBase && onAddToSystem !== undefined && (
          <div
            style={{
              padding: '14px 22px 18px',
              borderTop: '1px solid var(--border-default)',
              display: 'flex',
              justifyContent: 'flex-end',
              alignItems: 'center',
            }}
          >
            {isSystemAccountActive ? (
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>✓ This account is already enabled and cannot be added again</span>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onAddToSystem}
                disabled={addingToSystem}
              >
                {addingToSystem ? 'Working...' : isInSystem ? 'Restore to this system' : 'Add to this system'}
              </button>
            )}
          </div>
        )}
        </div>
      </div>
        <div className={`mdm-side${panel ? ' is-open' : ''}`} aria-hidden={!panel}>
          <div className="mdm-side__inner">
          {shownPanel && (
          <OfficePanel
            key={`${shownPanel.kind}-${shownPanel.name}`}
            kind={shownPanel.kind}
            name={shownPanel.name}
            region={shownPanel.kind === 'region' ? shownPanel.name : regionName}
            onClose={() => setPanel(null)}
            onBack={shownPanel.fromRegion ? () => setPanel({ kind: 'region', name: regionName || 'California' }) : undefined}
            onOpenOffice={(office) => setPanel({ kind: 'office', name: office, fromRegion: true })}
            onOpenMember={openByName}
            onOpenDirectory={(scope) => { onClose(); router.push(`/members?${new URLSearchParams(scope).toString()}`); }}
            onCopy={(text) => { navigator.clipboard?.writeText(text).catch(() => {}); }}
          />
          )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ── Helper components ────────────────────────────────────────────────────────

function InfoSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div
        style={{
          padding: '10px 0 6px',
          fontSize: 11,
          fontWeight: 600,
          color: 'var(--text-dim)',
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
        }}
      >
        {title}
      </div>
      <div>{children}</div>
    </div>
  );
}

function InfoRow({
  icon,
  label,
  value,
  suffix,
  copyable,
  onOpen,
  openBusy,
  error,
  prefix,
  note,
  detail,
}: {
  /** A muted preview line under the row; clicking it opens the same thing as the value. */
  detail?: string;
  icon: React.ReactNode;
  label: string;
  value: string;
  /** Shown before the value, e.g. a small avatar. */
  prefix?: React.ReactNode;
  /** Muted text after the value, e.g. the manager's title. */
  note?: string;
  suffix?: React.ReactNode;
  /** Click the value to copy it. */
  copyable?: boolean;
  /** Makes the value a link that opens something else, e.g. the manager's profile. */
  onOpen?: () => void;
  openBusy?: boolean;
  error?: string;
}) {
  const [copied, setCopied] = useState(false);
  const canCopy = copyable && value && value !== '-';
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); } catch { return; }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };
  const row = (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: detail ? '13px 0 4px' : '13px 0',
        borderTop: detail ? 0 : '1px solid var(--border-default)',
      }}
    >
      <span style={{ flexShrink: 0, fontSize: 15, color: 'var(--text-dim)', display: 'flex', alignItems: 'center' }}>
        {icon}
      </span>
      <span style={{ flexShrink: 0, fontSize: 13.5, color: 'var(--text-dim)' }}>
        {label}
      </span>
      {canCopy ? (
        <button
          type="button"
          onClick={copy}
          title="Click to copy"
          style={{ flex: 1, minWidth: 0, background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 13.5, color: copied ? 'var(--success)' : 'var(--text-primary)', textAlign: 'right', overflowWrap: 'anywhere', cursor: 'copy', display: 'inline-flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}
        >
          {copied ? 'Copied' : value}
          {!copied && <Copy size={12} style={{ opacity: 0.55, flex: 'none' }} />}
        </button>
      ) : onOpen && value && value !== '-' ? (
        <button
          type="button"
          onClick={onOpen}
          disabled={openBusy}
          title={error || 'Open profile'}
          style={{ flex: 1, minWidth: 0, background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 13.5, color: error ? 'var(--warning)' : 'var(--text-primary)', textAlign: 'right', cursor: 'pointer', display: 'inline-flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}
        >
          {!error && prefix && <span style={{ flex: 'none', display: 'inline-flex' }}>{prefix}</span>}
          <span style={{ flex: 'none', whiteSpace: 'nowrap' }}>{error || value}</span>
          {!error && note && <span title={note} style={{ minWidth: 0, color: 'var(--text-dim)', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>· {note}</span>}
          <CaretRight size={11} style={{ opacity: 0.6, flex: 'none' }} />
        </button>
      ) : (
        <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, color: 'var(--text-primary)', textAlign: 'right', overflowWrap: 'anywhere' }}>
          {value}
        </span>
      )}
      {suffix && <span style={{ flexShrink: 0, marginLeft: 6 }}>{suffix}</span>}
    </div>
  );
  if (!detail) return row;
  return (
    <div className={`mdm-row-x${onOpen ? ' is-openable' : ''}`}>
      {row}
      {onOpen ? (
        <button type="button" className="mdm-row-x__detail" onClick={onOpen}>{detail}</button>
      ) : (
        <div className="mdm-row-x__detail">{detail}</div>
      )}
    </div>
  );
}

// Leaders above the roster: shown with their title, nothing to open
const EXEC_TITLES: Record<string, string> = { 'Robert Hayes': 'Chief Executive Officer' };

// "Relationships you own": counts and the strength mix, with a link to the full list
const STRENGTH_LABELS = RELATIONSHIP_STRENGTHS.map((s) => s.short);
const STRENGTH_SWATCH = STRENGTH_COLORS;

function OwnedSummary({ mix, name, onViewAll }: { mix: number[]; name: string; onViewAll: () => void }) {
  const owned = mix.reduce((a, b) => a + b, 0);
  const key = mix[3] + mix[4];
  const seed = Array.from(name).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const overdue = owned ? Math.max(0, Math.round(owned * (0.04 + (seed % 9) / 100))) : 0;
  const contacted = owned ? 55 + (seed % 35) : 0;
  return (
    <div className="mdm-owned">
      <div className="mdm-owned__head"><span>Relationships you own</span><button type="button" onClick={onViewAll}>View all →</button></div>
      <div className="mdm-owned__nums">
        <div><b>{owned}</b><span>Owned</span></div>
        <div><b>{key}</b><span>Key contacts</span></div>
        <div><b className={overdue ? 'is-warn' : undefined}>{overdue}</b><span>Overdue</span></div>
        <div><b>{contacted}%</b><span>Contacted · 90d</span></div>
      </div>
      {owned > 0 && (
        <>
          <div className="mdm-owned__bar">{[4, 3, 2, 1, 0].map((i) => (mix[i] ? <i key={i} style={{ flex: mix[i], background: STRENGTH_SWATCH[i] }} /> : null))}</div>
          <div className="mdm-owned__legend">{[4, 3, 2, 1, 0].map((i) => (mix[i] ? <span key={i}><i style={{ background: STRENGTH_SWATCH[i] }} />{STRENGTH_LABELS[i]} <b>{mix[i]}</b></span> : null))}</div>
        </>
      )}
    </div>
  );
}
