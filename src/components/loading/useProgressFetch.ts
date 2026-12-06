import { useCallback } from 'react';
import { startProgress, doneProgress } from './TopProgressBar';

const MIN_DISPLAY_MS = 220;

export function useProgressFetch() {
  return useCallback(async (input: RequestInfo | URL, init?: RequestInit) => {
    const start = Date.now();
    startProgress();
    try {
      const res = await fetch(input, init);
      const elapsed = Date.now() - start;
      if (elapsed < MIN_DISPLAY_MS) {
        await new Promise(r => setTimeout(r, MIN_DISPLAY_MS - elapsed));
      }
      return res;
    } finally {
      doneProgress();
    }
  }, []);
}
