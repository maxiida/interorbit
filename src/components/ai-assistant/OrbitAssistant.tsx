'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import AiChatWindow from './AiChatWindow';
import AiFloatingButton from './AiFloatingButton';
import type { AiChatMessage } from './AiMessageList';
import styles from './OrbitAssistant.module.css';
import { clampPosition, getViewport, useDraggablePosition } from './useDraggablePosition';
import type { DraggablePosition } from './useDraggablePosition';
import { useResizableSize } from './useResizableSize';
import type { DraggableSize } from './useResizableSize';

type AssistantUiState = {
  buttonPosition: DraggablePosition;
  windowPosition: DraggablePosition;
  windowSize: DraggableSize | null;
  isOpen: boolean;
};

type AssistantMetrics = {
  buttonSize: number;
  windowSize: {
    width: number;
    height: number;
  };
  margin: number;
};

const STORAGE_KEY = 'interorbit-ai-assistant-ui-state';
const SESSION_KEY = 'interorbit-ai-chat-session-id';
const MAX_CONTEXT_PAIRS = 5;
const MIN_THINKING_DISPLAY_MS = 1100;
const STREAM_BASE_CHARS_PER_SEC = 45;
const STREAM_TARGET_MAX_MS = 3500;

function getWelcomeMessage(displayName?: string): string {
  const greeting = displayName ? `Hi, ${displayName}! ` : 'Hi! ';
  return `${greeting}I'm Orbit, the Interorbit assistant. Whenever anything in Interorbit is unclear, just ask.`;
}

function getInitialMessages(displayName?: string): AiChatMessage[] {
  return [
    {
      id: 'welcome',
      role: 'assistant',
      content: getWelcomeMessage(displayName),
    },
  ];
}

function isPosition(value: unknown): value is DraggablePosition {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return Number.isFinite(candidate.x) && Number.isFinite(candidate.y);
}

function isSize(value: unknown): value is DraggableSize {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return Number.isFinite(candidate.width) && Number.isFinite(candidate.height);
}

function growToFit(size: DraggableSize | null, defaultSize: DraggableSize, resizeMin?: DraggableSize): DraggableSize {
  if (!size) {
    return defaultSize;
  }

  const minW = resizeMin ? resizeMin.width : defaultSize.width;
  const minH = resizeMin ? resizeMin.height : defaultSize.height;

  return {
    width: Math.max(size.width, minW),
    height: Math.max(size.height, minH),
  };
}

function getMetrics(): AssistantMetrics {
  if (typeof window === 'undefined') {
    return {
      buttonSize: 54,
      windowSize: { width: 390, height: 700 },
      margin: 16,
    };
  }

  const isSmallScreen = window.innerWidth <= 640;
  const margin = isSmallScreen ? 12 : 16;
  const buttonSize = isSmallScreen ? 48 : 54;
  const windowWidth = isSmallScreen ? window.innerWidth - margin * 2 : 390;
  const windowHeight = Math.min(700, getViewport().height - margin * 2);

  return {
    buttonSize,
    windowSize: {
      width: Math.max(280, windowWidth),
      height: Math.max(360, windowHeight),
    },
    margin,
  };
}

function getDefaultButtonPosition(metrics: AssistantMetrics): DraggablePosition {
  if (typeof window === 'undefined') {
    return { x: 16, y: 16 };
  }

  return {
    x: getViewport().width - metrics.buttonSize - metrics.margin,
    y: getViewport().height - metrics.buttonSize - metrics.margin - 8,
  };
}

function getWindowNearButton(
  buttonPosition: DraggablePosition,
  windowSize: DraggableSize,
  metrics: AssistantMetrics,
): DraggablePosition {
  if (typeof window === 'undefined') {
    return { x: 16, y: 16 };
  }

  const buttonCenterX = buttonPosition.x + metrics.buttonSize / 2;
  const opensFromRight = buttonCenterX > getViewport().width / 2;
  const x = opensFromRight
    ? buttonPosition.x - windowSize.width - 12
    : buttonPosition.x + metrics.buttonSize + 12;
  const y = buttonPosition.y + metrics.buttonSize - windowSize.height;

  return clampPosition({ x, y }, windowSize, metrics.margin);
}

