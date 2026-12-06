'use client';

import type { PointerEvent } from 'react';
// @ts-ignore -- JS component without type declarations
import Strands from './Strands';
import styles from './OrbitAssistant.module.css';
import type { DraggablePosition } from './useDraggablePosition';

type AiFloatingButtonProps = {
  position: DraggablePosition;
  isDragging: boolean;
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLButtonElement>) => boolean;
  onOpen: () => void;
};

export default function AiFloatingButton({
  position,
  isDragging,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onOpen,
}: AiFloatingButtonProps) {
  const handlePointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const wasDragged = onPointerUp(event);

    if (!wasDragged) {
      onOpen();
    }
  };

  return (
    <button
      type="button"
      className={`${styles.floatingButton} ${isDragging ? styles.floatingButtonDragging : ''}`}
      style={{ left: position.x, top: position.y }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={onPointerUp}
      aria-label="Open Orbit"
    >
      <span className={styles.floatingButtonStrands} aria-hidden="true">
        <Strands
          colors={['#F97316', '#7C3AED', '#06B6D4']}
          count={3}
          speed={0.5}
          amplitude={1}
          waviness={1}
          thickness={0.7}
          glow={2.6}
          taper={3}
          spread={1}
          intensity={0.6}
          saturation={1.5}
          opacity={1}
          scale={1.7}
        />
      </span>
      <span className={styles.floatingButtonHint} aria-hidden="true">
        Ask Orbit <kbd>⌘K</kbd>
      </span>
    </button>
  );
}
