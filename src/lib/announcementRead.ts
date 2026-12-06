const STORAGE_KEY = 'interorbit-announcement-read-v1';
const CHANGE_EVENT = 'announcement-read-change';

type ReadMap = Record<string, number[]>;

function buildScopeKey(userId: number | string) {
  return `user:${userId}`;
}

function readStorage(): ReadMap {
  if (typeof window === 'undefined') return {};

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ReadMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStorage(next: ReadMap) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

export function getAnnouncementReadIds(userId: number | string) {
  const key = buildScopeKey(userId);
  return readStorage()[key] || [];
}

export function isAnnouncementRead(userId: number | string, announcementId: number) {
  return getAnnouncementReadIds(userId).includes(announcementId);
}

export function markAnnouncementRead(userId: number | string, announcementId: number) {
  const key = buildScopeKey(userId);
  const storage = readStorage();
  const current = storage[key] || [];

  if (current.includes(announcementId)) return;

  writeStorage({
    ...storage,
    [key]: [...current, announcementId],
  });
}

export function getUnreadAnnouncementCount<T extends { id: number }>(
  userId: number | string,
  announcements: T[],
) {
  const readIds = new Set(getAnnouncementReadIds(userId));
  return announcements.filter((item) => !readIds.has(item.id)).length;
}

export function subscribeAnnouncementReadChange(callback: () => void) {
  if (typeof window === 'undefined') return () => {};

  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener('storage', callback);

  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}