function getDefaultState(metrics: AssistantMetrics): AssistantUiState {
  const buttonPosition = clampPosition(
    getDefaultButtonPosition(metrics),
    { width: metrics.buttonSize, height: metrics.buttonSize },
    metrics.margin,
  );

  return {
    buttonPosition,
    windowPosition: getWindowNearButton(buttonPosition, metrics.windowSize, metrics),
    windowSize: null,
    isOpen: false,
  };
}

// The button is remembered by its distance from the right and bottom edges, so a window that shrinks
// and grows again puts it back where it was dropped instead of leaving it stranded mid-screen.
function toEdgeOffset(position: DraggablePosition) {
  const viewport = getViewport();
  return { x: viewport.width - position.x, y: viewport.height - position.y };
}

function fromEdgeOffset(offset: DraggablePosition, metrics: AssistantMetrics) {
  const viewport = getViewport();
  return clampPosition(
    { x: viewport.width - offset.x, y: viewport.height - offset.y },
    { width: metrics.buttonSize, height: metrics.buttonSize },
    metrics.margin,
  );
}

function readStoredState(metrics: AssistantMetrics): AssistantUiState {
  const defaultState = getDefaultState(metrics);

  try {
    const rawValue = window.localStorage.getItem(STORAGE_KEY);

    if (!rawValue) {
      return defaultState;
    }

    const parsed = JSON.parse(rawValue) as Partial<AssistantUiState> & { buttonOffset?: unknown };

    if (!isPosition(parsed.windowPosition)) {
      return defaultState;
    }

    const windowSize = isSize(parsed.windowSize) ? parsed.windowSize : null;
    const resizeMin = { width: Math.min(320, metrics.windowSize.width), height: Math.min(400, metrics.windowSize.height) };
    const effectiveSize = growToFit(windowSize, metrics.windowSize, resizeMin);

    return {
      buttonPosition: isPosition(parsed.buttonOffset)
        ? fromEdgeOffset(parsed.buttonOffset, metrics)
        : defaultState.buttonPosition,
      windowPosition: clampPosition(parsed.windowPosition, effectiveSize, metrics.margin),
      windowSize,
      isOpen: false,
    };
  } catch {
    return defaultState;
  }
}

function writeStoredState(state: AssistantUiState, buttonOffset: DraggablePosition | null) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      buttonOffset,
      windowPosition: state.windowPosition,
      windowSize: state.windowSize,
    }));
  } catch {}
}

