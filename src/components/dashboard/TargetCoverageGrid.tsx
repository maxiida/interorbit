'use client'

import { useState } from 'react'
import { Question } from '@phosphor-icons/react'
import {
  TARGET_COVERAGE_TOOLTIP,
  segmentLabel,
  type TargetPanelData,
  type TargetPanelCoreItem,
} from '@/lib/dashboard/targetPanelConfig'

function formatPercent(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '0.0%'
  return `${(value * 100).toFixed(1)}%`
}

function heatmapBg(count: number, maxCount: number) {
  if (count <= 0 || maxCount <= 0) return 'rgba(54, 124, 247, 0.045)'
  const intensity = Math.min(count / maxCount, 1)
  const alpha = 0.07 + intensity * 0.26
  return `rgba(54, 124, 247, ${alpha.toFixed(3)})`
}

function CardTooltipIcon({ text }: { text: string }) {
  const [visible, setVisible] = useState(false)

  return (
    <span
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
      onMouseEnter={(e) => { e.stopPropagation(); setVisible(true) }}
      onMouseLeave={(e) => { e.stopPropagation(); setVisible(false) }}
      onClick={(e) => e.stopPropagation()}
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 14,
          height: 14,
          borderRadius: '50%',
          background: 'rgba(54,124,247,0.20)',
          color: '#8bb7ff',
          cursor: 'help',
          border: '1px solid rgba(54,124,247,0.30)',
        }}
      >
        <Question size={9} weight="bold" />
      </span>

      {visible && (
        <span
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 6px)',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            width: 240,
            padding: '8px 10px',
            borderRadius: 8,
            background: 'rgba(17,25,40,0.97)',
            border: '1px solid rgba(54,124,247,0.30)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
            fontSize: 11,
            fontWeight: 500,
            color: 'rgba(210,220,235,0.92)',
            lineHeight: 1.6,
            pointerEvents: 'none',
            whiteSpace: 'normal',
          }}
        >
          {text}
        </span>
      )}
    </span>
  )
}

function CoreCard({
  item,
  compact,
  maxCount,
  onClick,
}: {
  item: TargetPanelCoreItem
  compact: boolean
  maxCount: number
  onClick?: () => void
}) {
  const isZero = item.count === 0
  const bg = heatmapBg(item.count, maxCount)
  const padding = compact ? 10 : 14
  const minHeight = compact ? 80 : 100
  const nameSize = compact ? 11 : 12
  const valueSize = compact ? 15 : 18

  const clickable = !isZero && !!onClick

  return (
    <button
      type="button"
      onClick={() => clickable && onClick?.()}
      style={{
        textAlign: 'left',
        padding,
        borderRadius: compact ? 10 : 12,
        background: bg,
        border: '1px solid transparent',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        minHeight,
        cursor: clickable ? 'pointer' : 'default',
        transition: 'border-color 160ms ease',
      }}
      onMouseEnter={(e) => { if (clickable) e.currentTarget.style.borderColor = 'rgba(54,124,247,0.35)' }}
      onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'transparent' }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 4,
          marginBottom: compact ? 6 : 8,
        }}
      >
        <div
          style={{
            flex: 1,
            fontSize: nameSize,
            fontWeight: 600,
            color: isZero ? 'var(--text-dim)' : 'var(--text-secondary)',
            lineHeight: 1.4,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {segmentLabel(item.name)}
        </div>
        {item.tooltip && <CardTooltipIcon text={item.threshold > 1 ? `${item.tooltip} Goal: ${item.threshold} relationships.` : item.tooltip} />}
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
          <span style={{ fontSize: valueSize, fontWeight: 800, color: isZero ? 'var(--text-dim)' : '#fff' }}>
            {item.count}
          </span>
          {item.threshold > 1 ? (
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-dim)' }}>· goal {item.threshold}</span>
          ) : null}
        </div>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-dim)' }}>
          {formatPercent(item.ratio)} of total
        </span>
      </div>
    </button>
  )
}

