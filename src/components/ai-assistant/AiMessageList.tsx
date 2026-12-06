'use client';

import { Book, MagnifyingGlass, OpenAiLogo } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import RecordDetailModal from '@/components/RecordDetailModal';
import MdmMemberDetailModal, { type MemberAccountDetail } from '@/components/MdmMemberDetailModal';
import type { MdmMemberResult } from '@/components/MemberSearchDropdown';
import Toast from '@/components/Toast';
import { fetchUserDetail } from '@/lib/userDetail';
import styles from './OrbitAssistant.module.css';

// ── Types ──────────────────────────────────────────────────────────────────

type ChatTurnState = { kind: 'records'; filters: unknown; offset: number; total: number };

export type AiChatMessage = {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  thinkingDuration?: number;
  thinkingSteps?: string[];
  turnState?: ChatTurnState;
};

type AiMessageListProps = {
  messages: AiChatMessage[];
  isLoading: boolean;
  thinkingStartedAt?: number | null;
  liveSteps?: string[];
  callingDecision?: boolean;
  streamingId?: string | null;
};

// ── Card data types ────────────────────────────────────────────────────────

type RecordCardMaintainer = { id?: string; name: string; avatar?: string | null; email?: string | null };

type RecordCardData = {
  id?: number;
  org?: string;
  dept?: string;
  title?: string;
  region?: string;
  secondaryOrg?: string;
  city?: string;
  type?: string;
  target?: string;
  maintainers?: RecordCardMaintainer[];
};

type DecisionCardData = {
  id?: number;
  rank?: number;
  score?: number;
  org?: string;
  dept?: string;
  title?: string;
  type?: string;
  target?: string;
  reason?: string;
  use?: string;
  maintainers?: RecordCardMaintainer[];
};

type ContentPart =
  | { kind: 'text'; text: string }
  | { kind: 'card'; data: RecordCardData }
  | { kind: 'decisionCard'; data: DecisionCardData };

// ── Card parsing ───────────────────────────────────────────────────────────

const CARD_RE = /@@(RECORD|DECISION)_CARD@@([\s\S]*?)@@\/\1_CARD@@\n?/g;

function parseContentParts(text: string): ContentPart[] {
  const parts: ContentPart[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(CARD_RE)) {
    const index = match.index ?? 0;
    if (index > lastIndex) parts.push({ kind: 'text', text: text.slice(lastIndex, index) });
    try {
      const data = JSON.parse(match[2]);
      parts.push(match[1] === 'DECISION' ? { kind: 'decisionCard', data } : { kind: 'card', data });
    } catch {
      parts.push({ kind: 'text', text: match[0] });
    }
    lastIndex = index + match[0].length;
  }
  if (lastIndex < text.length) parts.push({ kind: 'text', text: text.slice(lastIndex) });

  const isCard = (p?: ContentPart) => p?.kind === 'card' || p?.kind === 'decisionCard';
  const trimmed = parts.map((part, i) => {
    if (part.kind !== 'text') return part;
    let t = part.text;
    if (isCard(parts[i + 1])) t = t.replace(/\s+$/, '');
    if (isCard(parts[i - 1])) t = t.replace(/^\s+/, '');
    return { ...part, text: t };
  });

  return trimmed.filter((part, i) => {
    if (part.kind !== 'text' || !/^\s*$/.test(part.text)) return true;
    return !(isCard(parts[i - 1]) || isCard(parts[i + 1]));
  });
}

function clipIncompleteCard(text: string): string {
  const rec = text.lastIndexOf('@@RECORD_CARD@@');
  const dec = text.lastIndexOf('@@DECISION_CARD@@');
  const openIdx = Math.max(rec, dec);
  if (openIdx === -1) return text;
  const closeTag = dec > rec ? '@@/DECISION_CARD@@' : '@@/RECORD_CARD@@';
  const closeIdx = text.indexOf(closeTag, openIdx);
  return closeIdx === -1 ? text.slice(0, openIdx) : text;
}

// ── Inline markdown rendering ──────────────────────────────────────────────

const INLINE_MARKDOWN_RE = /\*\*([^*]+)\*\*/g;

