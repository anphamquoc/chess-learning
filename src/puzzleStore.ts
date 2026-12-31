import { clearCustomPuzzles, loadCustomPuzzles, saveCustomPuzzles } from './puzzlePack'
import type { PackPuzzle } from './puzzlePack'
import { appStorage, queuePersonalPuzzleSync } from './remoteStorage'

const DB_NAME = 'gambit-puzzles-db'
const DB_VERSION = 2
const CUSTOM_STORE = 'customPuzzles'
const CATALOG_STORE = 'catalogPuzzles'
const PACKS_STORE = 'packs'
const JOBS_STORE = 'downloadJobs'
const PERSONAL_STORE = 'personalPuzzles'

const FAVORITES_KEY = 'gambit-puzzle-favorites:v1'
const SOLVED_KEY = 'gambit-puzzle-solved:v1'
const FAILED_KEY = 'gambit-puzzle-failed:v1'
const PERSONAL_FALLBACK_KEY = 'gambit-personal-puzzles:v2'
const PACKS_FALLBACK_KEY = 'gambit-installed-packs:v2'

export type PackInstallState =
  | 'NOT_INSTALLED'
  | 'QUEUED'
  | 'DOWNLOADING'
  | 'VERIFYING'
  | 'IMPORTING'
  | 'READY'
  | 'PARTIAL'
  | 'FAILED'
  | 'CANCELLED'
  | 'UPDATE_AVAILABLE'
  | 'REMOVING'

export interface InstalledPackRecord {
  id: string
  releaseId: string
  name: string
  state: PackInstallState
  installedShardIds: string[]
  expectedShardIds: string[]
  uniqueCount: number
  compressedBytes: number
  decodedBytes: number
  updatedAt: string
  lastUsedAt?: string
  error?: string
}

export interface DownloadJobRecord {
  jobId: string
  packId: string
  releaseId: string
  state: PackInstallState
  completedShardIds: string[]
  failedShardIds: string[]
  failedShardErrors?: Record<string, string>
  pendingShardIds: string[]
  bytesDownloaded: number
  lastAttemptAt?: string
  updatedAt: string
  error?: string
}

export interface CatalogQueryOptions {
  ratingMin?: number
  ratingMax?: number
  themes?: string[]
  themeMatch?: 'any' | 'all'
  sources?: string[]
  limit?: number
}

// In-memory fallback used only when IndexedDB is unavailable (e.g. unit tests / restricted contexts)
const memCatalog = new Map<string, PackPuzzle>()
const memPacks = new Map<string, InstalledPackRecord>()
const memJobs = new Map<string, DownloadJobRecord>()
const memPersonal = new Map<string, PackPuzzle>()

export function resetMemoryPuzzleStoreForTests(): void {
  memCatalog.clear()
  memPacks.clear()
  memJobs.clear()
  memPersonal.clear()
}

let cachedDbPromise: Promise<IDBDatabase | null> | null = null

function openPuzzleDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (cachedDbPromise) return cachedDbPromise
  const p = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(CUSTOM_STORE)) {
          db.createObjectStore(CUSTOM_STORE, { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains(CATALOG_STORE)) {
          const catalog = db.createObjectStore(CATALOG_STORE, { keyPath: 'id' })
          catalog.createIndex('byRating', 'rating', { unique: false })
          catalog.createIndex('bySource', 'source', { unique: false })
          catalog.createIndex('byThemes', 'themes', { unique: false, multiEntry: true })
          catalog.createIndex('byPackIds', 'packIds', { unique: false, multiEntry: true })
          catalog.createIndex('byCanonicalHash', 'canonicalHash', { unique: false })
        }
        if (!db.objectStoreNames.contains(PACKS_STORE)) {
          db.createObjectStore(PACKS_STORE, { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains(JOBS_STORE)) {
          db.createObjectStore(JOBS_STORE, { keyPath: 'jobId' })
        }
        if (!db.objectStoreNames.contains(PERSONAL_STORE)) {
          db.createObjectStore(PERSONAL_STORE, { keyPath: 'id' })
        }
      }
      req.onsuccess = () => {
        const db = req.result
        db.onversionchange = () => {
          db.close()
          cachedDbPromise = null
        }
        db.onclose = () => {
          cachedDbPromise = null
        }
        resolve(db)
      }
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  cachedDbPromise = p
  return p
}

export async function loadIndexedPuzzles(): Promise<PackPuzzle[]> {
  const db = await openPuzzleDb()
  if (!db) {
    const merged = new Map<string, PackPuzzle>()
    for (const item of loadCustomPuzzles()) merged.set(item.id, item)
    for (const item of memCatalog.values()) merged.set(item.id, item)
    for (const item of memPersonal.values()) merged.set(item.id, item)
    return Array.from(merged.values())
  }
  return new Promise((resolve) => {
    try {
      const storeNames = [CUSTOM_STORE, CATALOG_STORE, PERSONAL_STORE].filter((n) => db.objectStoreNames.contains(n))
      const tx = db.transaction(storeNames, 'readonly')
      const merged = new Map<string, PackPuzzle>()
      const collect = (name: string) =>
        new Promise<void>((done) => {
          const req = tx.objectStore(name).getAll()
          req.onsuccess = () => {
            const rows = Array.isArray(req.result) ? (req.result as PackPuzzle[]) : []
            for (const row of rows) {
              if (row && typeof row.id === 'string') merged.set(row.id, row)
            }
            done()
          }
          req.onerror = () => done()
        })
      void Promise.all(storeNames.map(collect)).then(() => {
        if (!merged.size) {
          for (const item of loadCustomPuzzles()) merged.set(item.id, item)
        }
        resolve(Array.from(merged.values()))
      })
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
      const tx = db.transaction(CUSTOM_STORE, 'readwrite')
      const store = tx.objectStore(CUSTOM_STORE)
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
      const tx = db.transaction(CUSTOM_STORE, 'readwrite')
      tx.objectStore(CUSTOM_STORE).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

function normalizeForCatalog(item: PackPuzzle, packId: string): PackPuzzle {
  const existingThemes = new Set<string>()
  if (item.theme) existingThemes.add(item.theme)
  if (Array.isArray(item.themes)) {
    for (const th of item.themes) if (th) existingThemes.add(th)
  }
  const existingPacks = new Set<string>(item.packIds ?? [])
  existingPacks.add(packId)
  return {
    ...item,
    themes: Array.from(existingThemes),
    packIds: Array.from(existingPacks),
  }
}

/**
 * Atomically upserts a verified shard's puzzles into catalogPuzzles,
 * merging packIds membership so overlapping packs never duplicate records.
 */
export async function upsertCatalogShard(items: PackPuzzle[], packId: string): Promise<number> {
  const db = await openPuzzleDb()
  if (!db) {
    for (const item of items) {
      const prev = memCatalog.get(item.id)
      const mergedPackIds = new Set<string>([...(prev?.packIds ?? []), ...(item.packIds ?? []), packId])
      memCatalog.set(item.id, { ...normalizeForCatalog(item, packId), packIds: Array.from(mergedPackIds) })
    }
    return memCatalog.size
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(CATALOG_STORE, 'readwrite')
      const store = tx.objectStore(CATALOG_STORE)
      for (const item of items) {
        const req = store.get(item.id)
        req.onsuccess = () => {
          const prev = req.result as PackPuzzle | undefined
          const mergedPackIds = new Set<string>([...(prev?.packIds ?? []), ...(item.packIds ?? []), packId])
          store.put({
            ...normalizeForCatalog(item, packId),
            packIds: Array.from(mergedPackIds),
          })
        }
      }
      tx.oncomplete = () => {
        void countCatalogUnique().then(resolve)
      }
      tx.onerror = () => reject(tx.error ?? new Error('Failed to commit shard puzzles'))
    } catch (err) {
      reject(err)
    }
  })
}

export async function countCatalogUnique(): Promise<number> {
  const db = await openPuzzleDb()
  if (!db) return memCatalog.size
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(CATALOG_STORE, 'readonly')
      const req = tx.objectStore(CATALOG_STORE).count()
      req.onsuccess = () => resolve(typeof req.result === 'number' ? req.result : 0)
      req.onerror = () => resolve(0)
    } catch {
      resolve(0)
    }
  })
}

export async function queryCatalogPuzzles(options: CatalogQueryOptions = {}): Promise<PackPuzzle[]> {
  const { ratingMin, ratingMax, themes, themeMatch = 'any', sources, limit } = options
  const matchesFilter = (p: PackPuzzle): boolean => {
    if (ratingMin !== undefined && p.rating < ratingMin) return false
    if (ratingMax !== undefined && p.rating > ratingMax) return false
    if (sources && sources.length > 0 && !sources.includes(p.source ?? 'curated')) return false
    if (themes && themes.length > 0) {
      const keys = new Set([p.theme, ...(p.themes ?? [])])
      const ok = themeMatch === 'all' ? themes.every((t) => keys.has(t)) : themes.some((t) => keys.has(t))
      if (!ok) return false
    }
    return true
  }

  const db = await openPuzzleDb()
  if (!db) {
    const out: PackPuzzle[] = []
    for (const p of memCatalog.values()) {
      if (matchesFilter(p)) {
        out.push(p)
        if (limit && out.length >= limit) break
      }
    }
    return out
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(CATALOG_STORE, 'readonly')
      const store = tx.objectStore(CATALOG_STORE)
      const hasRange = ratingMin !== undefined || ratingMax !== undefined
      const keyRange =
        ratingMin !== undefined && ratingMax !== undefined
          ? IDBKeyRange.bound(ratingMin, ratingMax)
          : ratingMin !== undefined
            ? IDBKeyRange.lowerBound(ratingMin)
            : ratingMax !== undefined
              ? IDBKeyRange.upperBound(ratingMax)
              : undefined
      const source = hasRange && store.indexNames.contains('byRating') ? store.index('byRating') : store
      const req = source.openCursor(keyRange)
      const out: PackPuzzle[] = []
      req.onsuccess = () => {
        const cursor = req.result
        if (!cursor) {
          resolve(out)
          return
        }
        const value = cursor.value as PackPuzzle
        if (matchesFilter(value)) {
          out.push(value)
          if (limit && out.length >= limit) {
            resolve(out)
            return
          }
        }
        cursor.continue()
      }
      req.onerror = () => resolve(out)
    } catch {
      resolve([])
    }
  })
}