export default function OrbitAssistant() {
  const pathname = usePathname();
  const { user } = useAuth();

  const [isMounted, setIsMounted] = useState(false);
  const [metrics, setMetrics] = useState<AssistantMetrics>(() => getMetrics());
  const [uiState, setUiState] = useState<AssistantUiState>(() => getDefaultState(getMetrics()));
  const [messages, setMessages] = useState<AiChatMessage[]>(() => getInitialMessages());
  const [isLoading, setIsLoading] = useState(false);
  const [thinkingStartedAt, setThinkingStartedAt] = useState<number | null>(null);
  const [liveSteps, setLiveSteps] = useState<string[]>([]);
  const [callingDecision, setIsCallingDecision] = useState(false);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const buttonOffsetRef = useRef<DraggablePosition | null>(null);
  const messageIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  function getSessionId(): string {
    try {
      let id = window.sessionStorage.getItem(SESSION_KEY);
      if (!id) {
        id = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        window.sessionStorage.setItem(SESSION_KEY, id);
      }
      return id;
    } catch {
      return `chat-${Date.now()}`;
    }
  }

  useEffect(() => {
    const nextMetrics = getMetrics();
    setMetrics(nextMetrics);
    const stored = readStoredState(nextMetrics);
    buttonOffsetRef.current = toEdgeOffset(stored.buttonPosition);
    setUiState(stored);
    setIsMounted(true);

    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    setMessages((curr) => {
      if (curr.length === 1 && curr[0].id === 'welcome') {
        return getInitialMessages(user.displayName);
      }
      return curr;
    });
  }, [user]);

  useEffect(() => {
    if (!isMounted) {
      return;
    }

    writeStoredState(uiState, buttonOffsetRef.current);
  }, [isMounted, uiState]);

  useEffect(() => {
    if (!isMounted) {
      return;
    }

    const handleResize = () => {
      const nextMetrics = getMetrics();
      setMetrics(nextMetrics);
      setUiState((current) => {
        const resizeMin = { width: Math.min(320, nextMetrics.windowSize.width), height: Math.min(400, nextMetrics.windowSize.height) };
        const effectiveSize = growToFit(current.windowSize, nextMetrics.windowSize, resizeMin);
        return {
          ...current,
          buttonPosition: buttonOffsetRef.current
            ? fromEdgeOffset(buttonOffsetRef.current, nextMetrics)
            : current.buttonPosition,
          windowPosition: clampPosition(current.windowPosition, effectiveSize, nextMetrics.margin),
        };
      });
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isMounted]);

  const buttonDragSize = useMemo(
    () => ({ width: metrics.buttonSize, height: metrics.buttonSize }),
    [metrics.buttonSize],
  );

  const buttonDrag = useDraggablePosition({
    initialPosition: uiState.buttonPosition,
    size: buttonDragSize,
    margin: metrics.margin,
    onDragEnd: useCallback((position: DraggablePosition) => {
      const nextMetrics = getMetrics();
      buttonOffsetRef.current = toEdgeOffset(position);
      setUiState((current) => ({
        ...current,
        buttonPosition: clampPosition(
          position,
          { width: nextMetrics.buttonSize, height: nextMetrics.buttonSize },
          nextMetrics.margin,
        ),
      }));
    }, []),
  });

  const resizeMinSize = useMemo(
    () => ({
      width: Math.min(320, metrics.windowSize.width),
      height: Math.min(400, metrics.windowSize.height),
    }),
    [metrics.windowSize],
  );

  const effectiveWindowSize = useMemo(
    () => growToFit(uiState.windowSize, metrics.windowSize, resizeMinSize),
    [uiState.windowSize, metrics.windowSize, resizeMinSize],
  );

  const windowDrag = useDraggablePosition({
    initialPosition: uiState.windowPosition,
    size: effectiveWindowSize,
    margin: metrics.margin,
    onDragEnd: useCallback((position: DraggablePosition) => {
      setUiState((current) => {
        const nextMetrics = getMetrics();
        const resizeMin = { width: Math.min(320, nextMetrics.windowSize.width), height: Math.min(400, nextMetrics.windowSize.height) };
        const effectiveSize = growToFit(current.windowSize, nextMetrics.windowSize, resizeMin);
        return {
          ...current,
          windowPosition: clampPosition(position, effectiveSize, nextMetrics.margin),
        };
      });
    }, []),
  });

  const resizeDrag = useResizableSize({
    initialSize: effectiveWindowSize,
    minSize: resizeMinSize,
    getMaxSize: useCallback(() => {
      const nextMetrics = getMetrics();
      return {
        width: Math.max(
          nextMetrics.windowSize.width,
          getViewport().width - windowDrag.position.x - nextMetrics.margin,
        ),
        height: Math.max(
          nextMetrics.windowSize.height,
          getViewport().height - windowDrag.position.y - nextMetrics.margin,
        ),
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [windowDrag.position.x, windowDrag.position.y]),
    onResizeEnd: useCallback((size: DraggableSize) => {
      setUiState((current) => ({
        ...current,
        windowSize: size,
      }));
    }, []),
  });

  // Cmd/Ctrl+K toggles the assistant from anywhere
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      setUiState((current) => current.isOpen
        ? { ...current, isOpen: false }
        : { ...current, isOpen: true, windowPosition: getWindowNearButton(current.buttonPosition, growToFit(current.windowSize, metrics.windowSize, resizeMinSize), metrics) });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [metrics, resizeMinSize]);

  const openAssistant = (buttonPosition: DraggablePosition) => {
    setUiState((current) => ({
      ...current,
      isOpen: true,
      buttonPosition,
      windowPosition: getWindowNearButton(buttonPosition, growToFit(current.windowSize, metrics.windowSize, resizeMinSize), metrics),
    }));
  };

  const minimizeAssistant = () => {
    setUiState((current) => ({
      ...current,
      isOpen: false,
    }));
  };

  const closeAssistant = () => {
    abortRef.current?.abort();
    abortRef.current = null;

    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch {}

    messageIdRef.current = 0;
    setIsLoading(false);
    setThinkingStartedAt(null);
    setLiveSteps([]);
    setIsCallingDecision(false);
    setStreamingId(null);
    setMessages(getInitialMessages(user?.displayName));
    setUiState((current) => ({
      ...current,
      isOpen: false,
    }));
  };

  const sendMessage = async (content: string) => {
    abortRef.current?.abort();

    const userMessage: AiChatMessage = {
      id: `user-${Date.now()}-${messageIdRef.current++}`,
      role: 'user',
      content,
    };

    setMessages((current) => [...current, userMessage]);
    setIsLoading(true);

    const assistantId = `assistant-${Date.now()}-${messageIdRef.current++}`;
    const controller = new AbortController();
    abortRef.current = controller;

    const thinkStart = Date.now();
    setThinkingStartedAt(thinkStart);
    setLiveSteps([]);
    setIsCallingDecision(false);

    let revealTimer: ReturnType<typeof setTimeout> | null = null;
    let streamEnded = false;

    const scheduleStreamingClear = (text: string) => {
      const durationMs = Math.min(
        STREAM_TARGET_MAX_MS + 300,
        Math.max(400, (text.length / STREAM_BASE_CHARS_PER_SEC) * 1000 + 300),
      );
      setTimeout(() => {
        setStreamingId((prev) => (prev === assistantId ? null : prev));
      }, durationMs);
    };

    try {
      const recentMessages = [...messages, userMessage]
        .filter((m) => m.id !== 'welcome')
        .slice(-(MAX_CONTEXT_PAIRS * 2))
        .map((m) => ({ role: m.role, content: m.content }));

      const prevTurn = [...messages].reverse().find(
        (m) => m.role === 'assistant' && m.turnState,
      )?.turnState;

      const response = await fetch('/api/ai/mobile-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: content,
          context: recentMessages.slice(0, -1),
          sessionId: getSessionId(),
          prevTurn,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.error || `Request failed (${response.status})`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('Cannot read the response stream');

      const decoder = new TextDecoder();
      let accumulated = '';
      let assistantCreated = false;
      let revealScheduled = false;
      const steps: string[] = [];
      let lastStepAt: number | null = null;
      type TurnState = { kind: 'records'; filters: unknown; offset: number; total: number };
      let capturedTurnState: TurnState | undefined;

      const revealAssistant = () => {
        if (controller.signal.aborted || assistantCreated) return;
        assistantCreated = true;
        const thinkDuration = Math.round((Date.now() - thinkStart) / 1000);
        setMessages((prev) => [
          ...prev,
          {
            id: assistantId,
            role: 'assistant',
            content: accumulated,
            thinkingDuration: thinkDuration,
            thinkingSteps: steps.slice(),
            turnState: capturedTurnState,
          },
        ]);
        setStreamingId(assistantId);
        setThinkingStartedAt(null);
        setLiveSteps([]);
        setIsCallingDecision(false);
        setIsLoading(false);
        if (streamEnded) scheduleStreamingClear(accumulated);
      };

      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          try {
            const parsed = JSON.parse(line.slice(6));
            if ('thinkStep' in parsed) {
              steps.push(String(parsed.thinkStep));
              setLiveSteps(steps.slice());
              lastStepAt = Date.now();
            } else if ('callingDecision' in parsed) {
              setIsCallingDecision(true);
            } else if ('turnState' in parsed) {
              capturedTurnState = parsed.turnState;
              if (assistantCreated) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, turnState: capturedTurnState } : m,
                  ),
                );
              }
            } else if ('text' in parsed) {
              accumulated += parsed.text;
              if (!assistantCreated) {
                if (!revealScheduled) {
                  revealScheduled = true;
                  const elapsed = lastStepAt ? Date.now() - lastStepAt : 0;
                  const delay = steps.length ? Math.max(0, MIN_THINKING_DISPLAY_MS - elapsed) : 0;
                  if (delay > 0) revealTimer = setTimeout(revealAssistant, delay);
                  else revealAssistant();
                }
              } else {
                const snapshot = accumulated;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, content: snapshot } : m,
                  ),
                );
              }
            } else if ('error' in parsed) {
              throw new Error(parsed.error);
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue;
            throw e;
          }
        }
      }
      streamEnded = true;

      if (!accumulated) {
        if (revealTimer) clearTimeout(revealTimer);
        setThinkingStartedAt(null);
        setLiveSteps([]);
        setIsCallingDecision(false);
        setIsLoading(false);
        if (!assistantCreated) {
          setMessages((prev) => [
            ...prev,
            { id: assistantId, role: 'assistant', content: 'Sorry, the AI did not return a usable answer. Try again later.' },
          ]);
        } else {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: 'Sorry, the AI did not return a usable answer. Try again later.' } : m,
            ),
          );
        }
      } else if (assistantCreated) {
        scheduleStreamingClear(accumulated);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;

      if (revealTimer) clearTimeout(revealTimer);
      setThinkingStartedAt(null);
      setLiveSteps([]);
      setIsCallingDecision(false);

      const errorText =
        error instanceof Error ? error.message : 'Network error. Try again later.';

      setMessages((current) => {
        const hasAssistant = current.some((m) => m.id === assistantId);
        if (hasAssistant) {
          return current.map((m) =>
            m.id === assistantId ? { ...m, content: `⚠ ${errorText}` } : m,
          );
        }
        return [
          ...current,
          { id: assistantId, role: 'assistant' as const, content: `⚠ ${errorText}` },
        ];
      });
      setIsLoading(false);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  if (!isMounted || pathname === '/login' || pathname.startsWith('/mobile')) {
    return null;
  }

  return (
    <div className={styles.assistantLayer} aria-live="polite">
      {uiState.isOpen && (
        <AiChatWindow
          position={windowDrag.position}
          isDragging={windowDrag.isDragging}
          size={resizeDrag.size}
          isResizing={resizeDrag.isResizing}
          messages={messages}
          isLoading={isLoading}
          displayName={user?.displayName}
          thinkingStartedAt={thinkingStartedAt}
          liveSteps={liveSteps}
          callingDecision={callingDecision}
          streamingId={streamingId}
          onPointerDown={windowDrag.beginDrag}
          onPointerMove={windowDrag.handlePointerMove}
          onPointerUp={windowDrag.endDrag}
          onResizeRightPointerDown={(event) => resizeDrag.beginResize('x', event)}
          onResizeBottomPointerDown={(event) => resizeDrag.beginResize('y', event)}
          onResizeCornerPointerDown={(event) => resizeDrag.beginResize('both', event)}
          onResizePointerMove={resizeDrag.handlePointerMove}
          onResizePointerUp={resizeDrag.endResize}
          onMinimize={minimizeAssistant}
          onClose={closeAssistant}
          onSend={sendMessage}
        />
      )}

      {!uiState.isOpen && (
        <AiFloatingButton
          position={buttonDrag.position}
          isDragging={buttonDrag.isDragging}
          onPointerDown={buttonDrag.beginDrag}
          onPointerMove={buttonDrag.handlePointerMove}
          onPointerUp={buttonDrag.endDrag}
          onOpen={() => openAssistant(buttonDrag.position)}
        />
      )}
    </div>
  );
}
