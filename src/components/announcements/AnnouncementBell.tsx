'use client'

// The announcement bell for every account type: a red count when something needs attention, and a popup (never a slide-in).
// HQ: the bell links straight to the Announcements page.
// Region / Local: the inbox, where an item expands in place to be read, confirmed and (Region) answered.

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bell, Check, Warning } from '@phosphor-icons/react'
import { useAuth } from '@/components/AuthProvider'
import { useMockRole } from '@/components/MockRoleContext'
import { ANNOUNCEMENTS_ENABLED } from '@/lib/featureFlags'
import { getAnnouncementReadIds, markAnnouncementRead, subscribeAnnouncementReadChange } from '@/lib/announcementRead'
import {
  Popup, PriorityPills, ReadBar, audienceOf, fullDate, shortDate, useAnnouncementStats,
  type AnnouncementItem,
} from './shared'

function useInbox() {
  const { user } = useAuth()
  const [items, setItems] = useState<AnnouncementItem[]>([])
  const [readIds, setReadIds] = useState<number[]>([])

  useEffect(() => {
    if (!ANNOUNCEMENTS_ENABLED || !user) return
    fetch('/api/announcements')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setItems(Array.isArray(data) ? data : []))
      .catch(() => setItems([]))
  }, [user])

  useEffect(() => {
    if (!user) return
    setReadIds(getAnnouncementReadIds(user.id))
    return subscribeAnnouncementReadChange(() => setReadIds(getAnnouncementReadIds(user.id)))
  }, [user])

  const markRead = useCallback((id: number) => {
    if (!user) return
    markAnnouncementRead(user.id, id)
    setReadIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
    void fetch('/api/announcements/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {})
  }, [user])

  const visible = useMemo(() => items.filter((item) => item.status !== 'draft' && item.status !== 'scheduled'), [items])
  const unread = visible.filter((item) => !readIds.includes(item.id))
  return { items: visible, readIds, unread, markRead }
}

export function AnnouncementBell({ className }: { className?: string }) {
  const { user } = useAuth()
  const { effectiveRole } = useMockRole()
  const role = user?.isMock ? effectiveRole : user?.role
  const isHq = role === 'HQ'
  const inbox = useInbox()
  const hq = useAnnouncementStats(Boolean(isHq && ANNOUNCEMENTS_ENABLED))
  const [open, setOpen] = useState<{ focusId?: number } | null>(null)

  useEffect(() => {
    const onOpen = (event: Event) => setOpen({ focusId: (event as CustomEvent<{ id?: number }>).detail?.id })
    window.addEventListener('open-announcement-inbox', onOpen)
    return () => window.removeEventListener('open-announcement-inbox', onOpen)
  }, [])

  if (!ANNOUNCEMENTS_ENABLED) return null
  const count = isHq ? hq.stats?.unreadReplies ?? 0 : inbox.unread.length
  // HQ goes straight to the Announcements page
  if (isHq) {
    return (
      <Link href="/announcements" className={`an3-bell${className ? ` ${className}` : ''}`} aria-label={count ? `Announcements, ${count} new` : 'Announcements'} title="Announcements">
        <Bell size={16} />
        {count > 0 && <span className="an3-badge" aria-hidden="true" />}
      </Link>
    )
  }
  return (
    <>
      <button type="button" className={`an3-bell${className ? ` ${className}` : ''}`} aria-label={count ? `Announcements, ${count} new` : 'Announcements'} title="Announcements" onClick={() => setOpen({})}>
        <Bell size={16} />
        {count > 0 && <span className="an3-badge" aria-hidden="true" />}
      </button>
      {open && <InboxPopup inbox={inbox} canReply={role === 'REGION'} focusId={open.focusId} onClose={() => setOpen(null)} />}
    </>
  )
}

function InboxPopup({ inbox, canReply, focusId, onClose }: { inbox: ReturnType<typeof useInbox>; canReply: boolean; focusId?: number; onClose: () => void }) {
  const [view, setView] = useState<'all' | 'unread'>('all')
  const [openId, setOpenId] = useState<number | null>(focusId ?? null)
  const [replyFor, setReplyFor] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [notice, setNotice] = useState('')
  const list = view === 'unread' ? inbox.unread : inbox.items

  const sendReply = async (id: number) => {
    if (!draft.trim()) return
    const res = await fetch('/api/announcements/replies', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ announcementId: id, content: draft }) })
    setNotice(res.ok ? 'Sent to HQ' : 'Couldn’t send. Try again')
    if (res.ok) { setReplyFor(null); setDraft('') }
  }

  return (
    <Popup title="Announcements" subtitle="From HQ" wide onClose={onClose}>
      <div className="an3-modal__bar">
        <div className="an3-seg" role="tablist">
          <button type="button" aria-pressed={view === 'all'} onClick={() => { setView('all'); setOpenId(null) }}>All</button>
          <button type="button" aria-pressed={view === 'unread'} onClick={() => { setView('unread'); setOpenId(null) }}>
            <span className="an3-seg-btn">Unread {inbox.unread.length > 0 && <span className="an3-count">{inbox.unread.length}</span>}</span>
          </button>
        </div>
        {notice && <span className="an3-notice">{notice}</span>}
      </div>
      <div className="an3-modal__body an3-modal__body--flush">
        {list.length === 0 && <div className="an3-empty an3-empty--sm"><Check size={22} /><b>All caught up</b><span>No unread announcements.</span></div>}
        {list.map((item) => {
          const unread = !inbox.readIds.includes(item.id)
          const open = openId === item.id
          return (
            <div key={item.id} className={`an3-item${unread ? ' is-unread' : ''}${open ? ' is-open' : ''}`}>
              <button type="button" className="an3-item__row" onClick={() => setOpenId(open ? null : item.id)}>
                <span className="an3-item__dot" />
                <span className="an3-item__main"><span className="an3-item__title">{item.title}</span><span className="an3-item__sub">From HQ · {shortDate(item.createdAt)}</span></span>
                <PriorityPills item={item} />
              </button>
              {open && (
                <div className="an3-item__body">
                  <p>{item.content}</p>
                  <div className="an3-item__foot">
                    <span>{item.expiresAt ? `Expires ${fullDate(item.expiresAt)}` : 'No expiry'}</span>
                    <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      {canReply && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReplyFor(replyFor === item.id ? null : item.id)}>Reply to HQ</button>}
                      {unread
                        ? <button type="button" className="btn btn-primary btn-sm" onClick={() => inbox.markRead(item.id)}>Mark as read</button>
                        : <span className="an2-done"><Check size={14} weight="bold" />Read</span>}
                    </span>
                  </div>
                  {replyFor === item.id && (
                    <div className="an3-answer">
                      <textarea className="form-input an3-textarea an3-textarea--sm" placeholder="Your question or answer for HQ…" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} />
                      <div className="an3-answer__foot"><span /><button type="button" className="btn btn-primary btn-sm" disabled={!draft.trim()} onClick={() => sendReply(item.id)}>Send to HQ</button></div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Popup>
  )
}

/** Local dashboard: one line above the dashboard while an urgent announcement is unread. */
export function UrgentAnnouncementBanner() {
  const inbox = useInbox()
  const urgent = inbox.unread.find((item) => item.priority === 'urgent')
  if (!ANNOUNCEMENTS_ENABLED || !urgent) return null
  return (
    <div className="an2-banner">
      <Warning size={16} />
      <span><b>Urgent from HQ:</b> {urgent.title}</span>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.dispatchEvent(new CustomEvent('open-announcement-inbox', { detail: { id: urgent.id } }))}>Read</button>
    </div>
  )
}
