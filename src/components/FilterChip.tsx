'use client';

// Multi-select filter chip: a dashed pill that turns solid once something is picked. The value is a comma-separated
// string so it fits the URL query the records page already uses. Options can carry a one-line description, a count,
// a group header and a custom label (e.g. strength bars).

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CaretDown, Check, MagnifyingGlass } from '@phosphor-icons/react';

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export interface FilterChipOption {
  value: string;
  label: string;
  description?: string;
  count?: number;
  group?: string;
  groupColor?: string;
  /** Replaces the plain label, e.g. strength bars plus a coloured name. */
  render?: ReactNode;
}

interface FilterChipProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: FilterChipOption[];
  /** Menu width in px. */
  width?: number;
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Single-choice mode: picking an option replaces the value and closes the menu. */
  single?: boolean;
  /** Locked chip: clicking it only calls onLockedClick (e.g. to nudge the filter it depends on). */
  locked?: boolean;
  lockedHint?: string;
  onLockedClick?: () => void;
  /** Marks the button so a parent can find it, e.g. to play a nudge animation. */
  chipKey?: string;
}

const split = (value: string) => (value ? value.split(',').filter(Boolean) : []);

export default function FilterChip({ label, value, onChange, options, width = 300, searchable = false, searchPlaceholder = 'Find…', single = false, locked = false, lockedHint, onLockedClick, chipKey }: FilterChipProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [pos, setPos] = useState<CSSProperties>({ position: 'fixed', visibility: 'hidden', left: 0, top: 0 });
  const selected = useMemo(() => new Set(split(value)), [value]);

  useEffect(() => { if (!open) setTerm(''); }, [open]);

  useIsoLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
      const w = Math.min(width, window.innerWidth - 24);
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - w - 12));
      setPos({ position: 'fixed', left: left / zoom, top: (rect.bottom + 8) / zoom, width: w / zoom, zIndex: 10000, visibility: 'visible' });
    };
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (buttonRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    place();
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, width]);

  const needle = term.trim().toLowerCase();
  const visible = options.filter(o => !needle || `${o.label} ${o.description || ''} ${o.group || ''}`.toLowerCase().includes(needle));

  const toggle = (v: string) => {
    if (single) { onChange(selected.has(v) ? '' : v); setOpen(false); return; }
    const next = new Set(selected);
    if (next.has(v)) next.delete(v); else next.add(v);
    onChange(options.filter(o => next.has(o.value)).map(o => o.value).join(','));
  };
  const toggleGroup = (group: string) => {
    const values = options.filter(o => o.group === group).map(o => o.value);
    const all = values.every(v => selected.has(v));
    const next = new Set(selected);
    values.forEach(v => (all ? next.delete(v) : next.add(v)));
    onChange(options.filter(o => next.has(o.value)).map(o => o.value).join(','));
  };

  const shown = selected.size === 0 ? '' : selected.size === 1 ? (options.find(o => selected.has(o.value))?.label ?? [...selected][0]) : `${selected.size} selected`;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`filter-chip${selected.size ? ' filter-chip--on' : ''}${open ? ' filter-chip--open' : ''}${locked ? ' filter-chip--locked' : ''}`}
        data-chip={chipKey}
        title={locked ? lockedHint : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (locked ? onLockedClick?.() : setOpen(o => !o))}
      >
        <span>{label}</span>
        {shown && <span className="filter-chip__val">{shown}</span>}
        <CaretDown className="filter-chip__caret" weight="bold" />
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <div ref={menuRef} className="filter-chip-menu" style={pos} role="listbox" aria-label={label}>
          {searchable && (
            <div className="filter-chip-menu__search">
              <MagnifyingGlass />
              <input autoFocus value={term} onChange={e => setTerm(e.target.value)} placeholder={searchPlaceholder} />
            </div>
          )}
          <div className="filter-chip-menu__list">
            {visible.map((o, i) => (
              <Fragment key={o.value}>
                {o.group && o.group !== visible[i - 1]?.group && (
                  <button type="button" className="filter-chip-menu__group" onClick={() => !single && toggleGroup(o.group!)}>
                    {o.groupColor && <i style={{ background: o.groupColor }} />}
                    {o.group}
                    {!single && <em>Select all</em>}
                  </button>
                )}
                <button type="button" role="option" aria-selected={selected.has(o.value)} className={`filter-chip-menu__opt${selected.has(o.value) ? ' is-on' : ''}`} onClick={() => toggle(o.value)}>
                  <span className="filter-chip-menu__cb">{selected.has(o.value) && <Check weight="bold" />}</span>
                  <span className="filter-chip-menu__txt">
                    <span className="filter-chip-menu__name">{o.render ?? o.label}</span>
                    {o.description && <span className="filter-chip-menu__desc">{o.description}</span>}
                  </span>
                  {o.count != null && <span className="filter-chip-menu__count">{o.count}</span>}
                </button>
              </Fragment>
            ))}
            {visible.length === 0 && <div className="filter-chip-menu__empty">No matches</div>}
          </div>
          {!single && (
            <div className="filter-chip-menu__foot">
              <button type="button" onClick={() => onChange('')} disabled={selected.size === 0}>Clear</button>
              <button type="button" className="is-done" onClick={() => setOpen(false)}>Done</button>
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
