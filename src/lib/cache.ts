/**
 * A small IndexedDB key-value store for downloaded games, so a player's
 * history is fetched once: past chess.com months never change and are kept
 * for good; the current month and Lichess are topped up incrementally.
 * Falls back to memory where IndexedDB is unavailable (private windows).
 */
const DB = 'phantom-prep'
const STORE = 'kv'
const memory = new Map<string, unknown>()
let dbPromise: Promise<IDBDatabase | null> | null = null

function db(): Promise<IDBDatabase | null> {
  dbPromise ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    try {
      const req = indexedDB.open(DB, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(STORE)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

export interface Cached<T> {
  value: T
  /** Unix ms when stored. */
  at: number
}

export async function cacheGet<T>(key: string): Promise<Cached<T> | undefined> {
  const d = await db()
  if (!d) return memory.get(key) as Cached<T> | undefined
  return new Promise((resolve) => {
    const req = d.transaction(STORE).objectStore(STORE).get(key)
    req.onsuccess = () => resolve(req.result as Cached<T> | undefined)
    req.onerror = () => resolve(undefined)
  })
}

export async function cacheSet<T>(key: string, value: T): Promise<void> {
  const entry: Cached<T> = { value, at: Date.now() }
  const d = await db()
  if (!d) {
    memory.set(key, entry)
    return
  }
  await new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(entry, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}

/** Deletes every key starting with `prefix`. */
export async function cacheClear(prefix = ''): Promise<void> {
  for (const k of [...memory.keys()]) if (k.startsWith(prefix)) memory.delete(k)
  const d = await db()
  if (!d) return
  await new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    const req = store.openCursor()
    req.onsuccess = () => {
      const c = req.result
      if (!c) return
      if (String(c.key).startsWith(prefix)) c.delete()
      c.continue()
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}
