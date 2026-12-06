'use client'

import { ArrowClockwise, ArrowDown, ArrowUp, Book, Copy, FilePlus, List, MagnifyingGlass, OpenAiLogo, Trash, X } from '@phosphor-icons/react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useAuth } from '@/components/AuthProvider'
import type { AiChatMessage } from '@/components/ai-assistant/AiMessageList'
import AiWelcomeHero from '@/components/ai-assistant/AiWelcomeHero'
import {
  chatExpiresAt,
  deleteChat,
  getChatsForOwner,
  getLatestChat,
  pruneChats,
  upsertChat,
  type MobileChatHistoryItem,
  type StoredMobileChatMessage,
} from './mobileChatHistoryStore'
import styles from './MobileAssistant.module.css'

// Structured state of one records query, sent by the backend over SSE; only returned next turn (paging / incremental follow-ups), never rendered
type ChatTurnState = { kind: 'records'; filters: unknown; offset: number; total: number }

type MobileChatMessage = AiChatMessage & {
  thinkingStartedAt?: number
  thinkingDuration?: number
  thinkingSteps?: string[]
  turnState?: ChatTurnState
}

const MIN_THINKING_DISPLAY_MS = 1100
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const OWNER_CORP_KEY = 'interorbit-mobile'

function formatSessionTime(date: Date): string {
  const month = date.getMonth() + 1
  const day = date.getDate()
  const weekday = WEEKDAYS[date.getDay()]
  const hour = date.getHours()
  const minute = date.getMinutes().toString().padStart(2, '0')
  const period = hour < 12 ? 'AM' : 'PM'
  const h12 = hour % 12 === 0 ? 12 : hour % 12
  return `${weekday} ${month}/${day} ${h12}:${minute} ${period}`
}
const MAX_CONTEXT_PAIRS = 5
// After this many turns in a conversation, show a subtle "start a new chat" hint (non-blocking, dismissible)
const NEW_CHAT_HINT_TURNS = 24

