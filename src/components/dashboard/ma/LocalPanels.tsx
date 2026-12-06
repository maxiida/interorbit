'use client'

// Local (office) dashboard on the relationship model: four numbers across the top, three short lists side by side.

import Link from 'next/link'
import { useRelationshipInsights } from '../shared/RelationshipPanels'
import SectionHeader from '../shared/SectionHeader'
import type { LocalTodos, RelationshipInsights } from '@/lib/dashboard/relationshipInsights'

const tint = (color: string) => ({ '--c': color }) as React.CSSProperties

const detailHref = (id: number) => `/records?detail=${id}&detailTab=interactions`

function ago(days: number | null) {
  if (days === null) return 'never contacted'
  return days < 90 ? `${days} days ago` : `${Math.floor(days / 30)} months ago`
}

function List({ title, color, empty, children }: { title: string; color: string; empty: string; children: React.ReactNode[] }) {
  return (
    <section className="dashboard-panel panel-section ri-todo" style={tint(color)}>
      <div className="ri-sub ri-sub--dot"><i style={{ background: color }} />{title}</div>
      {children.length ? children : <div className="ri-empty">{empty}</div>}
    </section>
  )
}

export default function LocalPanels({ children }: { children?: React.ReactNode }) {
  const data = useRelationshipInsights() as (RelationshipInsights & { todos?: LocalTodos }) | null
  if (!data?.todos) return null
  const k = data.keyMetrics
  const { todos } = data
  const coverage = k.targetsTotal ? Math.round((k.targetsCovered / k.targetsTotal) * 100) : 0
  return (
    <>
      <section className="dashboard-panel panel-section">
        <SectionHeader title="Key Metrics" border={false} emphasis="section" />
        <div className="ri-km ri-km--local">
          <Link href="/records" className="ri-card ri-card--metric" style={tint('#2DD4BF')}>
            <div className="ri-km__lbl">Relationships</div>
            <div className="ri-km__big">{k.relationships}</div>
            <div className="ri-km__foot">{k.newThisQuarter > 0 ? <><span className="ri-up">+{k.newThisQuarter}</span> this quarter</> : `${k.keyContacts} key contacts`}</div>
          </Link>
          <div className="ri-card ri-card--metric" style={tint('#60A5FA')}>
            <div className="ri-km__lbl">Target Coverage</div>
            <div className="ri-km__big">{coverage}%<small>{k.targetsCovered} / {k.targetsTotal}</small></div>
            <div className="ri-prog"><span style={{ width: `${coverage}%` }} /></div>
          </div>
          <Link href="/records?keyContacts=1&overdue=1" className="ri-card ri-card--metric" style={tint('#FBBF24')}>
            <div className="ri-km__lbl">Overdue{k.overdue ? <span className="ri-warn">needs action</span> : null}</div>
            <div className={`ri-km__big${k.overdue ? ' ri-warn' : ''}`}>{k.overdue}</div>
            <div className="ri-km__foot">key contacts, 60+ days</div>
          </Link>
          <div className="ri-card ri-card--metric" style={tint('#A78BFA')}>
            <div className="ri-km__lbl">Follow-ups due</div>
            <div className="ri-km__big">{todos.followUpsDue}</div>
            <div className="ri-km__foot">this week or late</div>
          </div>
        </div>
        {children}
      </section>

      <div className="ri-cols3">
        <List title="Call these people" color="#FBBF24" empty="No one is overdue">
          {todos.call.map((c) => (
            <div key={c.id} className="ri-todo__it">
              <div><b>{c.name}</b><span>{c.org} · {ago(c.days)}</span></div>
              <Link href={detailHref(c.id)}>Log</Link>
            </div>
          ))}
        </List>
        <List title="Follow-ups due" color="#A78BFA" empty="Nothing due this week">
          {todos.followUps.map((f) => (
            <div key={f.id} className="ri-todo__it">
              <div><b>{f.task}</b><span>{f.name} · due {f.due}</span></div>
              <Link href={detailHref(f.id)}>Open</Link>
            </div>
          ))}
        </List>
        <List title="Still need to meet" color="#60A5FA" empty="Every target is covered">
          {todos.gaps.map((g) => (
            <div key={g.org} className="ri-todo__it">
              <div><b>{g.org}</b><span>{g.type}{g.strength === 1 ? ' · met once' : ''}</span></div>
            </div>
          ))}
        </List>
      </div>
    </>
  )
}