export async function pinPersonalPuzzle(
  puzzle: PackPuzzle,
  options: { skipRemoteSync?: boolean } = {},
): Promise<void> {
  const pinned: PackPuzzle = {
    ...puzzle,
    source: puzzle.source === 'generated' ? 'generated' : 'personal',
  }
  if (!options.skipRemoteSync) {
    queuePersonalPuzzleSync(pinned as unknown as { id: string } & Record<string, unknown>)
  }
  const db = await openPuzzleDb()
  if (!db) {
    memPersonal.set(pinned.id, pinned)
    try {
      const raw = appStorage.getItem(PERSONAL_FALLBACK_KEY)
      const list = raw ? (JSON.parse(raw) as PackPuzzle[]) : []
      const map = new Map(list.map((p) => [p.id, p]))
      map.set(pinned.id, pinned)
      appStorage.setItem(PERSONAL_FALLBACK_KEY, JSON.stringify([...map.values()]))
    } catch {
      // Ignore quota errors.
    }
    return
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PERSONAL_STORE, 'readwrite')
      tx.objectStore(PERSONAL_STORE).put(pinned)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function loadPersonalPuzzles(): Promise<PackPuzzle[]> {
  const db = await openPuzzleDb()
  if (!db) {
    if (memPersonal.size > 0) return Array.from(memPersonal.values())
    try {
      const raw = appStorage.getItem(PERSONAL_FALLBACK_KEY)
      return raw ? (JSON.parse(raw) as PackPuzzle[]) : []
    } catch {
      return []
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PERSONAL_STORE, 'readonly')
      const req = tx.objectStore(PERSONAL_STORE).getAll()
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as PackPuzzle[]) : [])
      req.onerror = () => resolve([])
    } catch {
      resolve([])
    }
  })
}

/**
 * Separates pack membership removal from physical deletion:
 * - Only deletes a catalog puzzle when no other installed pack references it.
 * - If a doomed puzzle is in `protectedIds` (favorites, due SRS, active puzzle),
 *   pins a copy into `personalPuzzles` BEFORE deleting from catalogPuzzles.
 */
export async function removePackMembershipAndGc(
  packId: string,
  protectedIds: Set<string> = new Set(),
): Promise<{ remainingCatalogCount: number; deletedCount: number; pinnedCount: number }> {
  const db = await openPuzzleDb()
  if (!db) {
    let deletedCount = 0
    let pinnedCount = 0
    for (const [id, p] of Array.from(memCatalog.entries())) {
      const nextPacks = (p.packIds ?? []).filter((pid) => pid !== packId)
      if (nextPacks.length === (p.packIds ?? []).length) continue
      if (nextPacks.length > 0) {
        memCatalog.set(id, { ...p, packIds: nextPacks })
      } else {
        if (protectedIds.has(id)) {
          memPersonal.set(id, { ...p })
          pinnedCount += 1
        }
        memCatalog.delete(id)
        deletedCount += 1
      }
    }
    memPacks.delete(packId)
    return { remainingCatalogCount: memCatalog.size, deletedCount, pinnedCount }
  }

  return new Promise((resolve, reject) => {
    try {
      let deletedCount = 0
      let pinnedCount = 0
      const tx = db.transaction([CATALOG_STORE, PERSONAL_STORE, PACKS_STORE], 'readwrite')
      const catalog = tx.objectStore(CATALOG_STORE)
      const personal = tx.objectStore(PERSONAL_STORE)
      const packs = tx.objectStore(PACKS_STORE)
      const index = catalog.indexNames.contains('byPackIds') ? catalog.index('byPackIds') : null
      const req = index ? index.openCursor(IDBKeyRange.only(packId)) : catalog.openCursor()
      req.onsuccess = () => {
        const cursor = req.result
        if (!cursor) {
          packs.delete(packId)
          return
        }
        const value = cursor.value as PackPuzzle
        const nextPacks = (value.packIds ?? []).filter((pid) => pid !== packId)
        if (nextPacks.length > 0) {
          cursor.update({ ...value, packIds: nextPacks })
        } else {
          if (protectedIds.has(value.id)) {
            personal.put({ ...value })
            pinnedCount += 1
          }
          cursor.delete()
          deletedCount += 1
        }
        cursor.continue()
      }
      tx.oncomplete = () => {
        void countCatalogUnique().then((remainingCatalogCount) =>
          resolve({ remainingCatalogCount, deletedCount, pinnedCount }),
        )
      }
      tx.onerror = () => reject(tx.error ?? new Error('Failed to remove pack'))
    } catch (err) {
      reject(err)
    }
  })
}

