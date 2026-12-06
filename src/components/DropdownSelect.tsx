'use client';

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, CaretDown, MagnifyingGlass } from '@phosphor-icons/react';
import { usePresence } from '@/hooks/usePresence';
const ChevronDown = CaretDown;

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const HIDDEN_MENU_STYLE: CSSProperties = {
  position: 'fixed',
  left: 0,
  top: 0,
  width: 0,
  zIndex: 10000,
  visibility: 'hidden',
};

export interface DropdownOption {
  value: string;
  label: string;
  /** Options sharing a group are listed under one header; keep them adjacent in the array. */
  group?: string;
  groupColor?: string;
  /** Small leading icon, shown in the menu and, in chip mode, on the chip itself. */
  icon?: ReactNode;
}

interface DropdownSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: DropdownOption[];
  placeholder?: string;
  className?: string;
  style?: CSSProperties;
  disabled?: boolean;
  invalid?: boolean;
  ariaLabel?: string;
  searchable?: boolean;
  /** Filter-chip mode: a compact pill that reads "Label" when empty and "Label: Value" when set. */
  chipLabel?: string;
  /** Chip mode: text to show after the label while nothing is picked (e.g. "Auto"), instead of the bare label. */
  chipEmptyText?: string;
  /** Chip mode: icon shown before the label while nothing is picked. */
  chipIcon?: ReactNode;
  /** Lets the menu be wider than its trigger (useful for chips). */
  menuMinWidth?: number;
}

