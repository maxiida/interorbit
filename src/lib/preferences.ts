'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * Personal preferences: client-only and local (localStorage), never stored in the database and never affecting permissions or data scope.
 * Available to every role (HQ / region / local), alongside io-theme / io-sidebar-collapsed.
 */

export type RecordsPageSize = 20 | 50 | 100 | 200;
export type TableDensity = 'compact' | 'default' | 'relaxed';
export type MotionLevel = 'full' | 'reduced';
export type RowOpenMode = 'double' | 'single';

export interface UserPreferences {
  /** Rows per page in the relationship list */
  recordsPageSize: RecordsPageSize;
  /** Table row density */
  tableDensity: TableDensity;
  /** Motion intensity */
  motion: MotionLevel;
  /** How a list row opens details */
  rowOpen: RowOpenMode;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  recordsPageSize: 100,
  tableDensity: 'default',
  motion: 'full',
  rowOpen: 'double',
};

export const RECORDS_PAGE_SIZES: RecordsPageSize[] = [20, 50, 100, 200];

const STORAGE_KEY = 'interorbit-preferences';
const CHANGE_EVENT = 'interorbit-preferences-change';

let snapshot: UserPreferences = DEFAULT_PREFERENCES;
let hydrated = false;

function sanitize(raw: unknown): UserPreferences {
  const value = (raw ?? {}) as Partial<UserPreferences>;
  const pageSize = Number(value.recordsPageSize) as RecordsPageSize;
  return {
    recordsPageSize: RECORDS_PAGE_SIZES.includes(pageSize) ? pageSize : DEFAULT_PREFERENCES.recordsPageSize,
    tableDensity: value.tableDensity === 'compact' || value.tableDensity === 'relaxed' ? value.tableDensity : 'default',
    motion: value.motion === 'reduced' ? 'reduced' : 'full',
    rowOpen: value.rowOpen === 'single' ? 'single' : 'double',
  };
}

function readStorage(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return sanitize(raw ? JSON.parse(raw) : null);
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

/** Apply preferences to <html> for CSS to consume (data-density / data-motion) */
export function applyPreferencesToDom(prefs: UserPreferences) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.density = prefs.tableDensity;
  document.documentElement.dataset.motion = prefs.motion;
}

function getSnapshot(): UserPreferences {
  if (!hydrated && typeof window !== 'undefined') {
    snapshot = readStorage();
    hydrated = true;
  }
  return snapshot;
}

function getServerSnapshot(): UserPreferences {
  return DEFAULT_PREFERENCES;
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

export function setPreferences(patch: Partial<UserPreferences>) {
  const next = sanitize({ ...getSnapshot(), ...patch });
  snapshot = next;
  hydrated = true;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch { /* Failing to write in private mode should not throw */ }
  applyPreferencesToDom(next);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function resetPreferences() {
  setPreferences(DEFAULT_PREFERENCES);
}

export function usePreferences(): [UserPreferences, (patch: Partial<UserPreferences>) => void] {
  const prefs = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const update = useCallback((patch: Partial<UserPreferences>) => setPreferences(patch), []);
  return [prefs, update];
}

/** The system-level "reduce motion" setting or the user choosing "Reduced" in settings both count as reduced */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.documentElement.dataset.motion === 'reduced') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
