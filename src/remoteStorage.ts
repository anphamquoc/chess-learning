export type ProgressSyncState = 'guest' | 'loading' | 'saving' | 'synced' | 'error'

export interface ProgressSyncMeta {
  state: ProgressSyncState
  lastSyncedAt: string | null
  lastError: string | null
  pendingCount: number
}

interface PendingDelta {
  attempts: Map<string, unknown>
  progress: Record<string, unknown>
  ratingLedger: Record<string, unknown>
  mistakes: Map<string, unknown>
  deleteMistakeIds: Set<string>
  personalPuzzles: Map<string, unknown>
  setKv: Record<string, string>
  deleteKv: Set<string>
}

interface ServerProgressPayload {
  attempts?: Array<{ attemptId: string } & Record<string, unknown>>
  progress?: Record<string, unknown>
  ratingLedger?: Record<string, unknown>
  mistakes?: Array<{ id: string } & Record<string, unknown>>
  personalPuzzles?: Array<{ id: string } & Record<string, unknown>>
  kv?: Record<string, string>
  syncedAt?: string
}

const ATTEMPT_V2_PREFIX = 'gambit-puzzle-attempts:v2:'
const PROGRESS_V2_KEY = 'gambit-puzzle-progress:v2'
const LEDGER_V2_KEY = 'gambit-rating-ledger:v2'
const MISTAKE_PREFIX = 'gambit-mistakes:v1:'
const DEBOUNCE_MS = 350

const mem = new Map<string, string>()
let syncEnabled = false
let hydrating = false
let syncState: ProgressSyncState = 'guest'
let lastSyncedAt: string | null = null
let lastSyncError: string | null = null
let flushTimer: ReturnType<typeof setTimeout> | null = null
let inFlightFlush: Promise<boolean> | null = null
const listeners = new Set<(state: ProgressSyncState) => void>()
const metaListeners = new Set<(meta: ProgressSyncMeta) => void>()

function emptyDelta(): PendingDelta {
  return {
    attempts: new Map(),
    progress: {},
    ratingLedger: {},
    mistakes: new Map(),
    deleteMistakeIds: new Set(),
    personalPuzzles: new Map(),
    setKv: {},
    deleteKv: new Set(),
  }
}

let pending = emptyDelta()

function countPending(d: PendingDelta): number {
  return (
    d.attempts.size +
    Object.keys(d.progress).length +
    Object.keys(d.ratingLedger).length +
    d.mistakes.size +
    d.deleteMistakeIds.size +
    d.personalPuzzles.size +
    Object.keys(d.setKv).length +
    d.deleteKv.size
  )
}

function hasPendingChanges(d: PendingDelta): boolean {
  return countPending(d) > 0
}

export function getProgressSyncMeta(): ProgressSyncMeta {
  return {
    state: syncState,
    lastSyncedAt,
    lastError: lastSyncError,
    pendingCount: countPending(pending),
  }
}

function emitMeta(): void {
  const meta = getProgressSyncMeta()
  for (const fn of metaListeners) fn(meta)
}

function setSyncState(next: ProgressSyncState): void {
  const changed = syncState !== next
  syncState = next
  if (changed) {
    for (const fn of listeners) fn(next)
  }
  emitMeta()
}

export function getProgressSyncState(): ProgressSyncState {
  return syncState
}

export function subscribeProgressSync(listener: (state: ProgressSyncState) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function subscribeProgressSyncMeta(listener: (meta: ProgressSyncMeta) => void): () => void {
  metaListeners.add(listener)
  return () => {
    metaListeners.delete(listener)
  }
}

export function retryProgressSync(): Promise<boolean> {
  return flushPendingProgress()
}

function scheduleFlush(): void {
  if (!syncEnabled || hydrating) return
  if (syncState !== 'loading') {
    setSyncState('saving')
  } else {
    emitMeta()
  }
  if (flushTimer !== null) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    void flushPendingProgress()
  }, DEBOUNCE_MS)
}