function createSessionId(): string {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function getInitialMessages(displayName?: string): MobileChatMessage[] {
  return [
    {
      id: 'welcome',
      role: 'assistant',
      content: displayName
        ? `Hi, ${displayName}! I'm Orbit. I can look up data and relationships for you. Ask me anything.`
        : 'Hi! I\'m Orbit. I can look up data and relationships for you. Ask me anything.',
    },
  ]
}

function makeHistoryId(): string {
  return `mh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function makeOwnerKey(userId?: string | number | null): string | null {
  const id = String(userId || '').trim()
  return id ? `${OWNER_CORP_KEY}:${id}` : null
}

function compactText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function makeChatTitle(firstQuestion: string): string {
  const text = compactText(firstQuestion)
  if (!text) return 'New chat'
  return text.length > 24 ? `${text.slice(0, 24)}...` : text
}

function makeQuestionSummary(firstQuestion: string): string {
  const text = compactText(firstQuestion)
  return text.length > 44 ? `${text.slice(0, 44)}...` : text
}

function formatHistoryTime(timestamp: number): string {
  const date = new Date(timestamp)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  const time = `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`
  if (sameDay) return time
  return `${date.getMonth() + 1}/${date.getDate()} ${time}`
}

function toStoredMessages(messages: MobileChatMessage[]): StoredMobileChatMessage[] {
  return messages
    .filter(message => message.id !== 'welcome')
    .map(message => ({
      id: message.id,
      role: message.role,
      content: message.content,
      thinkingDuration: message.thinkingDuration,
      thinkingSteps: message.thinkingSteps,
      turnState: message.turnState,
    }))
}

type RecordCardMaintainer = { name: string; avatar?: string | null; email?: string | null }

type RecordCardData = {
  org?: string
  dept?: string
  title?: string
  region?: string
  secondaryOrg?: string
  city?: string
  type?: string
  target?: string
  maintainers?: RecordCardMaintainer[]
}

// Recommended relationship card for decision support: a relationship card plus rank, score, match reasons and suggested use
type DecisionCardData = {
  rank?: number
  score?: number
  org?: string
  dept?: string
  title?: string
  type?: string
  target?: string
  reason?: string
  use?: string
  maintainers?: RecordCardMaintainer[]
}

type ContentPart =
  | { kind: 'text'; text: string }
  | { kind: 'card'; data: RecordCardData }
  | { kind: 'decisionCard'; data: DecisionCardData }

// Match both relationship cards and decision cards; a backreference keeps opening and closing tag types consistent
const CARD_RE = /@@(RECORD|DECISION)_CARD@@([\s\S]*?)@@\/\1_CARD@@\n?/g

// Parse markers like  "@@RECORD_CARD@@{json}@@/RECORD_CARD@@" (or DECISION_CARD) in AI replies into structured cards; keep other text as is
function parseContentParts(text: string): ContentPart[] {
  const parts: ContentPart[] = []
  let lastIndex = 0
  for (const match of text.matchAll(CARD_RE)) {
    const index = match.index ?? 0
    if (index > lastIndex) parts.push({ kind: 'text', text: text.slice(lastIndex, index) })
    try {
      const data = JSON.parse(match[2])
      parts.push(match[1] === 'DECISION' ? { kind: 'decisionCard', data } : { kind: 'card', data })
    } catch {
      parts.push({ kind: 'text', text: match[0] })
    }
    lastIndex = index + match[0].length
  }
  if (lastIndex < text.length) parts.push({ kind: 'text', text: text.slice(lastIndex) })

  // For text right next to a card, trim newlines/whitespace on the side touching the card (even if the text has real content);
  // otherwise a leftover newline like  "text\n"  splits into an empty line in FormattedText and unexpectedly widens the gap between card and text;
  // card spacing is left entirely to .recordCard's own margin
  const isCard = (p?: ContentPart) => p?.kind === 'card' || p?.kind === 'decisionCard'
  const trimmed = parts.map((part, i) => {
    if (part.kind !== 'text') return part
    let text = part.text
    if (isCard(parts[i + 1])) text = text.replace(/\s+$/, '')
    if (isCard(parts[i - 1])) text = text.replace(/^\s+/, '')
    return { ...part, text }
  })

  // If only newline/whitespace text remains before or after a card (common separator lines in AI output), drop it
  return trimmed.filter((part, i) => {
    if (part.kind !== 'text' || !/^\s*$/.test(part.text)) return true
    return !(isCard(parts[i - 1]) || isCard(parts[i + 1]))
  })
}

// Convert a message with @@RECORD_CARD@@ markers into plain text for the "copy" button:
// each relationship becomes its own single-line paragraph, separated by a blank line, instead of one card split across several lines
function contentToPlainText(content: string): string {
  const blocks = parseContentParts(content).map(part => {
    if (part.kind === 'text') return part.text.replace(/\*\*([^*]+)\*\*/g, '$1').trim()
    if (part.kind === 'decisionCard') {
      const d = part.data
      const subtitle = [d.dept, d.title].filter(Boolean).join(' ')
      const maintainers = (d.maintainers || []).filter(m => m && m.name).map(m => m.name).join(', ')
      return [
        `${d.rank ? `${d.rank}. ` : ''}[${d.org || '-'}] ${subtitle}`.trim(),
        d.score != null ? `Match: ${d.score}` : '',
        d.type ? `Type: ${d.type}` : '',
        d.reason ? `Reason: ${d.reason}` : '',
        d.use ? `Use: ${d.use}` : '',
        maintainers ? `Owners: ${maintainers}` : '',
      ].filter(Boolean).join('; ')
    }
    const d = part.data
    const subtitle = [d.dept, d.title].filter(Boolean).join(' ')
    const maintainers = (d.maintainers || []).filter(m => m && m.name).map(m => m.name).join(', ')
    return [
      `[${d.org || '-'}] ${subtitle}`.trim(),
      `${d.region || '-'} | ${d.secondaryOrg || '-'} | ${d.city || '-'}`,
      `Type: ${d.type || '-'}`,
      `Segment: ${d.target || '-'}`,
      maintainers ? `Owners: ${maintainers}` : '',
    ].filter(Boolean).join('; ')
  })
  return blocks.filter(Boolean).join('\n\n')
}

function RecordCard({
  data,
  onCopy,
  style,
}: {
  data: RecordCardData
  onCopy: (content: string) => void
  style?: CSSProperties
}) {
  const subtitle = [data.dept, data.title].filter(Boolean).join(' ')
  const maintainers = (data.maintainers || []).filter(m => m && m.name)
  return (
    <div className={styles.recordCard} style={style}>
      <div className={styles.recordCardOrg}>{data.org || '-'}</div>
      {subtitle && <div className={styles.recordCardSubtitle}>{subtitle}</div>}
      <div className={styles.recordCardMeta}>{data.region || '-'} | {data.secondaryOrg || '-'} | {data.city || '-'}</div>
      <div className={styles.recordCardTagRow}>
        {data.type && data.type !== '-' && <span className={styles.recordCardTag}>{data.type}</span>}
        {data.target && data.target !== '-' && <span className={styles.recordCardTag}>{data.target}</span>}
      </div>
      {maintainers.length > 0 && (
        <div className={styles.recordCardMaintainerRow}>
          <span className={styles.recordCardLabel}>Owners: </span>
          <div className={styles.contactPillGroup}>
            {maintainers.map((m, i) => (
              <button
                key={`${m.name}-${i}`}
                type="button"
                className={styles.contactPill}
                disabled={!m.email}
                onClick={() => m.email && onCopy(m.email)}
              >
                <span className={styles.contactPillAvatar}>
                  {m.avatar
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={m.avatar} alt={m.name} className={styles.contactPillAvatarImg} />
                    : (m.name.trim().slice(0, 1) || '?')}
                </span>
                {m.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// Match score colors: same as the desktop ScenarioResultPanel
function scoreClass(score?: number): string {
  if (score == null) return styles.decisionScoreMid
  if (score >= 85) return styles.decisionScoreHigh
  if (score >= 70) return styles.decisionScoreMid
  return styles.decisionScoreLow
}

// Rank colors: ranks 1-3 each get a color; ranks 4-5 share gray (the default .decisionRank is gray)
function rankClass(rank?: number): string {
  if (rank === 1) return styles.decisionRank1
  if (rank === 2) return styles.decisionRank2
  if (rank === 3) return styles.decisionRank3
  return ''
}

function DecisionCard({
  data,
  onCopy,
  style,
}: {
  data: DecisionCardData
  onCopy: (content: string) => void
  style?: CSSProperties
}) {
  const subtitle = [data.dept, data.title].filter(Boolean).join(' · ')
  const maintainers = (data.maintainers || []).filter(m => m && m.name)
  return (
    <div className={styles.decisionCard} style={style}>
      <div className={styles.decisionCardHead}>
        <span className={`${styles.decisionRank} ${rankClass(data.rank)}`}>
          {data.rank ?? '·'}
        </span>
        <span className={styles.decisionCardOrg}>{data.org || '-'}</span>
        {data.score != null && (
          <span className={`${styles.decisionScore} ${scoreClass(data.score)}`}>{data.score}</span>
        )}
      </div>
      {subtitle && <div className={styles.recordCardSubtitle}>{subtitle}</div>}
      <div className={styles.recordCardTagRow}>
        {data.type && <span className={styles.recordCardTag}>{data.type}</span>}
        {data.target && <span className={styles.recordCardTag}>{data.target}</span>}
      </div>
      {data.reason && (
        <div className={styles.decisionReason}>
          <span className={styles.decisionReasonMark}>›</span>
          <span>{data.reason}</span>
        </div>
      )}
      {data.use && (
        <div className={styles.decisionUse}>
          <span className={styles.recordCardLabel}>Use: </span>{data.use}
        </div>
      )}
      {maintainers.length > 0 && (
        <div className={styles.recordCardMaintainerRow}>
          <span className={styles.recordCardLabel}>Owners: </span>
          <div className={styles.contactPillGroup}>
            {maintainers.map((m, i) => (
              <button
                key={`${m.name}-${i}`}
                type="button"
                className={styles.contactPill}
                disabled={!m.email}
                onClick={() => m.email && onCopy(m.email)}
              >
                <span className={styles.contactPillAvatar}>
                  {m.avatar
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={m.avatar} alt={m.name} className={styles.contactPillAvatarImg} />
                    : (m.name.trim().slice(0, 1) || '?')}
                </span>
                {m.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// Inline markup: "[text](url)"  links and  "**text**"  bold; other text is kept as is
const INLINE_MARKDOWN_RE = /\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*/g

function renderInline(text: string, onNavigate: (href: string) => void, keyPrefix: string) {
  const parts: (string | JSX.Element)[] = []
  let lastIndex = 0
  let key = 0
  for (const match of text.matchAll(INLINE_MARKDOWN_RE)) {
    const index = match.index ?? 0
    if (index > lastIndex) parts.push(text.slice(lastIndex, index))
    const [full, label, href, bold] = match
    if (bold !== undefined) {
      parts.push(<strong key={`${keyPrefix}-b-${key++}`}>{bold}</strong>)
    } else {
      parts.push(
        <a
          key={`${keyPrefix}-l-${key++}`}
          href={href}
          className={styles.aiLink}
          onClick={e => {
            if (href.startsWith('/')) {
              e.preventDefault()
              onNavigate(href)
            }
          }}
        >
          {label}
        </a>,
      )
    }
    lastIndex = index + full.length
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex))
  return parts
}

const BULLET_LINE_RE = /^[-•]\s+(.*)$/

// Split text into lines: lines starting with  "- "/"• "  render as bulleted list rows, others as plain paragraph rows;
// blank lines naturally create paragraph spacing. When trailingCursor is true, the typing cursor sits at the end of the last line (not on a new line)
function FormattedText({
  text,
  onNavigate,
  trailingCursor,
}: {
  text: string
  onNavigate: (href: string) => void
  trailingCursor: boolean
}) {
  const lines = text.split('\n')
  return (
    <>
      {lines.map((line, i) => {
        const isLastLine = i === lines.length - 1
        const bulletMatch = line.match(BULLET_LINE_RE)
        const inline = renderInline(bulletMatch ? bulletMatch[1] : line, onNavigate, `${i}`)
        return (
          <div key={i} className={bulletMatch ? styles.bulletLine : styles.textLine}>
            {bulletMatch && <span className={styles.bulletMarker}>•</span>}
            <span>{inline}</span>
            {isLastLine && trailingCursor && <span className={styles.streamCursor}>▎</span>}
          </div>
        )
      })}
    </>
  )
}

// While streaming, if the cursor stops in the middle of a card marker (the closing marker has not arrived yet),
// cut back to where the marker starts so an unclosed  "@@RECORD_CARD@@{json…"  source fragment is never shown;
// once the marker closes, the whole card appears with its animation (works for relationship and decision cards)
function clipIncompleteCard(text: string): string {
  const rec = text.lastIndexOf('@@RECORD_CARD@@')
  const dec = text.lastIndexOf('@@DECISION_CARD@@')
  const openIdx = Math.max(rec, dec)
  if (openIdx === -1) return text
  const closeTag = dec > rec ? '@@/DECISION_CARD@@' : '@@/RECORD_CARD@@'
  const closeIdx = text.indexOf(closeTag, openIdx)
  return closeIdx === -1 ? text.slice(0, openIdx) : text
}

// Base typing speed (short text plays character by character at this pace, keeping a natural "typing" feel)
const STREAM_BASE_CHARS_PER_SEC = 45
// Target total playback time for long text: however long it is, aim to finish within this time so long replies do not take 10-20 seconds
const STREAM_TARGET_MAX_MS = 3500
const CARD_STAGGER_MS = 140

// Actual speed: short text uses the base speed; long text derives a faster speed from the "target total time",
// so the total never exceeds STREAM_TARGET_MAX_MS while short sentences still feel typed
function revealCharsPerSec(tokenCount: number): number {
  return Math.max(STREAM_BASE_CHARS_PER_SEC, (tokenCount / STREAM_TARGET_MAX_MS) * 1000)
}

// The typewriter's "progress unit": plain text counts by character, and one complete relationship card counts as one unit,
// so a card is not timed by the character count of its JSON (which could take seconds to "read" before showing),
// but pops in as a whole when the text reaches it
type RevealToken =
  | { kind: 'char'; ch: string }
  | { kind: 'card'; data: RecordCardData }
  | { kind: 'decisionCard'; data: DecisionCardData }

function buildRevealTokens(content: string): RevealToken[] {
  const trimmed = clipIncompleteCard(content)
  const tokens: RevealToken[] = []
  for (const part of parseContentParts(trimmed)) {
    if (part.kind === 'card') {
      tokens.push({ kind: 'card', data: part.data })
    } else if (part.kind === 'decisionCard') {
      tokens.push({ kind: 'decisionCard', data: part.data })
    } else {
      for (const ch of part.text) tokens.push({ kind: 'char', ch })
    }
  }
  return tokens
}

function tokensToParts(tokens: RevealToken[], visibleCount: number): ContentPart[] {
  const parts: ContentPart[] = []
  let buf = ''
  for (let i = 0; i < visibleCount; i++) {
    const t = tokens[i]
    if (t.kind === 'char') {
      buf += t.ch
    } else {
      if (buf) { parts.push({ kind: 'text', text: buf }); buf = '' }
      parts.push(t.kind === 'decisionCard' ? { kind: 'decisionCard', data: t.data } : { kind: 'card', data: t.data })
    }
  }
  if (buf) parts.push({ kind: 'text', text: buf })
  return parts
}

function StreamingText({ content, isStreaming, onCopy }: { content: string; isStreaming: boolean; onCopy: (content: string) => void }) {
  const router = useRouter()
  const tokens = useMemo(() => buildRevealTokens(content), [content])
  const [visibleCount, setVisibleCount] = useState(0)
  const visibleRef = useRef(0)
  const rafRef = useRef(0)
  const lastTsRef = useRef(0)
  const carryRef = useRef(0)

  useEffect(() => {
    if (visibleRef.current > tokens.length) {
      visibleRef.current = tokens.length
      setVisibleCount(tokens.length)
    }
  }, [tokens.length])

  useEffect(() => {
    if (visibleRef.current >= tokens.length || rafRef.current) return

    lastTsRef.current = 0
    const charsPerSec = revealCharsPerSec(tokens.length)
    const step = (ts: number) => {
      if (!lastTsRef.current) lastTsRef.current = ts
      const dt = ts - lastTsRef.current
      lastTsRef.current = ts
      carryRef.current += (dt / 1000) * charsPerSec
      let add = Math.floor(carryRef.current)
      if (add > 0) {
        carryRef.current -= add
        let next = visibleRef.current
        while (add > 0 && next < tokens.length) {
          next += 1
          add -= 1
        }
        // Cards do not use the per-character pace: a complete card right after is released together instead of waiting for its characters
        while (next < tokens.length && tokens[next].kind !== 'char') next += 1
        visibleRef.current = next
        setVisibleCount(next)
      }
      rafRef.current = visibleRef.current < tokens.length ? requestAnimationFrame(step) : 0
    }
    rafRef.current = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
  }, [tokens.length])

  useEffect(() => {
    if (!isStreaming && visibleRef.current < tokens.length) {
      visibleRef.current = tokens.length
      setVisibleCount(tokens.length)
    }
  }, [isStreaming, tokens.length])

  const parts = tokensToParts(tokens, visibleCount)
  let cardIndex = 0
  const showCursor = isStreaming && visibleCount < tokens.length
  const lastTextPartIndex = showCursor
    ? parts.reduce((acc, p, i) => (p.kind === 'text' ? i : acc), -1)
    : -1

  return (
    <div>
      {parts.map((part, i) =>
        part.kind === 'card' ? (
          <RecordCard
            key={i}
            data={part.data}
            onCopy={onCopy}
            style={{ animationDelay: `${cardIndex++ * CARD_STAGGER_MS}ms` }}
          />
        ) : part.kind === 'decisionCard' ? (
          <DecisionCard
            key={i}
            data={part.data}
            onCopy={onCopy}
            style={{ animationDelay: `${cardIndex++ * CARD_STAGGER_MS}ms` }}
          />
        ) : (
          <FormattedText
            key={i}
            text={part.text}
            onNavigate={href => router.push(href)}
            trailingCursor={i === lastTextPartIndex}
          />
        ),
      )}
      {showCursor && lastTextPartIndex === -1 && <span className={styles.streamCursor}>▎</span>}
    </div>
  )
}

function getThinkingStepIcon(step: string): 'search' | 'book' | null {
  if (/knowledge base/i.test(step)) return 'book'
  if (/(relationship base).*matching candidates|matching candidates.*(relationship base)/i.test(step)) return 'search'
  return null
}

function ThinkingStepList({ steps, activeIsPulsing }: { steps: string[]; activeIsPulsing: boolean }) {
  return (
    <div className={styles.thoughtStepList}>
      {steps.map((step, i) => {
        const isLast = i === steps.length - 1
        const isActive = activeIsPulsing && isLast
        const icon = getThinkingStepIcon(step)
        return (
          <div key={i} className={styles.thoughtStepRow}>
            <div className={styles.thoughtStepRail}>
              {icon === 'search' ? (
                <MagnifyingGlass
                  size={13}
                  weight="bold"
                  className={`${styles.thoughtStepIcon} ${isActive ? styles.thoughtStepIconActive : ''}`}
                />
              ) : icon === 'book' ? (
                <Book
                  size={13}
                  weight="bold"
                  className={`${styles.thoughtStepIcon} ${isActive ? styles.thoughtStepIconActive : ''}`}
                />
              ) : (
                <span className={isActive ? styles.thoughtStepDotActive : styles.thoughtStepDotDone} />
              )}
              {!isLast && <span className={styles.thoughtStepConnector} />}
            </div>
            <div className={isActive ? styles.thoughtStepTextActive : styles.thoughtStepText}>{step}</div>
          </div>
        )
      })}
    </div>
  )
}

const STEP_REVEAL_INTERVAL_MS = 400

function ThinkingTimer({
  startedAt,
  steps,
  callingDecision,
}: {
  startedAt: number
  steps: string[]
  callingDecision: boolean
}) {
  const [elapsed, setElapsed] = useState(0)
  const [revealedCount, setRevealedCount] = useState(0)

  useEffect(() => {
    const tick = () => setElapsed(Math.round((Date.now() - startedAt) / 1000))
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [startedAt])

  // Even if the backend returns several thinking steps at once, reveal them one at a time at a fixed pace,
  // so the "previous step -> next step" progression stays visible
  useEffect(() => {
    if (revealedCount >= steps.length) return
    const delay = revealedCount === 0 ? 0 : STEP_REVEAL_INTERVAL_MS
    const id = window.setTimeout(() => setRevealedCount(c => c + 1), delay)
    return () => window.clearTimeout(id)
  }, [steps.length, revealedCount])

  const visibleSteps = steps.slice(0, revealedCount)

  return (
    <div>
      <div className={styles.thinkingLabel}>
        <span className={styles.thinkingShimmerText}>Thinking</span>
        <span className={styles.thinkingTime}>{elapsed}s</span>
      </div>
      {callingDecision && (
        <div className={styles.thinkingLabel}>
          <OpenAiLogo size={15} weight="bold" className={styles.decisionAtomIcon} />
          <span className={styles.decisionShimmerText}>Orbit decision agent running</span>
        </div>
      )}
      {visibleSteps.length > 0 && <ThinkingStepList steps={visibleSteps} activeIsPulsing />}
    </div>
  )
}

function ThoughtHeader({ duration, steps }: { duration: number; steps?: string[] }) {
  // Once thinking is done it collapses by default; it expands only when the user clicks to view the steps
  const [open, setOpen] = useState(false)

  return (
    <div className={styles.thoughtWrap}>
      <button type="button" className={styles.thoughtHeader} onClick={() => setOpen(v => !v)}>
        Thought for {duration}s
        <span className={`${styles.thoughtChevron} ${open ? styles.thoughtChevronOpen : ''}`}>›</span>
      </button>
      {open && steps && steps.length > 0 && <ThinkingStepList steps={steps} activeIsPulsing={false} />}
    </div>
  )
}

function MobileMessageList({
  messages,
  isLoading,
  streamingId,
  thinkingStartedAt,
  liveSteps,
  isCallingDecision,
  sessionTime,
  showNewChatHint,
  onCopy,
  onRegenerate,
  onNewChat,
  onDismissHint,
}: {
  messages: MobileChatMessage[]
  isLoading: boolean
  streamingId: string | null
  thinkingStartedAt: number | null
  liveSteps: string[]
  isCallingDecision: boolean
  sessionTime: string
  showNewChatHint: boolean
  onCopy: (content: string) => void
  onRegenerate: (messageId: string) => void
  onNewChat: () => void
  onDismissHint: () => void
}) {
  const listRef = useRef<HTMLDivElement | null>(null)
  const lastMessageIdRef = useRef<string | null>(null)
  const shouldFollowOutputRef = useRef(true)
  const isAutoScrollingRef = useRef(false)
  const scrollFrameRef = useRef<number | null>(null)
  const [showScrollButton, setShowScrollButton] = useState(false)

  const isNearBottom = useCallback(() => {
    const list = listRef.current
    if (!list) return true
    return list.scrollHeight - list.scrollTop - list.clientHeight < 120
  }, [])

  const scrollToListBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    if (scrollFrameRef.current != null) {
      window.cancelAnimationFrame(scrollFrameRef.current)
    }
    scrollFrameRef.current = window.requestAnimationFrame(() => {
      const list = listRef.current
      scrollFrameRef.current = null
      if (!list) return
      isAutoScrollingRef.current = true
      list.scrollTo({ top: list.scrollHeight, behavior })
      setShowScrollButton(false)
      window.setTimeout(() => {
        if (isNearBottom()) {
          isAutoScrollingRef.current = false
        }
      }, behavior === 'smooth' ? 420 : 0)
    })
  }, [isNearBottom])

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const lastMessage = messages[messages.length - 1]
    const isNewMessage = !!lastMessage && lastMessage.id !== lastMessageIdRef.current
    lastMessageIdRef.current = lastMessage ? lastMessage.id : null

    if (isNewMessage && lastMessage.role === 'user') {
      shouldFollowOutputRef.current = true
      scrollToListBottom()
      return
    }

    const shouldFollowOutput = shouldFollowOutputRef.current || isNearBottom()
    if ((isLoading || streamingId) && shouldFollowOutput) {
      shouldFollowOutputRef.current = true
      scrollToListBottom()
      return
    }

    if (isNearBottom()) {
      shouldFollowOutputRef.current = true
      scrollToListBottom()
      setShowScrollButton(false)
    }
  }, [messages, isLoading, streamingId, thinkingStartedAt, liveSteps.length, isCallingDecision, isNearBottom, scrollToListBottom])

  useEffect(() => {
    return () => {
      if (scrollFrameRef.current != null) {
        window.cancelAnimationFrame(scrollFrameRef.current)
      }
    }
  }, [])

  const scrollToBottom = () => {
    shouldFollowOutputRef.current = true
    scrollToListBottom()
  }

  return (
    <>
      <div
        ref={listRef}
        className={styles.messageList}
        aria-live="polite"
        onScroll={() => {
          const nearBottom = isNearBottom()
          if (isAutoScrollingRef.current) {
            if (nearBottom) isAutoScrollingRef.current = false
            setShowScrollButton(false)
            return
          }
          shouldFollowOutputRef.current = nearBottom
          setShowScrollButton(!nearBottom)
        }}
      >
      <div className={styles.sessionTimestamp}>{sessionTime}</div>
      {messages.map(message => (
        <div
          key={message.id}
          data-message-id={message.id}
          className={`${styles.messageRow} ${message.role === 'user' ? styles.messageRowUser : ''}`}
        >
          {message.role === 'user' ? (
            <div className={styles.userBubble}>{message.content}</div>
          ) : (
            <div className={styles.aiBlock}>
              {message.thinkingDuration != null && message.thinkingDuration > 0 && (
                <ThoughtHeader duration={message.thinkingDuration} steps={message.thinkingSteps} />
              )}
              <div className={styles.aiText}>
                <StreamingText content={message.content} isStreaming={message.id === streamingId} onCopy={onCopy} />
              </div>
              {message.id !== streamingId && message.content && (
                <div className={styles.aiActions}>
                  <button
                    type="button"
                    className={styles.aiActionBtn}
                    onClick={() => onCopy(contentToPlainText(message.content))}
                    aria-label="Copy"
                  >
                    <Copy size={16} weight="regular" />
                  </button>
                  <button
                    type="button"
                    className={styles.aiActionBtn}
                    onClick={() => onRegenerate(message.id)}
                    aria-label="Regenerate"
                  >
                    <ArrowClockwise size={16} weight="regular" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ))}

      {isLoading && thinkingStartedAt && (
        <div className={`${styles.messageRow} ${styles.typingRow}`}>
          <ThinkingTimer
            key={thinkingStartedAt}
            startedAt={thinkingStartedAt}
            steps={liveSteps}
            callingDecision={isCallingDecision}
          />
        </div>
      )}

      {showNewChatHint && !isLoading && (
        <div className={styles.newChatHint}>
          <span className={styles.newChatHintText}>That's quite a long chat. Want to switch topics?</span>
          <button type="button" className={styles.newChatHintAction} onClick={onNewChat}>Start a new chat</button>
          <button
            type="button"
            className={styles.newChatHintDismiss}
            onClick={onDismissHint}
            aria-label="Dismiss hint"
          >
            ×
          </button>
        </div>
      )}
      </div>
      {showScrollButton && (
        <button
          type="button"
          className={styles.scrollToBottomBtn}
          onClick={scrollToBottom}
          aria-label="Back to bottom"
        >
          <ArrowDown size={18} weight="bold" />
        </button>
      )}
    </>
  )
}

function HistoryDrawer({
  open,
  chats,
  activeChatId,
  onClose,
  onSelect,
  onDelete,
}: {
  open: boolean
  chats: MobileChatHistoryItem[]
  activeChatId: string | null
  onClose: () => void
  onSelect: (chat: MobileChatHistoryItem) => void
  onDelete: (chat: MobileChatHistoryItem) => void
}) {
  return (
    <aside className={`${styles.historyDrawer} ${open ? styles.historyDrawerOpen : ''}`} aria-hidden={!open}>
      <div className={styles.historyHeader}>
        <div className={styles.historyTitle}>Chat history</div>
        <button type="button" className={styles.historyCloseBtn} onClick={onClose} aria-label="Close history">
          <X size={18} weight="regular" />
        </button>
      </div>

      {chats.length === 0 ? (
        <div className={styles.historyEmpty}>No chat history yet</div>
      ) : (
        <div className={styles.historyList}>
          {chats.map(chat => (
            <div
              key={chat.id}
              className={`${styles.historyItem} ${chat.id === activeChatId ? styles.historyItemActive : ''}`}
            >
              <button type="button" className={styles.historyItemOpenBtn} onClick={() => onSelect(chat)}>
                <span className={styles.historyItemMain}>
                  <span className={styles.historyItemTitle}>{chat.title || 'New chat'}</span>
                  <span className={styles.historyItemSummary}>{makeQuestionSummary(chat.firstQuestion)}</span>
                </span>
              </button>
              <span className={styles.historyItemSide}>
                <span className={styles.historyItemTime}>{formatHistoryTime(chat.updatedAt)}</span>
                <button
                  type="button"
                  className={styles.historyDeleteBtn}
                  aria-label="Delete chat"
                  onClick={() => onDelete(chat)}
                >
                  <Trash size={15} weight="regular" />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </aside>
  )
}

export default function MobileAssistant() {
  const { user } = useAuth()
  const ownerKey = useMemo(() => makeOwnerKey(user?.id), [user?.id])
  const [messages, setMessages] = useState<MobileChatMessage[]>(() => getInitialMessages())
  const [isLoading, setIsLoading] = useState(false)
  const [isInputFocused, setIsInputFocused] = useState(false)
  const [inputValue, setInputValue] = useState('')
  const [streamingId, setStreamingId] = useState<string | null>(null)
  const [thinkingStartedAt, setThinkingStartedAt] = useState<number | null>(null)
  const [liveSteps, setLiveSteps] = useState<string[]>([])
  const [isCallingDecision, setIsCallingDecision] = useState(false)
  const [copied, setCopied] = useState(false)
  const [hintDismissed, setHintDismissed] = useState(false)
  const [sessionTime, setSessionTime] = useState(() => formatSessionTime(new Date()))
  const [historyItems, setHistoryItems] = useState<MobileChatHistoryItem[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [activeChatMeta, setActiveChatMeta] = useState<{
    id: string
    sessionId: string
    title: string
    firstQuestion: string
    createdAt: number
  } | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const idRef = useRef(0)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const chatGenerationRef = useRef(0)
  const activeChatMetaRef = useRef<typeof activeChatMeta>(null)
  const skipNextPersistRef = useRef(false)

  useEffect(() => {
    activeChatMetaRef.current = activeChatMeta
  }, [activeChatMeta])

  const refreshHistory = useCallback(async (key: string) => {
    await pruneChats(key)
    const chats = await getChatsForOwner(key)
    setHistoryItems(chats)
    return chats
  }, [])

  const loadStoredChat = useCallback((chat: MobileChatHistoryItem) => {
    chatGenerationRef.current += 1
    abortRef.current?.abort()
    skipNextPersistRef.current = true
    setActiveChatMeta({
      id: chat.id,
      sessionId: chat.sessionId,
      title: chat.title,
      firstQuestion: chat.firstQuestion,
      createdAt: chat.createdAt,
    })
    setMessages([...getInitialMessages(user?.displayName), ...(chat.messages as MobileChatMessage[])])
    setSessionTime(formatSessionTime(new Date(chat.createdAt)))
    setIsLoading(false)
    setStreamingId(null)
    setThinkingStartedAt(null)
    setLiveSteps([])
    setIsCallingDecision(false)
    setInputValue('')
    setIsInputFocused(false)
    setHintDismissed(false)
    textareaRef.current?.blur()
  }, [user?.displayName])

  useEffect(() => {
    if (!ownerKey) return
    let cancelled = false
    ;(async () => {
      await pruneChats(ownerKey)
      const latest = await getLatestChat(ownerKey)
      if (cancelled) return
      const chats = await getChatsForOwner(ownerKey)
      if (cancelled) return
      setHistoryItems(chats)
      if (latest) {
        loadStoredChat(latest)
      } else {
        setActiveChatMeta(null)
        setMessages(getInitialMessages(user?.displayName))
        setSessionTime(formatSessionTime(new Date()))
      }
    })()
    return () => { cancelled = true }
  }, [ownerKey, user?.displayName, loadStoredChat])

  useEffect(() => {
    if (!user) return
    setMessages(curr => {
      if (curr.length === 1 && curr[0].id === 'welcome') {
        return getInitialMessages(user.displayName)
      }
      return curr
    })
  }, [user])

  useEffect(() => {
    if (!ownerKey || !activeChatMeta) return
    const storedMessages = toStoredMessages(messages)
    if (!storedMessages.some(message => message.role === 'user')) return

    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false
      return
    }

    const timer = window.setTimeout(() => {
      const now = Date.now()
      const chat: MobileChatHistoryItem = {
        ...activeChatMeta,
        ownerKey,
        messages: storedMessages,
        updatedAt: now,
        expiresAt: chatExpiresAt(now),
      }
      void upsertChat(chat).then(() => refreshHistory(ownerKey))
    }, 260)

    return () => window.clearTimeout(timer)
  }, [messages, activeChatMeta, ownerKey, refreshHistory])

  useEffect(() => {
    return () => { abortRef.current?.abort() }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const viewport = window.visualViewport
    let frame = 0
    const timers: number[] = []
    let currentKeyboardInset = 0

    let layoutHeight = Math.max(
      window.innerHeight,
      root.clientHeight,
      Math.round((viewport?.height ?? 0) + (viewport?.offsetTop ?? 0)),
    )

    const isTextInputActive = () => {
      const el = document.activeElement
      return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
    }

    const syncKeyboard = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        const visualHeight = Math.round(viewport?.height ?? window.innerHeight)
        const visualOffsetTop = Math.round(viewport?.offsetTop ?? 0)
        const visualBottom = visualHeight + visualOffsetTop
        const active = isTextInputActive()
        const open = active && layoutHeight - visualBottom > 80

        root.style.setProperty('--mobile-keyboard-transition', active ? '0ms' : '180ms')

        if (!open) {
          layoutHeight = Math.max(layoutHeight, window.innerHeight, root.clientHeight, visualBottom)
        }

        const keyboardInset = open
          ? Math.min(Math.max(0, layoutHeight - visualBottom), Math.round(layoutHeight * 0.55))
          : 0

        currentKeyboardInset = open ? Math.max(currentKeyboardInset, keyboardInset) : 0
        root.style.setProperty('--mobile-keyboard-inset', `${currentKeyboardInset}px`)
      })
    }

    const syncAfterFocusChange = () => {
      syncKeyboard()
      timers.push(window.setTimeout(syncKeyboard, 100))
      timers.push(window.setTimeout(syncKeyboard, 350))
    }

    syncKeyboard()
    viewport?.addEventListener('resize', syncKeyboard)
    viewport?.addEventListener('scroll', syncKeyboard)
    window.addEventListener('resize', syncKeyboard)
    window.addEventListener('orientationchange', syncAfterFocusChange)
    document.addEventListener('focusin', syncAfterFocusChange)
    document.addEventListener('focusout', syncAfterFocusChange)

    return () => {
      window.cancelAnimationFrame(frame)
      timers.forEach(timer => window.clearTimeout(timer))
      viewport?.removeEventListener('resize', syncKeyboard)
      viewport?.removeEventListener('scroll', syncKeyboard)
      window.removeEventListener('resize', syncKeyboard)
      window.removeEventListener('orientationchange', syncAfterFocusChange)
      document.removeEventListener('focusin', syncAfterFocusChange)
      document.removeEventListener('focusout', syncAfterFocusChange)
      root.style.removeProperty('--mobile-keyboard-transition')
      root.style.removeProperty('--mobile-keyboard-inset')
    }
  }, [])

  const sendMessage = useCallback(async (content: string) => {
    const trimmedContent = content.trim()
    if (!trimmedContent || isLoading) return
    abortRef.current?.abort()

    let currentMeta = activeChatMetaRef.current
    if (!currentMeta) {
      const now = Date.now()
      currentMeta = {
        id: makeHistoryId(),
        sessionId: createSessionId(),
        title: makeChatTitle(trimmedContent),
        firstQuestion: trimmedContent,
        createdAt: now,
      }
      activeChatMetaRef.current = currentMeta
      setActiveChatMeta(currentMeta)
      setSessionTime(formatSessionTime(new Date(now)))
    }

    // Track this conversation's "generation": if the user clicks "New chat" during the request, the generation changes,
    // so any late streaming callback knows it is stale and does not write into a conversation that has been cleared
    const generation = chatGenerationRef.current
    const isStale = () => chatGenerationRef.current !== generation

    const userMsg: MobileChatMessage = {
      id: `u-${Date.now()}-${idRef.current++}`,
      role: 'user',
      content: trimmedContent,
    }
    setMessages(prev => [...prev, userMsg])
    setIsLoading(true)
    const thinkStart = Date.now()
    setThinkingStartedAt(thinkStart)
    setLiveSteps([])
    setIsCallingDecision(false)

    const assistantId = `a-${Date.now()}-${idRef.current++}`
    const controller = new AbortController()
    abortRef.current = controller
    let revealTimer: number | null = null
    let cancelled = false
    let streamEnded = false

    // If the reply fully arrives within the minimum thinking display time, revealAssistant is deferred by setTimeout,
    // by which point the while loop has ended and cannot clear streamingId again, so a fallback timer handles it here,
    // otherwise that message's "copy / regenerate" icons would never appear
    const scheduleStreamingClear = (text: string) => {
      // Aligned with the actual animation time: the total is always ≤ STREAM_TARGET_MAX_MS; use the same measure plus a buffer,
      // so streamingId is cleared only after the animation finishes; otherwise clearing triggers a "dump the remaining text at once dump"
      const durationMs = Math.min(
        STREAM_TARGET_MAX_MS + 300,
        Math.max(400, (text.length / STREAM_BASE_CHARS_PER_SEC) * 1000 + 300),
      )
      window.setTimeout(() => {
        setStreamingId(prev => (prev === assistantId ? null : prev))
      }, durationMs)
    }

    try {
      const recentContext = [...messages, userMsg]
        .filter(m => m.id !== 'welcome')
        .slice(-(MAX_CONTEXT_PAIRS * 2))
        .map(m => ({ role: m.role, content: m.content }))

      // Query state carried by the previous AI reply: used for paging ("more") and incremental follow-ups this turn
      const prevTurn = [...messages].reverse().find(m => m.role === 'assistant' && m.turnState)?.turnState

      const res = await fetch('/api/ai/mobile-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmedContent,
          context: recentContext.slice(0, -1),
          sessionId: currentMeta.sessionId,
          prevTurn,
        }),
        signal: controller.signal,
      })

      if (!res.ok) {
        const err = await res.json().catch(() => null)
        throw new Error(err?.error || `Request failed (${res.status})`)
      }

      const reader = res.body?.getReader()
      if (!reader) throw new Error('Cannot read the response')

      const decoder = new TextDecoder()
      let accumulated = ''
      let assistantCreated = false
      let revealScheduled = false
      const steps: string[] = []
      let lastStepAt: number | null = null
      let capturedTurnState: ChatTurnState | undefined

      const revealAssistant = () => {
        if (cancelled || controller.signal.aborted || assistantCreated || isStale()) return
        assistantCreated = true
        const thinkDuration = Math.round((Date.now() - thinkStart) / 1000)
        setMessages(prev => [
          ...prev,
          { id: assistantId, role: 'assistant', content: accumulated, thinkingDuration: thinkDuration, thinkingSteps: steps.slice(), turnState: capturedTurnState },
        ])
        setStreamingId(assistantId)
        setThinkingStartedAt(null)
        setLiveSteps([])
        setIsCallingDecision(false)
        setIsLoading(false)
        if (streamEnded) scheduleStreamingClear(accumulated)
      }

      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (isStale()) return
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const parsed = JSON.parse(line.slice(6))
            if ('thinkStep' in parsed) {
              steps.push(String(parsed.thinkStep))
              setLiveSteps(steps.slice())
              lastStepAt = Date.now()
            } else if ('callingDecision' in parsed) {
              setIsCallingDecision(true)
            } else if ('turnState' in parsed) {
              // The backend sends the query state before the body: hold it, attach it when the assistant message is created, or patch it on if already created
              capturedTurnState = parsed.turnState
              if (assistantCreated) {
                setMessages(prev => prev.map(m => m.id === assistantId ? { ...m, turnState: capturedTurnState } : m))
              }
            } else if ('text' in parsed) {
              accumulated += parsed.text
              if (!assistantCreated) {
                if (!revealScheduled) {
                  revealScheduled = true
                  const elapsed = lastStepAt ? Date.now() - lastStepAt : 0
                  const delay = steps.length ? Math.max(0, MIN_THINKING_DISPLAY_MS - elapsed) : 0
                  if (delay > 0) revealTimer = window.setTimeout(revealAssistant, delay)
                  else revealAssistant()
                }
              } else {
                const snapshot = accumulated
                setMessages(prev =>
                  prev.map(m => m.id === assistantId ? { ...m, content: snapshot } : m),
                )
              }
            } else if ('error' in parsed) {
              throw new Error(parsed.error)
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue
            throw e
          }
        }
      }
      streamEnded = true

      if (isStale()) return

      if (!accumulated) {
        // No reply content at all: skip the minimum display time, end the thinking state and show a fallback message
        if (revealTimer) window.clearTimeout(revealTimer)
        setThinkingStartedAt(null)
        setLiveSteps([])
        setIsCallingDecision(false)
        setIsLoading(false)
        if (!assistantCreated) {
          setMessages(prev => [...prev, { id: assistantId, role: 'assistant', content: 'Sorry, no reply was received. Try again later.' }])
        } else {
          setMessages(prev =>
            prev.map(m => m.id === assistantId ? { ...m, content: 'Sorry, no reply was received. Try again later.' } : m),
          )
        }
      } else if (assistantCreated) {
        // The server sends almost the whole reply at once (no real token streaming),
        // so the typewriter effect is played by the client at its own characters-per-second pace; streamingId cannot be cleared right away,
        // otherwise isStreaming turns off as soon as content arrives and the animation is cut short into "the whole reply appearing at once"
        scheduleStreamingClear(accumulated)
      }
      // If assistantCreated is still false but there is content, the minimum display timer has not fired yet;
      // let it trigger revealAssistant naturally; the thinking state (including its text) stays visible meanwhile
    } catch (error) {
      cancelled = true
      if (revealTimer) window.clearTimeout(revealTimer)
      if (error instanceof DOMException && error.name === 'AbortError') return
      if (isStale()) return
      const errText = error instanceof Error ? error.message : 'Network error. Try again later.'
      setLiveSteps([])
      setIsCallingDecision(false)
      setMessages(prev => {
        const has = prev.some(m => m.id === assistantId)
        if (has) return prev.map(m => m.id === assistantId ? { ...m, content: `⚠ ${errText}` } : m)
        return [...prev, { id: assistantId, role: 'assistant', content: `⚠ ${errText}` }]
      })
      setStreamingId(null)
      setThinkingStartedAt(null)
      setIsLoading(false)
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }, [messages, isLoading])

  const handleCopy = useCallback((content: string) => {
    navigator.clipboard.writeText(content).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }).catch(() => {})
  }, [])

  const startNewChat = useCallback(() => {
    chatGenerationRef.current += 1
    abortRef.current?.abort()
    activeChatMetaRef.current = null
    setActiveChatMeta(null)
    setMessages(getInitialMessages(user?.displayName))
    setSessionTime(formatSessionTime(new Date()))
    setIsLoading(false)
    setStreamingId(null)
    setThinkingStartedAt(null)
    setLiveSteps([])
    setIsCallingDecision(false)
    setInputValue('')
    setIsInputFocused(false)
    setHintDismissed(false)
    setHistoryOpen(false)
    textareaRef.current?.blur()
  }, [user])

  const stopGenerating = useCallback(() => {
    chatGenerationRef.current += 1
    abortRef.current?.abort()
    setIsLoading(false)
    setStreamingId(null)
    setThinkingStartedAt(null)
    setLiveSteps([])
    setIsCallingDecision(false)
  }, [])

  const handleRegenerate = useCallback((messageId: string) => {
    const idx = messages.findIndex(m => m.id === messageId)
    if (idx < 1) return
    let userIdx = idx - 1
    while (userIdx >= 0 && messages[userIdx].role !== 'user') userIdx--
    if (userIdx < 0) return
    const userContent = messages[userIdx].content
    setMessages(prev => prev.slice(0, idx))
    sendMessage(userContent)
  }, [messages, sendMessage])

  const handleOpenHistory = useCallback(() => {
    if (ownerKey) void refreshHistory(ownerKey)
    setHistoryOpen(true)
  }, [ownerKey, refreshHistory])

  const handleSelectHistory = useCallback((chat: MobileChatHistoryItem) => {
    if (chat.id === activeChatMetaRef.current?.id) {
      setHistoryOpen(false)
      return
    }
    loadStoredChat(chat)
    setHistoryOpen(false)
  }, [loadStoredChat])

  const handleDeleteHistory = useCallback(async (chat: MobileChatHistoryItem) => {
    if (!ownerKey) return
    const ok = window.confirm(`Delete "${chat.title || 'New chat'}"? This cannot be undone.`)
    if (!ok) return

    await deleteChat(chat.id)
    const chats = await refreshHistory(ownerKey)
    if (chat.id !== activeChatMetaRef.current?.id) return

    const next = chats.find(item => item.id !== chat.id) || null
    if (next) {
      loadStoredChat(next)
    } else {
      activeChatMetaRef.current = null
      setActiveChatMeta(null)
      setMessages(getInitialMessages(user?.displayName))
      setSessionTime(formatSessionTime(new Date()))
      setHistoryOpen(false)
    }
  }, [loadStoredChat, ownerKey, refreshHistory, user?.displayName])

  const conversation = messages.filter(m => m.id !== 'welcome')
  const hasConversation = conversation.length > 0
  const turnCount = conversation.filter(m => m.role === 'user').length
  const showNewChatHint = turnCount >= NEW_CHAT_HINT_TURNS && !hintDismissed

  return (
    <>
    <div className={styles.backdropBase} aria-hidden="true" />
    <div className={styles.backdrop} aria-hidden="true" />
    {historyOpen && <button type="button" className={styles.historyScrim} onClick={() => setHistoryOpen(false)} aria-label="Close history" />}
    <HistoryDrawer
      open={historyOpen}
      chats={historyItems}
      activeChatId={activeChatMeta?.id || null}
      onClose={() => setHistoryOpen(false)}
      onSelect={handleSelectHistory}
      onDelete={handleDeleteHistory}
    />
    <div className={`${styles.container} ${historyOpen ? styles.containerShifted : ''}`}>
      <div className={styles.topBar}>
          <button
            type="button"
            className={styles.topIconBtn}
            onClick={handleOpenHistory}
            aria-label="Open chat history"
          >
            <List size={21} weight="regular" />
          </button>
        {hasConversation ? (
          <button
            type="button"
            className={styles.topIconBtn}
            onClick={startNewChat}
            aria-label="New chat"
          >
            <FilePlus size={20} weight="regular" />
          </button>
        ) : (
          <span className={styles.topBarSpacer} aria-hidden="true" />
        )}
      </div>

      {copied && <div className={styles.toast}>Copied</div>}

      <div className={styles.contentArea}>
        {hasConversation ? (
          <MobileMessageList
            messages={conversation}
            isLoading={isLoading}
            streamingId={streamingId}
            thinkingStartedAt={thinkingStartedAt}
            liveSteps={liveSteps}
            isCallingDecision={isCallingDecision}
            sessionTime={sessionTime}
            showNewChatHint={showNewChatHint}
            onCopy={handleCopy}
            onRegenerate={handleRegenerate}
            onNewChat={startNewChat}
            onDismissHint={() => setHintDismissed(true)}
          />
        ) : (
          <div
            className={`${styles.welcomeSection} ${isInputFocused ? styles.welcomeSectionLifted : ''}`}
            aria-hidden={isInputFocused}
          >
            <AiWelcomeHero displayName={user?.displayName} />
          </div>
        )}
      </div>

      <div
        className={styles.inputArea}
        onFocusCapture={() => setIsInputFocused(true)}
        onBlurCapture={() => setIsInputFocused(false)}
      >
        <div className={styles.mobileInput}>
          <textarea
            ref={textareaRef}
            className={styles.mobileTextarea}
            rows={1}
            value={inputValue}
            onChange={e => {
              setInputValue(e.target.value)
              const ta = e.target
              ta.style.height = 'auto'
              ta.style.height = `${ta.scrollHeight}px`
            }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (inputValue.trim() && !isLoading) {
                  sendMessage(inputValue)
                  setInputValue('')
                  if (textareaRef.current) textareaRef.current.style.height = 'auto'
                }
              }
            }}
            placeholder="Ask a question"
            disabled={isLoading}
            enterKeyHint="send"
            aria-label="Message Orbit"
          />
          {isLoading ? (
            <button
              type="button"
              className={`${styles.sendBtn} ${styles.sendBtnVisible}`}
              onClick={stopGenerating}
              aria-label="Stop generating"
            >
              <span className={styles.stopIcon} />
            </button>
          ) : (
            <button
              type="button"
              className={`${styles.sendBtn} ${inputValue.trim() ? styles.sendBtnVisible : ''}`}
              onClick={() => {
                if (inputValue.trim()) {
                  sendMessage(inputValue)
                  setInputValue('')
                  if (textareaRef.current) textareaRef.current.style.height = 'auto'
                }
              }}
              disabled={!inputValue.trim()}
              aria-label="Send"
            >
              <ArrowUp size={20} weight="bold" />
            </button>
          )}
        </div>
        <div className={styles.disclaimer}>AI can make mistakes. Check important info.</div>
      </div>
    </div>
    </>
  )
}
