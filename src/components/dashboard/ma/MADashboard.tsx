'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { OrbitLogoLoader } from '@/components/loading'
import {
  ClipboardText,
  ChatDots,
  ArrowClockwise,
  TrendUp,
  TrendDown,
  CaretLeft,
  CaretRight,
  CaretUp,
  CaretDown,
  FilePlus,
  WarningCircle,
  Megaphone,
  X,
  CheckCircle,
} from '@phosphor-icons/react'
import type { Icon as LucideIcon } from '@phosphor-icons/react'
import type { MADashboardAnnouncement, MADashboardCalendarEvent, MADashboardData, MADashboardTask } from '@/lib/dashboard/maDashboardTypes'
import { useAuth } from '@/components/AuthProvider'
import WorkCalendar from './WorkCalendar'
import { AnnouncementBell, UrgentAnnouncementBanner } from '@/components/announcements/AnnouncementBell'
import { getAnnouncementReadIds, markAnnouncementRead, subscribeAnnouncementReadChange } from '@/lib/announcementRead'
import { ANNOUNCEMENTS_ENABLED } from '@/lib/featureFlags'
import { useCountUp } from '@/components/motion/useCountUp'
import LocalPanels from './LocalPanels'
const ClipboardList = ClipboardText;
const MessageSquareQuote = ChatDots;
const RefreshCw = ArrowClockwise;
const TrendingUp = TrendUp;
const TrendingDown = TrendDown;
const ChevronLeft = CaretLeft;
const ChevronRight = CaretRight;
const ChevronUp = CaretUp;
const ChevronDown = CaretDown;
const AlertCircle = WarningCircle;
const CircleCheckBig = CheckCircle;

// --- Style constants ---
const SUMMARY_TONES = {
  default: { color: '#367CF7', soft: 'rgba(54, 124, 247, 0.15)' },
  success: { color: '#22c55e', soft: 'rgba(34, 197, 94, 0.15)' },
  warning: { color: '#f59e0b', soft: 'rgba(245, 158, 11, 0.15)' },
  error: { color: '#ef4444', soft: 'rgba(239, 68, 68, 0.15)' },
  info: { color: '#38bdf8', soft: 'rgba(56, 189, 248, 0.15)' },
} as const

// --- Helper components ---

