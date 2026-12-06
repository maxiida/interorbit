'use client'

import { useState } from 'react'
import { Question } from '@phosphor-icons/react'

interface DonutSegment {
  name: string
  value: number
  color: string
  tooltip?: string
}

function SegmentTooltipIcon({ text }: { text: string }) {
  const [visible, setVisible] = useState(false)
  return (
    <span
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
      onMouseEnter={(e) => { e.stopPropagation(); setVisible(true) }}
      onMouseLeave={(e) => { e.stopPropagation(); setVisible(false) }}
      onClick={(e) => e.stopPropagation()}
    >
      <span style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 13, height: 13, borderRadius: '50%',
        background: 'rgba(54,124,247,0.20)', color: '#8bb7ff', cursor: 'help',
        border: '1px solid rgba(54,124,247,0.30)',
      }}>
        <Question size={8} weight="bold" />
      </span>
      {visible && (
        <span style={{
          position: 'absolute', bottom: 'calc(100% + 6px)', left: '50%',
          transform: 'translateX(-50%)', zIndex: 9999, width: 220,
          padding: '8px 10px', borderRadius: 8,
          background: 'rgba(17,25,40,0.97)', border: '1px solid rgba(54,124,247,0.30)',
          boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
          fontSize: 11, fontWeight: 500, color: 'rgba(210,220,235,0.92)',
          lineHeight: 1.7, pointerEvents: 'none', whiteSpace: 'normal',
        }}>
          {text}
        </span>
      )}
    </span>
  )
}

interface DonutChartProps {
  data: DonutSegment[]
  size?: number
  thickness?: number
  showLegend?: boolean
  centerLabel?: string
  showCenter?: boolean
  legendDirection?: 'row' | 'column'
  onSegmentClick?: (segment: DonutSegment) => void
}

export default function DonutChart({
  data,
  size = 96,
  thickness = 13,
  showLegend = true,
  centerLabel,
  showCenter = true,
  legendDirection = 'column',
  onSegmentClick,
}: DonutChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const cx = size / 2
  const cy = size / 2
  const r = (size - thickness * 2) / 2
  const circumference = 2 * Math.PI * r
  const total = data.reduce((sum, item) => sum + item.value, 0)
  const defaultIndex = data.findIndex(item => item.value > 0)
  const resolvedActiveIndex = activeIndex ?? defaultIndex
  const activeSegment = resolvedActiveIndex >= 0 ? data[resolvedActiveIndex] : null

  let cumulativePct = 0

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: legendDirection === 'column' ? 14 : 20,
        flexDirection: legendDirection === 'column' ? 'row' : 'column',
        width: '100%',
        minWidth: 0,
      }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0, overflow: 'visible' }}>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255, 255, 255, 0.03)" strokeWidth={thickness} />

        {total === 0 ? (
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--border-default)" strokeWidth={thickness} />
        ) : (
          data.map((segment, index) => {
            if (segment.value <= 0) return null

            const pct = segment.value / total
            const segLength = pct * circumference
            const startAngle = cumulativePct * 360 - 90
            const isActive = index === resolvedActiveIndex
            const isDimmed = resolvedActiveIndex !== -1 && !isActive
            cumulativePct += pct

            return (
              <circle
                key={segment.name}
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke={segment.color}
                strokeWidth={thickness}
                strokeDasharray={`${segLength} ${circumference}`}
                strokeDashoffset={0}
                transform={`rotate(${startAngle} ${cx} ${cy})`}
                strokeLinecap="round"
                opacity={isDimmed ? 0.2 : 1}
                style={{
                  cursor: onSegmentClick ? 'pointer' : 'default',
                  transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                }}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => onSegmentClick?.(segment)}
              />
            )
          })
        )}

        {showCenter && centerLabel ? (
          <>
            <text x={cx} y={cy - 7} textAnchor="middle" fontSize={size * 0.17} fontWeight="700" fill="var(--text-primary)" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {total > 0 ? total.toLocaleString() : '-'}
            </text>
            <text x={cx} y={cy + 9} textAnchor="middle" fontSize={size * 0.12} fill="var(--text-secondary)">
              {centerLabel}
            </text>
          </>
        ) : showCenter ? (
          <text x={cx} y={cy} textAnchor="middle" dy="0.35em" fontSize={size * 0.17} fontWeight="700" fill="var(--text-primary)" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {total > 0 ? total.toLocaleString() : '-'}
          </text>
        ) : null}
      </svg>

      {showLegend && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, flex: legendDirection === 'column' ? '1 1 0' : undefined }}>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 12,
              border: `1px solid var(--border-default)`,
              background: 'var(--surface-1)',
              minHeight: 72,
              minWidth: 0,
            }}
          >
            {activeSegment ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 8, height: 8, borderRadius: 999, background: activeSegment.color, flexShrink: 0 }} />
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>{activeSegment.name}</span>
                </div>
                <div style={{ marginTop: 10, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
                  <span style={{ fontSize: 22, lineHeight: 1, fontWeight: 800, color: activeSegment.color, fontVariantNumeric: 'tabular-nums' }}>
                    {`${((activeSegment.value / total) * 100).toFixed(1)}%`}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                    {activeSegment.value.toLocaleString()}
                  </span>
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', height: '100%', alignItems: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>No data</div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: legendDirection === 'column' ? 'column' : 'row', gap: legendDirection === 'column' ? 8 : 12, flexWrap: 'wrap' }}>
            {data.map((segment, index) => {
              const isActive = index === resolvedActiveIndex

              return (
                <button
                  key={segment.name}
                  type="button"
                  onClick={() => onSegmentClick?.(segment)}
                  onMouseEnter={() => setActiveIndex(index)}
                  onFocus={() => setActiveIndex(index)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    width: legendDirection === 'column' ? '100%' : 'auto',
                    borderRadius: 10,
                    background: isActive ? 'var(--surface-1)' : 'transparent',
                    padding: legendDirection === 'column' ? '6px 8px' : '4px 6px',
                    cursor: onSegmentClick ? 'pointer' : 'default',
                    color: 'inherit',
                    textAlign: 'left',
                    border: 'none',
                    minWidth: 0,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 999, background: segment.color, flexShrink: 0 }} />
                    <span style={{ fontSize: 12, color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{segment.name}</span>
                    {segment.tooltip && <SegmentTooltipIcon text={segment.tooltip} />}
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: isActive ? segment.color : 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                    {segment.value.toLocaleString()}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
