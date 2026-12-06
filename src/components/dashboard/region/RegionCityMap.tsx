"use client"

import { useEffect, useMemo, useState } from 'react'
import { geoAlbers, geoPath } from 'd3-geo'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import { feature } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import { US_REGIONS, US_STATES } from '@/lib/geo/usStates'
import { findCityGeo, officeCityName } from '@/lib/geo/cityGeo'
import type { ComparisonRow } from '@/lib/dashboard/relationshipInsights'
import SectionHeader from '../shared/SectionHeader'

const W = 760
const H = 540
const PAD = 22
const NO_DATA_FILL = '#16213a'

type CountiesTopology = Topology<{ counties: GeometryCollection<{ name: string }>; states: GeometryCollection<{ name: string }> }>
type Named = Feature<Geometry, { name: string }>

type HeatMetric = 'targetCoverage' | 'keyContacts' | 'overdue' | 'relations'
const HEAT_OPTIONS: { key: HeatMetric; label: string; low: string; high: string; ramp: { low: number[]; high: number[]; accent: string } }[] = [
  { key: 'targetCoverage', label: 'Target coverage', low: 'Lower', high: 'Higher', ramp: { low: [22, 42, 76], high: [96, 165, 250], accent: '#60A5FA' } },
  { key: 'keyContacts', label: 'Key contacts', low: 'Fewer', high: 'More', ramp: { low: [40, 34, 74], high: [167, 139, 250], accent: '#A78BFA' } },
  { key: 'overdue', label: 'Overdue', low: 'Fewer', high: 'More', ramp: { low: [58, 44, 30], high: [251, 191, 36], accent: '#FBBF24' } },
  { key: 'relations', label: 'Relationships', low: 'Fewer', high: 'More', ramp: { low: [18, 50, 56], high: [45, 212, 191], accent: '#2DD4BF' } },
]
const SHARE_COLORS = ['#67e8f9', '#3fb6f2', '#4c8dff', '#6d6ff0', '#9b7bff', '#b9a3ff']
const OTHER_COLOR = '#3b4a66'
const DONUT_RADIUS = 78

function rampColor(ramp: { low: number[]; high: number[] }, ratio: number) {
  const t = Math.min(Math.max(ratio, 0), 1)
  return `rgb(${ramp.low.map((v, i) => Math.round(v + (ramp.high[i] - v) * t)).join(', ')})`
}

function metricOf(row: ComparisonRow, metric: HeatMetric) {
  if (metric === 'relations') return row.relationships
  if (metric === 'targetCoverage') return row.targetsTotal ? row.targetsCovered / row.targetsTotal : null
  return metric === 'keyContacts' ? row.keyContacts : row.overdue
}

type Hover = { kind: 'office'; name: string } | null

