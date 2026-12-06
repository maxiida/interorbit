'use client';

import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '@/lib/preferences';

const COUNT_UP_MS = 600;

/**
 * Rolls a number into place (fast, then slow). On first mount it rolls from 0 to the target; after that, every target change rolls from the currently displayed value.
 *
 * If interrupted midway (the target changes mid-roll) it does not jump back to the start: every frame writes the current value back to fromRef,
 * and the next animation picks up from there.
 *
 * enabled=false is for non-numeric values ("85%", "N/A" and the like), which go straight to the final value without animating.
 */
export function useCountUp(target: number, enabled = true): number {
  const [display, setDisplay] = useState(() => (enabled ? 0 : target));
  const fromRef = useRef(enabled ? 0 : target);
  const frameRef = useRef(0);

  useEffect(() => {
    if (!enabled) {
      fromRef.current = target;
      setDisplay(target);
      return;
    }

    const from = fromRef.current;
    if (from === target) return;

    // If the system has "reduce motion" on, or the user picked "Reduced" in settings, go straight to the final value
    if (prefersReducedMotion()) {
      fromRef.current = target;
      setDisplay(target);
      return;
    }

    let start: number | null = null;

    const step = (timestamp: number) => {
      if (start === null) start = timestamp;
      const progress = Math.min(1, (timestamp - start) / COUNT_UP_MS);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = from + (target - from) * eased;

      fromRef.current = next;
      setDisplay(next);

      if (progress < 1) {
        frameRef.current = requestAnimationFrame(step);
      } else {
        fromRef.current = target;
      }
    };

    frameRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameRef.current);
  }, [target, enabled]);

  return display;
}
