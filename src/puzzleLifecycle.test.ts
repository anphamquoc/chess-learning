import { describe, expect, it } from 'vitest'
import {
  computeDailyPuzzleSummary,
  finalizeAttempt,
  formatDailyGoalText,
  getPuzzleAttemptHistory,
  getPuzzleProgress,
  loadAllProgress,
  loadFinalizedAttempts,
  loadRatingLedger,
  migrateLegacyPuzzleState,
  rebuildProgressFromAttempts,
  toggleProgressFavorite,
} from './puzzleLifecycle'
import { getTrainingPlan, loadAttempts, loadPuzzleRating } from './trainingData'

function createMemoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => {
      data.delete(key)
    },
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

describe('puzzleLifecycle (v5 Phase 1)', () => {
  it('migrates legacy v1 solved, failed, and favorite sets without fabricating mastery or attempts', () => {
    const store = createMemoryStorage()
    store.setItem('gambit-puzzle-solved:v1', JSON.stringify(['p-solved']))
    store.setItem('gambit-puzzle-failed:v1', JSON.stringify(['p-failed']))
    store.setItem('gambit-puzzle-favorites:v1', JSON.stringify(['p-fav-only']))

    const res = migrateLegacyPuzzleState(store)
    expect(res.migrated).toBe(true)
    expect(res.importedEntries).toBe(3)

    const solved = getPuzzleProgress('p-solved', store)
    expect(solved?.everSolvedIndependently).toBe(true)
    expect(solved?.masteryState).toBe('LEARNING')

    const favOnly = getPuzzleProgress('p-fav-only', store)
    expect(favOnly?.isFavorite).toBe(true)
    expect(favOnly?.everSolvedIndependently).toBe(false)
    expect(favOnly?.attempts).toBe(0)

    const failed = getPuzzleProgress('p-failed', store)
    expect(failed?.latestOutcome).toBe('FAILED')
    expect(failed?.everSolvedIndependently).toBe(false)

    // Legacy keys remain intact for rollback
    expect(store.getItem('gambit-puzzle-solved:v1')).not.toBeNull()
    expect(migrateLegacyPuzzleState(store).migrated).toBe(false)
  })

  it('scores unassisted SOLVED exactly once and prevents duplicate updates on double click', () => {
    const store = createMemoryStorage()
    const now = new Date(2026, 11, 30, 10, 0).getTime()

    const first = finalizeAttempt(
      {
        attemptId: 'att-1',
        puzzleId: 'open-file-white',
        mode: 'rated',
        outcome: 'SOLVED',
        movesUci: ['a1a8'],
        puzzleRating: 1200,
        now,
      },
      store,
    )
    expect(first.alreadyFinalized).toBe(false)
    expect(first.attempt.outcome).toBe('SOLVED')
    expect(first.attempt.independentFirstCorrect).toBe(true)
    expect(first.ratingDelta).toBeGreaterThan(0)
    expect(first.progress.everSolvedIndependently).toBe(true)
    expect(first.progress.independentSolves).toBe(1)

    // Duplicate call with same attemptId must be a complete no-op
    const dup = finalizeAttempt(
      {
        attemptId: 'att-1',
        puzzleId: 'open-file-white',
        mode: 'rated',
        outcome: 'SOLVED',
        movesUci: ['a1a8'],
        puzzleRating: 1200,
        now: now + 500,
      },
      store,
    )
    expect(dup.alreadyFinalized).toBe(true)
    expect(dup.ratingAfter).toBe(first.ratingAfter)
    expect(Object.keys(loadRatingLedger(store))).toHaveLength(1)
    expect(loadFinalizedAttempts(store)).toHaveLength(1)
    expect(loadAttempts(store)).toHaveLength(1)
    expect(getTrainingPlan(loadAttempts(store), now).solvedToday).toBe(1)
  })

  it('downgrades hint-assisted and wrong-then-retry completions to ASSISTED without positive rated delta', () => {
    const store = createMemoryStorage()
    const hintRes = finalizeAttempt(
      {
        attemptId: 'att-hint',
        puzzleId: 'p-hint',
        mode: 'rated',
        outcome: 'SOLVED',
        hintCount: 1,
        puzzleRating: 1200,
      },
      store,
    )
    expect(hintRes.attempt.outcome).toBe('ASSISTED')
    expect(hintRes.attempt.independentFirstCorrect).toBe(false)
    expect(hintRes.ratingDelta).toBeLessThanOrEqual(0)
    expect(hintRes.progress.everSolvedIndependently).toBe(false)
    expect(hintRes.progress.assistedSolves).toBe(1)

    const retryRes = finalizeAttempt(
      {
        attemptId: 'att-retry',
        puzzleId: 'p-retry',
        mode: 'rated',
        outcome: 'SOLVED',
        wrongMoveCount: 1,
        puzzleRating: 1200,
      },
      store,
    )
    expect(retryRes.attempt.outcome).toBe('ASSISTED')
    expect(retryRes.attempt.wrongMoveCount).toBe(1)
    expect(retryRes.progress.everSolvedIndependently).toBe(false)
  })

  it('keeps SKIPPED and ABANDONED unpenalized and separate from SOLVED', () => {
    const store = createMemoryStorage()
    const skipRes = finalizeAttempt(
      { attemptId: 'att-skip', puzzleId: 'p-skip', mode: 'rated', outcome: 'SKIPPED', puzzleRating: 1200 },
      store,
    )
    expect(skipRes.attempt.outcome).toBe('SKIPPED')
    expect(skipRes.ratingDelta).toBe(0)
    expect(skipRes.progress.everSolvedIndependently).toBe(false)

    const abandonRes = finalizeAttempt(
      { attemptId: 'att-ab', puzzleId: 'p-ab', mode: 'rated', outcome: 'ABANDONED', puzzleRating: 1200 },
      store,
    )
    expect(abandonRes.attempt.outcome).toBe('ABANDONED')
    expect(abandonRes.ratingDelta).toBe(0)
    expect(abandonRes.progress.attempts).toBe(0)
  })

  it('preserves everSolvedIndependently and firstSolvedAt when a later attempt fails', () => {
    const store = createMemoryStorage()
    const t1 = new Date(2026, 11, 20, 10, 0).getTime()
    const t2 = new Date(2026, 11, 25, 10, 0).getTime()

    const solved = finalizeAttempt(
      { attemptId: 'att-s1', puzzleId: 'p-lapse', mode: 'rated', outcome: 'SOLVED', puzzleRating: 1200, now: t1 },
      store,
    )
    const failed = finalizeAttempt(
      { attemptId: 'att-f1', puzzleId: 'p-lapse', mode: 'rated', outcome: 'FAILED', puzzleRating: 1200, now: t2 },
      store,
    )

    expect(failed.progress.everSolvedIndependently).toBe(true)
    expect(failed.progress.firstSolvedAt).toBe(solved.attempt.finishedAt)
    expect(failed.progress.latestOutcome).toBe('FAILED')
    expect(failed.progress.masteryState).toBe('REVIEW')
    expect(failed.ratingDelta).toBe(0)
  })

  it('reaches MASTERED only after independent solves on at least 2 distinct days', () => {
    const store = createMemoryStorage()
    const day1 = new Date(2026, 11, 28, 9, 0).getTime()
    const day2 = new Date(2026, 11, 29, 9, 0).getTime()

    const r1 = finalizeAttempt(
      { attemptId: 'm1', puzzleId: 'p-m', mode: 'rated', outcome: 'SOLVED', now: day1 },
      store,
    )
    expect(r1.progress.masteryState).toBe('LEARNING')

    const r1SameDay = finalizeAttempt(
      { attemptId: 'm2', puzzleId: 'p-m', mode: 'practice', outcome: 'SOLVED', now: day1 + 60_000 },
      store,
    )
    expect(r1SameDay.progress.masteryState).toBe('LEARNING')

    const r2 = finalizeAttempt(
      { attemptId: 'm3', puzzleId: 'p-m', mode: 'practice', outcome: 'SOLVED', now: day2 },
      store,
    )
    expect(r2.progress.masteryState).toBe('MASTERED')
  })

  it('never rates provisional generated puzzles and keeps favorites independent', () => {
    const store = createMemoryStorage()
    const beforeRating = loadPuzzleRating(store)
    const res = finalizeAttempt(
      {
        attemptId: 'att-gen',
        puzzleId: 'gen-1',
        mode: 'rated',
        outcome: 'SOLVED',
        isProvisional: true,
        puzzleRating: 1500,
      },
      store,
    )
    expect(res.attempt.ratedEligible).toBe(false)
    expect(res.ratingDelta).toBe(0)
    expect(loadPuzzleRating(store)).toBe(beforeRating)

    const fav = toggleProgressFavorite('unseen-xyz', store)
    expect(fav.isFavorite).toBe(true)
    const prog = getPuzzleProgress('unseen-xyz', store)
    expect(prog?.isFavorite).toBe(true)
    expect(prog?.attempts).toBe(0)
    expect(prog?.everSolvedIndependently).toBe(false)
  })

  it('rebuilds sparse progress deterministically from stored attempts', () => {
    const store = createMemoryStorage()
    finalizeAttempt({ attemptId: 'rb1', puzzleId: 'p1', outcome: 'SOLVED', now: 1700000000000 }, store)
    finalizeAttempt({ attemptId: 'rb2', puzzleId: 'p2', outcome: 'REVEALED', now: 1700000010000 }, store)
    toggleProgressFavorite('p3', store)

    const before = loadAllProgress(store)
    const after = rebuildProgressFromAttempts(store)
    expect(after.p1.everSolvedIndependently).toBe(before.p1.everSolvedIndependently)
    expect(after.p1.independentSolves).toBe(before.p1.independentSolves)
    expect(after.p2.latestOutcome).toBe(before.p2.latestOutcome)
    expect(after.p3.isFavorite).toBe(true)
    expect(after.p3.attempts).toBe(0)
  })

  it('distinguishes unique daily solves, repeats, fail-then-solve, goal reached, and day rollover', () => {
    const store = createMemoryStorage()
    const day1 = new Date(2026, 11, 30, 9, 0).getTime()
    const day2 = new Date(2026, 11, 31, 9, 0).getTime()

    finalizeAttempt({ attemptId: 'd1-a', puzzleId: 'p1', outcome: 'FAILED', now: day1 }, store)
    finalizeAttempt({ attemptId: 'd1-b', puzzleId: 'p1', outcome: 'SOLVED', now: day1 + 1000 }, store)
    finalizeAttempt({ attemptId: 'd1-c', puzzleId: 'p1', outcome: 'SOLVED', now: day1 + 2000 }, store)
    const afterRepeat = computeDailyPuzzleSummary(day1 + 5000, store)
    expect(afterRepeat.uniqueSolvedToday).toBe(1)
    expect(afterRepeat.attemptsToday).toBe(3)
    expect(afterRepeat.goalReached).toBe(false)
    expect(getPuzzleAttemptHistory('p1', store)).toHaveLength(3)

    finalizeAttempt({ attemptId: 'd1-d', puzzleId: 'p2', outcome: 'SOLVED', now: day1 + 3000 }, store)
    finalizeAttempt({ attemptId: 'd1-e', puzzleId: 'p3', outcome: 'SOLVED', now: day1 + 4000 }, store)
    finalizeAttempt({ attemptId: 'd1-f', puzzleId: 'p4', outcome: 'SOLVED', now: day1 + 4500 }, store)
    const exceeded = computeDailyPuzzleSummary(day1 + 6000, store)
    expect(exceeded.goalReached).toBe(true)
    expect(exceeded.uniqueSolvedToday).toBe(4)
    expect(formatDailyGoalText(exceeded, 'vi')).toContain('Đã đạt mục tiêu 3/3 · 4 câu duy nhất hôm nay')

    const nextDay = computeDailyPuzzleSummary(day2, store)
    expect(nextDay.uniqueSolvedToday).toBe(0)
    expect(nextDay.attemptsToday).toBe(0)
    expect(nextDay.uniqueSolvedAllTime).toBe(4)

    // Assisted counts toward daily goal, revealed & skipped do not; re-solving on day 2 counts as 1 unique for day 2
    finalizeAttempt({ attemptId: 'd2-assist', puzzleId: 'p-assist', outcome: 'ASSISTED', now: day2 + 1000 }, store)
    finalizeAttempt({ attemptId: 'd2-rev', puzzleId: 'p-rev', outcome: 'REVEALED', now: day2 + 2000 }, store)
    finalizeAttempt({ attemptId: 'd2-skip', puzzleId: 'p-skip', outcome: 'SKIPPED', now: day2 + 3000 }, store)
    finalizeAttempt({ attemptId: 'd2-re', puzzleId: 'p1', outcome: 'SOLVED', now: day2 + 4000 }, store)
    const day2Summary = computeDailyPuzzleSummary(day2 + 5000, store)
    expect(day2Summary.uniqueSolvedToday).toBe(2)
    expect(day2Summary.uniqueIndependentToday).toBe(1)
    expect(day2Summary.attemptsToday).toBe(4)
    expect(day2Summary.uniqueSolvedAllTime).toBe(4)
  })
})