function OtherCard({
  count,
  ratio,
  compact,
  onClick,
}: {
  count: number
  ratio: number
  compact: boolean
  onClick?: () => void
}) {
  const padding = compact ? 10 : 14
  const minHeight = compact ? 80 : 100
  const clickable = count > 0 && !!onClick
  return (
    <button
      type="button"
      onClick={() => clickable && onClick?.()}
      style={{
        textAlign: 'left',
        padding,
        borderRadius: compact ? 10 : 12,
        background: 'rgba(255,255,255,0.04)',
        border: '1px dashed rgba(139,183,255,0.18)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        minHeight,
        cursor: clickable ? 'pointer' : 'default',
        transition: 'border-color 160ms ease',
      }}
      onMouseEnter={(e) => { if (clickable) e.currentTarget.style.borderColor = 'rgba(139,183,255,0.35)' }}
      onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'rgba(139,183,255,0.18)' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: compact ? 6 : 8 }}>
        <span style={{ fontSize: compact ? 11 : 12, fontWeight: 700, color: 'var(--text-secondary)' }}>Other</span>
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            padding: '2px 6px',
            borderRadius: 4,
            background: 'rgba(255,255,255,0.05)',
            color: 'var(--text-dim)',
          }}
        >
          Not counted toward coverage
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
          <span style={{ fontSize: compact ? 15 : 18, fontWeight: 800, color: '#cfd8e6' }}>{count}</span>
        </div>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-dim)' }}>
          {formatPercent(ratio)} of total
        </span>
      </div>
    </button>
  )
}

export function TargetCoverageTooltipIcon() {
  const [visible, setVisible] = useState(false)

  return (
    <span
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 20,
          height: 20,
          borderRadius: '50%',
          background: 'rgba(54,124,247,0.18)',
          color: '#8bb7ff',
          cursor: 'help',
          border: '1px solid rgba(54,124,247,0.30)',
        }}
      >
        <Question size={13} weight="bold" />
      </span>

      {visible && (
        <span
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            width: 280,
            padding: '10px 12px',
            borderRadius: 10,
            background: 'rgba(17,25,40,0.97)',
            border: '1px solid rgba(54,124,247,0.30)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
            fontSize: 12,
            fontWeight: 500,
            color: 'rgba(210,220,235,0.92)',
            lineHeight: 1.6,
            pointerEvents: 'none',
            whiteSpace: 'normal',
          }}
        >
          {TARGET_COVERAGE_TOOLTIP}
        </span>
      )}
    </span>
  )
}

export function TargetCoverageHeader({
  panel,
  compact = false,
}: {
  panel: TargetPanelData
  compact?: boolean
}) {
  const padding = compact ? '10px 14px' : '16px 20px'
  return (
    <div
      style={{
        marginBottom: compact ? 14 : 24,
        padding,
        background: 'rgba(255,255,255,0.03)',
        borderRadius: 14,
        border: '1px solid rgba(255,255,255,0.05)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 12,
          marginBottom: compact ? 8 : 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 6 }}>
          Total items <span style={{ color: '#fff', fontWeight: 850, fontSize: compact ? 16 : 20 }}>{panel.totalTargetCategories}</span>
        </div>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 6 }}>
          Met <span style={{ color: '#fff', fontWeight: 850, fontSize: compact ? 16 : 20 }}>{panel.metCount}</span> / {panel.totalTargetCategories}
        </div>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 6 }}>
          Target coverage <span style={{ color: 'var(--brand-400)', fontWeight: 850, fontSize: compact ? 16 : 20 }}>{formatPercent(panel.overallCoverageRate)}</span>
        </div>
      </div>
      <div style={{ height: compact ? 4 : 6, background: 'rgba(255,255,255,0.05)', borderRadius: 3, overflow: 'hidden' }}>
        <div
          className="io-bar-grow"
          style={{
            width: `${Math.max(0, Math.min(panel.overallCoverageRate, 1)) * 100}%`,
            height: '100%',
            background: 'var(--brand-400)',
            boxShadow: '0 0 10px rgba(54, 124, 247, 0.5)',
            borderRadius: 3,
          }}
        />
      </div>
    </div>
  )
}

export function TargetCoverageGrid({
  panel,
  compact = false,
  onCoreClick,
  onOtherClick,
  trailing,
}: {
  panel: TargetPanelData
  compact?: boolean
  onCoreClick?: (item: TargetPanelCoreItem) => void
  onOtherClick?: () => void
  trailing?: React.ReactNode
}) {
  const gridColumns = compact ? 'repeat(8, minmax(0, 1fr))' : 'repeat(6, 1fr)'
  const maxCount = Math.max(0, ...panel.coreItems.map((item) => item.count))
  const sortedCoreItems = panel.coreItems
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const countDelta = right.item.count - left.item.count
      return countDelta || left.index - right.index
    })

  return (
    <div style={{ display: 'grid', gridTemplateColumns: gridColumns, gap: compact ? 8 : 12 }}>
      {sortedCoreItems.map(({ item }) => (
        <CoreCard
          key={item.name}
          item={item}
          compact={compact}
          maxCount={maxCount}
          onClick={onCoreClick ? () => onCoreClick(item) : undefined}
        />
      ))}
      <OtherCard
        count={panel.otherItem.count}
        ratio={panel.otherItem.ratio}
        compact={compact}
        onClick={onOtherClick}
      />
      {trailing}
    </div>
  )
}
