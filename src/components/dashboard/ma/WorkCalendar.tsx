'use client'

// Local work calendar: events sit inside the day cells, today is a plain light mark, and a "Coming up" list sits beside the month.

import { useMemo, useState } from 'react'
import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import type { MADashboardCalendarEvent } from '@/lib/dashboard/maDashboardTypes'

const KIND: Record<MADashboardCalendarEvent['type'], { label: string; color: string }> = {
  task: { label: 'To-do', color: '#a5b4fc' },
  reminder: { label: 'Reminder', color: '#fbbf24' },
  deadline: { label: 'Deadline', color: '#f87171' },
  holiday: { label: 'Holiday', color: '#94a3b8' },
}
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const pad = (n: number) => String(n).padStart(2, '0')

export default function WorkCalendar({ events }: { events: MADashboardCalendarEvent[] }) {
  const now = new Date()
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 })
  const { year, month } = cursor
  const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

  const byDate = useMemo(() => {
    const map = new Map<string, MADashboardCalendarEvent[]>()
    for (const event of events) map.set(event.date, [...(map.get(event.date) ?? []), event])
    return map
  }, [events])

  const first = new Date(year, month - 1, 1).getDay()
  const total = new Date(year, month, 0).getDate()
  const prevTotal = new Date(year, month - 1, 0).getDate()
  const cells: { day: number; out: boolean; key: string }[] = []
  for (let i = 0; i < first; i += 1) cells.push({ day: prevTotal - first + i + 1, out: true, key: `p${i}` })
  for (let d = 1; d <= total; d += 1) cells.push({ day: d, out: false, key: `${year}-${pad(month)}-${pad(d)}` })
  while (cells.length % 7) cells.push({ day: cells.length - first - total + 1, out: true, key: `n${cells.length}` })

  const upcoming = useMemo(
    () => events.filter((event) => event.date >= todayKey).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6),
    [events, todayKey],
  )
  const monthLabel = new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  const move = (delta: number) => setCursor(({ year: y, month: m }) => {
    const d = new Date(y, m - 1 + delta, 1)
    return { year: d.getFullYear(), month: d.getMonth() + 1 }
  })

  return (
    <section className="dashboard-panel panel-section an3-cal-panel">
      <div className="an3-cal__head">
        <div><h2>Work calendar</h2><p>To-dos, reminders and deadlines for you and your office</p>
          <span className="an3-cal__sync"><i aria-hidden="true" />Synced with your Google Calendar · events you add there appear here</span>
        </div>
        <div className="an3-cal__nav">
          <button type="button" className="an3-bell an3-sm" aria-label="Previous month" onClick={() => move(-1)}><CaretLeft size={14} /></button>
          <b>{monthLabel}</b>
          <button type="button" className="an3-bell an3-sm" aria-label="Next month" onClick={() => move(1)}><CaretRight size={14} /></button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCursor({ year: now.getFullYear(), month: now.getMonth() + 1 })}>Today</button>
        </div>
      </div>

      <div className="an3-cal">
        <div className="an3-cal__month">
          <div className="an3-cal__dow">{DOW.map((d) => <span key={d}>{d}</span>)}</div>
          <div className="an3-cal__grid">
            {cells.map((cell, index) => {
              const list = cell.out ? [] : byDate.get(cell.key) ?? []
              const weekend = index % 7 === 0 || index % 7 === 6
              const cls = ['an3-cal__cell', cell.out && 'is-out', weekend && 'is-weekend', cell.key === todayKey && 'is-today', !cell.out && cell.key < todayKey && 'is-past'].filter(Boolean).join(' ')
              return (
                <div key={cell.key} className={cls}>
                  <span className="an3-cal__num">{cell.day}</span>
                  {list.slice(0, 2).map((event, i) => (
                    <span key={i} className="an3-cal__ev" style={{ ['--c' as string]: KIND[event.type].color }} title={`${KIND[event.type].label}: ${event.label}`}><i />{event.label}</span>
                  ))}
                  {list.length > 2 && <span className="an3-cal__more">+{list.length - 2} more</span>}
                </div>
              )
            })}
          </div>
          <div className="an3-cal__legend">
            {Object.values(KIND).map((k) => <span key={k.label} style={{ ['--c' as string]: k.color }}><i />{k.label}</span>)}
          </div>
        </div>

        <aside className="an3-cal__side">
          <div className="an3-cal__side-title">Coming up</div>
          {upcoming.length === 0 && <div className="an3-empty an3-empty--sm"><span>Nothing scheduled</span></div>}
          {upcoming.map((event, i) => {
            const d = new Date(`${event.date}T00:00:00`)
            return (
              <div className="an3-up" key={`${event.date}-${i}`}>
                <div className="an3-up__date"><b>{d.getDate()}</b><span>{event.date === todayKey ? 'Today' : DOW[d.getDay()]}</span></div>
                <div className="an3-up__main"><span className="an3-up__title">{event.label}</span></div>
                <span className="an3-up__kind" style={{ ['--c' as string]: KIND[event.type].color }}><i />{KIND[event.type].label}</span>
              </div>
            )
          })}
        </aside>
      </div>
    </section>
  )
}
