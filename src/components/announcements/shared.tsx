'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { X } from '@phosphor-icons/react'
import type { AnnouncementItem } from '@/components/dashboard/shared/AnnouncementReader'
import type { AnnouncementStats, ReplyItem } from '@/lib/announcements/receipts'

export type { AnnouncementItem, AnnouncementStats, ReplyItem }

export const PRIORITY_LABEL: Record<string, string> = { urgent: 'Urgent', high: 'Important', normal: 'Notice' }

export const toDate = (value?: string | Date | null) => {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}
export const shortDate = (value?: string | Date | null) => toDate(value)?.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) ?? ''
export const fullDate = (value?: string | Date | null) =>
  toDate(value)?.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) ?? ''
export const audienceOf = (item: AnnouncementItem) => item.targetRegion?.split(',').filter(Boolean).join(', ') || 'All regions'

export function PriorityPills({ item }: { item: AnnouncementItem }) {
  const priority = item.priority && PRIORITY_LABEL[item.priority] ? item.priority : 'normal'
  return (
    <>
      <span className={`an3-pill an3-pill--${priority}`}>{PRIORITY_LABEL[priority]}</span>
      {item.isPinned && <span className="an3-pill an3-pill--muted">Pinned</span>}
      {item.status === 'scheduled' && <span className="an3-pill an3-pill--muted">Scheduled</span>}
      {item.status === 'draft' && <span className="an3-pill an3-pill--muted">Draft</span>}
    </>
  )
}

export function ReadBar({ read, of }: { read: number; of: number }) {
  return (
    <span className="an3-row__read">
      <span className="an2-mini-bar"><i style={{ width: `${of ? (read / of) * 100 : 0}%` }} /></span>
      <span>{read}/{of}</span>
    </span>
  )
}

/** Centered popup used by every announcement surface (nothing here slides in). */
export function Popup({ title, subtitle, tools, children, footer, wide, onClose }: {
  title: string
  subtitle?: string
  tools?: ReactNode
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-overlay an3-overlay" onClick={onClose}>
      <div className={`modal-content an3-modal${wide ? ' an3-modal--inbox' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <header className="an3-modal__head">
          <div><b>{title}</b>{subtitle ? <p>{subtitle}</p> : null}</div>
          <div className="an3-modal__tools">{tools}<button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close"><X size={14} /></button></div>
        </header>
        {children}
        {footer ? <footer className="an3-modal__foot">{footer}</footer> : null}
      </div>
    </div>
  )
}

/** HQ only: read counts and replies. Reloads when `refreshKey` changes. */
export function useAnnouncementStats(enabled: boolean, refreshKey = 0) {
  const [stats, setStats] = useState<AnnouncementStats | null>(null)
  const [replies, setReplies] = useState<ReplyItem[]>([])
  const load = useCallback(async () => {
    if (!enabled) return
    try {
      const [s, r] = await Promise.all([fetch('/api/announcements/stats'), fetch('/api/announcements/replies')])
      if (s.ok) setStats(await s.json())
      if (r.ok) setReplies(await r.json())
    } catch { /* keep the last numbers */ }
  }, [enabled])
  useEffect(() => { void load() }, [load, refreshKey])
  return { stats, replies, reload: load }
}
