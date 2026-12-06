'use client'

import html2canvas from 'html2canvas'
import { Fragment, useEffect, useRef, useState } from 'react'
import type { Icon as LucideIcon } from '@phosphor-icons/react'
import { OrbitLogoLoader, TableSkeleton } from '@/components/loading'
import {
  Bell,
  ChartBar,
  Buildings,
  CheckCircle,
  CaretLeft,
  CaretRight,
  CaretDown,
  CaretUp,
  ClipboardText,
  DownloadSimple,
  ChatDots,
  ArrowClockwise,
  Target,
  TrendDown,
  TrendUp,
  X,
  WarningCircle,
  Pulse,
  ShieldWarning,
  Warning,
  Trophy,
  Lightbulb,
} from '@phosphor-icons/react'
import { useAuth } from '@/components/AuthProvider'
import Toast from '@/components/Toast'
import SectionHeader from '../shared/SectionHeader'
import { AnnouncementBell } from '@/components/announcements/AnnouncementBell'
import RegionCityMap from './RegionCityMap'
import DonutChart from '../shared/DonutChart'
import { ComparisonPanel, ComparisonTable, KeyMetricsPanel, RelationshipMixPanel, TargetCoveragePanel, useRelationshipInsights } from '../shared/RelationshipPanels'
import type { AiInsightResponse } from '@/lib/ai/types'
import { getAiInsightContextCacheKey, readAiInsightCache, writeAiInsightCache } from '@/lib/dashboard/aiInsightCache'
import type { RegionDashboardData } from '@/lib/dashboard/regionDashboardTypes'
import { getAnnouncementReadIds, markAnnouncementRead, subscribeAnnouncementReadChange } from '@/lib/announcementRead'
import { ANNOUNCEMENTS_ENABLED } from '@/lib/featureFlags'
import {
  TargetCoverageGrid,
  TargetCoverageHeader,
  TargetCoverageTooltipIcon,
} from '../TargetCoverageGrid'
import type { TargetPanelData } from '@/lib/dashboard/targetPanelConfig'
import { useCountUp } from '@/components/motion/useCountUp'
const BarChart3 = ChartBar;
const Building2 = Buildings;
const CircleCheckBig = CheckCircle;
const ChevronLeft = CaretLeft;
const ChevronRight = CaretRight;
const ChevronDown = CaretDown;
const ChevronUp = CaretUp;
const ClipboardList = ClipboardText;
const Download = DownloadSimple;
const MessageSquareQuote = ChatDots;
const RefreshCw = ArrowClockwise;
const TrendingDown = TrendDown;
const TrendingUp = TrendUp;
const AlertCircle = WarningCircle;
const ShieldAlert = ShieldWarning;
const AlertTriangle = Warning;

const TD: React.CSSProperties = {
  padding: '11px 12px',
  fontSize: 12,
  borderBottom: '1px solid var(--border-default)',
  verticalAlign: 'middle',
}

const TH: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: '0.04em',
  color: 'var(--text-secondary)',
  textAlign: 'left',
  background: 'var(--surface-2)',
  borderBottom: '1px solid var(--border-default)',
  whiteSpace: 'nowrap',
}

const DIM_TITLE: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  color: 'var(--text-dim)',
  marginBottom: 10,
}


const TYPE_COLORS = ['var(--brand-400)', 'var(--warning)', 'var(--success)']

type RegionTabId = 'overview' | 'organizations' | 'announcements'
type PeriodMode = 'quarter'
type RecordsFilterKey = 'region' | 'stakeholderType' | 'adminLevel' | 'targetCategoryList' | 'city' | 'titleLevel' | 'segmentGroup' | 'updatedStatus' | 'displayStatus' | 'ownerOrgName'
type RecordsFilters = Partial<Record<RecordsFilterKey, string>>

const SUMMARY_TONES = {
  default: { color: 'var(--brand-400)', soft: 'var(--brand-soft)' },
  success: { color: 'var(--success)', soft: 'var(--success-soft)' },
  warning: { color: 'var(--warning)', soft: 'var(--warning-soft)' },
  error: { color: 'var(--error)', soft: 'var(--error-soft)' },
  info: { color: '#38bdf8', soft: 'rgba(56, 189, 248, 0.16)' },
} as const

function resolveInsightTone(value: string) {
  if (value === 'Not Scorable') return SUMMARY_TONES.info
  if (value === 'Low Risk' || value === 'Healthy' || value === 'High' || value === 'Complete') return SUMMARY_TONES.success
  if (value === 'High Risk' || value === 'Low' || value === 'Incomplete') return SUMMARY_TONES.error
  if (value === 'Medium Risk' || value === 'Medium Risk' || value === 'Medium' || value === 'Mostly Complete' || value === 'Largely Complete') return SUMMARY_TONES.warning
  return SUMMARY_TONES.info
}