function queueSet(key: string, value: string): void {
  if (!syncEnabled || hydrating) return
  try {
    if (key.startsWith(ATTEMPT_V2_PREFIX)) {
      const parsed = JSON.parse(value) as { attemptId?: string }
      if (parsed?.attemptId) pending.attempts.set(parsed.attemptId, parsed)
      scheduleFlush()
      return
    }
    if (key === PROGRESS_V2_KEY) {
      const parsed = JSON.parse(value) as Record<string, unknown>
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        Object.assign(pending.progress, parsed)
      }
      scheduleFlush()
      return
    }
    if (key === LEDGER_V2_KEY) {
      const parsed = JSON.parse(value) as Record<string, unknown>
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        Object.assign(pending.ratingLedger, parsed)
      }
      scheduleFlush()
      return
    }
    if (key.startsWith(MISTAKE_PREFIX)) {
      const parsed = JSON.parse(value) as { id?: string }
      if (parsed?.id) {
        pending.mistakes.set(parsed.id, parsed)
        pending.deleteMistakeIds.delete(parsed.id)
      }
      scheduleFlush()
      return
    }
    pending.setKv[key] = value
    pending.deleteKv.delete(key)
    scheduleFlush()
  } catch {
    // Ignore unparseable transient writes.
  }
}

function queueDelete(key: string): void {
  if (!syncEnabled || hydrating) return
  if (key.startsWith(MISTAKE_PREFIX)) {
    const id = key.slice(MISTAKE_PREFIX.length)
    if (id) {
      pending.mistakes.delete(id)
      pending.deleteMistakeIds.add(id)
      scheduleFlush()
    }
    return
  }
  delete pending.setKv[key]
  pending.deleteKv.add(key)
  scheduleFlush()
}

/**
 * Pure in-memory Storage implementation backed by PostgreSQL sync when authenticated.
 * NEVER touches window.localStorage or window.sessionStorage.
 */
export const appStorage: Storage = {
  get length(): number {
    return mem.size
  },
  key(index: number): string | null {
    return Array.from(mem.keys())[index] ?? null
  },
  getItem(key: string): string | null {
    return mem.get(key) ?? null
  },
  setItem(key: string, value: string): void {
    const str = String(value)
    mem.set(key, str)
    queueSet(key, str)
  },
  removeItem(key: string): void {
    mem.delete(key)
    queueDelete(key)
  },
  clear(): void {
    mem.clear()
  },
}

export function queuePersonalPuzzleSync(puzzle: { id: string } & Record<string, unknown>): void {
  if (!syncEnabled || hydrating || !puzzle?.id) return
  pending.personalPuzzles.set(puzzle.id, puzzle)
  scheduleFlush()
}

export function setProgressSyncEnabled(enabled: boolean): void {
  syncEnabled = enabled
  if (!enabled) {
    if (flushTimer !== null) {
      clearTimeout(flushTimer)
      flushTimer = null
    }
    lastSyncedAt = null
    lastSyncError = null
    setSyncState('guest')
  }
}

export function clearAppStorage(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  mem.clear()
  pending = emptyDelta()
  lastSyncError = null
  if (!syncEnabled) lastSyncedAt = null
  setSyncState(syncEnabled ? 'synced' : 'guest')
}

