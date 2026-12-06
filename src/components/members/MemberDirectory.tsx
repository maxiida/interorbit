'use client';

// "All members" tab: everyone who can use Interorbit in one table, with clickable summary cards,
// filters and a person popup. Demo sessions get a generated roster (about 150 people across every
// region) so the page reads like a real company; live sessions use the accounts the page already loaded.

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'next/navigation';
import { DotsThree, MagnifyingGlass, PauseCircle, PlayCircle, ShieldCheck, Trash, UserCircle, X } from '@phosphor-icons/react';
import FilterChip from '@/components/FilterChip';
import Toast from '@/components/Toast';
import MdmMemberDetailModal from '@/components/MdmMemberDetailModal';
import type { MdmMemberResult } from '@/components/MemberSearchDropdown';
import StatStrip from '@/components/dashboard/shared/StatStrip';
import { buildDemoRoster, memberToMdm, roleKey, type DirectoryInput, type DirectoryMember, type RoleKey } from '@/lib/mock/roster';
import { RELATIONSHIP_STRENGTHS, STRENGTH_COLORS } from '@/lib/relationshipModel';

type StatusFilter = '' | 'active' | 'inactive' | 'admins' | 'unattended';

const ROLE: Record<RoleKey, { label: string; cls: string; sees: string; approves: string }> = {
  hq: { label: 'HQ admin', cls: 'mem-role--hq', sees: 'All regions', approves: 'Edits, deletions and offices' },
  region: { label: 'Region admin', cls: 'mem-role--region', sees: 'Whole region', approves: 'Edits and deletions in the region' },
  local: { label: 'Member', cls: 'mem-role--local', sees: 'Own office', approves: 'Nothing' },
};

const AVATAR_COLORS = ['#3b6fd8', '#0f9488', '#b4508a', '#b7791f', '#7c5cc4', '#2b8bb5', '#4d7c0f', '#be4b3b'];

function initials(name: string) {
  return name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
}

function colorFor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function ago(days: number | null) {
  if (days == null) return 'Unknown';
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

const sum = (mix: number[] | null) => (mix ? mix.reduce((a, b) => a + b, 0) : 0);

function fromLive(list: DirectoryInput[]): DirectoryMember[] {
  return list.map((m) => ({
    id: String(m.id),
    name: m.displayName,
    avatar: m.avatar,
    role: roleKey(m.role),
    region: m.region || '—',
    office: m.localOffice || (roleKey(m.role) === 'hq' ? 'HQ' : '—'),
    title: m.positionName || '',
    email: m.email || '',
    phone: m.mobilePhone || '',
    active: m.isActive,
    mix: null,
    days: null,
    recent: [],
    reportsTo: '',
  }));
}

// ── UI ───────────────────────────────────────────────────────────────────────

function Avatar({ name, src, size = 30 }: { name: string; src?: string | null; size?: number }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="mem-avatar" src={src} alt="" style={{ width: size, height: size, objectFit: 'cover' }} />;
  }
  return (
    <span className="mem-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: colorFor(name) }}>
      {initials(name)}
    </span>
  );
}

function Status({ active }: { active: boolean }) {
  return (
    <span className="mem-status">
      <span className="mem-status__dot" style={{ background: active ? 'var(--success)' : 'var(--text-dim)' }} />
      {active ? 'Active' : 'Inactive'}
    </span>
  );
}

function MixBar({ mix, height = 5 }: { mix: number[]; height?: number }) {
  return (
    <span className="mem-mix" style={{ height }}>
      {mix.map((n, i) => (n ? <span key={i} style={{ flex: n, background: STRENGTH_COLORS[i] }} /> : null))}
    </span>
  );
}

export type { DirectoryInput };

export type MemberAction = 'pause' | 'resume' | 'delete';