function normalizeInsightSegment(text: string) {
  return text
    .replace(/^(Based on|Evidence:|Because)/, '')
    .replace(/[.!?]+$/g, '')
    .trim()
}

function splitInsightText(text: string) {
  return text
    .split(/;\s*/)
    .map((segment) => normalizeInsightSegment(segment))
    .filter(Boolean)
}

function toSingleSentenceReason(parts: string[]) {
  const fact = normalizeInsightSegment(parts[1] || '')
  const target = normalizeInsightSegment(parts[2] || '')
    .replace(/^(So|Otherwise|This way|As a result|This will|This lets)/, '')

  if (fact && target) return `${fact}, so ${target.charAt(0).toLowerCase()}${target.slice(1)}.`
  if (fact) return `${fact}.`
  if (target) return `${target}.`
  return ''
}

function formatRate(rate: number) {
  return `${(rate * 100).toFixed(1)}%`
}

function createFallbackTargetPanel(overview: RegionDashboardData['overview']): TargetPanelData {
  const totalTargetCategories = Math.max(0, Math.round(overview.quarterMetrics.totalTargetCategories || 0))
  const metCount = Math.min(
    totalTargetCategories,
    Math.max(0, Math.round(overview.quarterMetrics.coveredTargetCategories || 0)),
  )

  return {
    coreItems: [],
    otherItem: { count: 0, ratio: 0 },
    metCount,
    totalTargetCategories,
    overallCoverageRate: overview.quarterMetrics.targetRelationshipCoverageRate || 0,
    totalRelations: overview.total,
  }
}

function rateColor(rate: number) {
  if (rate >= 0.8) return 'var(--success)'
  if (rate >= 0.6) return 'var(--warning)'
  return 'var(--error)'
}

function formatDateTime(value?: string | null) {
  if (!value) return '--'
  return new Date(value).toLocaleString('en-US')
}

function formatDate(value?: string | null) {
  if (!value) return '--'
  return new Date(value).toLocaleDateString('en-US')
}

function formatBoardTitle(regionName: string) {
  return `${regionName} Dashboard`
}

function buildRecordsHref(filters: RecordsFilters = {}) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value)
  }
  const query = params.toString()
  return query ? `/records?${query}` : '/records'
}

function getTrend(current: number, previous?: number, isRate = true): { value: number; label: string; hasData: boolean } {
  const hasData = previous !== undefined && previous !== null
  if (!hasData) {
    return { value: 0, label: 'No comparison', hasData: false }
  }
  
  if (isRate) {
    const diff = current - previous!
    if (diff === 0) return { value: 0, label: 'Flat', hasData }
    const sign = diff > 0 ? '+' : '-'
    return { value: diff, label: `${sign}${Math.abs(diff * 100).toFixed(1)}%`, hasData }
  } else {
    if (previous === 0) return { value: 0, label: 'No comparison', hasData }
    const diff = current - previous!
    if (diff === 0) return { value: 0, label: 'Flat', hasData }
    const sign = diff > 0 ? '+' : '-'
    return { value: diff, label: `${sign}${Math.abs((diff / previous!) * 100).toFixed(1)}%`, hasData }
  }
}


function FancyNumber({ value, fallbackColor }: { value: string, fallbackColor?: string }) {
  const match = value.match(/^([+-]?[\d,]+)(?:\.(\d+))?(%?)$/)

  // Roll the integer part into place (decimals and the % suffix stay as is). The hook must be called unconditionally,
  // so it sits before the early return below.
  const rawInt = match ? Number(match[1].replace(/[+,]/g, '')) : 0
  const animatedInt = useCountUp(rawInt, Boolean(match) && Number.isFinite(rawInt))

  if (!match) return <span style={{ color: fallbackColor }}>{value}</span>

  const [_, intPart, decPart, suffix] = match
  // Keep thousands separators and the plus sign as given: return the same format the caller passed in
  const signPrefix = intPart.startsWith('+') ? '+' : ''
  const rounded = Math.round(animatedInt)
  const intDisplay = signPrefix + (intPart.includes(',')
    ? rounded.toLocaleString('en-US')
    : String(rounded))

  return (
    <span style={{ color: fallbackColor, display: 'inline-flex', alignItems: 'baseline' }}>
      <span>{intDisplay}</span>
      {decPart && <span style={{ opacity: 0.5, fontSize: '0.82em', letterSpacing: '0.02em' }}>.{decPart}</span>}
      {suffix && <span style={{ opacity: 0.4, fontSize: '0.65em', marginLeft: 2 }}>{suffix}</span>}
    </span>
  )
}

