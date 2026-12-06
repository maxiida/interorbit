'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const SUCCESS_HOLD_MS = 1500;

/**
 * After a successful action, briefly show a check on the button, then restore it.
 *
 * The feedback lands right next to your finger, so you do not have to look up at the toast at the top (the toast stays);
 * this adds confirmation on the button you just pressed.
 */
export function useSuccessFlash(holdMs: number = SUCCESS_HOLD_MS) {
  const [flashing, setFlashing] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setFlashing(true);
    timerRef.current = setTimeout(() => setFlashing(false), holdMs);
  }, [holdMs]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return [flashing, flash] as const;
}