function FancyNumber({ value, fallbackColor }: { value: string, fallbackColor?: string }) {
  const match = value.match(/^([+-]?[\d,]+)(?:\.(\d+))?(%?)$/)

  // Roll the integer part into place (decimals and the % suffix stay as-is). The hook must be called unconditionally,
  // so it sits before the early return below.
  const rawInt = match ? Number(match[1].replace(/[+,]/g, '')) : 0
  const animatedInt = useCountUp(rawInt, Boolean(match) && Number.isFinite(rawInt))

  if (!match) return <span style={{ color: fallbackColor }}>{value}</span>

  const [_, intPart, decPart, suffix] = match
  // Thousands separators and the plus sign match the input: whatever format the caller passes in comes back out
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
}: {
  label: string
  value: string
  tone?: keyof typeof SUMMARY_TONES
  icon?: LucideIcon
}) {
  const colors = SUMMARY_TONES[tone]

  return (
    <div className="panel-muted region-summary-card" style={{ position: 'relative', padding: '24px 20px', borderRadius: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          style={{
            width: 32,
            height: 32,
            borderRadius: 10,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: colors.soft,
            color: colors.color,
            flexShrink: 0,
          }}
        >
          <Icon size={16} />
        </div>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)' }}>{label}</div>
      </div>
      <div style={{ marginTop: 16, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <div style={{ fontSize: 36, lineHeight: 1, fontWeight: 800, color: colors.color, fontVariantNumeric: 'tabular-nums' }}>
          <FancyNumber value={value} fallbackColor={colors.color} />
        </div>
      </div>
      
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

function formatToday() {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(new Date());
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 6) return 'Good evening';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}


interface MADashboardProps {
  displayName: string
  localOffice: string
}

export default function MADashboard({ displayName, localOffice }: MADashboardProps) {
  const router = useRouter();
  const { user } = useAuth()
  const [data, setData] = useState<MADashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [keyword, setKeyword] = useState('');
  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date()
    return { year: now.getFullYear(), month: now.getMonth() + 1 }
  })

  const todayLabel = useMemo(() => formatToday(), []);
  const greeting = useMemo(() => getGreeting(), []);

  useEffect(() => {
    fetch('/api/dashboard/ma')
      .then(async (response) => {
        if (!response.ok) throw new Error('load_failed')
        return response.json()
      })
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  const handleSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = keyword.trim();
    if (!query) {
      router.push('/records');
      return;
    }
    router.push(`/records?keyword=${encodeURIComponent(query)}`);
  };

  const prevMonth = () =>
    setCalMonth(current => {
      if (current.month === 1) return { year: current.year - 1, month: 12 }
      return { year: current.year, month: current.month - 1 }
    })

  const nextMonth = () =>
    setCalMonth(current => {
      if (current.month === 12) return { year: current.year + 1, month: 1 }
      return { year: current.year, month: current.month + 1 }
    })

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

  return (
    <div className="dashboard-shell region-black-theme ma-dashboard text-slate-100">
      <style>{`
        .region-black-theme {
          --surface-1: rgba(17, 27, 42, 0.22);
          --surface-2: rgba(24, 38, 59, 0.16);
          --surface-3: rgba(42, 66, 101, 0.12);
          --border-default: rgba(255, 255, 255, 0.08);
          --border-strong: rgba(255, 255, 255, 0.14);
          --brand-400: #367CF7;
        }
        .region-black-theme .dashboard-panel {
          background: var(--surface-1) !important;
          border: 1px solid rgba(255, 255, 255, 0.04) !important;
          box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.015), 0 18px 42px rgba(3, 8, 18, 0.14);
        }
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
          color: var(--text-secondary);
          backdrop-filter: blur(12px);
          cursor: pointer;
        }
        .ma-dashboard .region-summary-card {
          overflow: hidden;
        }
        .ma-dashboard .ma-anomaly-strip {
          display: flex;
          gap: 16px;
          flex-wrap: wrap;
        }
        .ma-dashboard .ma-anomaly-link {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 10px 16px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 700;
          text-decoration: none;
          box-shadow: inset 0 0 0 1px rgba(255,255,255,0.012);
          transition: border-color 0.2s ease, background 0.2s ease, transform 0.2s ease;
        }
        .ma-dashboard .ma-anomaly-link:hover,
        .ma-dashboard .ma-announcement-card:hover {
          transform: translateY(-1px);
        }
        .ma-dashboard .ma-announcement-card {
          transition: border-color 0.2s ease, background 0.2s ease, transform 0.2s ease;
        }
        .ma-dashboard .ma-calendar {
          padding: 16px;
        }
        .ma-dashboard .ma-calendar-cell {
          background: rgba(255, 255, 255, 0.025);
          transition: background 0.12s ease, border-color 0.12s ease;
        }
        .ma-dashboard .ma-calendar-cell:hover {
          background: rgba(255, 255, 255, 0.055);
        }
        .ma-dashboard .ma-calendar-tooltip {
          position: absolute;
          left: 50%;
          bottom: calc(100% + 8px);
          z-index: 20;
          width: max-content;
          max-width: 220px;
          transform: translate(-50%, 0);
          opacity: 0;
          pointer-events: none;
          padding: 10px 12px;
          border-radius: 12px;
          background: rgba(8, 14, 24, 0.94);
          border: 1px solid rgba(255, 255, 255, 0.12);
          box-shadow: 0 18px 42px rgba(0, 0, 0, 0.35);
          font-size: 11px;
          line-height: 1.45;
          transition: opacity 0.12s ease;
        }
        .ma-dashboard .ma-calendar-tooltip::after {
          content: '';
          position: absolute;
          left: 50%;
          top: 100%;
          width: 8px;
          height: 8px;
          transform: translate(-50%, -4px) rotate(45deg);
          background: rgba(8, 14, 24, 0.94);
          border-right: 1px solid rgba(255, 255, 255, 0.12);
          border-bottom: 1px solid rgba(255, 255, 255, 0.12);
        }
        .ma-dashboard .ma-calendar-cell:hover .ma-calendar-tooltip {
          opacity: 1;
        }
      `}</style>

      <div className="dashboard-body">
          <section className="dashboard-panel panel-section">
            <div className="region-dashboard-hero region-dashboard-hero--bell" style={{ position: 'relative', width: '100%' }}>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ fontSize: 13, color: 'var(--text-dim)', fontWeight: 500, marginBottom: 4, letterSpacing: '0.02em' }}>
                  {todayLabel}
                </div>
                <h1 style={{ fontSize: 32, fontWeight: 850, color: '#fff', textShadow: '0 0 40px rgba(54, 124, 247, 0.4)', margin: 0, letterSpacing: '-0.02em' }}>
                  {greeting}, {displayName || 'Admin'}
                </h1>
              </div>
              <AnnouncementBell />
            </div>
          </section>

          <UrgentAnnouncementBanner />

          <LocalPanels />

          <WorkCalendar events={data.calendarEvents} />
      </div>
    </div>
  )
}
