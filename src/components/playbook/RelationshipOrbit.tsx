'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { AiDecisionRecommendedRelation } from '@/lib/ai/types'
import { GROUPS, GROUP_ORDER, displayName, initials, relationFacts, relationGroup, shortOrg } from './playbookModel'
import styles from './Playbook.module.css'

/** Score rings drawn on the map; a node sits on the ring that matches its score. */
const RING_SCORES = [90, 75, 60]
const MIN_SCORE = 55

/** Distance from the center for a score: 100 sits near the middle, MIN_SCORE or lower on the outer edge. */
function ringRadius(R: number, score: number) {
  return R * (0.3 + Math.max(0, Math.min(1, (100 - score) / (100 - MIN_SCORE))) * 0.7)
}

interface RelationshipOrbitProps {
  relations: AiDecisionRecommendedRelation[]
  selected: number | null
  highlighted: number[] | null
  onSelect: (index: number) => void
  onPreview: (index: number) => void
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ w: Math.round(width), h: Math.round(height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

export default function RelationshipOrbit({ relations, selected, highlighted, onSelect, onPreview }: RelationshipOrbitProps) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const cx = w / 2
  const cy = h / 2
  // leave room for labels beside the outer nodes
  const R = Math.max(0, Math.min(w / 2 - 128, h / 2 - 34))

  const nodes = useMemo(() => {
    // Grouped by relationship type so each type sits together; evenly spaced, with the top kept
    // clear for the ring labels
    const indexed = relations.map((rel, index) => ({ rel, index, group: relationGroup(rel) }))
    const sorted = GROUP_ORDER.flatMap((g) => indexed.filter((n) => n.group === g))
    const step = (Math.PI * 2) / Math.max(sorted.length, 1)
    return sorted.map((n, i) => {
      const angle = -Math.PI / 2 + step * (i + 0.5)
      const d = ringRadius(R, n.rel.matchScore)
      const size = 17 + Math.max(0, Math.min(1, (n.rel.matchScore - 55) / 45)) * 9
      return { ...n, angle, x: cx + Math.cos(angle) * d, y: cy + Math.sin(angle) * d, size }
    })
  }, [relations, cx, cy, R])

  const isLit = (index: number) => !highlighted || highlighted.includes(index)

  return (
    <div ref={ref} className={styles.orbit}>
      {w > 0 && (
        <svg width={w} height={h} role="group" aria-label="Recommended contacts by match score">

          {RING_SCORES.map((s) => {
            const r = ringRadius(R, s)
            return (
              <g key={s} className={styles.ring}>
                <circle cx={cx} cy={cy} r={r} />
                <text x={cx} y={cy - r} dy="0.35em" textAnchor="middle">{s}</text>
              </g>
            )
          })}

          {nodes.map((n) => (
            <line
              key={`l${n.index}`}
              x1={cx} y1={cy} x2={n.x} y2={n.y}
              className={styles.link}
              data-on={highlighted?.includes(n.index) || selected === n.index ? 'true' : undefined}
              data-dim={!isLit(n.index) ? 'true' : undefined}
            />
          ))}

          <circle cx={cx} cy={cy} r={18} className={styles.core} />
          <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" className={styles.coreLabel}>You</text>

          {nodes.map((n, order) => {
            const color = GROUPS[n.group].color
            const right = Math.cos(n.angle) >= -0.05
            const lx = n.x + (right ? 1 : -1) * (n.size + 12)
            const sel = selected === n.index
            return (
              <g
                key={n.index}
                className={styles.node}
                data-selected={sel ? 'true' : undefined}
                data-critic={relationFacts(n.rel).stance === 'critic' ? 'true' : undefined}
                data-dim={!isLit(n.index) ? 'true' : undefined}
                style={{ '--c': color, animationDelay: `${120 + order * 70}ms` } as React.CSSProperties}
                onClick={() => onSelect(n.index)}
                onMouseEnter={() => onPreview(n.index)}
                onFocus={() => onPreview(n.index)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(n.index) } }}
                tabIndex={0}
                role="button"
                aria-pressed={sel}
                aria-label={`${displayName(n.rel)}, ${n.rel.unitName}, match score ${n.rel.matchScore}${relationFacts(n.rel).stance === 'critic' ? ', critic' : ''}`}
              >
                <circle cx={n.x} cy={n.y} r={n.size + 7} className={styles.nodeHalo} />
                <circle cx={n.x} cy={n.y} r={n.size} className={styles.nodeDisc} />
                <text x={n.x} y={n.y} dy="0.36em" textAnchor="middle" className={styles.nodeInitials}>{initials(n.rel)}</text>
                <g className={styles.nodeScore} transform={`translate(${n.x + n.size * 0.72}, ${n.y + n.size * 0.72})`}>
                  <rect x={-12} y={-8} width={24} height={16} rx={8} />
                  <text dy="0.35em" textAnchor="middle">{n.rel.matchScore}</text>
                </g>
                <text x={lx} y={n.y - 7} textAnchor={right ? 'start' : 'end'} className={styles.nodeName}>{displayName(n.rel)}</text>
                <text x={lx} y={n.y + 10} textAnchor={right ? 'start' : 'end'} className={styles.nodeOrg}>
                  {truncate(shortOrg(n.rel.unitName), 26)}
                </text>
              </g>
            )
          })}
        </svg>
      )}
    </div>
  )
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s
}