export async function flushPendingProgress(options: { keepalive?: boolean } = {}): Promise<boolean> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (!syncEnabled) return false
  if (!hasPendingChanges(pending)) return true
  if (inFlightFlush) {
    await inFlightFlush
    return flushPendingProgress(options)
  }

  const batch = pending
  pending = emptyDelta()
  const body = JSON.stringify({
    attempts: Array.from(batch.attempts.values()),
    progress: batch.progress,
    ratingLedger: batch.ratingLedger,
    mistakes: Array.from(batch.mistakes.values()),
    deleteMistakeIds: Array.from(batch.deleteMistakeIds.values()),
    personalPuzzles: Array.from(batch.personalPuzzles.values()),
    setKv: batch.setKv,
    deleteKv: Array.from(batch.deleteKv.values()),
  })

  const run = (async () => {
    setSyncState('saving')
    try {
      const res = await fetch('/api/progress', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body,
        ...(options.keepalive ? { keepalive: true } : {}),
      })
      if (!res.ok) throw new Error(`Progress sync failed (${res.status})`)
      lastSyncedAt = new Date().toISOString()
      lastSyncError = null
      setSyncState(hasPendingChanges(pending) ? 'saving' : 'synced')
      return true
    } catch (err) {
      lastSyncError = err instanceof Error ? err.message : 'Progress sync unavailable'
      // Re-queue failed batch so no progress is silently dropped
      for (const [k, v] of batch.attempts) {
        if (!pending.attempts.has(k)) pending.attempts.set(k, v)
      }
      pending.progress = { ...batch.progress, ...pending.progress }
      pending.ratingLedger = { ...batch.ratingLedger, ...pending.ratingLedger }
      for (const [k, v] of batch.mistakes) {
        if (!pending.mistakes.has(k) && !pending.deleteMistakeIds.has(k)) pending.mistakes.set(k, v)
      }
      for (const id of batch.deleteMistakeIds) {
        if (!pending.mistakes.has(id)) pending.deleteMistakeIds.add(id)
      }
      for (const [k, v] of batch.personalPuzzles) {
        if (!pending.personalPuzzles.has(k)) pending.personalPuzzles.set(k, v)
      }
      pending.setKv = { ...batch.setKv, ...pending.setKv }
      for (const k of batch.deleteKv) {
        if (!Object.hasOwn(pending.setKv, k)) pending.deleteKv.add(k)
      }
      setSyncState('error')
      return false
    } finally {
      inFlightFlush = null
    }
  })()

  inFlightFlush = run
  return run
}

export async function hydrateProgressFromServer(
  onPersonalPuzzle?: (puzzle: Record<string, unknown>) => Promise<void> | void,
): Promise<{ ok: boolean; personalCount: number }> {
  if (!syncEnabled) return { ok: false, personalCount: 0 }
  setSyncState('loading')
  try {
    const res = await fetch('/api/progress', {
      method: 'GET',
      credentials: 'same-origin',
    })
    if (!res.ok) {
      lastSyncError = `Progress load failed (${res.status})`
      setSyncState('error')
      return { ok: false, personalCount: 0 }
    }
    const payload = (await res.json()) as ServerProgressPayload
    hydrating = true
    try {
      mem.clear()
      for (const [k, v] of Object.entries(payload.kv ?? {})) {
        if (typeof v === 'string') mem.set(k, v)
      }
      for (const att of payload.attempts ?? []) {
        if (att?.attemptId) {
          mem.set(ATTEMPT_V2_PREFIX + att.attemptId, JSON.stringify(att))
        }
      }
      if (payload.progress && typeof payload.progress === 'object') {
        mem.set(PROGRESS_V2_KEY, JSON.stringify(payload.progress))
      }
      if (payload.ratingLedger && typeof payload.ratingLedger === 'object') {
        mem.set(LEDGER_V2_KEY, JSON.stringify(payload.ratingLedger))
      }
      for (const m of payload.mistakes ?? []) {
        if (m?.id) {
          mem.set(MISTAKE_PREFIX + m.id, JSON.stringify(m))
        }
      }
    } finally {
      hydrating = false
    }

    let personalCount = 0
    if (onPersonalPuzzle && Array.isArray(payload.personalPuzzles)) {
      for (const p of payload.personalPuzzles) {
        if (p && typeof p.id === 'string') {
          await onPersonalPuzzle(p)
          personalCount += 1
        }
      }
    }
    lastSyncedAt = payload.syncedAt ?? new Date().toISOString()
    lastSyncError = null
    setSyncState('synced')
    return { ok: true, personalCount }
  } catch (err) {
    lastSyncError = err instanceof Error ? err.message : 'Progress load failed'
    setSyncState('error')
    return { ok: false, personalCount: 0 }
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && syncEnabled && hasPendingChanges(pending)) {
      void flushPendingProgress({ keepalive: true })
    }
  })
  window.addEventListener('beforeunload', () => {
    if (syncEnabled && hasPendingChanges(pending)) {
      void flushPendingProgress({ keepalive: true })
    }
  })
  window.addEventListener('pagehide', () => {
    if (syncEnabled && hasPendingChanges(pending)) {
      void flushPendingProgress({ keepalive: true })
    }
  })
}