function RateSummaryCard({
  label,
  value,
  tone = 'default',
  icon: Icon = ClipboardList,
  featured = false,
  trend,
  trendPrefix,
  onClick,
}: {
  label: string
  value: string
  meta?: string
  note?: string
  tone?: keyof typeof SUMMARY_TONES
  icon?: LucideIcon
  featured?: boolean
  trend?: { value: number; label: string; hasData: boolean } | null
  trendPrefix?: string
  onClick?: () => void
}) {
  const colors = SUMMARY_TONES[tone]
  const clickable = !!onClick

  return (
    <div
      className={`panel-muted region-summary-card ${featured ? 'region-summary-card--featured' : ''}`}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(event) => {
        if (!clickable || (event.key !== 'Enter' && event.key !== ' ')) return
        event.preventDefault()
        onClick?.()
      }}
      style={{ position: 'relative', cursor: clickable ? 'pointer' : 'default' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: 8,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: colors.soft,
            color: colors.color,
            flexShrink: 0,
            opacity: 0.85,
          }}
        >
          <Icon size={14} />
        </div>
        <div
          style={{
            fontSize: 13,
            fontWeight: 700,
            color: 'var(--text-secondary)',
            letterSpacing: '-0.01em',
          }}
        >
          {label}
        </div>
      </div>
      <div style={{ marginTop: 12, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <div
          style={{
            fontSize: 32,
            lineHeight: 1,
            fontWeight: 800,
            color: colors.color,
            fontVariantNumeric: 'tabular-nums',
            letterSpacing: '-0.01em',
          }}
        >
          <FancyNumber value={value} fallbackColor={colors.color} />
        </div>
        {trend && (
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 2,
            fontSize: 11,
            fontWeight: 700,
            color: trend.value > 0 ? 'var(--success)' : trend.value < 0 ? 'var(--error)' : 'var(--text-secondary)',
          }}>
            {trend.value > 0 ? <TrendingUp size={20} /> : trend.value < 0 ? <TrendingDown size={20} /> : null}
            <span>
              {trend.hasData
                ? `${trendPrefix}${trend.value > 0 ? 'up ' : trend.value < 0 ? 'down ' : ''}${trend.label.replace(/[+-]/g, '')}`
                : 'No comparison'}
            </span>
          </div>
        )}
      </div>
      
      {/* Energy Bar Injection */}
      {value.includes('%') && (() => {
        const numMatch = value.match(/[\d.]+/)
        const pct = numMatch ? Math.min(parseFloat(numMatch[0]) || 0, 100) : 0
        return (
          <div style={{ width: '100%', height: 4, background: 'rgba(255,255,255,0.05)', borderRadius: 2, marginTop: 14, overflow: 'hidden' }}>
            <div
              className="io-bar-grow"
              style={{
                width: `${pct}%`,
                height: '100%',
                background: colors.color,
                boxShadow: `0 0 10px ${colors.color}`,
                borderRadius: 2,
                transition: 'width 1s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            />
          </div>
        )
      })()}
    </div>
  )
}

function TabButton({
  active,
  icon: Icon,
  label,
  badge,
  disabled = false,
  disabledHint,
  iconOnly,
  onClick,
}: {
  active: boolean
  icon: LucideIcon
  label: string
  badge?: number
  disabled?: boolean
  disabledHint?: string
  iconOnly?: boolean
  onClick: () => void
}) {
  const button = (
    <button
      type="button"
      className={`dashboard-tab ${active && !disabled ? 'dashboard-tab--active' : ''}${iconOnly ? ' dashboard-tab--icon' : ''}`}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly && !disabled ? label : undefined}
      disabled={disabled}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
    >
      <Icon className="h-4 w-4" />
      {iconOnly ? null : <span>{label}</span>}
      {!disabled && badge && badge > 0 ? (
        <span
          style={{
            width: 10,
            height: 10,
            padding: 0,
            borderRadius: 999,
            background: '#38bdf8',
            color: 'transparent',
            border: 0,
            fontSize: 0,
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontVariantNumeric: 'tabular-nums',
            boxShadow: '0 0 4px rgba(56, 189, 248, 0.9), 0 0 10px rgba(14, 165, 233, 0.55)',
          }}
        >
        </span>
      ) : null}
    </button>
  )

  // disabled button does not fire mouse events, so the title must be on the outer span to show
  return disabled && disabledHint
    ? <span title={disabledHint} style={{ display: 'inline-flex' }}>{button}</span>
    : button
}