function renderInline(text: string, keyPrefix: string) {
  const parts: (string | JSX.Element)[] = [];
  let lastIndex = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE_MARKDOWN_RE)) {
    const index = match.index ?? 0;
    if (index > lastIndex) parts.push(text.slice(lastIndex, index));
    parts.push(<strong key={`${keyPrefix}-b-${key++}`}>{match[1]}</strong>);
    lastIndex = index + match[0].length;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

const BULLET_LINE_RE = /^[-•]\s+(.*)$/;

function FormattedText({
  text,
  trailingCursor,
}: {
  text: string;
  trailingCursor: boolean;
}) {
  const lines = text.split('\n');
  return (
    <>
      {lines.map((line, i) => {
        const isLastLine = i === lines.length - 1;
        const bulletMatch = line.match(BULLET_LINE_RE);
        const inline = renderInline(bulletMatch ? bulletMatch[1] : line, `${i}`);
        return (
          <div key={i} className={bulletMatch ? styles.bulletLine : styles.textLine}>
            {bulletMatch && <span className={styles.bulletMarker}>•</span>}
            <span>{inline}</span>
            {isLastLine && trailingCursor && <span className={styles.streamCursor}>▎</span>}
          </div>
        );
      })}
    </>
  );
}

// ── Shared maintainer pills ────────────────────────────────────────────────

type CardCallbacks = {
  onOpenRecord: (recordId: number) => void;
  onOpenMember: (maintainer: RecordCardMaintainer) => void;
};

function MaintainerPillGroup({
  maintainers,
  onOpenMember,
}: {
  maintainers: RecordCardMaintainer[];
  onOpenMember: (maintainer: RecordCardMaintainer) => void;
}) {
  return (
    <div className={styles.contactPillGroup}>
      {maintainers.map((m, i) => (
        <button
          key={`${m.id || m.name}-${i}`}
          type="button"
          className={styles.contactPill}
          disabled={!m.id}
          onClick={(event) => {
            event.stopPropagation();
            if (m.id) onOpenMember(m);
          }}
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
  );
}

// ── Record card component ──────────────────────────────────────────────────

function RecordCard({
  data,
  style,
  onOpenRecord,
  onOpenMember,
}: { data: RecordCardData; style?: CSSProperties } & CardCallbacks) {
  const subtitle = [data.dept, data.title].filter(Boolean).join(' ');
  const maintainers = (data.maintainers || []).filter(m => m && m.name);
  const recordId = data.id;
  return (
    <div
      className={`${styles.recordCard} ${recordId != null ? styles.cardClickable : ''}`}
      style={style}
      onDoubleClick={() => { if (recordId != null) onOpenRecord(recordId); }}
      title={recordId != null ? 'Double-click to view details' : undefined}
    >
      <div className={styles.recordCardOrg}>{data.org || '-'}</div>
      {subtitle && <div className={styles.recordCardSubtitle}>{subtitle}</div>}
      <div className={styles.recordCardMeta}>{data.region || '-'} | {data.secondaryOrg || '-'} | {data.city || '-'}</div>
      <div className={styles.recordCardTagRow}>
        {data.type && data.type !== '-' && <span className={styles.recordCardTag}>{data.type}</span>}
        {data.target && data.target !== '-' && <span className={styles.recordCardTag}>{data.target}</span>}
      </div>
      {maintainers.length > 0 && (
        <div className={styles.recordCardMaintainerRow}>
          <span className={styles.recordCardLabel}>Owner: </span>
          <MaintainerPillGroup maintainers={maintainers} onOpenMember={onOpenMember} />
        </div>
      )}
    </div>
  );
}

// ── Decision card component ────────────────────────────────────────────────

function scoreClass(score?: number): string {
  if (score == null) return styles.decisionScoreMid;
  if (score >= 85) return styles.decisionScoreHigh;
  if (score >= 70) return styles.decisionScoreMid;
  return styles.decisionScoreLow;
}

function rankClass(rank?: number): string {
  if (rank === 1) return styles.decisionRank1;
  if (rank === 2) return styles.decisionRank2;
  if (rank === 3) return styles.decisionRank3;
  return '';
}

function DecisionCard({
  data,
  style,
  onOpenRecord,
  onOpenMember,
}: { data: DecisionCardData; style?: CSSProperties } & CardCallbacks) {
  const subtitle = [data.dept, data.title].filter(Boolean).join(' · ');
  const maintainers = (data.maintainers || []).filter(m => m && m.name);
  const recordId = data.id;
  return (
    <div
      className={`${styles.decisionCard} ${recordId != null ? styles.cardClickable : ''}`}
      style={style}
      onDoubleClick={() => { if (recordId != null) onOpenRecord(recordId); }}
      title={recordId != null ? 'Double-click to view details' : undefined}
    >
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
          <span className={styles.recordCardLabel}>Owner: </span>
          <MaintainerPillGroup maintainers={maintainers} onOpenMember={onOpenMember} />
        </div>
      )}
    </div>
  );
}

// ── Streaming text with typewriter effect ──────────────────────────────────

const STREAM_BASE_CHARS_PER_SEC = 45;
const STREAM_TARGET_MAX_MS = 3500;
const CARD_STAGGER_MS = 140;

function revealCharsPerSec(tokenCount: number): number {
  return Math.max(STREAM_BASE_CHARS_PER_SEC, (tokenCount / STREAM_TARGET_MAX_MS) * 1000);
}

type RevealToken =
  | { kind: 'char'; ch: string }
  | { kind: 'card'; data: RecordCardData }
  | { kind: 'decisionCard'; data: DecisionCardData };

function buildRevealTokens(content: string): RevealToken[] {
  const trimmed = clipIncompleteCard(content);
  const tokens: RevealToken[] = [];
  for (const part of parseContentParts(trimmed)) {
    if (part.kind === 'card') {
      tokens.push({ kind: 'card', data: part.data });
    } else if (part.kind === 'decisionCard') {
      tokens.push({ kind: 'decisionCard', data: part.data });
    } else {
      for (const ch of part.text) tokens.push({ kind: 'char', ch });
    }
  }
  return tokens;
}

function tokensToParts(tokens: RevealToken[], visibleCount: number): ContentPart[] {
  const parts: ContentPart[] = [];
  let buf = '';
  for (let i = 0; i < visibleCount; i++) {
    const t = tokens[i];
    if (t.kind === 'char') {
      buf += t.ch;
    } else {
      if (buf) { parts.push({ kind: 'text', text: buf }); buf = ''; }
      parts.push(t.kind === 'decisionCard' ? { kind: 'decisionCard', data: t.data } : { kind: 'card', data: t.data });
    }
  }
  if (buf) parts.push({ kind: 'text', text: buf });
  return parts;
}

function StreamingText({
  content,
  isStreaming,
  onOpenRecord,
  onOpenMember,
}: { content: string; isStreaming: boolean } & CardCallbacks) {
  const tokens = useMemo(() => buildRevealTokens(content), [content]);
  const [visibleCount, setVisibleCount] = useState(0);
  const visibleRef = useRef(0);
  const rafRef = useRef(0);
  const lastTsRef = useRef(0);
  const carryRef = useRef(0);

  useEffect(() => {
    if (visibleRef.current > tokens.length) {
      visibleRef.current = tokens.length;
      setVisibleCount(tokens.length);
    }
  }, [tokens.length]);

  useEffect(() => {
    if (visibleRef.current >= tokens.length || rafRef.current) return;

    lastTsRef.current = 0;
    const charsPerSec = revealCharsPerSec(tokens.length);
    const step = (ts: number) => {
      if (!lastTsRef.current) lastTsRef.current = ts;
      const dt = ts - lastTsRef.current;
      lastTsRef.current = ts;
      carryRef.current += (dt / 1000) * charsPerSec;
      let add = Math.floor(carryRef.current);
      if (add > 0) {
        carryRef.current -= add;
        let next = visibleRef.current;
        while (add > 0 && next < tokens.length) {
          next += 1;
          add -= 1;
        }
        while (next < tokens.length && tokens[next].kind !== 'char') next += 1;
        visibleRef.current = next;
        setVisibleCount(next);
      }
      rafRef.current = visibleRef.current < tokens.length ? requestAnimationFrame(step) : 0;
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };
  }, [tokens.length]);

  useEffect(() => {
    if (!isStreaming && visibleRef.current < tokens.length) {
      visibleRef.current = tokens.length;
      setVisibleCount(tokens.length);
    }
  }, [isStreaming, tokens.length]);

  const parts = tokensToParts(tokens, visibleCount);
  let cardIndex = 0;
  const showCursor = isStreaming && visibleCount < tokens.length;
  const lastTextPartIndex = showCursor
    ? parts.reduce((acc, p, i) => (p.kind === 'text' ? i : acc), -1)
    : -1;

  return (
    <div>
      {parts.map((part, i) =>
        part.kind === 'card' ? (
          <RecordCard
            key={i}
            data={part.data}
            style={{ animationDelay: `${cardIndex++ * CARD_STAGGER_MS}ms` }}
            onOpenRecord={onOpenRecord}
            onOpenMember={onOpenMember}
          />
        ) : part.kind === 'decisionCard' ? (
          <DecisionCard
            key={i}
            data={part.data}
            style={{ animationDelay: `${cardIndex++ * CARD_STAGGER_MS}ms` }}
            onOpenRecord={onOpenRecord}
            onOpenMember={onOpenMember}
          />
        ) : (
          <FormattedText
            key={i}
            text={part.text}
            trailingCursor={i === lastTextPartIndex}
          />
        ),
      )}
      {showCursor && lastTextPartIndex === -1 && <span className={styles.streamCursor}>▎</span>}
    </div>
  );
}

// ── Thinking step list ─────────────────────────────────────────────────────

function getThinkingStepIcon(step: string): 'search' | 'book' | null {
  if (/knowledge base/.test(step)) return 'book';
  if (/(relationship base).*matching candidates|matching candidates.*(relationship base)/.test(step)) return 'search';
  return null;
}

function ThinkingStepList({ steps, activeIsPulsing }: { steps: string[]; activeIsPulsing: boolean }) {
  return (
    <div className={styles.thoughtStepList}>
      {steps.map((step, i) => {
        const isLast = i === steps.length - 1;
        const isActive = activeIsPulsing && isLast;
        const icon = getThinkingStepIcon(step);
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
        );
      })}
    </div>
  );
}

const STEP_REVEAL_INTERVAL_MS = 400;

function ThinkingTimer({
  startedAt,
  steps,
  callingDecision,
}: {
  startedAt: number;
  steps: string[];
  callingDecision: boolean;
}) {
  const [elapsed, setElapsed] = useState(0);
  const [revealedCount, setRevealedCount] = useState(0);

  useEffect(() => {
    const tick = () => setElapsed(Math.round((Date.now() - startedAt) / 1000));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  useEffect(() => {
    if (revealedCount >= steps.length) return;
    const delay = revealedCount === 0 ? 0 : STEP_REVEAL_INTERVAL_MS;
    const id = window.setTimeout(() => setRevealedCount(c => c + 1), delay);
    return () => window.clearTimeout(id);
  }, [steps.length, revealedCount]);

  const visibleSteps = steps.slice(0, revealedCount);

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
  );
}

function ThoughtHeader({ duration, steps }: { duration: number; steps?: string[] }) {
  const [open, setOpen] = useState(false);

  return (
    <div className={styles.thoughtWrap}>
      <button type="button" className={styles.thoughtHeader} onClick={() => setOpen(v => !v)}>
        Thought for {duration}s
        <span className={`${styles.thoughtChevron} ${open ? styles.thoughtChevronOpen : ''}`}>›</span>
      </button>
      {open && steps && steps.length > 0 && <ThinkingStepList steps={steps} activeIsPulsing={false} />}
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────

export default function AiMessageList({
  messages,
  isLoading,
  thinkingStartedAt,
  liveSteps = [],
  callingDecision = false,
  streamingId,
}: AiMessageListProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [detailRecordId, setDetailRecordId] = useState<number | null>(null);
  const [detailMember, setDetailMember] = useState<MdmMemberResult | null>(null);
  const [detailAccount, setDetailAccount] = useState<MemberAccountDetail | undefined>(undefined);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages, isLoading]);

  const handleOpenMember = async (maintainer: RecordCardMaintainer) => {
    if (!maintainer.id) return;
    const snapshot: MdmMemberResult = {
      id: maintainer.id,
      code: maintainer.id,
      sapEmployeeNumber: '',
      adDomainAccount: '',
      name: maintainer.name,
      companyEmail: maintainer.email || '',
      organization: '',
      organizationName: '',
      company: '',
      companyName: '',
      positionName: '',
      dutyName: '',
      avatar: maintainer.avatar || '',
      employeeStatusName: '',
      leaderName: '',
      mobilePhone: '',
      imUserId: '',
      isOrganLeader: false,
    };
    setDetailMember(snapshot);
    setDetailAccount(undefined);
    const result = await fetchUserDetail(maintainer.id);
    if (result) {
      setDetailMember(prev => (prev ? { ...prev, ...result.mdm } : prev));
      setDetailAccount(result.account);
    }
  };

  return (
    <div ref={listRef} className={styles.messageList} aria-live="polite">
      {messages.map((message) => (
        <div
          key={message.id}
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
                <StreamingText
                  content={message.content}
                  isStreaming={streamingId === message.id}
                  onOpenRecord={setDetailRecordId}
                  onOpenMember={handleOpenMember}
                />
              </div>
            </div>
          )}
        </div>
      ))}

      {isLoading && thinkingStartedAt && (
        <div className={`${styles.messageRow} ${styles.typingRow}`}>
          <ThinkingTimer
            startedAt={thinkingStartedAt}
            steps={liveSteps}
            callingDecision={callingDecision}
          />
        </div>
      )}

      {isLoading && !thinkingStartedAt && (
        <div className={`${styles.messageRow} ${styles.typingRow}`}>
          <div className={styles.thinkingLabel}>
            <span className={styles.thinkingShimmerText}>Thinking</span>
            <span className={styles.thinkingDots}>
              <span className={styles.thinkingDot} />
              <span className={styles.thinkingDot} />
              <span className={styles.thinkingDot} />
            </span>
          </div>
        </div>
      )}

      {typeof document !== 'undefined' && createPortal(
        <>
          <RecordDetailModal
            open={detailRecordId !== null}
            recordId={detailRecordId}
            onClose={() => setDetailRecordId(null)}
            onToast={setToast}
          />
          {detailMember && (
            <MdmMemberDetailModal
              member={detailMember}
              onClose={() => { setDetailMember(null); setDetailAccount(undefined); }}
              accountDetail={detailAccount}
            />
          )}
          {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        </>,
        document.body,
      )}
    </div>
  );
}
