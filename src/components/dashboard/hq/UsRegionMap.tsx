"use client"

import { useMemo, useState } from 'react'
import { getRegionLabel } from '@/lib/constants'
import type { HQGeoCoverage, HQRegionComparisonStat } from '@/lib/dashboard/hqDashboardTypes'
import { US_REGIONS, getUsState } from '@/lib/geo/usStates'
import {
  US_INNER_STATE_BORDERS,
  US_MAP_HEIGHT,
  US_MAP_WIDTH,
  US_NATION_OUTLINE,
  US_REGION_BORDERS,
  US_STATE_SHAPES,
} from '@/lib/geo/usMapShapes'
import SectionHeader from '../shared/SectionHeader'
import type { RelationshipInsights } from '@/lib/dashboard/relationshipInsights'

export type HeatMetricKey = 'targetCoverage' | 'keyContacts' | 'overdue' | 'relations'

const HEAT_METRIC_OPTIONS = [
  { key: 'targetCoverage', label: 'Target coverage', low: 'Lower', high: 'Higher' },
  { key: 'keyContacts', label: 'Key contacts', low: 'Fewer', high: 'More' },
  { key: 'overdue', label: 'Overdue', low: 'Fewer', high: 'More' },
  { key: 'relations', label: 'Relationships', low: 'Fewer', high: 'More' },
] as const satisfies readonly { key: HeatMetricKey; label: string; low: string; high: string }[]

// One color ramp per metric (dark to bright), so switching metric is visible at a glance
const HEAT_RAMPS: Record<HeatMetricKey, { low: number[]; high: number[]; accent: string }> = {
  targetCoverage: { low: [22, 42, 76], high: [96, 165, 250], accent: '#60A5FA' },
  keyContacts: { low: [40, 34, 74], high: [167, 139, 250], accent: '#A78BFA' },
  overdue: { low: [58, 44, 30], high: [251, 191, 36], accent: '#FBBF24' },
  relations: { low: [18, 50, 56], high: [45, 212, 191], accent: '#2DD4BF' },
}
const NO_DATA_FILL = '#1a2436'
const SHARE_COLORS = ['#67e8f9', '#3fb6f2', '#4c8dff', '#6d6ff0', '#9b7bff', '#b9a3ff']
const OTHER_COLOR = '#3b4a66'
const DONUT_RADIUS = 78

function heatColor(metric: HeatMetricKey, ratio: number) {
  const t = Math.min(Math.max(ratio, 0), 1)
  const { low, high } = HEAT_RAMPS[metric]
  return `rgb(${low.map((v, i) => Math.round(v + (high[i] - v) * t)).join(', ')})`
}

type RegionRow = RelationshipInsights['rows'][number]

function metricValue(region: HQRegionComparisonStat, metric: HeatMetricKey, row?: RegionRow) {
  if (metric === 'relations') return region.totalRelations
  if (!row) return null
  if (metric === 'targetCoverage') return row.targetsTotal ? row.targetsCovered / row.targetsTotal : null
  return metric === 'keyContacts' ? row.keyContacts : row.overdue
}

const percent = (value: number) => `${Math.round(value * 100)}%`

function TrendChart({ series }: { series: HQRegionComparisonStat['quarterSeries'] }) {
  const points = series.slice(-8)
  const width = 300
  const height = 46
  const values = points.map((item) => item.totalRecords)
  const min = Math.min(...values) * 0.9
  const max = Math.max(...values)
  const coords = values.map((value, i) => [
    (i * width) / (values.length - 1),
    height - 4 - ((value - min) / (max - min || 1)) * (height - 12),
  ])
  const line = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const [lastX, lastY] = coords[coords.length - 1]

  return (
    <svg viewBox={`0 0 ${width} ${height + 16}`} width="100%" style={{ display: 'block', overflow: 'visible' }} aria-hidden="true">
      <polygon points={`0,${height} ${line} ${width},${height}`} fill="rgba(111,165,255,0.12)" />
      <polyline points={line} fill="none" stroke="#6fa5ff" strokeWidth={1.8} strokeLinejoin="round" />
      {coords.map(([x, y], i) => (
        <circle key={points[i].key} cx={x} cy={y} r={i === coords.length - 1 ? 3.2 : 1.8} fill={i === coords.length - 1 ? '#fff' : '#6fa5ff'} />
      ))}
      <text x={0} y={height + 14} fontSize={10} fill="rgba(236,242,255,0.4)">{points[0].label}</text>
      <text x={width} y={height + 14} fontSize={10} fill="rgba(236,242,255,0.4)" textAnchor="end">{points[points.length - 1].label}</text>
      <text x={lastX - 6} y={lastY - 8} fontSize={11} fontWeight={700} fill="#fff" textAnchor="end">{values[values.length - 1].toLocaleString()}</text>
    </svg>
  )
}

