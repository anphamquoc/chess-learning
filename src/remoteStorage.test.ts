import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  appStorage,
  clearAppStorage,
  flushPendingProgress,
  getProgressSyncMeta,
  hydrateProgressFromServer,
  queuePersonalPuzzleSync,
  retryProgressSync,
  setProgressSyncEnabled,
} from './remoteStorage'

beforeEach(() => {
  setProgressSyncEnabled(false)
  clearAppStorage()
})

afterEach(() => {
  setProgressSyncEnabled(false)
  clearAppStorage()
  vi.unstubAllGlobals()
})

describe('remoteStorage (zero-localStorage PostgreSQL sync)', () => {
  it('routes writes into structured delta buckets and flushes to /api/progress', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> })
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }),
    )

    setProgressSyncEnabled(true)
    appStorage.setItem('gambit-puzzle-attempts:v2:a1', JSON.stringify({ attemptId: 'a1', puzzleId: 'p1', outcome: 'SOLVED' }))
    appStorage.setItem('gambit-puzzle-progress:v2', JSON.stringify({ p1: { puzzleId: 'p1', revision: 1 } }))
    appStorage.setItem('gambit-rating-ledger:v2', JSON.stringify({ a1: { attemptId: 'a1', delta: 8 } }))
    appStorage.setItem('gambit-mistakes:v1:m1', JSON.stringify({ id: 'm1', fen: 'x', bestMove: 'a1a8' }))
    appStorage.setItem('gambit-puzzle-rating:v1', '1208')
    queuePersonalPuzzleSync({ id: 'pers-1', title: 'My Blunder' })

    const ok = await flushPendingProgress()
    expect(ok).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('/api/progress')
    expect((calls[0].body.attempts as unknown[]).length).toBe(1)
    expect((calls[0].body.mistakes as unknown[]).length).toBe(1)
    expect((calls[0].body.personalPuzzles as unknown[]).length).toBe(1)
    expect((calls[0].body.setKv as Record<string, string>)['gambit-puzzle-rating:v1']).toBe('1208')
  })

  it('hydrates in-memory appStorage from GET /api/progress without echoing writes back', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.method).toBe('GET')
      return new Response(
        JSON.stringify({
          attempts: [{ attemptId: 'a9', puzzleId: 'p9', outcome: 'SOLVED' }],
          progress: { p9: { puzzleId: 'p9', everSolvedIndependently: true, revision: 3 } },
          ratingLedger: { a9: { attemptId: 'a9', delta: 6 } },
          mistakes: [{ id: 'm9', fen: 'y', bestMove: 'e2e4' }],
          personalPuzzles: [{ id: 'pers-9', title: 'Pinned' }],
          kv: { 'gambit-puzzle-rating:v1': '1250' },
        }),
        { status: 200 },
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const pinned: string[] = []
    setProgressSyncEnabled(true)
    const res = await hydrateProgressFromServer((p) => {
      pinned.push(String(p.id))
    })
    expect(res).toEqual({ ok: true, personalCount: 1 })
    expect(pinned).toEqual(['pers-9'])
    expect(appStorage.getItem('gambit-puzzle-rating:v1')).toBe('1250')
    expect(appStorage.getItem('gambit-puzzle-attempts:v2:a9')).toContain('SOLVED')
    expect(appStorage.getItem('gambit-mistakes:v1:m9')).toContain('e2e4')

    // Flushing after hydrate should be a no-op (zero extra POST)
    await flushPendingProgress()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(getProgressSyncMeta().lastSyncedAt).toBeTruthy()
    expect(getProgressSyncMeta().pendingCount).toBe(0)
  })

  it('tracks pendingCount, retains failed deltas and error message, and recovers via retryProgressSync', async () => {
    let shouldFail = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (shouldFail) return new Response('down', { status: 503 })
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }),
    )

    setProgressSyncEnabled(true)
    appStorage.setItem('gambit-puzzle-rating:v1', '1280')
    expect(getProgressSyncMeta().pendingCount).toBe(1)
    expect(getProgressSyncMeta().state).toBe('saving')

    const failed = await flushPendingProgress()
    expect(failed).toBe(false)
    expect(getProgressSyncMeta().state).toBe('error')
    expect(getProgressSyncMeta().lastError).toContain('503')
    expect(getProgressSyncMeta().pendingCount).toBe(1)

    shouldFail = false
    const recovered = await retryProgressSync()
    expect(recovered).toBe(true)
    expect(getProgressSyncMeta().state).toBe('synced')
    expect(getProgressSyncMeta().lastError).toBeNull()
    expect(getProgressSyncMeta().pendingCount).toBe(0)
  })
})
