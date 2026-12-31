import { beforeEach, describe, expect, it } from 'vitest'
import { upsertMistake } from './mistakes'
import {
  exportPersonalTrainingBackup,
  importPersonalTrainingBackup,
  previewPersonalTrainingBackup,
} from './puzzleBackup'
import { finalizeAttempt, getPuzzleProgress, toggleProgressFavorite } from './puzzleLifecycle'
import { loadPersonalPuzzles, pinPersonalPuzzle, resetMemoryPuzzleStoreForTests } from './puzzleStore'

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => {
      map.delete(k)
    },
    setItem: (k, v) => {
      map.set(k, v)
    },
  }
}

beforeEach(() => {
  resetMemoryPuzzleStoreForTests()
})

describe('puzzleBackup (v5 Phase 6)', () => {
  it('exports and idempotently restores attempts, favorites, SRS mistakes, and personal puzzles', async () => {
    const src = memoryStorage()
    finalizeAttempt({ attemptId: 'bk-1', puzzleId: 'p1', outcome: 'SOLVED', puzzleRating: 1100 }, src)
    toggleProgressFavorite('p-fav', src)
    upsertMistake({ fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', bestMove: 'a1a8', source: 'puzzle' }, 1000, src)
    await pinPersonalPuzzle({
      id: 'pers-1',
      title: 'My Blunder',
      theme: 'Back rank',
      fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
      line: [{ from: 'a1', to: 'a8' }],
      rating: 1200,
      goal: 'mate',
      source: 'personal',
    })

    const backup = await exportPersonalTrainingBackup(src)
    expect(backup.kind).toBe('gambit-training-backup')
    expect(backup.attempts).toHaveLength(1)
    expect(backup.personalPuzzles).toHaveLength(1)

    const dst = memoryStorage()
    resetMemoryPuzzleStoreForTests()
    const json = JSON.stringify(backup)
    const firstRestore = await importPersonalTrainingBackup(json, dst)
    expect(firstRestore.mergedAttempts).toBe(1)
    expect(firstRestore.mergedMistakes).toBe(1)
    expect(firstRestore.mergedPersonalPuzzles).toBe(1)
    expect(getPuzzleProgress('p-fav', dst)?.isFavorite).toBe(true)
    expect(getPuzzleProgress('p1', dst)?.everSolvedIndependently).toBe(true)
    expect((await loadPersonalPuzzles()).some((p) => p.id === 'pers-1')).toBe(true)

    // Second restore skips duplicate attempt IDs
    const secondRestore = await importPersonalTrainingBackup(json, dst)
    expect(secondRestore.mergedAttempts).toBe(0)
    expect(secondRestore.conflictsSkipped).toBe(1)

    const preview = previewPersonalTrainingBackup(json)
    expect(preview.schemaVersion).toBe(1)
    expect(preview.attemptsCount).toBe(1)
    expect(preview.mistakesCount).toBe(1)
    expect(preview.personalPuzzlesCount).toBe(1)
  })

  it('supports replace mode and rolls back existing data if restore throws mid-write', async () => {
    const src = memoryStorage()
    finalizeAttempt({ attemptId: 'incoming-1', puzzleId: 'p-in', outcome: 'SOLVED', puzzleRating: 1300 }, src)
    const backupJson = JSON.stringify(await exportPersonalTrainingBackup(src))

    const dst = memoryStorage()
    finalizeAttempt({ attemptId: 'existing-1', puzzleId: 'p-old', outcome: 'SOLVED', puzzleRating: 1100 }, dst)

    // Replace mode swaps out old attempts cleanly
    const replaced = await importPersonalTrainingBackup(backupJson, dst, { mode: 'replace' })
    expect(replaced.mode).toBe('replace')
    expect(getPuzzleProgress('p-old', dst)).toBeNull()
    expect(getPuzzleProgress('p-in', dst)?.everSolvedIndependently).toBe(true)

    // Corrupt mid-write should restore snapshot atomically
    const brokenBackup = JSON.stringify({
      ...JSON.parse(backupJson),
      mistakes: [],
    })
    let threw = false
    const failingStorage: Storage = {
      get length() {
        return dst.length
      },
      clear: () => dst.clear(),
      getItem: (k) => dst.getItem(k),
      key: (i) => dst.key(i),
      removeItem: (k) => dst.removeItem(k),
      setItem: (k, v) => {
        if (k === 'gambit-rush-best:v1' && !threw) {
          threw = true
          throw new Error('simulated_quota_error')
        }
        dst.setItem(k, v)
      },
    }
    await expect(importPersonalTrainingBackup(brokenBackup, failingStorage, { mode: 'replace' })).rejects.toThrow(
      'simulated_quota_error',
    )
    expect(getPuzzleProgress('p-in', dst)?.everSolvedIndependently).toBe(true)
  })
})
