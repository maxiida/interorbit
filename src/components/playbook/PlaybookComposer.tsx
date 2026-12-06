'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Lock, MapPin, WarningCircle } from '@phosphor-icons/react'
import type { AiDecisionAssistRequest, DecisionRiskLevel } from '@/lib/ai/types'
import { EXAMPLE_SCENARIOS } from '@/lib/ai/mockDecisionAssist'
import { URGENCY } from './playbookModel'
import styles from './Playbook.module.css'

const URGENCY_ORDER: DecisionRiskLevel[] = ['high', 'medium', 'low']

interface PlaybookComposerProps {
  request: AiDecisionAssistRequest
  lockedRegion?: string
  /** One line saying which relationships the advice can draw on */
  scopeNote?: string
  error: string | null
  onChange: (patch: Partial<AiDecisionAssistRequest>) => void
  onSubmit: () => void
}

export default function PlaybookComposer({ request, lockedRegion, scopeNote, error, onChange, onSubmit }: PlaybookComposerProps) {
  const textRef = useRef<HTMLTextAreaElement>(null)
  const [flash, setFlash] = useState(false)
  const canSubmit = request.scenario.trim().length >= 10

  useEffect(() => { textRef.current?.focus() }, [])

  const applyExample = (scenario: string) => {
    onChange({ scenario })
    setFlash(true)
    requestAnimationFrame(() => {
      const el = textRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(scenario.length, scenario.length)
    })
  }

  return (
    <div className={styles.ask}>
      <header className={styles.intro}>
        <h1 className={styles.title}>What&rsquo;s happening?</h1>
        <p className={styles.lede}>Describe the situation. You&rsquo;ll get who to contact, and in what order.</p>
      </header>

      <form
        className={`${styles.composer}${flash ? ` ${styles.composerFlash}` : ''}`}
        onAnimationEnd={() => setFlash(false)}
        onSubmit={(e) => { e.preventDefault(); if (canSubmit) onSubmit() }}
      >
        <textarea
          ref={textRef}
          className={styles.composerInput}
          value={request.scenario}
          onChange={(e) => onChange({ scenario: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && canSubmit) { e.preventDefault(); onSubmit() }
          }}
          placeholder="e.g. Residents filed complaints about our Houston project and local media may pick it up…"
          rows={3}
          aria-label="Describe the situation"
        />
        <div className={styles.composerBar}>
          <WherePicker locked={lockedRegion} />
          <UrgencyPicker value={request.riskLevel} onChange={(riskLevel) => onChange({ riskLevel })} />
          <button type="submit" className={styles.submit} disabled={!canSubmit} aria-label="Get advice" title="Get advice">
            <ArrowUp size={16} weight="bold" />
          </button>
        </div>
      </form>

      {scopeNote && <p className={styles.scopeNote}>{scopeNote}</p>}
      {error && <p className={styles.error} role="alert"><WarningCircle size={15} weight="fill" />{error}</p>}

      <section className={styles.examples} aria-label="Example cases">
        <span className={styles.examplesLabel}>Example cases</span>
        {EXAMPLE_SCENARIOS.map((ex) => (
          <button key={ex.title} type="button" className={styles.example} onClick={() => applyExample(ex.scenario)}>
            {ex.title}
          </button>
        ))}
      </section>
    </div>
  )
}

/** Routine = green, Moderate = orange, Urgent = red. */
const URGENCY_DOT_COLOR: Record<DecisionRiskLevel, string> = { low: '#5EE0B4', medium: '#FB923C', high: '#F4616D' }

function UrgencyDot({ level }: { level?: DecisionRiskLevel }) {
  return (
    <span
      aria-hidden
      style={{ width: 8, height: 8, borderRadius: 999, flex: 'none', background: level ? URGENCY_DOT_COLOR[level] : 'var(--pb-blue-hi)' }}
    />
  )
}

/** One click moves to the next state: Urgent → Moderate → Routine → Auto. */
const URGENCY_CYCLE: (DecisionRiskLevel | undefined)[] = ['high', 'medium', 'low', undefined]

function UrgencyPicker({ value, onChange }: { value?: DecisionRiskLevel; onChange: (v: DecisionRiskLevel | undefined) => void }) {
  const next = URGENCY_CYCLE[(URGENCY_CYCLE.indexOf(value) + 1) % URGENCY_CYCLE.length]
  return (
    <button
      type="button"
      className={styles.where}
      onClick={() => onChange(next)}
      title={`Click to switch to ${next ? URGENCY[next].label : 'Auto'}`}
      aria-label={`Urgency: ${value ? URGENCY[value].label : 'Auto'}. Click to change`}
    >
      <UrgencyDot level={value} />
      <span className={styles.barLabel}>Urgency</span>
      <b>{value ? URGENCY[value].label : 'Auto'}</b>
    </button>
  )
}

/** Location is detected from the situation text, so there is nothing to pick; Region/Office accounts show their fixed scope. */
function WherePicker({ locked }: { locked?: string }) {
  return (
    <span className={styles.where} title={locked ? 'Your account covers this region only' : 'Detected from your description'}>
      <MapPin size={14} weight="fill" className={styles.whereIcon} />
      <span className={styles.barLabel}>Where</span>
      <b>{locked || 'Auto'}</b>
      {locked && <Lock size={12} className={styles.whereCaret} />}
    </span>
  )
}
