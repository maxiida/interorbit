import { WarningCircle } from '@phosphor-icons/react';
import { RELATIONSHIP_STRENGTHS, STRENGTH_COLORS, STANCES, TYPE_GROUPS, typeDef, CONTACT_LEVELS, isKeyContact, type Stance } from '@/lib/relationshipModel';

const DAY = 86400000;

/** Shown beside the name only when the record has a data or ownership problem. */
export function RecordIssueFlag({ record }: { record: { relationDisplay?: { baseStatus?: string }; anomalyReasons?: string[] } }) {
  const status = record.relationDisplay?.baseStatus;
  if (!status || status === 'NORMAL') return null;
  const inactive = status === 'EMPLOYEE_ANOMALY';
  const label = [inactive ? 'Owner inactive' : 'Data issue', ...(record.anomalyReasons || [])].join(' · ');
  return (
    <span title={label} aria-label={label} role="img" style={{ display: 'inline-flex', color: inactive ? 'var(--error)' : 'var(--warning)' }}>
      <WarningCircle size={15} weight="fill" />
    </span>
  );
}

/** "12d ago", "3mo ago"; amber once a quarter has passed without contact. */
export function LastContact({ date }: { date?: string | null }) {
  const time = date ? new Date(date).getTime() : NaN;
  if (Number.isNaN(time)) return <span style={{ color: 'var(--text-dim)' }}>Never</span>;
  const days = Math.max(0, Math.floor((Date.now() - time) / DAY));
  const text = days === 0 ? 'Today' : days < 31 ? `${days}d ago` : days < 365 ? `${Math.floor(days / 30)}mo ago` : `${Math.floor(days / 365)}y ago`;
  return <span title={new Date(time).toLocaleDateString('en-US')} style={{ color: days > 90 ? 'var(--warning)' : 'var(--text-secondary)' }}>{text}</span>;
}

// ── Relationship model cells (short labels; full names in the tooltip) ──


export function TypeChip({ type, size }: { type?: string | null; size?: 'sm' }) {
  if (!type) return <span style={{ color: 'var(--text-secondary)' }}>--</span>;
  const def = typeDef(type);
  const c = TYPE_GROUPS[def.group].color;
  return (
    <span title={`${def.full} · ${TYPE_GROUPS[def.group].label}`} className="table-tag" style={{ display: 'inline-flex', alignItems: 'center', height: size === 'sm' ? 20 : 24, boxSizing: 'border-box', borderRadius: 999, padding: size === 'sm' ? '0 7px' : '0 9px', fontSize: size === 'sm' ? 11 : 12, fontWeight: 600, flexShrink: 0, whiteSpace: 'nowrap', color: c, background: `${c}1f`, border: `1px solid ${c}47` }}>
      {def.group === 'other' ? 'Other' : def.short}
    </span>
  );
}

export function LevelText({ level }: { level?: string | null }) {
  if (!level) return <span style={{ color: 'var(--text-secondary)' }}>--</span>;
  const full = CONTACT_LEVELS.find((l) => l.short === level)?.full || level;
  const key = isKeyContact(level);
  return <span title={full} style={{ fontSize: 12.5, whiteSpace: 'nowrap', color: key ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: key ? 600 : 400 }}>{level}</span>;
}

export function StrengthBars({ value, showLabel = true }: { value?: number | null; showLabel?: boolean }) {
  const v = Math.max(0, Math.min(4, Number(value) || 0));
  const def = RELATIONSHIP_STRENGTHS[v];
  const color = STRENGTH_COLORS[v];
  return (
    <span title={`${def.full}: ${def.description}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap', fontSize: 12.5, color: v ? color : 'var(--text-secondary)' }}>
      <span style={{ display: 'inline-flex', gap: 2 }} aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <i key={i} style={{ width: 9, height: 6, borderRadius: 2, background: i <= v ? color : 'rgba(255,255,255,0.12)' }} />
        ))}
      </span>
      {showLabel && def.short}
    </span>
  );
}

export function StanceDot({ stance, showLabel = false }: { stance?: string | null; showLabel?: boolean }) {
  const s = (stance as Stance) in STANCES ? (stance as Stance) : 'unknown';
  const def = STANCES[s];
  if (showLabel) {
    if (s === 'unknown') return null;
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 500, color: def.color }}>
        <StanceDot stance={s} />{def.full}
      </span>
    );
  }
  return (
    <span title={`Stance: ${def.full}`} aria-label={`Stance: ${def.full}`} role="img" style={{ width: 7, height: 7, borderRadius: 99, flex: 'none', display: 'inline-block', background: def.color, border: s === 'unknown' ? '1px solid rgba(255,255,255,0.25)' : 'none', boxShadow: s === 'ally' ? '0 0 6px rgba(52,211,153,0.7)' : s === 'critic' ? '0 0 6px rgba(251,113,133,0.7)' : 'none' }} />
  );
}

export function FocusTags({ items, max = 2 }: { items?: string[] | null; max?: number }) {
  const list = items || [];
  if (!list.length) return <span style={{ color: 'var(--text-secondary)' }}>--</span>;
  return (
    <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }} title={list.join(', ')}>
      {list.slice(0, max).map((f) => (
        <span key={f} style={{ display: 'inline-flex', alignItems: 'center', height: 20, padding: '0 9px', borderRadius: 999, fontSize: 11, fontWeight: 500, color: 'var(--text-secondary)', background: 'rgba(255,255,255,0.07)', border: '1px solid transparent', whiteSpace: 'nowrap' }}>{f}</span>
      ))}
      {list.length > max && <span style={{ fontSize: 11, color: 'var(--text-disabled)' }}>+{list.length - max}</span>}
    </span>
  );
}
