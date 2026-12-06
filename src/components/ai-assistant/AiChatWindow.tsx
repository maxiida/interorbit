'use client';

import { Minus, X } from '@phosphor-icons/react';
import { useState } from 'react';
import type { PointerEvent } from 'react';
import AiChatInput from './AiChatInput';
import AiMessageList from './AiMessageList';
import AiWelcomeHero from './AiWelcomeHero';
import type { AiChatMessage } from './AiMessageList';
import styles from './OrbitAssistant.module.css';
import type { DraggablePosition } from './useDraggablePosition';
import type { DraggableSize } from './useResizableSize';

type AiChatWindowProps = {
  position: DraggablePosition;
  isDragging: boolean;
  size: DraggableSize;
  isResizing: boolean;
  messages: AiChatMessage[];
  isLoading: boolean;
  displayName?: string;
  thinkingStartedAt?: number | null;
  liveSteps?: string[];
  callingDecision?: boolean;
  streamingId?: string | null;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLDivElement>) => boolean;
  onResizeRightPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onResizeBottomPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onResizeCornerPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onResizePointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onResizePointerUp: (event: PointerEvent<HTMLDivElement>) => void;
  onMinimize: () => void;
  onClose: () => void;
  onSend: (content: string) => void;
};

export default function AiChatWindow({
  position,
  isDragging,
  size,
  isResizing,
  messages,
  isLoading,
  displayName,
  thinkingStartedAt,
  liveSteps,
  callingDecision,
  streamingId,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onResizeRightPointerDown,
  onResizeBottomPointerDown,
  onResizeCornerPointerDown,
  onResizePointerMove,
  onResizePointerUp,
  onMinimize,
  onClose,
  onSend,
}: AiChatWindowProps) {
  const conversation = messages.filter((message) => message.id !== 'welcome');
  const hasConversation = conversation.length > 0;
  const [hasEntered, setHasEntered] = useState(false);

  return (
    <section
      className={`${styles.chatWindow} ${!hasEntered ? styles.chatWindowEntering : ''} ${isDragging ? styles.chatWindowDragging : ''} ${isResizing ? styles.chatWindowResizing : ''}`}
      style={{ left: position.x, top: position.y, width: size.width, height: size.height }}
      onAnimationEnd={() => setHasEntered(true)}
      aria-label="Orbit chat window"
    >
      <div
        className={`${styles.windowDragBar} ${isDragging ? styles.windowHeaderDragging : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <span className={styles.dragHandle} aria-hidden="true" />
      </div>

      <div className={styles.contentArea}>
        {hasConversation ? (
          <AiMessageList
            messages={conversation}
            isLoading={isLoading}
            thinkingStartedAt={thinkingStartedAt}
            liveSteps={liveSteps}
            callingDecision={callingDecision}
            streamingId={streamingId}
          />
        ) : (
          <AiWelcomeHero displayName={displayName} />
        )}
      </div>

      <AiChatInput disabled={isLoading} onSend={onSend} />

      <div className={styles.windowControls}>
        <button
          type="button"
          className={styles.iconButton}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onMinimize}
          aria-label="Minimize Orbit"
          title="Minimize"
        >
          <Minus size={15} weight="bold" />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
          aria-label="Close Orbit"
          title="Close"
        >
          <X size={15} weight="bold" />
        </button>
      </div>

      <div
        className={styles.resizeEdgeRight}
        onPointerDown={onResizeRightPointerDown}
        onPointerMove={onResizePointerMove}
        onPointerUp={onResizePointerUp}
        onPointerCancel={onResizePointerUp}
        aria-hidden="true"
      />
      <div
        className={styles.resizeEdgeBottom}
        onPointerDown={onResizeBottomPointerDown}
        onPointerMove={onResizePointerMove}
        onPointerUp={onResizePointerUp}
        onPointerCancel={onResizePointerUp}
        aria-hidden="true"
      />
      <div
        className={styles.resizeCorner}
        onPointerDown={onResizeCornerPointerDown}
        onPointerMove={onResizePointerMove}
        onPointerUp={onResizePointerUp}
        onPointerCancel={onResizePointerUp}
        role="presentation"
        aria-label="Drag to resize the window"
      />
    </section>
  );
}