function CoverageNumberCell({
  rate,
}: {
  rate: number
}) {
  return (
    <div style={{ textAlign: 'right' }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: rateColor(rate), fontVariantNumeric: 'tabular-nums' }}>{formatRate(rate)}</div>
    </div>
  )
}

function CoverageLineCell({
  rate,
  color,
}: {
  rate: number
  color: string
}) {
  return (
    <div style={{ minWidth: 180 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ flex: 1, height: 6, background: 'rgba(255,255,255,0.05)', borderRadius: 999, overflow: 'hidden', boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.5)' }}>
          <div className="io-bar-grow" style={{
            width: `${Math.max(0, Math.min(rate, 1)) * 100}%`, 
            height: '100%', 
            background: color, 
            borderRadius: 999,
            boxShadow: `0 0 10px ${color}, 0 0 4px ${color}`,
            transition: 'width 0.6s cubic-bezier(0.4, 0, 0.2, 1)' 
          }} />
        </div>
        <span style={{ minWidth: 48, textAlign: 'right', fontSize: 12, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums', textShadow: `0 0 12px ${color}88` }}>
          {formatRate(rate)}
        </span>
      </div>
    </div>
  )
}


interface RegionDashboardProps {
  region: string
}

export default function RegionDashboard({ region }: RegionDashboardProps) {
  const [data, setData] = useState<RegionDashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [mixFocus, setMixFocus] = useState('')
  const insights = useRelationshipInsights(region, mixFocus)
  const [activeTab, setActiveTab] = useState<RegionTabId>('overview')
  const [aiRegenerating, setAiRegenerating] = useState(false)
  const [aiInsight, setAiInsight] = useState<AiInsightResponse['data'] | null>(null)
  const [aiInsightMeta, setAiInsightMeta] = useState<AiInsightResponse['meta'] | null>(null)
  const [aiInsightError, setAiInsightError] = useState<string | null>(null)
  
  // Independent periods for each section
  const [metricsPeriodMode, setMetricsPeriodMode] = useState<PeriodMode>('quarter')
  const [metricsQuarterIndex, setMetricsQuarterIndex] = useState(-1)
  
  const [structurePeriodMode, setStructurePeriodMode] = useState<PeriodMode>('quarter')
  const [structureQuarterIndex, setStructureQuarterIndex] = useState(-1)
  
  const [orgsPeriodMode, setOrgsPeriodMode] = useState<PeriodMode>('quarter')
  const [orgsQuarterIndex, setOrgsQuarterIndex] = useState(-1)

  const [exportingImage, setExportingImage] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const [announcementReadIds, setAnnouncementReadIds] = useState<number[]>([])
  const organizationPanelRef = useRef<HTMLElement>(null)
  const aiRequestRef = useRef(0)
  
  const { user } = useAuth()
  const [currentTime, setCurrentTime] = useState(new Date())
  
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!user) return

    const syncReadState = () => {
      setAnnouncementReadIds(getAnnouncementReadIds(user.id))
    }

    syncReadState()
    const unsubscribe = subscribeAnnouncementReadChange(syncReadState)
    return unsubscribe
  }, [user])

  const hour = currentTime.getHours()
  const greeting = hour < 6 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 14 ? 'Good afternoon' : hour < 18 ? 'Good afternoon' : hour < 22 ? 'Good evening' : 'Good evening'
  const dateOptions: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }
  const todayStr = new Intl.DateTimeFormat('en-US', dateOptions).format(currentTime)

  useEffect(() => {
    const query = region && region !== 'Unassigned' ? `?region=${encodeURIComponent(region)}` : ''

    fetch(`/api/dashboard/region${query}`, { cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error('load_failed')
        return response.json()
      })
      .then((payload) => {
        setData(payload)
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [region])

  const loadAiInsight = async (context: RegionDashboardData['aiContext']) => {
    const requestId = aiRequestRef.current + 1
    aiRequestRef.current = requestId
    setAiRegenerating(true)
    setAiInsightError(null)

    try {
      const response = await fetch('/api/ai/insight', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: context,
          regenerateAt: new Date().toISOString(),
        }),
      })

      const payload = (await response.json().catch(() => null)) as AiInsightResponse | { error?: string } | null
      if (requestId !== aiRequestRef.current) return

      if (!response.ok || !payload || !('success' in payload) || !payload.success) {
        throw new Error((payload && 'error' in payload && payload.error) || 'Couldn’t load AI insights')
      }

      setAiInsight(payload.data)
      setAiInsightMeta(payload.meta)
      writeAiInsightCache(getAiInsightContextCacheKey(`u${user?.id || 'anon'}:region:${context.regionName}`, context), payload)
    } catch (error) {
      if (requestId !== aiRequestRef.current) return
      setAiInsightError(error instanceof Error ? error.message : 'AI insights failed to load')
    } finally {
      if (requestId === aiRequestRef.current) {
        setAiRegenerating(false)
      }
    }
  }

  useEffect(() => {
    if (!data?.aiContext) {
      setAiInsight(null)
      setAiInsightMeta(null)
      setAiInsightError(null)
      return
    }

    const cache = readAiInsightCache(getAiInsightContextCacheKey(`u${user?.id || 'anon'}:region:${data.aiContext.regionName}`, data.aiContext))
    setAiInsight(cache?.data || null)
    setAiInsightMeta(cache?.meta || null)
    setAiInsightError(null)
  }, [data?.aiContext])

  useEffect(() => {
    if (!data?.maintenance.quarterSeries.length) {
      const idx = 0
      setMetricsQuarterIndex(idx)
      setStructureQuarterIndex(idx)
      setOrgsQuarterIndex(idx)
      return
    }
    const latest = data.maintenance.quarterSeries.length - 1
    setMetricsQuarterIndex(latest)
    setStructureQuarterIndex(latest)
    setOrgsQuarterIndex(latest)
  }, [data])

  const handleExportOrganizationBoard = async () => {
    const panel = organizationPanelRef.current
    if (!panel || exportingImage) return

    setExportingImage(true)

    try {
      const canvas = await html2canvas(panel, {
        backgroundColor: '#ffffff',
        scale: 2,
        useCORS: true,
        logging: false,
        windowWidth: panel.scrollWidth,
        windowHeight: panel.scrollHeight,
        ignoreElements: element => element instanceof HTMLElement && element.dataset.exportIgnore === 'true',
      })

      const link = document.createElement('a')
      const fileDate = new Intl.DateTimeFormat('sv-SE').format(new Date())
      link.download = `${data?.regionName || 'region'}-office-comparison-${fileDate}.jpg`
      link.href = canvas.toDataURL('image/jpeg', 0.96)
      link.click()
    } catch (error) {
      console.error('Failed to export the office dashboard:', error)
      setToast({ message: 'Couldn’t export. Try again.', type: 'error' })
    } finally {
      setExportingImage(false)
    }
  }

  const handleAiRegeneratePreview = () => {
    if (aiRegenerating || !data?.aiContext) return
    void loadAiInsight(data.aiContext)
  }

  if (loading) {
    return (
      <div className="dashboard-shell dashboard-loading-shell">
        <div className="io-logo-loading-center">
          <OrbitLogoLoader />
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-secondary)' }}>
        Couldn’t load data
      </div>
    )
  }

  const { overview, organizations, maintenance, announcements, cityDistribution, unassignedOrgCount } = data
  const unreadAnnouncementCount = user
    ? announcements.filter((item) => !announcementReadIds.includes(item.id)).length
    : announcements.length
  const typeShare = overview.typeShare.map((item, index) => ({
    name: item.name,
    value: item.count,
    color: TYPE_COLORS[index % TYPE_COLORS.length],
  }))
  const quarterSeries = maintenance.quarterSeries
  const latestQuarterIndex = Math.max(quarterSeries.length - 1, 0)
  const aiSummary = aiInsight?.summary || null
  const aiScoreText = typeof aiSummary?.healthScore === 'number' ? aiSummary.healthScore : '--'
  const aiCritical = aiInsight?.critical || []
  const aiPotential = aiInsight?.potential || []
  const aiStrengths = aiInsight?.strengths || []
  const aiActions = aiInsight?.actions || []
  const aiPanelMessage = aiInsightError || aiInsightMeta?.warnings[0] || ''
  const aiRiskTone = resolveInsightTone(aiSummary?.riskLabel || '')
  const aiActionCards = aiActions.map((item) => {
    const parts = splitInsightText(item.text)
    return {
      ...item,
      title: parts[0] || item.text,
      reason: toSingleSentenceReason(parts),
    }
  })
  const aiCardItems = [
    {
      label: 'Relationship Stability',
      value: aiSummary?.stabilityLabel || '--',
      tone: resolveInsightTone(aiSummary?.stabilityLabel || ''),
    },
    {
      label: 'Resource Completeness',
      value: aiSummary?.completenessLabel || '--',
      tone: resolveInsightTone(aiSummary?.completenessLabel || ''),
    },
    {
      label: 'Execution Quality',
      value: aiSummary?.executionLabel || '--',
      tone: resolveInsightTone(aiSummary?.executionLabel || ''),
    },
    {
      label: 'Overall Rating',
      value: aiSummary?.riskLabel || '--',
      tone: aiRiskTone,
    },
  ]
  const aiRealtimeLabel = aiRegenerating
    ? 'AI generating'
    : aiInsightMeta?.fallback
      ? 'Rule-based fallback active'
      : aiInsight
        ? 'Generated from live data'
        : 'Not generated'
  const aiEmptyText = aiRegenerating
    ? 'Generating analysis from this region\'s live data...'
    : aiInsightError || 'No AI analysis yet'
  
  const getClampedQuarterIndex = (index: number) => (
    index < 0 ? latestQuarterIndex : Math.min(index, latestQuarterIndex)
  )

  const getSectionMetrics = (_mode: PeriodMode, index: number) => {
    const clampedIndex = getClampedQuarterIndex(index)
    const current = quarterSeries[clampedIndex]
    const previous = clampedIndex > 0 ? quarterSeries[clampedIndex - 1] : undefined

    return { current, previous, clampedIndex }
  }

  const mData = getSectionMetrics(metricsPeriodMode, metricsQuarterIndex)
  const sData = getSectionMetrics(structurePeriodMode, structureQuarterIndex)
  const oData = getSectionMetrics(orgsPeriodMode, orgsQuarterIndex)
  const metricsTrendPrefix = 'vs. last quarter: '

  const overviewCards = [
    {
      label: 'Relationships',
      value: mData.current.totalRecords.toLocaleString('en-US'),
      tone: 'default' as const,
      icon: ClipboardList,
      featured: false,
      trend: getTrend(mData.current.totalRecords, mData.previous?.totalRecords, false),
      filters: {},
    },
    {
      label: 'Engagement',
      value: formatRate(mData.current.visitCoverageRate),
      tone: mData.current.visitCoverageRate >= 0.8 ? 'success' as const : mData.current.visitCoverageRate >= 0.6 ? 'warning' as const : 'error' as const,
      icon: MessageSquareQuote,
      featured: false,
      trend: getTrend(mData.current.visitCoverageRate, mData.previous?.visitCoverageRate),
      filters: { displayStatus: 'Maintained' },
    },
    {
      label: 'Freshness',
      value: formatRate(mData.current.updateCoverageRate),
      tone: mData.current.updateCoverageRate >= 0.8 ? 'success' as const : mData.current.updateCoverageRate >= 0.6 ? 'warning' as const : 'error' as const,
      icon: RefreshCw,
      featured: false,
      trend: getTrend(mData.current.updateCoverageRate, mData.previous?.updateCoverageRate),
      filters: { displayStatus: 'Updated' },
    },
    {
      label: 'Target Coverage',
      value: formatRate(mData.current.targetRelationshipCoverageRate),
      tone: mData.current.targetRelationshipCoverageRate >= 0.8 ? 'success' as const : mData.current.targetRelationshipCoverageRate >= 0.6 ? 'warning' as const : 'error' as const,
      icon: Target,
      featured: false,
      trend: getTrend(mData.current.targetRelationshipCoverageRate, mData.previous?.targetRelationshipCoverageRate),
      filters: {},
    },
    {
      label: 'Target Engagement',
      value: formatRate(mData.current.targetVisitCoverageRate),
      tone: mData.current.targetVisitCoverageRate >= 0.8 ? 'success' as const : mData.current.targetVisitCoverageRate >= 0.6 ? 'warning' as const : 'error' as const,
      icon: MessageSquareQuote,
      featured: false,
      trend: getTrend(mData.current.targetVisitCoverageRate, mData.previous?.targetVisitCoverageRate),
      filters: { displayStatus: 'Maintained' },
    },
    {
      label: 'Target Freshness',
      value: formatRate(mData.current.targetUpdateCoverageRate),
      tone: mData.current.targetUpdateCoverageRate >= 0.8 ? 'success' as const : mData.current.targetUpdateCoverageRate >= 0.6 ? 'warning' as const : 'error' as const,
      icon: CheckCircle,
      featured: false,
      trend: getTrend(mData.current.targetUpdateCoverageRate, mData.previous?.targetUpdateCoverageRate),
      filters: { displayStatus: 'Updated' },
    },
  ]
  const structureLevelData = [
    { name: 'Senior', value: overview.qualityLevel.senior, color: 'var(--brand-400)', tooltip: 'Agency heads and deputies, governors and mayors; editors-in-chief and executive editors; association presidents and vice chairs' },
    { name: 'Mid-level', value: overview.qualityLevel.mid, color: 'var(--warning)', tooltip: 'Directors, section and division chiefs, program managers; section and desk editors; association executive secretaries' },
    { name: 'Junior', value: overview.qualityLevel.junior, color: 'var(--success)', tooltip: 'Other staff, analysts and specialists; reporters and producers; association staff' },
  ]
  const officeColors = ['var(--brand-500)', 'var(--brand-400)', '#38bdf8', 'var(--warning)', 'var(--success)', '#94a3b8']
  const structureOfficeData = organizations.filter(item => item.kind === 'ma').map((item, index) => ({ name: item.name, value: item.total, color: officeColors[index % officeColors.length] }))
  const structureTypeData = [
    { name: 'Government', value: overview.qualityType.admin, color: '#60A5FA' },
    { name: 'Media', value: overview.qualityType.media, color: '#A78BFA' },
    { name: 'Industry & Community', value: overview.qualityType.assoc, color: '#818CF8' },
    { name: 'Other', value: overview.qualityType.other, color: '#94a3b8' },
  ]
  const targetPanel = overview.targetPanel ?? createFallbackTargetPanel(overview)

  const renderPeriodSelector = (_mode: PeriodMode, _setMode: (m: PeriodMode) => void, index: number, setIndex: (i: number) => void) => {
    const { clampedIndex } = getSectionMetrics('quarter', index)
    const selectedQuarter = quarterSeries[clampedIndex]

    return (
      <div className="region-section-controls">
        <div className="region-quarter-nav">
          <button
            type="button"
            onClick={() => setIndex(Math.max(clampedIndex - 1, 0))}
            disabled={clampedIndex === 0}
            aria-label="Previous quarter"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="region-quarter-nav__label">{selectedQuarter?.label}</span>
          <button
            type="button"
            onClick={() => setIndex(Math.min(clampedIndex + 1, quarterSeries.length - 1))}
            disabled={clampedIndex === quarterSeries.length - 1}
            aria-label="Next quarter"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="dashboard-shell region-black-theme">
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <style>{`
        .region-black-theme {
          --surface-1: rgba(17, 27, 42, 0.22);
          --surface-2: rgba(24, 38, 59, 0.16);
          --surface-3: rgba(42, 66, 101, 0.12);
          --border-default: rgba(255, 255, 255, 0.08);
          --border-strong: rgba(255, 255, 255, 0.14);
          --brand-400: #367CF7;
        }
        /* The outer panel skips backdrop-filter (large-area blur while scrolling smears bright backgrounds into white bands);
           it stays low-opacity so bright backgrounds still show the glass tint; blur is left to the inner .panel-muted */
        .region-black-theme .dashboard-panel {
          background: var(--surface-1) !important;
          border: 1px solid rgba(255, 255, 255, 0.04) !important;
          box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.015), 0 18px 42px rgba(3, 8, 18, 0.14);
        }

        /* Inner cards skip backdrop-filter too (the root cause of top-edge clipping artifacts);
           keep the translucent white gradient so bright backgrounds show through, without white edges on scroll */
        .region-black-theme .panel-muted {
          background: linear-gradient(180deg, rgba(255,255,255,0.045) 0%, rgba(255,255,255,0.018) 100%) !important;
          border: 1px solid rgba(255,255,255,0.05) !important;
          box-shadow: inset 0 0 0 1px rgba(255,255,255,0.012);
          border-radius: 16px !important;
        }

        .dashboard-quick-action {
          width: 36px;
          height: 36px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid transparent;
          color: var(--text-secondary);
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
          cursor: pointer;
        }
        .dashboard-quick-action:hover {
          background: rgba(255, 255, 255, 0.1);
          color: #fff;
          box-shadow: 0 0 15px rgba(54, 124, 247, 0.3);
          border-color: rgba(54, 124, 247, 0.4);
        }

        /* Control styling */
        
        /* Table background override */
        .region-black-theme table td[style*="background"],
        .region-black-theme table th {
          background-color: transparent !important;
        }

        .organization-row-gl {
          transition: background 0.3s ease;
        }
        .organization-row-gl:hover {
          background: rgba(255, 255, 255, 0.05) !important;
        }
        
        .region-summary-card .lucide {
          filter: drop-shadow(0 2px 4px rgba(0,0,0,0.5));
        }
      `}</style>
      <div className="dashboard-body">
        <section className="dashboard-panel panel-section">
          <div className="region-dashboard-hero region-dashboard-hero--bell" style={{ position: 'relative', width: '100%' }}>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ fontSize: 13, color: 'var(--text-dim)', fontWeight: 500, marginBottom: 4, letterSpacing: '0.02em' }}>
                {todayStr}
              </div>
              <h1 style={{ fontSize: 32, fontWeight: 850, color: '#fff', textShadow: '0 0 40px rgba(54, 124, 247, 0.4)', margin: 0, letterSpacing: '-0.02em' }}>
                {greeting}, {user?.displayName || 'Admin'}
              </h1>
              <div className="dashboard-tabs" style={{ marginTop: 28 }}>
                <TabButton active={activeTab === 'overview'} icon={BarChart3} label="Overview" onClick={() => setActiveTab('overview')} />
                <TabButton active={activeTab === 'organizations'} icon={Building2} label="Offices" onClick={() => setActiveTab('organizations')} />
              </div>
            </div>
            <AnnouncementBell />
          </div>
        </section>

        {activeTab === 'overview' && (
          <>
            {insights && (
              <>
                <KeyMetricsPanel data={insights}>
                  {(data.anomalyCounts.employee > 0 || data.anomalyCounts.info > 0) && (
              <div style={{ display: 'flex', gap: 16, marginBottom: 16 }}>
                {data.anomalyCounts.employee > 0 && (
                  <a href={`/records?displayStatus=${encodeURIComponent('Owner Inactive')}`} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', borderRadius: 8, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', color: 'var(--error)', fontSize: 13, fontWeight: 500, textDecoration: 'none' }}>
                    <span style={{ fontSize: 16 }}>●</span> Owner inactive: {data.anomalyCounts.employee}
                  </a>
                )}
                {data.anomalyCounts.info > 0 && (
                  <a href={`/records?displayStatus=${encodeURIComponent('Incomplete Info')}`} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', borderRadius: 8, background: 'rgba(168,85,247,0.08)', border: '1px solid rgba(168,85,247,0.2)', color: '#7c3aed', fontSize: 13, fontWeight: 500, textDecoration: 'none' }}>
                    <span style={{ fontSize: 16 }}>●</span> Incomplete info: {data.anomalyCounts.info}
                  </a>
                )}
              </div>
            )}
                </KeyMetricsPanel>
                <RegionCityMap regionName={data.regionName} offices={insights.rows} cityCounts={data.cityCounts ?? cityDistribution} />
                <TargetCoveragePanel data={insights} />
                <RelationshipMixPanel data={insights} focus={mixFocus} onFocusChange={setMixFocus} />
                <ComparisonPanel title="Office Comparison" label="Office" rows={insights.rows} />
              </>
            )}
          </>
        )}

        {activeTab === 'organizations' && (
          <section ref={organizationPanelRef} className="dashboard-panel panel-section">
            <SectionHeader
              title="Office Comparison"
              emphasis="section"
              action={(
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <button
                    type="button"
                    onClick={handleExportOrganizationBoard}
                    data-export-ignore="true"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '7px 10px',
                      borderRadius: 999,
                      border: '1px solid var(--border-default)',
                      background: 'var(--surface-1)',
                      color: 'var(--text-primary)',
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: exportingImage ? 'wait' : 'pointer',
                      opacity: exportingImage ? 0.7 : 1,
                    }}
                    disabled={exportingImage}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{exportingImage ? 'Exporting…' : 'Export JPG'}</span>
                  </button>
                </div>
              )}
            />
            <p style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 20, marginTop: -6, letterSpacing: '0.02em' }}>
              Target coverage, key contacts and follow-up for each office. Open a row for its gaps and mix.
            </p>
            {insights ? (
              <ComparisonTable
                label="Office"
                rows={insights.rows}
                recordsHref={(row) => buildRecordsHref({ ...(region && region !== 'Unassigned' ? { region } : {}), ownerOrgName: row.name })}
              />
            ) : (
              <table className="ri-table"><tbody><TableSkeleton columns={8} rows={5} /></tbody></table>
            )}
            {unassignedOrgCount > 0 && (
              <div style={{
                marginTop: 12,
                padding: '8px 12px',
                borderRadius: 6,
                background: 'rgba(234, 179, 8, 0.08)',
                border: '1px solid rgba(234, 179, 8, 0.2)',
                color: 'var(--text-secondary)',
                fontSize: 12,
              }}>
                Unassigned relationships: <strong style={{ color: 'var(--text-primary)' }}>{unassignedOrgCount} </strong>
                (no office could be derived; not counted above)
              </div>
            )}
          </section>
        )}


      </div>

    </div>
  )
}
