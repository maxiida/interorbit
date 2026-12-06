'use client'

import { useMemo, useState } from 'react'
import { ArrowLeft, Check, Copy, Info, Warning } from '@phosphor-icons/react'
import type { AiDecisionAssistResponse, AiDecisionRecommendedRelation } from '@/lib/ai/types'
import RelationshipOrbit from './RelationshipOrbit'
import { LevelText, StanceDot, StrengthBars, TypeChip } from '@/components/records/RecordCells'
import {
  GROUPS,
  GROUP_ORDER,
  RISK_LABEL,
  SCORE_HELP,
  TIMING_LABEL,
  buildBrief,
  displayName,
  initials,
  relationFacts,
  relationGroup,
  resolveSteps,
  scoreTier,
  type RelationGroup,
} from './playbookModel'
import styles from './Playbook.module.css'

interface PlaybookResultProps {
  scenario: string
  response: AiDecisionAssistResponse
  done: number[]
  onToggleStep: (index: number) => void
  onBack: () => void
  onOpenRecord: (id: number) => void
  onToast: (t: { message: string; type: 'success' | 'error' }) => void
}

export default function PlaybookResult({ scenario, response, done, onToggleStep, onBack, onOpenRecord, onToast }: PlaybookResultProps) {
  const result = response.data
  const sa = result.scenarioAnalysis
  const rels = result.recommendedRelations.slice(0, 6)
  const steps = useMemo(() => resolveSteps(result), [result])
  const groupsPresent = useMemo(() => {
    const set = new Set(rels.map((r) => relationGroup(r)))
    return GROUP_ORDER.filter((g) => set.has(g))
  }, [rels])

  const [selected, setSelected] = useState<number | null>(rels.length ? 0 : null)
  const [group, setGroup] = useState<RelationGroup | null>(null)
  const [hoverStep, setHoverStep] = useState<number | null>(null)

  const groupIndexes = group ? rels.map((r, i) => (relationGroup(r) === group ? i : -1)).filter((i) => i >= 0) : null
  const highlighted = hoverStep !== null ? steps[hoverStep].relationIndexes : groupIndexes

  const previewRelation = (index: number) => { setSelected(index); setGroup(null) }
  // Clicking a person opens their relationship record; sample contacts without one are only selected
  const openRelation = (index: number) => {
    previewRelation(index)
    const id = rels[index]?.id
    if (typeof id === 'number') onOpenRecord(id)
  }
  const toggleGroup = (g: RelationGroup) => setGroup((cur) => (cur === g ? null : g))

  const copyBrief = async () => {
    try {
      await navigator.clipboard.writeText(buildBrief(scenario, result, steps))
      onToast({ message: 'Brief copied to clipboard', type: 'success' })
    } catch {
      onToast({ message: 'Could not copy. Check clipboard permissions.', type: 'error' })
    }
  }

  const [quoteOpen, setQuoteOpen] = useState(false)
  const doneCount = steps.filter((_, i) => done.includes(i)).length

  return (
    <div className={styles.result}>
      <header className={styles.resultBar}>
        <button type="button" className={styles.iconButton} onClick={onBack} aria-label="New situation" title="New situation">
          <ArrowLeft size={17} />
        </button>
        <div className={styles.summary}>
          <div className={styles.summaryTitle}>
            <h1>{sa.scenarioType}{sa.region ? <span> · {sa.region}</span> : null}</h1>
            <span className={styles.riskBadge} data-level={sa.riskLevel}>{RISK_LABEL[sa.riskLevel] ?? 'Risk unknown'}</span>
          </div>
          <p className={styles.summaryQuote} data-open={quoteOpen}>
            <span>{scenario}</span>
            {scenario.length > 90 && (
              <button type="button" className={styles.quoteToggle} aria-expanded={quoteOpen} onClick={() => setQuoteOpen((v) => !v)}>
                {quoteOpen ? 'Show less' : 'Show full'}
              </button>
            )}
          </p>
          {sa.focusAreas?.length ? (
            <div className={styles.focusRow}>{sa.focusAreas.map((f) => <span key={f}>{f}</span>)}</div>
          ) : null}
        </div>
        <button type="button" className={styles.iconButton} onClick={copyBrief} aria-label="Copy brief" title="Copy brief">
          <Copy size={16} />
        </button>
      </header>

      <div className={styles.resultBody}>
        <section className={styles.mapPanel} aria-label="Who to involve">
          <div className={styles.panelHead}>
            <h2>Who to involve</h2>
            {groupsPresent.length > 1 && (
              <div className={styles.legend}>
                {groupsPresent.map((g) => (
                  <button
                    key={g}
                    type="button"
                    className={styles.legendItem}
                    data-on={group === g ? 'true' : undefined}
                    style={{ '--c': GROUPS[g].color } as React.CSSProperties}
                    onClick={() => toggleGroup(g)}
                  >
                    <i />{GROUPS[g].label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {rels.length ? (
            <>
              <RelationshipOrbit relations={rels} selected={group ? null : selected} highlighted={highlighted} onSelect={openRelation} onPreview={previewRelation} />
              <p className={styles.scoreKey}>
                <Info size={14} />
                <span><b>Match score</b> · 0–100, how well each contact fits this situation. Higher scores sit closer to the center.</span>
              </p>
              {group ? (
                <GroupStrip group={group} rels={rels} lines={GROUPS[group].strategyKey ? result.strategy[GROUPS[group].strategyKey!] ?? [] : []} onSelect={openRelation} />
              ) : selected !== null && rels[selected] ? (
                <ContactStrip key={selected} rel={rels[selected]} onOpenRecord={onOpenRecord} />
              ) : null}
            </>
          ) : (
            <div className={styles.emptyMap}>
              <p>No matching contacts</p>
              <span>{result.emptyRecommendationReason || 'Nothing in your relationship library fits this situation yet. Try another region.'}</span>
            </div>
          )}
        </section>

        <section className={styles.playPanel} aria-label="Action plan">
          <div className={styles.panelHead}>
            <h2>Action plan</h2>
            <span className={styles.count}>{doneCount} of {steps.length} done</span>
          </div>
          <div className={styles.meter}><div style={{ width: `${steps.length ? (doneCount / steps.length) * 100 : 0}%` }} /></div>

          <div className={styles.timeline} onMouseLeave={() => setHoverStep(null)}>
            {(['now', 'today', 'week'] as const).map((timing) => {
              const items = steps.map((s, i) => ({ s, i })).filter(({ s }) => s.timing === timing)
              if (!items.length) return null
              return (
                <div key={timing} className={styles.phase} data-timing={timing}>
                  <p className={styles.phaseLabel}>{TIMING_LABEL[timing]}</p>
                  {items.map(({ s, i }, k) => {
                    const isDone = done.includes(i)
                    const people = s.relationIndexes.map((ri) => ({ ri, rel: rels[ri] })).filter((p) => p.rel)
                    return (
                      <div
                        key={i}
                        className={styles.step}
                        data-done={isDone ? 'true' : undefined}
                        style={{ animationDelay: `${260 + (i + k) * 50}ms` }}
                        onMouseEnter={() => setHoverStep(i)}
                      >
                        <button
                          type="button"
                          className={styles.check}
                          role="checkbox"
                          aria-checked={isDone}
                          aria-label={isDone ? 'Mark as not done' : 'Mark as done'}
                          onClick={() => onToggleStep(i)}
                        >
                          <Check size={12} weight="bold" />
                        </button>
                        <div className={styles.stepBody}>
                          <p className={styles.stepText}>{s.action}</p>
                          {people.length > 0 && (
                            <div className={styles.people}>
                              {people.map(({ ri, rel }) => (
                                <button
                                  key={ri}
                                  type="button"
                                  className={styles.person}
                                  style={{ '--c': GROUPS[relationGroup(rel)].color } as React.CSSProperties}
                                  onClick={() => openRelation(ri)}
                                >
                                  <i>{initials(rel)}</i>{displayName(rel)}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>

          {result.risks.length > 0 && (
            <details className={styles.watch}>
              <summary><Warning size={15} weight="fill" />{result.risks.length === 1 ? '1 thing to watch' : `${result.risks.length} things to watch`}</summary>
              <ul>
                {result.risks.map((r, i) => (
                  <li key={i} data-stance={result.riskStances?.[i]}>{result.riskStances?.[i] ? <StanceDot stance={result.riskStances[i]} /> : null}{r}</li>
                ))}
              </ul>
            </details>
          )}
        </section>
      </div>
    </div>
  )
}

function ContactStrip({ rel, onOpenRecord }: { rel: AiDecisionRecommendedRelation; onOpenRecord: (id: number) => void }) {
  const g = relationGroup(rel)
  const color = GROUPS[g].color
  const facts = relationFacts(rel)
  const canOpen = typeof rel.id === 'number'
  return (
    <div className={styles.strip} style={{ '--c': color } as React.CSSProperties}>
      <div className={styles.stripWho}>
        <button
          type="button"
          className={styles.avatar}
          disabled={!canOpen}
          onClick={() => onOpenRecord(rel.id!)}
          aria-label={`Open record for ${displayName(rel)}`}
          title={canOpen ? 'Open record' : undefined}
        >
          {initials(rel)}
        </button>
        <div>
          <p className={styles.stripName}>{displayName(rel)} <StanceDot stance={facts.stance} /></p>
          <p className={styles.stripTags}><TypeChip type={facts.relType} /><LevelText level={facts.contactLevel} /></p>
          <p className={styles.stripRole}>{[rel.contactName ? rel.contactTitle : '', rel.department].filter(Boolean).join(', ')}</p>
          <p className={styles.stripOrg}>{rel.unitName}</p>
        </div>
      </div>
      <div className={styles.stripScore} title={SCORE_HELP}>
        <p><b>{rel.matchScore}</b><span>/100</span></p>
        <div className={styles.scoreBar}><div style={{ width: `${rel.matchScore}%` }} /></div>
        <span>{scoreTier(rel.matchScore)}</span>
      </div>
      <div className={styles.stripWhy}>
        {rel.via ? (
          <p className={styles.via}>Go through <b>{rel.via.name}</b> · {rel.via.office} <span><StrengthBars value={rel.via.strength} /></span></p>
        ) : null}
        <p className={styles.stripLabel}>Reach out to</p>
        <p className={styles.stripUse}>{rel.suggestedUse}</p>
        {rel.matchReasons.length > 0 && <p className={styles.stripReasons}>{rel.matchReasons.slice(0, 2).join(' · ')}</p>}
        {rel.lastInteractionSummary && <p className={styles.stripMeta}>Last contact: {rel.lastInteractionSummary.toLowerCase()}</p>}
      </div>
    </div>
  )
}

function GroupStrip({ group, rels, lines, onSelect }: { group: RelationGroup; rels: AiDecisionRecommendedRelation[]; lines: string[]; onSelect: (i: number) => void }) {
  const cfg = GROUPS[group]
  const members = rels.map((rel, i) => ({ rel, i })).filter(({ rel }) => relationGroup(rel) === group)
  return (
    <div className={styles.strip} style={{ '--c': cfg.color } as React.CSSProperties}>
      <div className={styles.stripGroup}>
        <p className={styles.stripLabel}>{cfg.label} approach</p>
        {lines.length ? (
          <ul>{lines.slice(0, 3).map((l, i) => <li key={i}>{l}</li>)}</ul>
        ) : (
          <p className={styles.stripReason}>No specific approach for this group.</p>
        )}
      </div>
      <ul className={styles.groupPeople}>
        {members.map(({ rel, i }) => (
          <li key={i}>
            <button type="button" onClick={() => onSelect(i)}>
              <i>{initials(rel)}</i>
              <span><b>{displayName(rel)}</b><small>{[rel.contactName ? rel.contactTitle : '', rel.unitName].filter(Boolean).join(', ')}</small></span>
              <em title={SCORE_HELP}>{rel.matchScore}</em>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
