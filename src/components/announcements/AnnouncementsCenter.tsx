'use client'

// HQ Announcements page, built from the same pieces as the Dashboard: one header panel with the page switch,
// then dashboard panels below. Overview is a small sending dashboard; Sent / Scheduled / Drafts and Replies are a
// list with a reader on the right that starts empty. Writing and editing open the centered compose popup.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChartBar, ChatCircleText, Check, Clock, Megaphone, NotePencil, PaperPlaneTilt, Plus } from '@phosphor-icons/react'
import SectionHeader from '@/components/dashboard/shared/SectionHeader'
import { REGION_OPTIONS } from '@/lib/constants'
import { CreateAnnouncementModal } from '@/components/dashboard/hq/HQDashboard'
import Toast from '@/components/Toast'
import {
  PriorityPills, audienceOf, fullDate, shortDate, useAnnouncementStats,
  type AnnouncementItem, type ReplyItem,
} from './shared'

type Tab = 'overview' | 'sent' | 'scheduled' | 'drafts' | 'replies'
const TABS: [Tab, string, typeof ChartBar][] = [['overview', 'Overview', ChartBar], ['sent', 'Sent', PaperPlaneTilt], ['scheduled', 'Scheduled', Clock], ['drafts', 'Drafts', NotePencil], ['replies', 'Replies', ChatCircleText]]
const TAB_COPY: Record<Exclude<Tab, 'overview'>, [string, string]> = {
  sent: ['Sent', 'Everything HQ has sent. Pick one to see who has read it and what regions replied.'],
  scheduled: ['Scheduled', 'Announcements waiting for their send time. Edit them or send now.'],
  drafts: ['Drafts', 'Saved but not sent. Finish them, then send or schedule.'],
  replies: ['Replies', 'Questions and feedback regions sent back. Answer them here.'],
}
const REGIONS = REGION_OPTIONS.filter((r) => r !== 'HQ')
const initials = (name: string) => name.split(' ').map((w) => w[0]).join('').slice(0, 2)

function MiniBar({ read, of }: { read: number; of: number }) {
  return <span className="an2-mini-bar"><i style={{ width: `${of ? (read / of) * 100 : 0}%` }} /></span>
}

function Empty({ title, sub }: { title: string; sub: string }) {
  return <div className="an3-empty"><Megaphone size={28} /><b>{title}</b><span>{sub}</span></div>
}

