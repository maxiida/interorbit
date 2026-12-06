'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import { Check } from '@phosphor-icons/react'
import styles from './Playbook.module.css'

const STEPS = ['Reading the situation', 'Matching your relationships', 'Building the action plan']

const SIGNAL_WORDS = /^(?:complaints?|media|press|reporters?|news|coverage|regulators?|inspect(?:ion|ors?)?|officials?|safety|launch(?:ing)?|interview|quickly|urgent(?:ly)?|viral|lawsuit|protest|policy|zoning|residents)$/i

/** Splits the scenario into words and marks the ones worth highlighting: signal words and place names. */
function tokenize(text: string) {
  return text.split(/(\s+)/).map((part, i, all) => {
    const word = part.replace(/[^\w'-]/g, '')
    if (!word || /^\s+$/.test(part)) return { part, mark: false }
    const prev = all.slice(0, i).join('').trimEnd()
    const sentenceStart = !prev || /[.!?]$/.test(prev)
    const properNoun = /^[A-Z][a-z]{2,}$/.test(word) && !sentenceStart && !/^(?:We|Our|The|They|I)$/.test(word)
    return { part, mark: SIGNAL_WORDS.test(word) || properNoun }
  })
}

/** Highlighted words that sit next to each other (only whitespace between) become one phrase, so they share one box. */
function mergePhrases(tokens: { part: string; mark: boolean }[]) {
  const out: { part: string; mark: boolean }[] = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    const last = out[out.length - 1]
    if (t.mark && last?.mark) { last.part += t.part; continue }
    if (/^\s+$/.test(t.part) && last?.mark && tokens[i + 1]?.mark) { last.part += t.part; continue }
    out.push({ ...t })
  }
  return out
}

export default function PlaybookThinking({ scenario }: { scenario: string }) {
  const tokens = useMemo(() => mergePhrases(tokenize(scenario.trim())), [scenario])
  const [stage, setStage] = useState(0)

  useEffect(() => {
    const timers = [700, 1500].map((ms, i) => setTimeout(() => setStage(i + 1), ms))
    return () => timers.forEach(clearTimeout)
  }, [])

  let markIndex = 0
  return (
    <div className={styles.thinking} aria-live="polite">
      <p className={styles.quote}>
        {tokens.map(({ part, mark }, i) => {
          if (!mark) return <Fragment key={i}>{part}</Fragment>
          const delay = 200 + markIndex++ * 140
          return <mark key={i} style={{ animationDelay: `${delay}ms` }}>{part}</mark>
        })}
      </p>
      <ol className={styles.progress}>
        {STEPS.map((label, i) => {
          const state = i < stage ? 'done' : i === stage ? 'active' : 'waiting'
          return (
            <li key={label} className={styles.progressStep} data-state={state}>
              <span className={styles.progressIcon} aria-hidden>
                {state === 'done' && <Check size={10} weight="bold" />}
              </span>
              {label}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
