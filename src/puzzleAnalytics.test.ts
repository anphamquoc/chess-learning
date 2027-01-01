import { describe, expect, it } from 'vitest'
import { upsertMistake } from './mistakes'
import { computePuzzleAnalytics } from './puzzleAnalytics'
import { deriveLearnerSetsFromProgress, finalizeAttempt, toggleProgressFavorite } from './puzzleLifecycle'
import type { PackPuzzle } from './puzzlePack'
import { saveChallengeRun } from './trainingData'
import { DEFAULT_TRAINING_FILTERS, filterPuzzles } from './trainingFilters'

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

const pool: PackPuzzle[] = [
  { id: 'p1', title: 'P1', theme: 'Back rank', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', line: [{ from: 'a1', to: 'a8' }], rating: 800, goal: 'mate', source: 'curated' },
  { id: 'p2', title: 'P2', theme: 'Knight fork', fen: '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1', line: [{ from: 'e4', to: 'f6' }], rating: 1200, goal: 'move', source: 'curated' },
  { id: 'p3', title: 'P3', theme: 'Pin', fen: '4k3/4q3/8/8/8/8/4R3/6K1 w - - 0 1', line: [{ from: 'e2', to: 'e7' }], rating: 1500, goal: 'move', source: 'curated' },
]

describe('puzzleAnalytics (v5 Phase 6)', () => {
  it('distinguishes no-data (null) from 0% when there are no attempts', () => {
    const store = memoryStorage()
    const stats = computePuzzleAnalytics(pool, { storage: store })
    expect(stats.installedUnique).toBe(3)
    expect(stats.unseenInScope).toBe(3)
    expect(stats.firstAttemptIndependentAccuracy.rate).toBeNull()
    expect(stats.hintRate).toBeNull()
  })

  it('reconciles installed/solved/unseen counts and excludes retries & skips from first-attempt accuracy', () => {
    const store = memoryStorage()
    finalizeAttempt({ attemptId: 'a1', puzzleId: 'p1', outcome: 'SOLVED', activeDurationMs: 4000, puzzleRating: 800 }, store)
    finalizeAttempt({ attemptId: 'a2', puzzleId: 'p2', outcome: 'SOLVED', hintCount: 1, activeDurationMs: 9000, puzzleRating: 1200 }, store)
    // Retrying p2 cleanly later must NOT inflate first-attempt accuracy
    finalizeAttempt({ attemptId: 'a3', puzzleId: 'p2', outcome: 'SOLVED', activeDurationMs: 3000, puzzleRating: 1200 }, store)
    // Marking favorite on unseen p3 must keep it unseen
    toggleProgressFavorite('p3', store)

    const stats = computePuzzleAnalytics(pool, { storage: store })
    expect(stats.installedUnique).toBe(3)
    expect(stats.independentlySolvedInScope).toBe(2)
    expect(stats.unseenInScope).toBe(1)
    expect(stats.firstAttemptIndependentAccuracy).toEqual({
      rate: 50,
      independentFirstSolves: 1,
      eligibleFirstAttempts: 2,
    })
    expect(stats.hintRate).toBe(33)
    // a1 (SOLVED), a2 (ASSISTED -> penalty), a3 (first indep SOLVED on p2 -> reward)
    expect(stats.ratingTrend.length).toBe(3)
  })

  it('matches Training Unseen filter exactly across solved, Survival/SRS-failed, hinted, favorite, multi-attempt, and uncached IDs (GJ15-01)', () => {
    const store = memoryStorage()
    const fixture: PackPuzzle[] = [
      { id: 'A', title: 'A', theme: 'Back rank', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', line: [{ from: 'a1', to: 'a8' }], rating: 900, goal: 'mate', source: 'curated' },
      { id: 'B', title: 'B', theme: 'Knight fork', fen: '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1', line: [{ from: 'e4', to: 'f6' }], rating: 1100, goal: 'move', source: 'curated' },
      { id: 'C', title: 'C', theme: 'Pin', fen: '4k3/4q3/8/8/8/8/4R3/6K1 w - - 0 1', line: [{ from: 'e2', to: 'e7' }], rating: 1200, goal: 'move', source: 'curated' },
      { id: 'D', title: 'D', theme: 'Back rank', fen: '6k1/1R6/8/8/8/8/8/R5K1 w - - 0 1', line: [{ from: 'a1', to: 'a8' }], rating: 1000, goal: 'mate', source: 'curated' },
      { id: 'E', title: 'E', theme: 'Pin', fen: '6k1/8/8/8/3q4/8/1B6/6K1 w - - 0 1', line: [{ from: 'b2', to: 'd4' }], rating: 1300, goal: 'move', source: 'curated' },
    ]

    // A: solved independently
    finalizeAttempt({ attemptId: 'att-a', puzzleId: 'A', outcome: 'SOLVED', puzzleRating: 900 }, store)
    // B: failed ONLY in Survival + SRS (zero regular attempts)
    upsertMistake({ fen: '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1', bestMove: 'e4f6', source: 'puzzle', puzzleId: 'B' }, Date.now(), store)
    saveChallengeRun({ id: 'run-1', mode: 'survival', score: 0, strikes: 1, failedPuzzleIds: ['B'], at: Date.now() }, store)
    // C: assisted/hinted
    finalizeAttempt({ attemptId: 'att-c', puzzleId: 'C', outcome: 'ASSISTED', hintCount: 1, puzzleRating: 1200 }, store)
    // D: unseen (even if favorited)
    toggleProgressFavorite('D', store)
    // E: attempted multiple times (failed then solved)
    finalizeAttempt({ attemptId: 'att-e1', puzzleId: 'E', outcome: 'FAILED', puzzleRating: 1300 }, store)
    finalizeAttempt({ attemptId: 'att-e2', puzzleId: 'E', outcome: 'SOLVED', puzzleRating: 1300 }, store)
    // F: uncached ID outside installed pool
    finalizeAttempt({ attemptId: 'att-f', puzzleId: 'F-uncached', outcome: 'SOLVED', puzzleRating: 1400 }, store)

    const stats = computePuzzleAnalytics(fixture, { storage: store })
    expect(stats.installedUnique).toBe(5)
    expect(stats.independentlySolvedInScope).toBe(2) // A, E
    expect(stats.seenInScope).toBe(4) // A, B, C, E
    expect(stats.unseenInScope).toBe(1) // D
    expect(stats.seenInScope + stats.unseenInScope).toBe(stats.installedUnique)
    expect(stats.allTimeAttempted).toBe(5) // A, B, C, E, F-uncached (no double count)

    const baseSets = deriveLearnerSetsFromProgress(store)
    const crossSeen = new Set<string>(baseSets.attempted)
    crossSeen.add('B')
    const trainingUnseen = filterPuzzles(
      fixture,
      { ...DEFAULT_TRAINING_FILTERS, status: 'unseen' },
      {
        favorites: baseSets.favorites,
        solved: baseSets.solved,
        failed: new Set([...baseSets.failed, 'B']),
        attempted: crossSeen,
        srsSeenIds: new Set(['B']),
      },
    )
    expect(trainingUnseen.length).toBe(stats.unseenInScope)
    expect(trainingUnseen.map((p) => p.id)).toEqual(['D'])
  })
})