interface UsRegionMapProps {
  regions: HQRegionComparisonStat[]
  geoCoverage?: HQGeoCoverage
  quarterLabel?: string
  insights?: RelationshipInsights | null
}

export default function UsRegionMap({ regions, geoCoverage, quarterLabel, insights }: UsRegionMapProps) {
  const [hover, setHover] = useState<{ region: string; state: string | null } | null>(null)
  const [shareHover, setShareHover] = useState<string | null>(null)
  const [heatMetric, setHeatMetric] = useState<HeatMetricKey>('targetCoverage')

  const withData = useMemo(
    () => regions.filter((item) => item.totalRelations > 0 && US_REGIONS.some((r) => r.name === item.name)),
    [regions],
  )
  const regionMap = useMemo(() => new Map(withData.map((item) => [item.name, item])), [withData])
  const ranked = useMemo(() => [...withData].sort((a, b) => b.totalRelations - a.totalRelations), [withData])
  const total = ranked.reduce((sum, item) => sum + item.totalRelations, 0)

  const rowMap = new Map((insights?.rows || []).map((row) => [row.name, row]))
  const valueOf = (item: HQRegionComparisonStat) => metricValue(item, heatMetric, rowMap.get(item.name))
  const sortedValues = withData.map(valueOf).filter((v): v is number => v !== null).sort((a, b) => a - b)
  const heatRatio = (value: number) => {
    if (sortedValues.length <= 1) return 1
    return Math.max(0, sortedValues.findIndex((v) => v >= value)) / (sortedValues.length - 1)
  }

  const segments = ranked.slice(0, SHARE_COLORS.length).map((item, i) => ({
    key: item.name,
    label: getRegionLabel(item.name),
    value: item.totalRelations,
    color: SHARE_COLORS[i],
    names: [item.name],
  }))
  const others = ranked.slice(SHARE_COLORS.length)
  if (others.length) {
    segments.push({
      key: 'others',
      label: `Other ${others.length} regions`,
      value: others.reduce((sum, item) => sum + item.totalRelations, 0),
      color: OTHER_COLOR,
      names: others.map((item) => item.name),
    })
  }
  const activeSegment = segments.find((item) => item.key === shareHover) || null

  const isDimmed = (region: string) => {
    if (hover) return hover.region !== region
    return activeSegment ? !activeSegment.names.includes(region) : false
  }

  const metricInfo = HEAT_METRIC_OPTIONS.find((item) => item.key === heatMetric) || HEAT_METRIC_OPTIONS[0]
  const circumference = 2 * Math.PI * DONUT_RADIUS
  let offset = 0

  const renderDetail = (name: string, stateCode: string | null) => {
    const stat = regionMap.get(name)
    const definition = US_REGIONS.find((item) => item.name === name)
    const stateName = stateCode ? getUsState(stateCode)?.name || stateCode : null
    const stateCount = stateCode ? stat?.stateCounts?.[stateCode] : undefined
    const series = stat?.quarterSeries || []
    const change = series.length > 1 ? series[series.length - 1].totalRecords - series[series.length - 2].totalRecords : null
    const rank = ranked.findIndex((item) => item.name === name) + 1
    const row = rowMap.get(name)

    return (
      <div className="rm-pane" key={name}>
        <div className="rm-block">
          <div className="rm-eyebrow">Region</div>
          <div className="rm-name">
            <h4>{getRegionLabel(name)}</h4>
            {rank > 0 ? <span>#{rank} of {ranked.length} by relationships</span> : null}
          </div>
          <div className="rm-chips">
            {(definition?.states || []).map((code) => (
              <span key={code} className={`rm-chip${code === stateCode ? ' rm-chip--on' : ''}`}>{code}</span>
            ))}
          </div>
          {stateName ? (
            <div className="rm-stateline">
              <b>{stateName}</b>
              {stat && stateCount ? ` · ${stateCount.toLocaleString()} relationships · ${percent(stateCount / stat.totalRelations)} of region` : ''}
            </div>
          ) : null}
        </div>

        {stat ? (
          <>
            <div className="rm-stats">
              <div>
                <div className="rm-eyebrow">Relationships</div>
                <div className="rm-value" style={{ color: '#2DD4BF' }}>{stat.totalRelations.toLocaleString()}</div>
                {change !== null ? (
                  <div className="rm-note" style={{ color: change > 0 ? '#4ade80' : change < 0 ? '#fb7185' : undefined }}>
                    {change > 0 ? '+' : ''}{change.toLocaleString()} this quarter
                  </div>
                ) : null}
              </div>
              <div>
                <div className="rm-eyebrow">Share</div>
                <div className="rm-value">{total ? ((stat.totalRelations / total) * 100).toFixed(1) : 0}%</div>
                <div className="rm-note">of all regions</div>
              </div>
              <div>
                <div className="rm-eyebrow">Cities</div>
                <div className="rm-value">{(stat.cityCount ?? stat.topCities.length).toLocaleString()}</div>
                <div className="rm-note">with relationships</div>
              </div>
            </div>

            {series.length > 1 ? (
              <div className="rm-block">
                <div className="rm-eyebrow" style={{ marginBottom: 8 }}>Relationships · by quarter</div>
                <TrendChart series={series} />
              </div>
            ) : null}

            {row ? (
              <div className="rm-block">
                <div className="rm-quality">
                  <span style={{ color: '#60A5FA' }}>Target coverage</span>
                  <span className="rm-bar"><i style={{ width: `${row.targetsTotal ? (row.targetsCovered / row.targetsTotal) * 100 : 0}%` }} /></span>
                  <b>{row.targetsCovered} / {row.targetsTotal}</b>
                </div>
                <div className="rm-kv"><span style={{ color: '#A78BFA' }}>Key contacts</span><b style={{ color: '#A78BFA' }}>{row.keyContacts.toLocaleString()}</b></div>
                <div className="rm-kv"><span style={{ color: '#FBBF24' }}>Overdue</span><b style={{ color: '#FBBF24' }}>{row.overdue.toLocaleString()}</b></div>
                {row.gaps.length ? (
                  <div className="rm-kv"><span>Biggest gaps</span><b className="rm-gaps">{row.gaps.slice(0, 2).map((g) => g.org).join(' · ')}</b></div>
                ) : null}
              </div>
            ) : null}

            {stat.topCities.length ? (
              <div className="rm-block">
                <div className="rm-eyebrow" style={{ marginBottom: 8 }}>Top cities</div>
                <div className="rm-cities">
                  {stat.topCities.slice(0, 3).map((city) => (
                    <span key={city.name}>{city.name}<b>{city.count.toLocaleString()}</b></span>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <div className="rm-block rm-note">No relationships in this region yet.</div>
        )}
      </div>
    )
  }

  return (
    <div>
      <SectionHeader
        title="Relationships by Region"
        subtitle={`${US_REGIONS.length} regions${geoCoverage ? ` · ${geoCoverage.stateCount} states covered` : ''} · Hover a state for region detail`}
        emphasis="section"
        border={false}
        action={(
          <div className="rm-seg">
            {HEAT_METRIC_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={option.key === heatMetric}
                className={option.key === heatMetric ? 'rm-seg--on' : ''}
                onClick={() => setHeatMetric(option.key)}
                style={{ '--c': HEAT_RAMPS[option.key].accent } as React.CSSProperties}
              >
                <i />{option.label}
              </button>
            ))}
          </div>
        )}
      />

      <div className="rm-layout">
        <div className="rm-map">
          <svg
            viewBox={`0 0 ${US_MAP_WIDTH} ${US_MAP_HEIGHT}`}
            style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
            role="img"
            aria-label="Relationships by US region"
            onMouseLeave={() => setHover(null)}
          >
            <defs>
              <filter id="us-map-glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="5" />
              </filter>
            </defs>
            <path d={US_NATION_OUTLINE} fill="none" stroke="rgba(125,211,252,0.18)" strokeWidth={6} filter="url(#us-map-glow)" />
            {US_STATE_SHAPES.map((state) => {
              const stat = regionMap.get(state.region)
              const value = stat ? valueOf(stat) : null
              return (
                <path
                  key={state.code}
                  d={state.d}
                  fill={value !== null ? heatColor(heatMetric, heatRatio(value)) : NO_DATA_FILL}
                  fillOpacity={isDimmed(state.region) ? 0.45 : 1}
                  style={{ cursor: 'pointer', transition: 'fill-opacity 160ms ease, fill 160ms ease' }}
                  onMouseEnter={() => setHover({ region: state.region, state: state.code })}
                  onClick={() => setHover({ region: state.region, state: state.code })}
                />
              )
            })}
            <path d={US_INNER_STATE_BORDERS} fill="none" stroke="rgba(214,228,250,0.42)" strokeWidth={0.9} strokeLinejoin="round" pointerEvents="none" />
            <path d={US_REGION_BORDERS} fill="none" stroke="rgba(235,244,255,0.85)" strokeWidth={1.5} strokeLinejoin="round" pointerEvents="none" />
            <path d={US_NATION_OUTLINE} fill="none" stroke="rgba(186,230,253,0.6)" strokeWidth={1.2} strokeLinejoin="round" pointerEvents="none" />
            {hover ? (
              <g pointerEvents="none" style={{ filter: 'drop-shadow(0 0 6px rgba(103,232,249,0.9))' }}>
                {US_STATE_SHAPES.filter((state) => state.region === hover.region).map((state) => (
                  <path
                    key={state.code}
                    d={state.d}
                    fill={state.code === hover.state ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.06)'}
                    stroke="#fff"
                    strokeWidth={1.6}
                    strokeLinejoin="round"
                  />
                ))}
              </g>
            ) : null}
          </svg>
          <div className="rm-legend">
            <span>{metricInfo.low}</span>
            <span className="rm-legend__bar" style={{ background: `linear-gradient(90deg, ${heatColor(heatMetric, 0)}, ${heatColor(heatMetric, 1)})` }} />
            <span>{metricInfo.high}</span>
            <span className="rm-legend__none" />
            <span>No data</span>
          </div>
        </div>

        <div className="rm-card">
          {hover ? renderDetail(hover.region, hover.state) : (
            <div className="rm-pane">
              <div className="rm-card-head">
                <b>Share of relationships</b>
                {quarterLabel ? <span className="rm-eyebrow">{quarterLabel}</span> : null}
              </div>
              <div className="rm-donut">
                <svg width={220} height={220} viewBox="0 0 220 220" aria-hidden="true">
                  {segments.map((segment) => {
                    const length = (segment.value / (total || 1)) * circumference
                    const dashOffset = -offset
                    offset += length
                    return (
                      <circle
                        key={segment.key}
                        cx={110}
                        cy={110}
                        r={DONUT_RADIUS}
                        fill="none"
                        stroke={segment.color}
                        strokeWidth={22}
                        strokeDasharray={`${Math.max(0, length - 2)} ${circumference}`}
                        strokeDashoffset={dashOffset}
                        transform="rotate(-90 110 110)"
                        opacity={activeSegment && activeSegment.key !== segment.key ? 0.3 : 1}
                      />
                    )
                  })}
                </svg>
                <div className="rm-donut__center">
                  <span className="rm-eyebrow">Total</span>
                  <strong>{total.toLocaleString()}</strong>
                  <span className="rm-note">in regions</span>
                </div>
              </div>
              <ul className="rm-share">
                {segments.map((segment) => (
                  <li key={segment.key} onMouseEnter={() => setShareHover(segment.key)} onMouseLeave={() => setShareHover(null)}>
                    <i style={{ background: segment.color }} />
                    <span>{segment.label}</span>
                    <span>{segment.value.toLocaleString()}</span>
                    <b>{total ? ((segment.value / total) * 100).toFixed(1) : 0}%</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      <style>{`
        .rm-seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px; border-radius: 999px; background: var(--surface-2); border: 1px solid var(--border-default); }
        .rm-seg button { border: 0; background: none; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; color: var(--text-secondary); cursor: pointer; }
        .rm-seg button { display: inline-flex; align-items: center; gap: 7px; }
        .rm-seg button i { width: 7px; height: 7px; border-radius: 999px; background: var(--c); }
        .rm-seg button.rm-seg--on { background: color-mix(in srgb, var(--c) 24%, transparent); color: #fff; }
        .rm-layout { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(340px, 1fr); gap: 24px; align-items: stretch; }
        .rm-map { display: flex; flex-direction: column; justify-content: center; min-width: 0; }
        .rm-map > svg { margin: auto 0; }
        .rm-legend { display: flex; align-items: center; gap: 10px; padding-top: 12px; font-size: 11.5px; color: var(--text-dim); }
        .rm-legend__bar { width: 160px; height: 6px; border-radius: 999px; }
        .rm-legend__none { width: 14px; height: 10px; margin-left: auto; border-radius: 3px; background: ${NO_DATA_FILL}; border: 1px solid rgba(203,220,245,0.3); }
        /* Fixed height: switching between share and detail must not move the map */
        .rm-card { height: 600px; overflow-y: auto; background: var(--surface-2); border: 1px solid var(--border-default); border-radius: 16px; }
        .rm-pane { animation: rm-in 180ms ease; }
        @keyframes rm-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
        .rm-card-head { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px 12px; border-bottom: 1px solid var(--border-default); font-size: 13px; color: #fff; }
        .rm-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-dim); }
        .rm-note { font-size: 11.5px; color: var(--text-dim); margin-top: 4px; }
        .rm-donut { position: relative; display: flex; justify-content: center; padding: 18px 0 8px; }
        .rm-donut__center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; pointer-events: none; }
        .rm-donut__center strong { font-size: 32px; font-weight: 800; color: #fff; line-height: 1.15; }
        .rm-share { list-style: none; margin: 0; padding: 0 18px 14px; }
        .rm-share li { display: grid; grid-template-columns: 9px minmax(0, 1fr) auto 52px; gap: 10px; align-items: center; padding: 7px 0; font-size: 12.5px; color: var(--text-secondary); border-bottom: 1px solid var(--border-default); font-variant-numeric: tabular-nums; }
        .rm-share li:last-child { border: 0; }
        .rm-share i { width: 9px; height: 9px; border-radius: 3px; }
        .rm-share span:nth-of-type(1) { color: #fff; }
        .rm-share b { color: #fff; text-align: right; }
        .rm-block { padding: 12px 18px; border-bottom: 1px solid var(--border-default); }
        .rm-block:last-child { border-bottom: 0; }
        .rm-name { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-top: 2px; }
        .rm-name h4 { margin: 0; font-size: 22px; font-weight: 800; color: #fff; }
        .rm-name span { font-size: 12px; color: var(--text-dim); white-space: nowrap; }
        .rm-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 10px; }
        .rm-chip { font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--border-default); color: var(--text-secondary); }
        .rm-chip--on { background: rgba(103,232,249,0.12); border-color: rgba(103,232,249,0.45); color: #fff; }
        .rm-stateline { margin-top: 10px; font-size: 12px; color: var(--text-secondary); }
        .rm-stateline b { color: #fff; }
        .rm-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-bottom: 1px solid var(--border-default); }
        .rm-stats > div { padding: 12px 18px; }
        .rm-stats > div + div { border-left: 1px solid var(--border-default); }
        .rm-value { margin-top: 4px; font-size: 22px; font-weight: 800; color: #fff; line-height: 1; font-variant-numeric: tabular-nums; }
        .rm-quality { display: grid; grid-template-columns: 124px 1fr 52px; gap: 12px; align-items: center; padding: 3px 0; font-size: 12.5px; color: var(--text-secondary); }
        .rm-quality b { color: #fff; text-align: right; }
        .rm-bar { position: relative; height: 6px; border-radius: 999px; background: rgba(255,255,255,0.06); }
        .rm-bar i { position: absolute; inset: 0 auto 0 0; border-radius: 999px; background: #60a5fa; }
        .rm-kv { display: flex; justify-content: space-between; gap: 12px; padding: 4px 0; font-size: 12.5px; color: var(--text-secondary); }
        .rm-kv span { white-space: nowrap; }
        .rm-kv b { color: #fff; text-align: right; font-variant-numeric: tabular-nums; }
        .rm-kv b.rm-gaps { font-weight: 600; font-size: 12px; }
        .rm-hq { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; margin-top: 12px; padding: 9px 14px; border-radius: 10px; background: var(--surface-2); border: 1px solid var(--border-default); font-size: 12px; color: var(--text-secondary); }
        .rm-hq b { color: #fff; }
        .rm-hq em { margin-left: auto; font-style: normal; color: var(--text-dim); }
        .rm-cities { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12.5px; color: var(--text-secondary); }
        .rm-cities b { margin-left: 4px; color: #fff; }
        @media (max-width: 1120px) {
          .rm-layout { grid-template-columns: minmax(0, 1fr); }
        }
      `}</style>
    </div>
  )
}