export default function AnnouncementsCenter() {
  const [tab, setTab] = useState<Tab>('overview')
  const [items, setItems] = useState<AnnouncementItem[]>([])
  const [drafts, setDrafts] = useState<AnnouncementItem[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [answer, setAnswer] = useState('')
  const [postToAll, setPostToAll] = useState(false)
  const [composing, setComposing] = useState<{ item?: AnnouncementItem } | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const { stats, replies, reload } = useAnnouncementStats(true, refresh)

  const load = useCallback(async () => {
    const [a, d] = await Promise.all([fetch('/api/announcements'), fetch('/api/announcements?status=draft')])
    setItems(a.ok ? await a.json() : [])
    setDrafts(d.ok ? await d.json() : [])
  }, [])
  useEffect(() => { void load() }, [load, refresh])

  const sent = useMemo(() => items.filter((i) => i.status !== 'scheduled' && i.status !== 'draft'), [items])
  const scheduled = useMemo(() => items.filter((i) => i.status === 'scheduled'), [items])
  const statOf = (id: number) => stats?.items.find((s) => s.id === id)
  const pct = (id: number) => { const s = statOf(id); return s && s.of ? Math.round((s.read / s.of) * 100) : 0 }
  const waiting = replies.filter((r) => !r.isHandled)
  const titleOf = (id: number) => items.find((i) => i.id === id)?.title ?? 'Announcement'
  const avg = sent.length ? Math.round(sent.reduce((sum, i) => sum + pct(i.id), 0) / sent.length) : 0
  const rates = Object.entries(stats?.rateByRegion ?? {}).sort((a, b) => a[1] - b[1])
  const behind = rates.filter(([, v]) => v < 60)
  const lowest = sent.filter((i) => { const s = statOf(i.id); return s && s.of && s.read / s.of < 0.6 }).sort((a, b) => pct(a.id) - pct(b.id))[0]

  const goTab = (next: Tab) => { setTab(next); setSelectedId(null); setAnswer('') }
  const remind = (item: AnnouncementItem) => {
    const s = statOf(item.id)
    setToast({ message: `Reminder sent to ${s ? s.of - s.read : 0} regions`, type: 'success' })
  }
  const sendAnswer = async (reply: ReplyItem) => {
    const res = await fetch('/api/announcements/replies', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: reply.id, answer }) })
    setToast(res.ok ? { message: postToAll ? 'Answer sent and posted to all regions' : 'Answer sent', type: 'success' } : { message: 'Couldn’t send. Try again', type: 'error' })
    if (res.ok) { setAnswer(''); setPostToAll(false); await reload() }
  }

  const repliesFor = (id: number) => replies.filter((r) => r.announcementId === id)

  // ── Overview ────────────────────────────────────────────────
  const overview = (
    <>
      <section className="dashboard-panel panel-section">
        <SectionHeader title="Needs Attention" border={false} emphasis="section" />
        <p className="ri-desc">Replies waiting for HQ, announcements that are read too little, and drafts not sent yet.</p>
        <div className="an4-todo">
          {waiting.length > 0 && (
            <div className="ri-card an4-todo__card">
              <div className="ri-km__lbl">Replies waiting</div>
              <div className="an4-todo__title">{waiting.length} {waiting.length === 1 ? 'reply from a region' : 'replies from regions'}</div>
              <div className="ri-km__foot">{Array.from(new Set(waiting.map((r) => r.region))).slice(0, 3).join(', ')}</div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => goTab('replies')}>Answer</button>
            </div>
          )}
          {lowest && (() => { const st = statOf(lowest.id)!; return (
            <div className="ri-card an4-todo__card">
              <div className="ri-km__lbl">Read too little</div>
              <div className="an4-todo__title">“{lowest.title}”</div>
              <div className="ri-km__foot">Read by {st.read} of {st.of} regions · sent {shortDate(lowest.createdAt)}</div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => remind(lowest)}>Remind {st.of - st.read}</button>
            </div>
          ) })()}
          {behind.length > 0 && (
            <div className="ri-card an4-todo__card">
              <div className="ri-km__lbl">Regions behind</div>
              <div className="an4-todo__title">{behind.slice(0, 2).map(([r]) => r).join(' and ')}{behind.length > 2 ? ` +${behind.length - 2}` : ''}</div>
              <div className="ri-km__foot">Read under 60% this month</div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setComposing({})}>Message</button>
            </div>
          )}
          {drafts[0] && (
            <div className="ri-card an4-todo__card">
              <div className="ri-km__lbl">Draft not sent</div>
              <div className="an4-todo__title">{drafts[0].title}</div>
              <div className="ri-km__foot">Saved {shortDate(drafts[0].createdAt)}</div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setComposing({ item: drafts[0] })}>Continue</button>
            </div>
          )}
          {!waiting.length && !lowest && !behind.length && !drafts.length && <div className="ri-empty">Nothing needs attention</div>}
        </div>
      </section>

      <section className="dashboard-panel panel-section">
        <SectionHeader title="Recent Announcements" border={false} emphasis="section" action={<button type="button" className="an4-link" onClick={() => goTab('sent')}>See all</button>} />
        <p className="ri-desc">The latest five, with how many regions have read each one.</p>
        <div className="ri-card an4-list">
          {sent.length === 0 ? <div className="ri-empty">Nothing sent yet</div> : sent.slice(0, 5).map((item) => {
            const st = statOf(item.id)
            const n = repliesFor(item.id).length
            return (
              <div key={item.id} className="an3-row" style={{ cursor: 'pointer' }} onClick={() => { setTab('sent'); setSelectedId(item.id) }}>
                <span style={{ display: 'flex', gap: 6, flex: 'none', width: 92 }}><PriorityPills item={item} /></span>
                <div className="an3-row__main">
                  <span className="an3-row__title">{item.title}</span>
                  <span className="an3-row__sub">{audienceOf(item)} · {shortDate(item.createdAt)}{n ? ` · ${n} ${n === 1 ? 'reply' : 'replies'}` : ''}</span>
                </div>
                {st && <span className="an3-row__read"><MiniBar read={st.read} of={st.of} /><span>{st.read}/{st.of}</span></span>}
                {st && st.read < st.of
                  ? <button type="button" className="btn btn-secondary btn-sm" onClick={(e) => { e.stopPropagation(); remind(item) }}>Remind</button>
                  : <span className="an2-done"><Check size={13} />All read</span>}
              </div>
            )
          })}
        </div>
      </section>

      <section className="dashboard-panel panel-section">
        <SectionHeader title="Read Rate by Region" border={false} emphasis="section" />
        <p className="ri-desc">Share of this month’s announcements each region has opened. Under 60% is marked.</p>
        <div className="ri-card">
          <div className="an3-rates an4-rates">
            {rates.map(([region, v]) => (
              <div key={region} className={`an3-rate${v < 60 ? ' is-low' : ''}`}><span>{region}</span><span className="an3-rate__bar"><i style={{ width: `${v}%` }} /></span><b>{v}%</b></div>
            ))}
          </div>
        </div>
      </section>
    </>
  )

  // ── Sent / Scheduled / Drafts ───────────────────────────────
  const listFor = tab === 'sent' ? sent : tab === 'scheduled' ? scheduled : drafts
  const selected = listFor.find((i) => i.id === selectedId) ?? null

  const reader = (item: AnnouncementItem) => {
    const s = statOf(item.id)
    const audience = item.targetRegion ? item.targetRegion.split(',').filter(Boolean) : REGIONS
    const left = s ? s.of - s.read : 0
    const rs = repliesFor(item.id)
    const when = tab === 'scheduled' ? item.scheduledAt : item.createdAt
    return (
      <>
        <header className="an2-reader__head">
          <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><PriorityPills item={item} /></span>
          <h3>{item.title}</h3>
          <div className="an2-facts">
            <div>Audience<b>{audienceOf(item)}</b></div>
            <div>{tab === 'scheduled' ? 'Sends' : tab === 'drafts' ? 'Saved' : 'Published'}<b>{fullDate(when)}</b></div>
            <div>Expires<b>{fullDate(item.expiresAt) || 'No expiry'}</b></div>
          </div>
        </header>
        <div className="an2-reader__body">{item.content}</div>
        {tab === 'sent' && s && (
          <div className="an2-receipts">
            <div className="an2-receipts__top">
              <span>Read by <b>{s.read} of {s.of}</b> regions</span>
              {left > 0
                ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => remind(item)}>Remind {left}</button>
                : <span className="an2-done"><Check size={14} />Everyone has read it</span>}
            </div>
            <div className="an2-bar"><i style={{ width: `${s.of ? (s.read / s.of) * 100 : 0}%` }} /></div>
            <div className="an2-who">{audience.map((r) => <span key={r} className={`an3-pill ${s.readRegions.includes(r) ? 'an3-pill--ok' : 'an3-pill--muted'}`}>{r}</span>)}</div>
          </div>
        )}
        {rs.length > 0 && (
          <div className="an3-thread">
            <div className="an3-thread__title">Replies · {rs.length}</div>
            {rs.map((r) => <ReplyBlock key={r.id} reply={r} />)}
          </div>
        )}
        <footer className="an2-reader__foot">
          <span>{tab === 'drafts' ? 'Not sent yet' : tab === 'scheduled' ? `Sends ${fullDate(when)}` : `Sent ${fullDate(when)}`}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setComposing({ item })}>Edit</button>
        </footer>
      </>
    )
  }

  const split = (
    <div className="an2">
      <div className="an2-list">
        {listFor.length === 0 ? <div className="an2-empty">Nothing here</div> : listFor.map((item) => {
          const s = statOf(item.id)
          return (
            <button key={item.id} type="button" className="an2-item" aria-current={selectedId === item.id} onClick={() => setSelectedId(item.id)}>
              <span className="an2-item__top"><PriorityPills item={item} /><span className="an2-item__date">{shortDate(tab === 'scheduled' ? item.scheduledAt : item.createdAt)}</span></span>
              <span className="an2-item__title">{item.title}</span>
              <span className="an2-item__meta">
                <span>{audienceOf(item)}</span>
                {tab === 'sent' && s && <><MiniBar read={s.read} of={s.of} /><span>{s.read}/{s.of} read</span></>}
              </span>
            </button>
          )
        })}
      </div>
      <article className="an2-reader">
        {selected ? reader(selected) : tab === 'sent'
          ? <Empty title="Pick an announcement" sub={`${sent.length} sent · average read rate ${avg}%`} />
          : tab === 'scheduled'
            ? <Empty title="Pick a scheduled announcement" sub="Edit it or send it now" />
            : <Empty title="Pick a draft" sub="Finish it and send, or schedule it" />}
      </article>
    </div>
  )

  // ── Replies ─────────────────────────────────────────────────
  const reply = replies.find((r) => r.id === selectedId) ?? null
  const repliesView = (
    <div className="an2">
      <div className="an2-list">
        {replies.length === 0 ? <div className="an2-empty">No replies yet</div> : replies.map((r) => (
          <button key={r.id} type="button" className={`an2-item${r.isHandled ? '' : ' an2-item--unread'}`} aria-current={selectedId === r.id} onClick={() => { setSelectedId(r.id); setAnswer('') }}>
            <span className="an2-item__top"><span className="an3-pill">{r.region}</span><span className="an2-item__date">{shortDate(r.createdAt)}</span></span>
            <span className="an2-item__title">{r.userName}</span>
            <span className="an2-item__excerpt">{r.content}</span>
            <span className="an2-item__meta">Re: {titleOf(r.announcementId)}</span>
          </button>
        ))}
      </div>
      <article className="an2-reader">
        {reply ? (
          <>
            <header className="an2-reader__head">
              <span className="an3-re">Re: {titleOf(reply.announcementId)}</span>
              <h3>{reply.userName} · {reply.region}</h3>
              <div className="an2-facts"><div>Status<b>{reply.isHandled ? 'Answered' : 'Waiting'}</b></div><div>Received<b>{fullDate(reply.createdAt)}</b></div></div>
            </header>
            <div className="an3-thread" style={{ borderTop: 0 }}>
              <ReplyBlock reply={reply} />
              {reply.answer && <ReplyBlock reply={{ ...reply, userName: 'HQ', region: 'Answer', content: reply.answer }} />}
            </div>
            {!reply.isHandled && (
              <div className="an3-answer">
                <textarea className="form-input an3-textarea an3-textarea--sm" placeholder={`Answer ${reply.userName.split(' ')[0]}…`} value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={2000} />
                <div className="an3-answer__foot">
                  <label className="an3-check">
                    <button type="button" className="dk-toggle" role="switch" aria-checked={postToAll} onClick={() => setPostToAll((v) => !v)} />
                    Also post the answer to all regions
                  </label>
                  <button type="button" className="btn btn-primary btn-sm" disabled={!answer.trim()} onClick={() => sendAnswer(reply)}>Send answer</button>
                </div>
              </div>
            )}
          </>
        ) : <Empty title="Pick a reply" sub={`${waiting.length} waiting for an answer`} />}
      </article>
    </div>
  )

  const stripItems: [string, string | number, string, boolean?][] = [
    ['Sent', sent.length, `${scheduled.length} scheduled`],
    ['Read rate', `${avg}%`, 'Average'],
    ['Behind', behind.length, 'Under 60%', behind.length > 0],
    ['Replies', waiting.length, 'Waiting', waiting.length > 0],
  ]

  return (
    <div className="dashboard-shell region-black-theme an4-page">
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <div className="dashboard-body">
        <section className="dashboard-panel panel-section">
          <div className="an4-hero">
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <h1 className="an4-hero__title">Announcements</h1>
              <div className="an4-hero__desc">Broadcast to regions and offices, see who has read it, and answer their replies.</div>
              <div className="dashboard-tabs" role="tablist" style={{ marginTop: 28, display: 'inline-flex', alignSelf: 'flex-start' }}>
                {TABS.map(([key, label, Icon]) => (
                  <button key={key} type="button" role="tab" aria-selected={tab === key} className={`dashboard-tab ${tab === key ? 'dashboard-tab--active' : ''}`} onClick={() => goTab(key)}>
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                    {key === 'replies' && waiting.length > 0 && <span className="an3-tab-dot" role="status" aria-label={`${waiting.length} waiting`} />}
                  </button>
                ))}
              </div>
            </div>
            <div className="an4-hero__side">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setComposing({})}><Plus size={14} />New announcement</button>
              <div className="an4-strip">
                {stripItems.map(([label, value, note, warn]) => (
                  <div key={label}><span>{label}</span><b className={warn ? 'is-warn' : undefined}>{value}</b><em>{note}</em></div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {tab === 'overview' ? overview : (
          <section className="dashboard-panel panel-section">
            <SectionHeader title={TAB_COPY[tab][0]} border={false} emphasis="section" />
            <p className="ri-desc">{TAB_COPY[tab][1]}</p>
            {tab === 'replies' ? repliesView : split}
          </section>
        )}
      </div>

      {composing && (
        <CreateAnnouncementModal
          editingAnnouncement={composing.item as any}
          onClose={() => setComposing(null)}
          onSuccess={() => { setComposing(null); setRefresh((n) => n + 1) }}
        />
      )}
    </div>
  )
}

function ReplyBlock({ reply }: { reply: ReplyItem }) {
  return (
    <div className="an3-reply">
      <span className="an3-avatar">{initials(reply.userName)}</span>
      <div>
        <div className="an3-reply__who"><b>{reply.userName}</b><span>{reply.region} · {shortDate(reply.createdAt)}</span></div>
        <p>{reply.content}</p>
      </div>
    </div>
  )
}