export default function MemberDirectory({ members, demo, lockedRegion, onAction }: {
  members: DirectoryInput[];
  demo: boolean;
  lockedRegion?: string;
  /** Account actions for real accounts; returns false when the action failed. Demo people change locally. */
  onAction?: (id: string, action: MemberAction) => Promise<boolean>;
}) {
  // Suspend / restore / delete done here, applied on top of the list so the row updates at once
  const [changes, setChanges] = useState<Record<string, 'active' | 'inactive' | 'deleted'>>({});
  const all = useMemo(() => {
    const list = demo ? buildDemoRoster(members) : fromLive(members);
    return (lockedRegion ? list.filter((m) => m.region === lockedRegion) : list)
      .filter((m) => changes[m.id] !== 'deleted')
      .map((m) => (changes[m.id] ? { ...m, active: changes[m.id] === 'active' } : m));
  }, [demo, lockedRegion, members, changes]);
  const [menu, setMenu] = useState<{ id: string; top: number; left: number } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; action: MemberAction } | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const runAction = async (id: string, action: MemberAction) => {
    setMenu(null);
    setConfirm(null);
    const person = all.find((m) => m.id === id);
    const isReal = members.some((m) => String(m.id) === id);
    if (isReal && onAction && !demo) {
      // The page shows its own success or error message for real accounts
      if (await onAction(id, action)) setChanges((c) => ({ ...c, [id]: action === 'delete' ? 'deleted' : action === 'resume' ? 'active' : 'inactive' }));
      return;
    }
    setChanges((c) => ({ ...c, [id]: action === 'delete' ? 'deleted' : action === 'resume' ? 'active' : 'inactive' }));
    const name = person?.name ?? 'Account';
    setToast({ message: action === 'delete' ? `${name} deleted` : action === 'pause' ? `${name} suspended` : `${name} restored`, type: 'success' });
  };

  const [q, setQ] = useState('');
  const [region, setRegion] = useState('');
  const [role, setRole] = useState<'' | RoleKey>('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [office, setOffice] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  // "Open in Directory" from a region / office panel arrives as ?dirRegion=…&dirOffice=…
  const searchParams = useSearchParams();
  const dirRegion = searchParams.get('dirRegion');
  const dirOffice = searchParams.get('dirOffice');
  useEffect(() => {
    if (dirRegion === null && dirOffice === null) return;
    setRegion(dirRegion || '');
    setOffice(dirOffice || '');
  }, [dirRegion, dirOffice]);
  // Clicking a person's name opens their profile; clicking the row opens account management
  const [profileId, setProfileId] = useState<string | null>(null);

  const regions = useMemo(() => Array.from(new Set(all.map((m) => m.region))).sort((a, b) => (a === 'HQ' ? -1 : b === 'HQ' ? 1 : a.localeCompare(b))), [all]);
  const officeCount = useMemo(() => new Set(all.filter((m) => m.role === 'local').map((m) => m.office)).size, [all]);
  const unattended = useMemo(() => all.filter((m) => !m.active).reduce((acc, m) => acc + sum(m.mix), 0), [all]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter((m) => (
      (!needle || [m.name, m.email, m.office, m.title, m.region].join(' ').toLowerCase().includes(needle))
      && (!region || m.region === region)
      && (!office || m.office === office)
      && (!role || m.role === role)
      && (status === '' || (status === 'active' && m.active) || (status === 'inactive' && !m.active)
        || (status === 'admins' && m.role !== 'local') || (status === 'unattended' && !m.active && sum(m.mix) > 0))
    ));
  }, [all, q, region, office, role, status]);

  const open = all.find((m) => m.id === openId) || null;
  const profile = all.find((m) => m.id === profileId) || null;

  // Offices offered follow the region chosen, so the two filters never contradict each other
  const offices = useMemo(
    () => Array.from(new Set(all.filter((m) => !region || m.region === region).map((m) => m.office).filter(Boolean))).sort((x, y) => x.localeCompare(y)),
    [all, region],
  );
  const filterCount = [q.trim(), region, office, role, status].filter(Boolean).length;
  const clearFilters = () => { setQ(''); setRegion(''); setOffice(''); setRole(''); setStatus(''); };

  const toggleStatus = (key: StatusFilter) => setStatus(status === key ? '' : key);
  const stats = [
    { label: 'Members', value: all.length, note: `${regions.length} regions \u00b7 ${officeCount} offices`, onClick: () => setStatus(''), active: status === '' },
    { label: 'Active', value: all.filter((m) => m.active).length, note: 'Can sign in', onClick: () => toggleStatus('active'), active: status === 'active' },
    { label: 'Inactive', value: all.filter((m) => !m.active).length, note: 'Left or paused', onClick: () => toggleStatus('inactive'), active: status === 'inactive' },
    { label: 'Admins', value: all.filter((m) => m.role !== 'local').length, note: 'HQ and region admins', onClick: () => toggleStatus('admins'), active: status === 'admins' },
    ...(demo ? [{ label: 'Unattended', value: unattended, note: 'Owned by inactive people', tone: 'warn' as const, onClick: () => toggleStatus('unattended'), active: status === 'unattended' }] : []),
  ];

  return (
    <>
      <section className="card mem-dir">
        <StatStrip fill items={stats} />

        <div className="mem-tools">
          <label className="mem-search">
            <MagnifyingGlass className="h-4 w-4" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, office…" aria-label="Search members" />
          </label>
          {!lockedRegion && (
            <FilterChip
              label="Region"
              single
              searchable
              width={260}
              value={region}
              onChange={(v) => { setRegion(v); setOffice(''); }}
              options={regions.map((r) => ({ value: r, label: r }))}
            />
          )}
          <FilterChip
            label="Office"
            single
            searchable
            width={300}
            locked={!lockedRegion && !region}
            lockedHint="Choose a region first"
            value={office}
            onChange={setOffice}
            options={offices.map((o) => ({ value: o, label: o }))}
          />
          <FilterChip
            label="Role"
            single
            width={240}
            value={role}
            onChange={(v) => setRole(v as '' | RoleKey)}
            options={[{ value: 'hq', label: 'HQ admin' }, { value: 'region', label: 'Region admin' }, { value: 'local', label: 'Member' }]}
          />
          <FilterChip
            label="Status"
            single
            width={240}
            value={status}
            onChange={(v) => setStatus(v as StatusFilter)}
            options={[
              { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' },
              { value: 'admins', label: 'Admins' }, ...(demo ? [{ value: 'unattended', label: 'Unattended' }] : []),
            ]}
          />
          {filterCount > 0 && <button type="button" className="mem-clear" onClick={clearFilters}>Clear</button>}
          <span className="mem-count">{list.length} of {all.length}</span>
        </div>
      </section>

      <section className="card mem-table-card">
        <table className="data-table mem-table">
          <colgroup>
            <col style={{ width: '30%' }} /><col style={{ width: '14%' }} /><col style={{ width: '23%' }} /><col style={{ width: '14%' }} /><col style={{ width: '13%' }} /><col style={{ width: 64 }} />
          </colgroup>
          <thead>
            <tr><th>Name</th><th>Role</th><th>Office</th><th>Relationships</th><th>Status</th><th aria-label="Actions" /></tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr><td colSpan={6} className="mem-empty">No members match these filters</td></tr>
            ) : list.map((m) => (
              <tr key={m.id} onClick={() => setOpenId(m.id)} className={m.active ? undefined : 'mem-row--inactive'}>
                <td>
                  <div className="mem-who">
                    <button type="button" className="mem-who__link" onClick={(e) => { e.stopPropagation(); setProfileId(m.id); }} aria-label={`View profile of ${m.name}`}>
                      <Avatar name={m.name} src={m.avatar} />
                    </button>
                    <div className="mem-who__text">
                      <button type="button" className="mem-name mem-name--link" onClick={(e) => { e.stopPropagation(); setProfileId(m.id); }}>{m.name}</button>
                      <div className="mem-sub">{m.email || m.title || '—'}</div>
                    </div>
                  </div>
                </td>
                <td><span className={`mem-role ${ROLE[m.role].cls}`}>{ROLE[m.role].label}</span></td>
                <td>
                  <div className="mem-plain">{m.office}</div>
                  <div className="mem-sub">{m.region}</div>
                </td>
                <td>
                  {m.mix ? (
                    <>
                      <span className={`mem-owned${!m.active && sum(m.mix) ? ' mem-owned--warn' : ''}`}>{sum(m.mix)}</span>
                      <MixBar mix={m.mix} />
                    </>
                  ) : <span className="mem-sub">—</span>}
                </td>
                <td>
                  <Status active={m.active} />
                  {m.days != null && <div className="mem-sub">{ago(m.days)}</div>}
                </td>
                <td style={{ textAlign: 'right' }}>
                  <button
                    type="button"
                    className="mem-more"
                    aria-label={`Actions for ${m.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const r = e.currentTarget.getBoundingClientRect();
                      const h = 176;
                      const up = r.bottom + h > window.innerHeight - 16;
                      setMenu(menu?.id === m.id ? null : { id: m.id, top: up ? r.top - h - 6 : r.bottom + 6, left: Math.max(12, r.right - 200) });
                    }}
                  >
                    <DotsThree size={18} weight="bold" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {menu && (() => {
        const m = all.find((x) => x.id === menu.id);
        if (!m) return null;
        return createPortal(
          <>
            <button type="button" aria-label="Close menu" className="mem-menu-scrim" onClick={() => setMenu(null)} />
            <div className="account-menu-surface dropdown-menu-surface mem-menu" style={{ top: menu.top, left: menu.left }}>
              <button type="button" className="sidebar-account-menu-item" onClick={() => { setMenu(null); setOpenId(m.id); }}><ShieldCheck size={16} /><span>Manage access</span></button>
              <button type="button" className="sidebar-account-menu-item" onClick={() => { setMenu(null); setProfileId(m.id); }}><UserCircle size={16} /><span>View profile</span></button>
              {m.active
                ? <button type="button" className="sidebar-account-menu-item" onClick={() => { setMenu(null); setConfirm({ id: m.id, action: 'pause' }); }}><PauseCircle size={16} /><span>Suspend</span></button>
                : <button type="button" className="sidebar-account-menu-item" onClick={() => runAction(m.id, 'resume')}><PlayCircle size={16} /><span>Restore</span></button>}
              <button type="button" className="sidebar-account-menu-item sidebar-account-menu-item--danger" onClick={() => { setMenu(null); setConfirm({ id: m.id, action: 'delete' }); }}><Trash size={16} /><span>Delete</span></button>
            </div>
          </>,
          document.body,
        );
      })()}

      {confirm && (() => {
        const m = all.find((x) => x.id === confirm.id);
        if (!m) return null;
        const del = confirm.action === 'delete';
        const owned = sum(m.mix);
        return createPortal(
          <div className="modal-overlay modal-overlay--soft" onClick={() => setConfirm(null)}>
            <div className="modal-content apv-modal" style={{ width: 'min(440px, 94vw)' }} onClick={(e) => e.stopPropagation()}>
              <div className="apv-modal__head">
                <div className="apv-modal__heading">
                  <div className="apv-modal__title">{del ? `Delete ${m.name}?` : `Suspend ${m.name}?`}</div>
                  <div className="apv-modal__sub">{[m.title, m.office].filter(Boolean).join(' · ')}</div>
                </div>
                <button type="button" className="rel-modal__close" onClick={() => setConfirm(null)} aria-label="Close"><X className="h-4 w-4" /></button>
              </div>
              <div className="apv-modal__body" style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                {del
                  ? 'The account is removed and can no longer sign in. This cannot be undone.'
                  : 'They can no longer sign in until the account is restored. Nothing they own is deleted.'}
                {owned > 0 && <div className="apv-warn" style={{ marginTop: 10 }}>{m.name.split(' ')[0]} owns {owned} relationships. Transfer them to a new owner afterwards.</div>}
              </div>
              <div className="apv-modal__foot">
                <button type="button" className="btn btn-secondary" onClick={() => setConfirm(null)}>Cancel</button>
                <button type="button" className={`btn ${del ? 'btn-danger' : 'btn-primary'}`} onClick={() => runAction(m.id, confirm.action)}>{del ? 'Delete' : 'Suspend'}</button>
              </div>
            </div>
          </div>,
          document.body,
        );
      })()}

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      {open && <MemberPopup member={open} onClose={() => setOpenId(null)} />}
      {profile && <MdmMemberDetailModal member={memberToMdm(profile)} accountDetail={{ role: profile.role, region: profile.region, isActive: profile.active }} onClose={() => setProfileId(null)} />}
    </>
  );
}

function MemberPopup({ member: m, onClose }: { member: DirectoryMember; onClose: () => void }) {
  const owned = sum(m.mix);
  // Changing a level always goes through a confirm step that shows what changes
  const [level, setLevel] = useState<RoleKey>(m.role);
  const [pending, setPending] = useState<RoleKey | null>(null);
  const [savedNote, setSavedNote] = useState('');
  const role = ROLE[level];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Rendered on <body>: the page cards use backdrop-filter, which would otherwise trap the overlay underneath them.
  return createPortal(
    <div className="modal-overlay modal-overlay--soft" onClick={onClose}>
      <div className="modal-content apv-modal mem-modal" onClick={(e) => e.stopPropagation()}>
        <div className="apv-modal__head" style={{ alignItems: 'center' }}>
          <Avatar name={m.name} src={m.avatar} size={46} />
          <div className="apv-modal__heading">
            <h2 className="mem-modal__name">Manage {m.name} <Status active={m.active} /></h2>
            <div className="apv-modal__sub">{[m.title, m.office].filter(Boolean).join(' · ')}</div>
          </div>
          <button type="button" className="rel-modal__close" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Close member details">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="apv-modal__body">
          <div className="rel-cols">
            <div>
              <div className="rel-sec-t">Access</div>
              <div className="rel-box rel-kv">
                <div className="rel-kv__k">Level</div>
                <div className="rel-kv__v">
                  <div className="mem-levels" role="group" aria-label="Account level">
                    {(Object.keys(ROLE) as RoleKey[]).map((k) => (
                      <button key={k} type="button" aria-pressed={level === k} className={level === k ? 'is-on' : ''} onClick={() => { setSavedNote(''); setPending(k === level ? null : k); }}>{k === 'hq' ? 'HQ' : k === 'region' ? 'Region' : 'Local'}</button>
                    ))}
                  </div>
                </div>
                {pending && (
                  <div className="mem-confirm" style={{ gridColumn: '1 / -1' }}>
                    <b>Change {m.name.split(' ')[0]} from {ROLE[level].label} to {ROLE[pending].label}?</b>
                    {([['Sees', 'sees'], ['Approves', 'approves']] as const).map(([label, key]) => (
                      <div key={key} className="mem-confirm__row"><span>{label}</span><em>{ROLE[level][key]}</em><i>→</i><strong>{ROLE[pending][key]}</strong></div>
                    ))}
                    <p>They are notified and the change is written to the audit log.</p>
                    <div className="mem-confirm__btns">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPending(null)}>Cancel</button>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => { setLevel(pending); setPending(null); setSavedNote(`Level changed to ${ROLE[pending].label}`); }}>Confirm change</button>
                    </div>
                  </div>
                )}
                {savedNote && <div className="rel-kv__v mem-saved" style={{ gridColumn: '1 / -1' }}>{savedNote}</div>}
                <div className="rel-kv__k">Can see</div><div className="rel-kv__v">{role.sees}{level === 'region' ? ` · ${m.region}` : level === 'local' ? ` · ${m.office}` : ''}</div>
                <div className="rel-kv__k">Approves</div><div className="rel-kv__v">{level === 'local' ? <span className="rel-muted">{role.approves}</span> : role.approves}</div>
                <div className="rel-kv__k">Last active</div><div className="rel-kv__v">{ago(m.days)}</div>
              </div>
              <div className="rel-sec-t">Contact</div>
              <div className="rel-box rel-kv">
                <div className="rel-kv__k">Email</div><div className="rel-kv__v">{m.email || '—'}</div>
                <div className="rel-kv__k">Phone</div><div className="rel-kv__v">{m.phone || '—'}</div>
                <div className="rel-kv__k">Region</div><div className="rel-kv__v">{m.region}</div>
                <div className="rel-kv__k">Office</div><div className="rel-kv__v">{m.office}</div>
              </div>
            </div>
            <div>
              <div className="rel-sec-t">Relationships owned</div>
              <div className="rel-box rel-box--pad">
                {m.mix ? (
                  <>
                    <div className="mem-owned-big">{owned}<span className="rel-muted"> relationships</span></div>
                    {owned > 0 && <MixBar mix={m.mix} height={8} />}
                    <div className="mem-legend">
                      {RELATIONSHIP_STRENGTHS.map((st) => (m.mix![st.value] ? (
                        <span key={st.value}><i style={{ background: STRENGTH_COLORS[st.value] }} />{st.short} {m.mix![st.value]}</span>
                      ) : null))}
                    </div>
                    {!m.active && owned > 0 && (
                      <div className="apv-warn" style={{ marginTop: 10 }}>{m.name.split(' ')[0]} is inactive. These relationships need a new owner.</div>
                    )}
                  </>
                ) : (
                  <div className="rel-muted" style={{ fontSize: 12.5, paddingBottom: 8 }}>Open Relationships and filter by owner to see them.</div>
                )}
              </div>
              {m.recent.length > 0 && (
                <>
                  <div className="rel-sec-t">Recent activity</div>
                  <div className="rel-box rel-box--pad mem-timeline">
                    {m.recent.map((line, i) => (
                      <div key={line}>{line}<small>{ago((m.days ?? 0) + i * 4)}</small></div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="apv-modal__foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
