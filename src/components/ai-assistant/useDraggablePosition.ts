'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';

export type DraggablePosition = {
  x: number;
  y: number;
};

type DraggableSize = {
  width: number;
  height: number;
};

type DragOptions = {
  initialPosition: DraggablePosition;
  size: DraggableSize;
  margin?: number;
  onDragEnd?: (position: DraggablePosition) => void;
};

type DragState = {
  pointerId: number;
  startX: number;
  startY: number;
  origin: DraggablePosition;
  moved: boolean;
};

const DEFAULT_MARGIN = 16;
const DRAG_THRESHOLD = 5;

/** Wide screens zoom <html>, so pointer / window pixels differ from the CSS pixels used by left/top. */
export function getAppZoom() {
  if (typeof window === 'undefined') return 1;
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
}

export function getViewport() {
  const zoom = getAppZoom();
  return { width: window.innerWidth / zoom, height: window.innerHeight / zoom };
}

export function clampPosition(
  position: DraggablePosition,
  size: DraggableSize,
  margin = DEFAULT_MARGIN,
): DraggablePosition {
  if (typeof window === 'undefined') {
    return position;
  }

  const viewport = getViewport();
  const maxX = Math.max(margin, viewport.width - size.width - margin);
  const maxY = Math.max(margin, viewport.height - size.height - margin);

  return {
    x: Math.min(Math.max(position.x, margin), maxX),
    y: Math.min(Math.max(position.y, margin), maxY),
  };
}

export function useDraggablePosition({
  initialPosition,
  size,
  margin = DEFAULT_MARGIN,
  onDragEnd,
}: DragOptions) {
  const [position, setPositionState] = useState<DraggablePosition>(initialPosition);
  const [isDragging, setIsDragging] = useState(false);
  const dragStateRef = useRef<DragState | null>(null);
  const positionRef = useRef(initialPosition);

  const setPosition = useCallback((nextPosition: DraggablePosition) => {
    const clamped = clampPosition(nextPosition, size, margin);
    positionRef.current = clamped;
    setPositionState(clamped);
    return clamped;
  }, [margin, size]);

  useEffect(() => {
    setPosition(initialPosition);
  }, [initialPosition, setPosition]);

  useEffect(() => {
    const handleResize = () => {
      const clamped = clampPosition(positionRef.current, size, margin);
      positionRef.current = clamped;
      setPositionState(clamped);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [margin, size]);

  const beginDrag = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') {
      return;
    }

    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: positionRef.current,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, []);

  const handlePointerMove = useCallback((event: PointerEvent<HTMLElement>) => {
    const dragState = dragStateRef.current;

    if (!dragState || dragState.pointerId !== event.pointerId) {
      return;
    }

    const deltaX = event.clientX - dragState.startX;
    const deltaY = event.clientY - dragState.startY;

    if (!dragState.moved && Math.hypot(deltaX, deltaY) >= DRAG_THRESHOLD) {
      dragState.moved = true;
      setIsDragging(true);
    }

    if (dragState.moved) {
      event.preventDefault();
      setPosition({
        x: dragState.origin.x + deltaX / getAppZoom(),
        y: dragState.origin.y + deltaY / getAppZoom(),
      });
    }
  }, [setPosition]);

  const endDrag = useCallback((event: PointerEvent<HTMLElement>) => {
    const dragState = dragStateRef.current;

    if (!dragState || dragState.pointerId !== event.pointerId) {
      return false;
    }

    const wasDragged = dragState.moved;
    dragStateRef.current = null;
    setIsDragging(false);

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (wasDragged) {
      const clamped = clampPosition(positionRef.current, size, margin);
      positionRef.current = clamped;
      setPositionState(clamped);
      onDragEnd?.(clamped);
    }

    return wasDragged;
  }, [margin, onDragEnd, size]);

  return {
    position,
    setPosition,
    isDragging,
    beginDrag,
    handlePointerMove,
    endDrag,
  };
}