export default function DropdownSelect({
  value,
  onChange,
  options,
  placeholder = 'Select',
  className,
  style,
  disabled = false,
  invalid = false,
  ariaLabel,
  searchable = false,
  chipLabel,
  chipEmptyText,
  chipIcon,
  menuMinWidth = 0,
}: DropdownSelectProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [menuStyle, setMenuStyle] = useState<CSSProperties>(HIDDEN_MENU_STYLE);
  const [showScrollHint, setShowScrollHint] = useState(false);
  const { isPresent, isExiting } = usePresence(open, 110);

  const filteredOptions = useMemo(() => {
    if (!searchable || !searchTerm.trim()) return options;
    const term = searchTerm.trim().toLowerCase();
    return options.filter((option, index) => {
      if (index === 0 && option.value === '') return true;
      return option.label.toLowerCase().includes(term) || (option.group || '').toLowerCase().includes(term);
    });
  }, [options, searchTerm, searchable]);

  const selectedOption = useMemo(
    () => options.find(option => option.value === value) ?? null,
    [options, value],
  );

  useEffect(() => {
    if (!open) setSearchTerm('');
  }, [open]);

  useEffect(() => {
    if (isPresent && searchable) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [isPresent, searchable]);

  useIsoLayoutEffect(() => {
    if (!isPresent) return;

    const syncPosition = () => {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      // html has responsive zoom (see --app-zoom), so a menu portaled to body would be scaled twice;
      // getBoundingClientRect returns scaled coordinates, so divide by zoom here to keep the menu aligned with the button.
      const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;
      const compactGrid = options.length >= 4;
      const visualMenuWidth = Math.min(Math.max(rect.width, menuMinWidth, compactGrid ? 340 : 0), viewportWidth - 24);
      const columnCount = compactGrid ? Math.max(1, Math.floor((visualMenuWidth - 12) / 160)) : 1;
      const rowCount = Math.ceil(options.length / columnCount);
      const estimatedMenuHeight = Math.min(320, rowCount * 40 + 18 + (searchable ? 42 : 0));
      const openUpward = rect.bottom + estimatedMenuHeight > viewportHeight - 20 && rect.top > estimatedMenuHeight;
      const visualTop = openUpward ? Math.max(12, rect.top - estimatedMenuHeight - 8) : rect.bottom + 8;
      const visualLeft = Math.max(12, Math.min(rect.left, viewportWidth - visualMenuWidth - 12));

      setMenuStyle({
        position: 'fixed',
        left: visualLeft / zoom,
        top: visualTop / zoom,
        width: visualMenuWidth / zoom,
        zIndex: 10000,
        visibility: 'visible',
      });
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    syncPosition();
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', syncPosition);
    window.addEventListener('scroll', syncPosition, true);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', syncPosition);
      window.removeEventListener('scroll', syncPosition, true);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isPresent, options.length, searchable, menuMinWidth]);

  useEffect(() => {
    if (!isPresent) {
      setShowScrollHint(false);
      return;
    }

    const panel = panelRef.current;
    if (!panel) return;

    const updateScrollHint = () => {
      const canScroll = panel.scrollHeight > panel.clientHeight + 1;
      const hasMoreBelow = panel.scrollTop + panel.clientHeight < panel.scrollHeight - 2;
      setShowScrollHint(canScroll && hasMoreBelow);
    };

    updateScrollHint();
    panel.addEventListener('scroll', updateScrollHint, { passive: true });
    window.addEventListener('resize', updateScrollHint);

    return () => {
      panel.removeEventListener('scroll', updateScrollHint);
      window.removeEventListener('resize', updateScrollHint);
    };
  }, [isPresent, options.length]);

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setOpen(current => !current);
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={[
          'dropdown-select',
          chipLabel ? 'dropdown-select--chip' : '',
          chipLabel && value ? 'dropdown-select--chip-active' : '',
          className,
          open ? 'dropdown-select--open' : '',
          invalid ? 'dropdown-select--invalid' : '',
        ].filter(Boolean).join(' ')}
        style={style}
        onClick={() => !disabled && setOpen(current => !current)}
        onKeyDown={handleTriggerKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        disabled={disabled}
      >
        {chipLabel ? (
          <span className="dropdown-select__value">
            {(value ? selectedOption?.icon : null) ?? chipIcon}
            {chipLabel}
            {value ? <strong>: {selectedOption?.label ?? value.split(',').join(' or ')}</strong> : chipEmptyText ? <strong>: {chipEmptyText}</strong> : null}
          </span>
        ) : (
          <span className={`dropdown-select__value ${selectedOption ? '' : 'dropdown-select__value--placeholder'}`}>
            {selectedOption?.label || placeholder}
          </span>
        )}
        <ChevronDown className={`dropdown-select__chevron ${open ? 'dropdown-select__chevron--open' : ''}`} />
      </button>

      {isPresent && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              className={`dropdown-select-menu${isExiting ? ' dropdown-select-menu--exiting' : ''}`}
              style={menuStyle}
            >
              <div
                ref={panelRef}
                className={[
                  'dropdown-select-menu__panel account-menu-surface dropdown-menu-surface',
                  options.length >= 4 ? 'dropdown-select-menu__panel--grid' : '',
                ].filter(Boolean).join(' ')}
                role="listbox"
                id={listboxId}
                aria-label={ariaLabel || placeholder}
              >
                {searchable && (
                  <div
                    className="dropdown-select-menu__search"
                    style={{
                      padding: '2px 2px 6px',
                      ...(options.length >= 4 ? { gridColumn: '1 / -1' } : {}),
                    }}
                  >
                    <div style={{ position: 'relative' }}>
                      <MagnifyingGlass
                        style={{
                          position: 'absolute',
                          left: 10,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          width: 14,
                          height: 14,
                          color: 'var(--text-tertiary)',
                          pointerEvents: 'none',
                        }}
                      />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={searchTerm}
                        onChange={event => setSearchTerm(event.target.value)}
                        placeholder="Search…"
                        onClick={event => event.stopPropagation()}
                        onKeyDown={event => {
                          if (event.key === 'Escape') return;
                          event.stopPropagation();
                        }}
                        style={{
                          width: '100%',
                          height: 34,
                          padding: '0 10px 0 30px',
                          fontSize: 13,
                          border: '1px solid var(--border-default)',
                          borderRadius: 8,
                          background: 'rgba(255,255,255,0.06)',
                          color: 'var(--text-primary)',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>
                  </div>
                )}
                {filteredOptions.map((option, index) => {
                  const isSelected = option.value === value;
                  const groupHeader = option.group && option.group !== filteredOptions[index - 1]?.group ? (
                    <div className="dropdown-select-menu__group" style={options.length >= 4 ? { gridColumn: '1 / -1' } : undefined}>
                      {option.groupColor && <span className="dropdown-select-menu__group-dot" style={{ background: option.groupColor }} />}
                      {option.group}
                    </div>
                  ) : null;
                  return (
                    <Fragment key={`${option.value}-${option.label}`}>
                    {groupHeader}
                    <button
                      key={`${option.value}-${option.label}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`dropdown-select-menu__option account-menu-item ${isSelected ? 'dropdown-select-menu__option--selected' : ''}`}
                      onClick={() => {
                        onChange(option.value);
                        setOpen(false);
                        buttonRef.current?.focus();
                      }}
                    >
                      {option.icon}
                      <span>{option.label}</span>
                      {isSelected && <Check className="dropdown-select-menu__check" />}
                    </button>
                    </Fragment>
                  );
                })}
                {searchable && searchTerm.trim() && filteredOptions.length <= 1 && (
                  <div style={{ padding: '12px 8px', fontSize: 13, color: 'var(--text-tertiary)', textAlign: 'center', ...(options.length >= 4 ? { gridColumn: '1 / -1' } : {}) }}>
                    No matches
                  </div>
                )}
              </div>
              {showScrollHint && !(searchable && searchTerm.trim()) && (
                <div className="dropdown-select-menu__scroll-hint" aria-hidden="true">
                  <ChevronDown weight="bold" />
                </div>
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
