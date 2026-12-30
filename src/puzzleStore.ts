import { clearCustomPuzzles, loadCustomPuzzles, saveCustomPuzzles } from './puzzlePack'
import type { PackPuzzle } from './puzzlePack'

const DB_NAME = 'gambit-puzzles-db'
const STORE_NAME = 'customPuzzles'
const FAVORITES_KEY = 'gambit-puzzle-favorites:v1'
const SOLVED_KEY = 'gambit-puzzle-solved:v1'
const FAILED_KEY = 'gambit-puzzle-failed:v1'

function openPuzzleDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function loadIndexedPuzzles(): Promise<PackPuzzle[]> {
  const db = await openPuzzleDb()
  if (!db) return loadCustomPuzzles()
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).getAll()
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as PackPuzzle[]) : []
        resolve(rows.length ? rows : loadCustomPuzzles())
      }
      req.onerror = () => resolve(loadCustomPuzzles())
    } catch {
      resolve(loadCustomPuzzles())
    }
  })
}

export async function saveIndexedPuzzles(items: PackPuzzle[]): Promise<void> {
  const db = await openPuzzleDb()
  if (!db) {
    saveCustomPuzzles(items)
    return
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      for (const item of items) {
        store.put(item)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => {
        saveCustomPuzzles(items)
        resolve()
      }
    } catch {
      saveCustomPuzzles(items)
      resolve()
    }
  })
}

export async function clearIndexedPuzzles(): Promise<void> {
  clearCustomPuzzles()
  const db = await openPuzzleDb()
  if (!db) return
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

function loadIdSet(key: string, storage: Storage = localStorage): Set<string> {
  try {
    const raw = storage.getItem(key)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function saveIdSet(key: string, set: Set<string>, storage: Storage = localStorage): void {
  try {
    storage.setItem(key, JSON.stringify([...set]))
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadFavoritePuzzleIds(storage: Storage = localStorage): Set<string> {
  return loadIdSet(FAVORITES_KEY, storage)
}

export function toggleFavoritePuzzle(id: string, storage: Storage = localStorage): Set<string> {
  const next = loadFavoritePuzzleIds(storage)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  saveIdSet(FAVORITES_KEY, next, storage)
  return next
}

export function loadSolvedPuzzleIds(storage: Storage = localStorage): Set<string> {
  return loadIdSet(SOLVED_KEY, storage)
}

export function markPuzzleSolved(id: string, storage: Storage = localStorage): Set<string> {
  const next = loadSolvedPuzzleIds(storage)
  next.add(id)
  saveIdSet(SOLVED_KEY, next, storage)
  return next
}

export function loadFailedPuzzleIds(storage: Storage = localStorage): Set<string> {
  return loadIdSet(FAILED_KEY, storage)
}

export function markPuzzleFailed(id: string, storage: Storage = localStorage): Set<string> {
  const next = loadFailedPuzzleIds(storage)
  next.add(id)
  saveIdSet(FAILED_KEY, next, storage)
  return next
}

export function getDailyPuzzle(pool: readonly PackPuzzle[], dateStr?: string): PackPuzzle | null {
  if (!pool.length) return null
  const today = dateStr ?? new Date().toISOString().slice(0, 10)
  let hash = 2166136261
  for (let i = 0; i < today.length; i += 1) {
    hash ^= today.charCodeAt(i)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return pool[hash % pool.length]
}
