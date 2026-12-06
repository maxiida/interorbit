import type { CSSProperties } from 'react'

export interface StatStripItem {
  label: string
  value: string | number
  /** Small line under the number, e.g. "+12 this quarter". */
  note?: string | null
  /** Green note (growth). */
  up?: boolean
  /** Number colour override, e.g. amber for something that needs attention. */
  tone?: 'warn'
  onClick?: () => void
  active?: boolean
}

/**
 * The big-number strip from the Dashboard header: one bordered surface, thin dividers, uppercase label over a 26px
 * number. `fill` stretches the cells across the full width (Approvals, Members); without it the strip hugs its content.
 */
export default function StatStrip({ items, fill = false, style }: { items: StatStripItem[]; fill?: boolean; style?: CSSProperties }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', background: 'var(--surface-2)', border: '1px solid var(--border-default)', borderRadius: 16, overflow: 'hidden', ...style }}>
      {items.map((item, index) => {
        const Cell = item.onClick ? 'button' : 'div'
        return (
          <Cell
            key={item.label}
            {...(item.onClick ? { type: 'button' as const, onClick: item.onClick, 'aria-pressed': item.active } : {})}
            style={{
              flex: fill ? '1 1 0' : undefined,
              padding: '14px 22px',
              minWidth: 124,
              textAlign: 'left',
              border: 0,
              borderLeft: index ? '1px solid var(--border-default)' : 'none',
              background: item.active ? 'var(--brand-soft)' : 'transparent',
              cursor: item.onClick ? 'pointer' : 'default',
              font: 'inherit',
              color: 'inherit',
            }}
          >
            <div style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-dim)' }}>{item.label}</div>
            <div style={{ marginTop: 4, fontSize: 26, fontWeight: 800, color: item.tone === 'warn' ? 'var(--warning)' : '#fff', fontVariantNumeric: 'tabular-nums' }}>
              {typeof item.value === 'number' ? item.value.toLocaleString() : item.value}
            </div>
            {item.note ? <div style={{ marginTop: 2, fontSize: 11.5, color: item.up ? '#4ade80' : 'var(--text-dim)' }}>{item.note}</div> : null}
          </Cell>
        )
      })}
    </div>
  )
}
