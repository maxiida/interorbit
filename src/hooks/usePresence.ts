'use client';

import { useEffect, useState } from 'react';

export function usePresence(open: boolean, exitDuration = 180) {
  const [isPresent, setIsPresent] = useState(open);

  useEffect(() => {
    if (open) {
      setIsPresent(true);
      return;
    }

    const timer = window.setTimeout(() => setIsPresent(false), exitDuration);
    return () => window.clearTimeout(timer);
  }, [exitDuration, open]);

  return {
    isPresent,
    isExiting: isPresent && !open,
  };
}
