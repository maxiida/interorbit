'use client'

export type StoredMobileChatMessage = {
  id: string
  role: 'assistant' | 'user'
  content: string
  thinkingDuration?: number
  thinkingSteps?: string[]
  turnState?: unknown
}

export type MobileChatHistoryItem = {
  id: string
  ownerKey: string
  sessionId: string
  title: string
  firstQuestion: string
  messages: StoredMobileChatMessage[]
  createdAt: number
  updatedAt: number
  expiresAt: number
}

const DB_NAME = 'interorbit-mobile-ai-chat-history'
const DB_VERSION = 1
const STORE_NAME = 'chats'
const MAX_CHATS_PER_OWNER = 20
const CHAT_TTL_MS = 7 * 24 * 60 * 60 * 1000

let dbPromise: Promise<IDBDatabase> | null = null

function openHistoryDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable'))
  }

  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)

      request.onupgradeneeded = () => {
        const db = request.result
        const store = db.objectStoreNames.contains(STORE_NAME)
          ? request.transaction?.objectStore(STORE_NAME)
          : db.createObjectStore(STORE_NAME, { keyPath: 'id' })

        if (!store) return
        if (!store.indexNames.contains('ownerKey')) store.createIndex('ownerKey', 'ownerKey', { unique: false })
        if (!store.indexNames.contains('updatedAt')) store.createIndex('updatedAt', 'updatedAt', { unique: false })
        if (!store.indexNames.contains('expiresAt')) store.createIndex('expiresAt', 'expiresAt', { unique: false })
      }

      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error || new Error('Couldn’t open IndexedDB'))
      request.onblocked = () => reject(new Error('IndexedDB upgrade blocked'))
    }).catch(error => {
      dbPromise = null
      throw error
    })
  }

  return dbPromise
}

function runStore<T>(
  mode: IDBTransactionMode,
  runner: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return openHistoryDb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode)
    const store = tx.objectStore(STORE_NAME)
    let request: IDBRequest<T> | void

    try {
      request = runner(store)
    } catch (error) {
      reject(error)
      return
    }

    if (request) {
      request.onerror = () => reject(request?.error || new Error('IndexedDB request failed'))
    }
    tx.oncomplete = () => resolve(request ? request.result : undefined)
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'))
  }))
}

export function chatExpiresAt(updatedAt: number): number {
  return updatedAt + CHAT_TTL_MS
}

export async function getChatsForOwner(ownerKey: string): Promise<MobileChatHistoryItem[]> {
  try {
    const result = await runStore<MobileChatHistoryItem[]>('readonly', store =>
      store.index('ownerKey').getAll(ownerKey),
    )
    return (result || []).sort((a, b) => b.updatedAt - a.updatedAt)
  } catch {
    return []
  }
}

export async function getLatestChat(ownerKey: string): Promise<MobileChatHistoryItem | null> {
  const chats = await getChatsForOwner(ownerKey)
  return chats[0] || null
}

export async function upsertChat(chat: MobileChatHistoryItem): Promise<void> {
  try {
    await runStore('readwrite', store => store.put(chat))
  } catch {
    // Chat history is best-effort local persistence; do not break chat on storage failure.
  }
}

export async function deleteChat(chatId: string): Promise<void> {
  try {
    await runStore('readwrite', store => store.delete(chatId))
  } catch {
    // Best effort.
  }
}

export async function pruneChats(ownerKey: string, now = Date.now()): Promise<void> {
  const chats = await getChatsForOwner(ownerKey)
  if (chats.length === 0) return

  const expired = chats.filter(chat => chat.expiresAt <= now)
  const active = chats.filter(chat => chat.expiresAt > now).sort((a, b) => b.updatedAt - a.updatedAt)
  const overflow = active.slice(MAX_CHATS_PER_OWNER)
  const deleteIds = [...expired, ...overflow].map(chat => chat.id)

  if (deleteIds.length === 0) return

  try {
    await openHistoryDb().then(db => new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      deleteIds.forEach(id => store.delete(id))
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error || new Error('IndexedDB prune failed'))
      tx.onabort = () => reject(tx.error || new Error('IndexedDB prune aborted'))
    }))
  } catch {
    // Best effort.
  }
}
