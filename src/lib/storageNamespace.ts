export function nsKey(base: string, isMock: boolean): string {
  return `interorbit:${isMock ? 'demo' : 'live'}:${base}`;
}

export function clearNamespacedStorage() {
  if (typeof window === 'undefined') return;
  const toRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith('interorbit:demo:') || key?.startsWith('interorbit:live:')) {
      toRemove.push(key);
    }
  }
  toRemove.forEach(k => localStorage.removeItem(k));
}

/**
 * Clear locally cached API data (AI analysis results and temporary data in the demo/live namespaces).
 * Only deletes keys with the `interorbit:` colon prefix; personal preferences / theme / sidebar state use the `interorbit-` hyphen prefix and are not affected.
 * Returns the number of entries cleared.
 */
export function clearCachedData(): number {
  if (typeof window === 'undefined') return 0;
  const toRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith('interorbit:')) toRemove.push(key);
  }
  toRemove.forEach(k => localStorage.removeItem(k));
  return toRemove.length;
}
