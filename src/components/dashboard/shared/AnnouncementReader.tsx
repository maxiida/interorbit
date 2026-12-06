'use client'

// Two-pane announcement reader shared by the HQ and Region dashboards: grouped list on the left,
// the selected announcement with its facts and actions on the right.

import { useState } from 'react'
import { Check, PencilSimple, PushPin } from '@phosphor-icons/react'

export interface AnnouncementItem {
  id: number
  title: string
  content?: string | null
  priority?: string | null
  status?: string | null
  isPinned?: boolean
  targetRegion?: string | null
  createdAt?: string | Date | null
  publishedAt?: string | null
  scheduledAt?: string | null
  expiresAt?: string | null
}

const PRIORITY: Record<string, string> = { urgent: 'Urgent', high: 'Important', normal: 'Notice' }
const DAY = 86_400_000

const toDate = (value?: string | Date | null) => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}
const published = (item: AnnouncementItem) => toDate(item.publishedAt || item.createdAt)
const shortDate = (item: AnnouncementItem) => published(item)?.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) ?? ''
const fullDate = (value?: string | Date | null) => toDate(value)?.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) ?? ''
const audience = (item: AnnouncementItem) => item.targetRegion?.split(',').filter(Boolean).join(', ') || 'All regions'
const isUnpublished = (item: AnnouncementItem) => item.status === 'draft' || item.status === 'scheduled'

function Chips({ item, withPin }: { item: AnnouncementItem; withPin?: boolean }) {
  const priority = item.priority && PRIORITY[item.priority] ? item.priority : 'normal'
  return (
    <span className="an-chips">
      <span className={`an-chip an-chip--${priority}`}>{PRIORITY[priority]}</span>
      {item.status === 'draft' && <span className="an-chip">Draft</span>}
      {item.status === 'scheduled' && <span className="an-chip an-chip--sched">Scheduled</span>}
      {withPin && item.isPinned && <span className="an-chip an-chip--normal">Pinned</span>}
    </span>
  )
}

export default function AnnouncementReader<T extends AnnouncementItem>({ items, readIds, onMarkRead, onEdit }: {
  items: T[]
  readIds: number[]
  onMarkRead: (item: T) => void
  /** Only passed for senders; shown on drafts */
  onEdit?: (item: T) => void
}) {
  const [selectedId, setSelectedId] = useState<number | null>(null)
  if (items.length === 0) return <div className="ri-empty">No announcements</div>

  const selected = items.find((item) => item.id === selectedId) ?? items.find((item) => item.isPinned) ?? items[0]
  const recent = (item: T) => Date.now() - (published(item)?.getTime() ?? 0) < 7 * DAY
  const groups = [
    { label: 'Pinned', items: items.filter((item) => item.isPinned) },
    { label: 'This week', items: items.filter((item) => !item.isPinned && recent(item)) },
    { label: 'Earlier', items: items.filter((item) => !item.isPinned && !recent(item)) },
  ].filter((group) => group.items.length)
  const isRead = (item: T) => readIds.includes(item.id)
  const unread = (item: T) => !isRead(item) && !isUnpublished(item)

  return (
    <div className="an">
      <div className="an-list">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="an-group">{group.label === 'Pinned' && <PushPin size={12} />}{group.label}</div>
            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`an-item${unread(item) ? ' an-item--unread' : ''}`}
                aria-current={item.id === selected.id}
                onClick={() => setSelectedId(item.id)}
              >
                <span className="an-item__top"><Chips item={item} /><span className="an-item__date">{shortDate(item)}</span></span>
                <span className="an-item__title">{item.title}</span>
                {item.content && <span className="an-item__excerpt">{item.content}</span>}
                <span className="an-item__meta">{audience(item)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>

      <article className="an-reader">
        <header className="an-reader__head">
          <Chips item={selected} withPin />
          <h4>{selected.title}</h4>
          <div className="an-facts">
            <div>From<b>HQ</b></div>
            <div>Audience<b>{audience(selected)}</b></div>
            <div>
              {selected.status === 'scheduled' ? 'Sends' : selected.status === 'draft' ? 'Saved' : 'Published'}
              <b>{fullDate(selected.status === 'scheduled' ? selected.scheduledAt : selected.publishedAt || selected.createdAt)}</b>
            </div>
            <div>Expires<b>{fullDate(selected.expiresAt) || 'No expiry'}</b></div>
          </div>
        </header>
        <div className="an-reader__body">{selected.content}</div>
        <footer className="an-reader__foot">
          {isUnpublished(selected) ? (
            <>
              <span>Not sent yet</span>
              {onEdit && <button type="button" className="btn btn-primary btn-sm" onClick={() => onEdit(selected)}><PencilSimple size={14} />Edit</button>}
            </>
          ) : isRead(selected) ? (
            <span className="an-done"><Check size={14} weight="bold" />You marked this as read</span>
          ) : (
            <>
              <span>Unread</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onMarkRead(selected)}><Check size={14} />Mark as read</button>
            </>
          )}
        </footer>
      </article>
    </div>
  )
}
