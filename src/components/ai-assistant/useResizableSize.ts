'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { getAppZoom } from './useDraggablePosition';

export type DraggableSize = {
  width: number;
  height: number;
};

type ResizeAxis = 'x' | 'y' | 'both';

type ResizeOptions = {
  initialSize: DraggableSize;
  minSize: DraggableSize;
  getMaxSize: () => DraggableSize;
  onResizeEnd?: (size: DraggableSize) => void;
};

type ResizeState = {
  pointerId: number;
  startX: number;
  startY: number;
  origin: DraggableSize;
  axis: ResizeAxis;
};

function clampSize(size: DraggableSize, minSize: DraggableSize, maxSize: DraggableSize): DraggableSize {
  return {
    width: Math.min(Math.max(size.width, minSize.width), Math.max(minSize.width, maxSize.width)),
    height: Math.min(Math.max(size.height, minSize.height), Math.max(minSize.height, maxSize.height)),
  };
}

export function useResizableSize({ initialSize, minSize, getMaxSize, onResizeEnd }: ResizeOptions) {
  const [size, setSizeState] = useState<DraggableSize>(initialSize);
  const [isResizing, setIsResizing] = useState(false);
  const resizeStateRef = useRef<ResizeState | null>(null);
  const sizeRef = useRef(initialSize);
  const minSizeRef = useRef(minSize);
  const getMaxSizeRef = useRef(getMaxSize);
  minSizeRef.current = minSize;
  getMaxSizeRef.current = getMaxSize;

  const setSize = useCallback((nextSize: DraggableSize) => {
    const clamped = clampSize(nextSize, minSizeRef.current, getMaxSizeRef.current());
    sizeRef.current = clamped;
    setSizeState(clamped);
    return clamped;
  }, []);

  useEffect(() => {
    setSize(initialSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSize.width, initialSize.height, setSize]);

  const beginResize = useCallback((axis: ResizeAxis, event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') {
      return;
    }

    resizeStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: sizeRef.current,
      axis,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsResizing(true);
    event.stopPropagation();
  }, []);

  const handlePointerMove = useCallback((event: PointerEvent<HTMLElement>) => {
    const state = resizeStateRef.current;

    if (!state || state.pointerId !== event.pointerId) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const deltaX = (event.clientX - state.startX) / getAppZoom();
    const deltaY = (event.clientY - state.startY) / getAppZoom();

    setSize({
      width: state.axis === 'y' ? state.origin.width : state.origin.width + deltaX,
      height: state.axis === 'x' ? state.origin.height : state.origin.height + deltaY,
    });
  }, [setSize]);

  const endResize = useCallback((event: PointerEvent<HTMLElement>) => {
    const state = resizeStateRef.current;

    if (!state || state.pointerId !== event.pointerId) {
      return;
    }

    resizeStateRef.current = null;
    setIsResizing(false);

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    onResizeEnd?.(sizeRef.current);
    event.stopPropagation();
  }, [onResizeEnd]);

  return { size, setSize, isResizing, beginResize, handlePointerMove, endResize };
}