export default function RegionCityMap({
  regionName,
  offices,
  cityCounts,
}: {
  regionName: string
  /** One row per office in the region (relationships, key contacts, overdue, targets) */
  offices: ComparisonRow[]
  /** Relationship count per record city */
  cityCounts: { name: string; count: number }[]
}) {
  const region = US_REGIONS.find((r) => r.name.toLowerCase() === regionName.toLowerCase())
  const [heatMetric, setHeatMetric] = useState<HeatMetric>('targetCoverage')
  const [shareHover, setShareHover] = useState<string | null>(null)
  const [hover, setHover] = useState<Hover>(null)
  const [topology, setTopology] = useState<CountiesTopology | null>(null)

  // County shapes are ~800KB, so they load only when a region map is on screen
  useEffect(() => {
    let cancelled = false
    import('us-atlas/counties-10m.json').then((mod) => {
      if (!cancelled) setTopology((mod.default ?? mod) as unknown as CountiesTopology)
    })
    return () => { cancelled = true }
  }, [])

  const geo = useMemo(() => {
    if (!topology || !region) return null
    const stateNames = new Set(region.states.map((code) => US_STATES.find((s) => s.code === code)?.name))
    const allStates = feature(topology, topology.objects.states) as FeatureCollection<Geometry, { name: string }>
    const states = allStates.features.filter((f) => stateNames.has(f.properties.name)) as Named[]
    const fips = new Set(states.map((s) => String(s.id)))
    const allCounties = feature(topology, topology.objects.counties) as FeatureCollection<Geometry, { name: string }>
    const counties = allCounties.features.filter((f) => fips.has(String(f.id).slice(0, 2))) as Named[]
    const projection = geoAlbers().fitExtent([[PAD, PAD], [W - PAD, H - PAD]], { type: 'FeatureCollection', features: states })
    return { states, counties, projection, path: geoPath(projection) }
  }, [topology, region])

  const officePoints = useMemo(() => {
    if (!geo) return []
    return offices
      .map((row) => {
        const city = findCityGeo(row.name)
        const xy = city ? geo.projection(city.lonLat) : null
        return xy ? { row, label: officeCityName(row.name), x: xy[0], y: xy[1] } : null
      })
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
  }, [geo, offices])

  const officeCities = useMemo(() => new Set(officePoints.map((p) => p.label.toLowerCase())), [officePoints])

  // Record cities placed on the map
  const cityPoints = useMemo(() => {
    if (!geo) return []
    return cityCounts
      .map((item) => {
        const city = findCityGeo(item.name)
        if (!city || !region?.states.includes(city.state)) return null
        const xy = geo.projection(city.lonLat)
        if (!xy) return null
        return { name: city.name, count: item.count, x: xy[0], y: xy[1] }
      })
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
  }, [geo, cityCounts, region])

  if (!region) return null

  const maxOffice = Math.max(1, ...offices.map((o) => o.relationships))
  const officeRadius = (relationships: number) => 7 + Math.sqrt(relationships / maxOffice) * 18
  // A city label inside or right next to an office bubble would collide with it
  const underOffice = (p: { x: number; y: number }) =>
    officePoints.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < officeRadius(o.row.relationships) + 30)
  const totalRelationships = offices.reduce((sum, o) => sum + o.relationships, 0)
  const ranked = [...offices].sort((a, b) => b.relationships - a.relationships)
  const unplaced = offices.filter((o) => !officePoints.some((p) => p.row.name === o.name))
  const heat_ = HEAT_OPTIONS.find((o) => o.key === heatMetric) ?? HEAT_OPTIONS[0]
  const sortedValues = offices.map((o) => metricOf(o, heatMetric)).filter((v): v is number => v !== null).sort((a, b) => a - b)
  const heatRatio = (value: number) => (sortedValues.length <= 1 ? 1 : Math.max(0, sortedValues.findIndex((v) => v >= value)) / (sortedValues.length - 1))
  const officeFill = (row: ComparisonRow) => {
    const v = metricOf(row, heatMetric)
    return v === null ? NO_DATA_FILL : rampColor(heat_.ramp, heatRatio(v))
  }
  const segments = ranked.slice(0, SHARE_COLORS.length).map((o, i) => ({ key: o.name, label: officeCityName(o.name), value: o.relationships, color: SHARE_COLORS[i], names: [o.name] }))
  const otherOffices = ranked.slice(SHARE_COLORS.length)
  if (otherOffices.length) segments.push({ key: 'others', label: `Other ${otherOffices.length} offices`, value: otherOffices.reduce((sum, o) => sum + o.relationships, 0), color: OTHER_COLOR, names: otherOffices.map((o) => o.name) })
  const activeSegment = segments.find((item) => item.key === shareHover) || null
  const circumference = 2 * Math.PI * DONUT_RADIUS
  let donutOffset = 0

  const detail = (() => {
    if (hover?.kind === 'office') {
      const row = offices.find((o) => o.name === hover.name)
      if (!row) return null
      const coverage = row.targetsTotal ? Math.round((row.targetsCovered / row.targetsTotal) * 100) : 0
      const rank = ranked.findIndex((o) => o.name === row.name) + 1
      return (
        <div className="cm-pane" key={row.name}>
          <div className="cm-block">
            <div className="cm-eyebrow">Office</div>
            <div className="cm-name">
              <h4 className="cm-title">{officeCityName(row.name)}</h4>
              {rank > 0 ? <span>#{rank} of {ranked.length} by relationships</span> : null}
            </div>
          </div>
          <div className="cm-stats">
            <div><div className="cm-eyebrow">Relationships</div><div className="cm-value" style={{ color: '#2DD4BF' }}>{row.relationships.toLocaleString()}</div></div>
            <div><div className="cm-eyebrow">Share</div><div className="cm-value">{totalRelationships ? ((row.relationships / totalRelationships) * 100).toFixed(1) : 0}%</div><div className="cm-note">of the region</div></div>
            <div><div className="cm-eyebrow">Engaged</div><div className="cm-value">{Math.round(row.engagementRate * 100)}%</div></div>
          </div>
          <div className="cm-block">
            <div className="cm-row"><span style={{ color: '#60A5FA' }}>Target coverage</span><span className="cm-bar"><i style={{ width: `${coverage}%` }} /></span><b>{row.targetsCovered} / {row.targetsTotal}</b></div>
            <div className="cm-kv"><span style={{ color: '#A78BFA' }}>Key contacts</span><b style={{ color: '#A78BFA' }}>{row.keyContacts.toLocaleString()}</b></div>
            <div className="cm-kv"><span style={{ color: '#FBBF24' }}>Overdue</span><b style={{ color: '#FBBF24' }}>{row.overdue.toLocaleString()}</b></div>
            {row.gaps?.length ? <div className="cm-kv"><span>Biggest gaps</span><b className="cm-gaps">{row.gaps.slice(0, 2).map((g) => g.org).join(' · ')}</b></div> : null}
          </div>
          <div className="cm-block">
            <a className="cm-link" href={`/records?ownerOrgName=${encodeURIComponent(row.name)}`}>Open relationships →</a>
          </div>
        </div>
      )
    }
    return null
  })()

  return (
    <section className="dashboard-panel panel-section">
      <SectionHeader
        title="Relationships by Office"
        subtitle={`${offices.length} offices · ${cityPoints.length} cities on map · Hover an office for detail`}
        emphasis="section"
        border={false}
        action={(
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <div className="rm-seg cm-heat">
                {HEAT_OPTIONS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    aria-pressed={option.key === heatMetric}
                    className={option.key === heatMetric ? 'cm-heat--on' : ''}
                    onClick={() => setHeatMetric(option.key)}
                    style={{ '--c': option.ramp.accent } as React.CSSProperties}
                  ><i />{option.label}</button>
                ))}
              </div>
          </div>
        )}
      />

      <div className="cm-layout">
        <div className="cm-map">
          {!geo ? (
            <div className="cm-loading" style={{ aspectRatio: `${W} / ${H}` }}>Loading map…</div>
          ) : (
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${region.name} relationships map`} onMouseLeave={() => setHover(null)}>
              <defs>
                <filter id="cm-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5" /></filter>
              </defs>
              {geo.states.map((s) => (
                <path key={`g${s.id}`} d={geo.path(s) || ''} fill="none" stroke="rgba(125,211,252,0.18)" strokeWidth={6} filter="url(#cm-glow)" />
              ))}
              {geo.counties.map((c) => (
                <path key={String(c.id)} d={geo.path(c) || ''} fill={NO_DATA_FILL} stroke="rgba(214,228,250,0.16)" strokeWidth={0.6} />
              ))}
              {geo.states.map((s) => (
                <path key={`s${s.id}`} d={geo.path(s) || ''} fill="none" stroke="rgba(186,230,253,0.6)" strokeWidth={1.2} strokeLinejoin="round" pointerEvents="none" />
              ))}
              {/* Record cities without an office: small dots, so gaps around offices are visible */}
              {cityPoints.filter((p) => !officeCities.has(p.name.toLowerCase())).map((p) => (
                <g key={`c${p.name}`} pointerEvents="none">
                  <circle cx={p.x} cy={p.y} r={2.5 + Math.sqrt(p.count) * 0.9} fill="rgba(45,212,191,0.55)" />
                  {!underOffice(p) ? <text x={p.x + 6} y={p.y + 3} className="cm-city">{p.name}</text> : null}
                </g>
              ))}

              {officePoints.map((p) => {
                const r = officeRadius(p.row.relationships)
                const on = hover?.kind === 'office' && hover.name === p.row.name
                const dim = hover?.kind === 'office' && !on
                return (
                  <g
                    key={p.row.name}
                    style={{ cursor: 'pointer', opacity: dim ? 0.35 : 1, transition: 'opacity 160ms ease', filter: on ? 'drop-shadow(0 0 6px rgba(103,232,249,0.9))' : undefined }}
                    onMouseEnter={() => setHover({ kind: 'office', name: p.row.name })}
                    onClick={() => setHover({ kind: 'office', name: p.row.name })}
                  >
                    <circle cx={p.x} cy={p.y} r={r} fill={officeFill(p.row)} fillOpacity={on ? 0.95 : 0.8} stroke={on ? '#fff' : 'rgba(235,244,255,0.8)'} strokeWidth={on ? 2 : 1.2} style={{ transition: 'fill 160ms ease' }} />
                    <circle cx={p.x} cy={p.y} r={3} fill="#fff" />
                    <text x={p.x} y={p.y - r - 6} textAnchor="middle" className="cm-office">{p.label}<tspan className="cm-count" dx={5}>{p.row.relationships}</tspan></text>
                  </g>
                )
              })}
            </svg>
          )}
          <div className="cm-legend">
                <span>{heat_.low}</span>
                <span className="cm-legend__bar" style={{ background: `linear-gradient(90deg, ${rampColor(heat_.ramp, 0)}, ${rampColor(heat_.ramp, 1)})` }} />
                <span>{heat_.high}</span>
                <span style={{ marginLeft: 'auto' }}>Size = relationships</span>
                <span className="cm-dot cm-dot--city" />Other cities
          </div>
        </div>

        <div className="cm-card">
          {detail || (
            <div className="cm-pane">
              <div className="cm-card-head"><b>Share of relationships</b><span className="cm-eyebrow">{offices.length} offices</span></div>
              {ranked.length ? (
                <>
                  <div className="cm-donut">
                    <svg width={220} height={220} viewBox="0 0 220 220" aria-hidden="true">
                      {segments.map((segment) => {
                        const length = (segment.value / (totalRelationships || 1)) * circumference
                        const dashOffset = -donutOffset
                        donutOffset += length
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
                    <div className="cm-donut__center">
                      <span className="cm-eyebrow">Total</span>
                      <strong>{totalRelationships.toLocaleString()}</strong>
                      <span className="cm-note">in offices</span>
                    </div>
                  </div>
                  <ul className="cm-share">
                    {segments.map((segment) => (
                      <li key={segment.key} onMouseEnter={() => setShareHover(segment.key)} onMouseLeave={() => setShareHover(null)}>
                        <i style={{ background: segment.color }} />
                        <span>{segment.label}</span>
                        <span>{segment.value.toLocaleString()}</span>
                        <b>{totalRelationships ? ((segment.value / totalRelationships) * 100).toFixed(1) : 0}%</b>
                      </li>
                    ))}
                  </ul>
                  {unplaced.length ? <div className="cm-note" style={{ padding: '0 18px 14px' }}>Not on map: {unplaced.map((o) => o.name).join(', ')}</div> : null}
                </>
              ) : <div className="cm-block cm-note">No offices in this region yet.</div>}
            </div>
          )}
        </div>
      </div>

      <style>{`
        .cm-seg button { border: 0; background: none; padding: 6px 14px; border-radius: 999px; font-size: 12px; font-weight: 600; color: var(--text-secondary); cursor: pointer; }
        .cm-seg button[aria-pressed='true'] { color: #fff; }
        .cm-layout { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(320px, 1fr); gap: 24px; align-items: stretch; }
        .cm-map { display: flex; flex-direction: column; justify-content: center; min-width: 0; }
        .cm-map > svg { width: 100%; height: auto; display: block; overflow: visible; }
        .cm-loading { display: flex; align-items: center; justify-content: center; color: var(--text-dim); font-size: 13px; }
        .cm-office { font-size: 12px; font-weight: 700; fill: #fff; paint-order: stroke; stroke: rgba(8,14,28,0.85); stroke-width: 3px; pointer-events: none; }
        .cm-count { font-size: 11px; font-weight: 700; fill: #93c5fd; paint-order: stroke; stroke: rgba(8,14,28,0.85); stroke-width: 3px; pointer-events: none; font-variant-numeric: tabular-nums; }
        .cm-city { font-size: 10px; fill: rgba(236,242,255,0.6); paint-order: stroke; stroke: rgba(8,14,28,0.85); stroke-width: 3px; }
        .cm-legend { display: flex; align-items: center; gap: 10px; padding-top: 12px; font-size: 11.5px; color: var(--text-dim); }
        .cm-legend__bar { width: 160px; height: 6px; border-radius: 999px; }
        .cm-dot { width: 10px; height: 10px; border-radius: 999px; display: inline-block; }
        .cm-dot + .cm-dot, .cm-legend > .cm-dot:nth-of-type(2) { margin-left: 12px; }
        .cm-dot--office { background: rgba(96,165,250,0.3); border: 1px solid #60a5fa; }
        .cm-dot--city { background: rgba(45,212,191,0.6); }
        .cm-heat button { display: inline-flex; align-items: center; gap: 7px; }
        .cm-heat button i { width: 7px; height: 7px; border-radius: 999px; background: var(--c); }
        .cm-heat button.cm-heat--on { background: color-mix(in srgb, var(--c) 24%, transparent); color: #fff; }
        .cm-name { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
        .cm-name span { font-size: 12px; color: var(--text-dim); white-space: nowrap; }
        .cm-gaps { font-weight: 600; font-size: 12px; text-align: right; }
        .cm-donut { position: relative; display: flex; justify-content: center; padding: 18px 0 8px; }
        .cm-donut__center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; pointer-events: none; }
        .cm-donut__center strong { font-size: 32px; font-weight: 800; color: #fff; line-height: 1.15; }
        .cm-share { list-style: none; margin: 0; padding: 0 18px 14px; }
        .cm-share li { display: grid; grid-template-columns: 9px minmax(0, 1fr) auto 52px; gap: 10px; align-items: center; padding: 7px 0; font-size: 12.5px; color: var(--text-secondary); border-bottom: 1px solid var(--border-default); font-variant-numeric: tabular-nums; }
        .cm-share li:last-child { border: 0; }
        .cm-share i { width: 9px; height: 9px; border-radius: 3px; }
        .cm-share span:nth-of-type(1) { color: #fff; }
        .cm-share b { color: #fff; text-align: right; }
        .cm-card { height: 540px; overflow-y: auto; background: var(--surface-2); border: 1px solid var(--border-default); border-radius: 16px; }
        .cm-pane { animation: cm-in 180ms ease; }
        @keyframes cm-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
        .cm-card-head { display: flex; justify-content: space-between; align-items: center; padding: 14px 18px 12px; border-bottom: 1px solid var(--border-default); font-size: 13px; color: #fff; }
        .cm-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-dim); }
        .cm-title { margin: 2px 0 0; font-size: 22px; font-weight: 800; color: #fff; }
        .cm-note { font-size: 12px; color: var(--text-dim); }
        .cm-block { padding: 12px 18px; border-bottom: 1px solid var(--border-default); }
        .cm-block:last-child { border-bottom: 0; }
        .cm-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-bottom: 1px solid var(--border-default); }
        .cm-stats--2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .cm-stats > div { padding: 12px 18px; }
        .cm-stats > div + div { border-left: 1px solid var(--border-default); }
        .cm-value { margin-top: 4px; font-size: 22px; font-weight: 800; color: #fff; line-height: 1; font-variant-numeric: tabular-nums; }
        .cm-row, .cm-rank { display: grid; grid-template-columns: 124px 1fr 56px; gap: 12px; align-items: center; padding: 5px 0; font-size: 12.5px; color: var(--text-secondary); }
        .cm-rank { width: 100%; border: 0; background: none; text-align: left; cursor: pointer; border-radius: 6px; }
        .cm-rank:hover span:first-child { color: #fff; }
        .cm-row b, .cm-rank b { color: #fff; text-align: right; font-variant-numeric: tabular-nums; }
        .cm-bar { position: relative; height: 6px; border-radius: 999px; background: rgba(255,255,255,0.06); }
        .cm-bar i { position: absolute; inset: 0 auto 0 0; border-radius: 999px; background: #60a5fa; }
        .cm-kv { display: flex; justify-content: space-between; gap: 12px; padding: 4px 0; font-size: 12.5px; color: var(--text-secondary); }
        .cm-kv b { color: #fff; font-variant-numeric: tabular-nums; }
        .cm-pill { margin-left: 8px; font-style: normal; font-size: 10.5px; font-weight: 600; padding: 1px 8px; border-radius: 999px; background: rgba(96,165,250,0.15); color: #93c5fd; }
        .cm-link { font-size: 12.5px; font-weight: 600; color: #93c5fd; text-decoration: none; }
        .cm-link:hover { color: #fff; }
        @media (max-width: 1120px) { .cm-layout { grid-template-columns: minmax(0, 1fr); } .cm-card { height: auto; max-height: 420px; } }
      `}</style>
    </section>
  )
}