export async function loadInstalledPacks(): Promise<InstalledPackRecord[]> {
  const db = await openPuzzleDb()
  if (!db) {
    if (memPacks.size > 0) return Array.from(memPacks.values())
    try {
      const raw = appStorage.getItem(PACKS_FALLBACK_KEY)
      return raw ? (JSON.parse(raw) as InstalledPackRecord[]) : []
    } catch {
      return []
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PACKS_STORE, 'readonly')
      const req = tx.objectStore(PACKS_STORE).getAll()
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as InstalledPackRecord[]) : [])
      req.onerror = () => resolve([])
    } catch {
      resolve([])
    }
  })
}

export async function saveInstalledPack(record: InstalledPackRecord): Promise<void> {
  const db = await openPuzzleDb()
  if (!db) {
    memPacks.set(record.id, record)
    try {
      appStorage.setItem(PACKS_FALLBACK_KEY, JSON.stringify(Array.from(memPacks.values())))
    } catch {
      // Ignore quota errors.
    }
    return
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PACKS_STORE, 'readwrite')
      tx.objectStore(PACKS_STORE).put(record)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function loadDownloadJobs(): Promise<DownloadJobRecord[]> {
  const db = await openPuzzleDb()
  if (!db) return Array.from(memJobs.values())
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(JOBS_STORE, 'readonly')
      const req = tx.objectStore(JOBS_STORE).getAll()
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as DownloadJobRecord[]) : [])
      req.onerror = () => resolve([])
    } catch {
      resolve([])
    }
  })
}

export async function saveDownloadJob(job: DownloadJobRecord): Promise<void> {
  const db = await openPuzzleDb()
  if (!db) {
    memJobs.set(job.jobId, job)
    return
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(JOBS_STORE, 'readwrite')
      tx.objectStore(JOBS_STORE).put(job)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function getStorageEstimate(): Promise<{
  usageBytes: number | null
  quotaBytes: number | null
  persisted: boolean | null
}> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      return { usageBytes: null, quotaBytes: null, persisted: null }
    }
    const est = typeof navigator.storage.estimate === 'function' ? await navigator.storage.estimate() : null
    const persisted = typeof navigator.storage.persisted === 'function' ? await navigator.storage.persisted() : null
    return {
      usageBytes: typeof est?.usage === 'number' ? est.usage : null,
      quotaBytes: typeof est?.quota === 'number' ? est.quota : null,
      persisted,
    }
  } catch {
    return { usageBytes: null, quotaBytes: null, persisted: null }
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist()
    }
    return false
  } catch {
    return false
  }
}

function loadIdSet(key: string, storage: Storage = appStorage): Set<string> {
  try {
    const raw = storage.getItem(key)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function saveIdSet(key: string, set: Set<string>, storage: Storage = appStorage): void {
  try {
    storage.setItem(key, JSON.stringify([...set]))
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadFavoritePuzzleIds(storage: Storage = appStorage): Set<string> {
  return loadIdSet(FAVORITES_KEY, storage)
}

export function toggleFavoritePuzzle(id: string, storage: Storage = appStorage): Set<string> {
  const next = loadFavoritePuzzleIds(storage)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  saveIdSet(FAVORITES_KEY, next, storage)
  return next
}

export function loadSolvedPuzzleIds(storage: Storage = appStorage): Set<string> {
  return loadIdSet(SOLVED_KEY, storage)
}

export function markPuzzleSolved(id: string, storage: Storage = appStorage): Set<string> {
  const next = loadSolvedPuzzleIds(storage)
  next.add(id)
  saveIdSet(SOLVED_KEY, next, storage)
  return next
}

export function loadFailedPuzzleIds(storage: Storage = appStorage): Set<string> {
  return loadIdSet(FAILED_KEY, storage)
}

export function markPuzzleFailed(id: string, storage: Storage = appStorage): Set<string> {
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
