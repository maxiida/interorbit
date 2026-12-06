'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AiDecisionAssistRequest, AiDecisionAssistResponse } from '@/lib/ai/types'
import { MOCK_DECISION_RESULT } from '@/lib/ai/mockDecisionAssist'
import { HELIX_RECORDS } from '@/lib/mock/helixRecords'
import RecordDetailModal from '@/components/RecordDetailModal'
import Toast from '@/components/Toast'
import PlaybookComposer from './PlaybookComposer'
import PlaybookThinking from './PlaybookThinking'
import PlaybookResult from './PlaybookResult'
import styles from './Playbook.module.css'

type Phase = 'ask' | 'thinking' | 'result'

type Persisted = {
  request: AiDecisionAssistRequest
  result: AiDecisionAssistResponse
  done: number[]
}

const STORAGE_PREFIX = 'interorbit:ai-advisor:'
/** The thinking screen stays up at least this long so it reads as a step, not a flicker. */
const MIN_THINKING_MS = 2400

function readSaved(userId: string): Persisted | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + userId)
    return raw ? (JSON.parse(raw) as Persisted) : null
  } catch { return null }
}

function writeSaved(userId: string, value: Persisted | null) {
  try {
    if (value) sessionStorage.setItem(STORAGE_PREFIX + userId, JSON.stringify(value))
    else sessionStorage.removeItem(STORAGE_PREFIX + userId)
  } catch { /* storage unavailable */ }
}

/** Demo office account = the Los Angeles office; its advisor only sees that office's relationships. */
const DEMO_OFFICE = 'Los Angeles Office'
const DEMO_OFFICE_IDS = new Set(HELIX_RECORDS.filter((r) => r.localOffice === DEMO_OFFICE).map((r) => r.id))

/** The sample points at demo records, so its ids are only kept for demo sessions. */
function mockResponse(demoRecords: boolean, officeScoped = false): AiDecisionAssistResponse {
  const base = officeScoped
    ? {
        ...MOCK_DECISION_RESULT.data,
        recommendedRelations: MOCK_DECISION_RESULT.data.recommendedRelations.filter((r) => typeof r.id === 'number' && DEMO_OFFICE_IDS.has(r.id)),
      }
    : MOCK_DECISION_RESULT.data
  const data = demoRecords ? base : {
    ...base,
    recommendedRelations: base.recommendedRelations.map((r) => ({ ...r, id: undefined })),
  }
  return { ...MOCK_DECISION_RESULT, data, meta: { ...MOCK_DECISION_RESULT.meta, generatedAt: new Date().toISOString() } }
}

interface PlaybookWorkspaceProps {
  userId?: string
  userRole?: string
  lockedRegion?: string
  demoRecords?: boolean
}

export default function PlaybookWorkspace({ userId = 'anon', userRole, lockedRegion, demoRecords = false }: PlaybookWorkspaceProps) {
  const locked = userRole === 'REGION' || userRole === 'LOCAL' ? (lockedRegion || '').trim() : ''
  const officeScoped = userRole === 'LOCAL'
  const blank = useMemo<AiDecisionAssistRequest>(() => (locked ? { scenario: '', region: locked } : { scenario: '' }), [locked])

  // null until the saved session has been checked, so the ask screen never flashes first
  const [phase, setPhase] = useState<Phase | null>(null)
  const [request, setRequest] = useState<AiDecisionAssistRequest>(blank)
  const [result, setResult] = useState<AiDecisionAssistResponse | null>(null)
  const [done, setDone] = useState<number[]>([])
  const [error, setError] = useState<string | null>(null)
  const [detailId, setDetailId] = useState<number | null>(null)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const runRef = useRef(0)

  useEffect(() => {
    const saved = readSaved(userId)
    if (saved && (!locked || !saved.request.region || saved.request.region === locked)) {
      setRequest(locked ? { ...saved.request, region: locked } : saved.request)
      setResult(saved.result)
      setDone(saved.done ?? [])
      setPhase('result')
    } else {
      if (saved) writeSaved(userId, null)
      setRequest(blank)
      setPhase('ask')
    }
  }, [blank, locked, userId])

  const update = useCallback((patch: Partial<AiDecisionAssistRequest>) => {
    setRequest((prev) => ({ ...prev, ...patch, ...(locked ? { region: locked } : {}) }))
  }, [locked])

  const finish = (req: AiDecisionAssistRequest, res: AiDecisionAssistResponse) => {
    setResult(res)
    setDone([])
    setPhase('result')
    writeSaved(userId, { request: req, result: res, done: [] })
  }

  const generate = async () => {
    const req = { ...request, scenario: request.scenario.trim() }
    if (req.scenario.length < 10 || phase === 'thinking') return
    const id = ++runRef.current
    setError(null)
    setPhase('thinking')
    const minWait = new Promise((r) => setTimeout(r, MIN_THINKING_MS))

    try {
      const res = await fetch('/api/ai/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
      })
      const payload = await res.json().catch(() => null) as AiDecisionAssistResponse | { error?: string } | null
      await minWait
      if (id !== runRef.current) return

      if (res.ok && payload && 'success' in payload && payload.success) {
        finish(req, payload)
        return
      }
      const message = (payload && 'error' in payload && payload.error) || ''
      // No model configured (local or demo setups): show the sample so the page still works
      if (message.includes('not configured') || res.status === 502) {
        finish(req, mockResponse(demoRecords, officeScoped))
        return
      }
      throw new Error(message || 'Could not get advice. Try again.')
    } catch (err) {
      await minWait
      if (id !== runRef.current) return
      setError(err instanceof Error ? err.message : 'Could not get advice. Try again.')
      setPhase('ask')
    }
  }

  const startOver = () => {
    runRef.current += 1
    setResult(null)
    setDone([])
    setError(null)
    setRequest(blank)
    setPhase('ask')
    writeSaved(userId, null)
  }

  const toggleStep = (index: number) => {
    setDone((prev) => {
      const next = prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]
      if (result) writeSaved(userId, { request, result, done: next })
      return next
    })
  }

  return (
    <div className={styles.workspace}>
      {phase === 'ask' && (
        <PlaybookComposer
          request={request}
          lockedRegion={locked || undefined}
          scopeNote={officeScoped ? 'Recommendations come only from your office’s relationships.' : userRole === 'REGION' ? `Recommendations come only from ${locked || 'your region'}’s relationships.` : undefined}
          error={error}
          onChange={update}
          onSubmit={generate}
        />
      )}
      {phase === 'thinking' && <PlaybookThinking scenario={request.scenario} />}
      {phase === 'result' && result && (
        <PlaybookResult
          key={result.meta.generatedAt}
          scenario={request.scenario}
          response={result}
          done={done}
          onToggleStep={toggleStep}
          onBack={startOver}
          onOpenRecord={setDetailId}
          onToast={setToast}
        />
      )}

      {/* Portaled so the dialog sits above the sidebar, not inside the page's stacking context */}
      {(detailId !== null || toast) && createPortal(
        <>
          <RecordDetailModal
            open={detailId !== null}
            recordId={detailId}
            onClose={() => setDetailId(null)}
            onToast={setToast}
          />
          {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        </>,
        document.body,
      )}
    </div>
  )
}
