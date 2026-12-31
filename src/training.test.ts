import { Chess } from 'chess.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  evaluatePuzzleMove,
  formatChallengeModeLabel,
  getTrainingPlan,
  loadAttempts,
  loadChallengeHistory,
  loadRushHighScores,
  multiMovePuzzles,
  puzzles,
  reviewDueAt,
  saveAttempt,
  saveChallengeRun,
  saveRushHighScore,
} from './trainingData'
import type { Attempt } from './trainingData'

const day = 24 * 60 * 60 * 1000
const now = new Date(2026, 4, 5, 12).getTime()

function attempt(id: string, puzzleId: string, daysAgo: number, solved: boolean): Attempt {
  return { id, puzzleId, at: now - daysAgo * day, solved }
}

afterEach(() => vi.unstubAllGlobals())

describe('training pack', () => {
  it.each(puzzles)('has a legal solution for $title', (puzzle) => {
    const outcome = evaluatePuzzleMove(puzzle, puzzle.solution)
    expect(outcome?.san).toBeTruthy()
    if (puzzle.goal === 'mate') expect(outcome?.position.isCheckmate()).toBe(true)
  })

  it('requires the requested promotion and rejects an illegal move', () => {
    const puzzle = puzzles.find(({ id }) => id === 'promotion-white')!
    expect(evaluatePuzzleMove(puzzle, { from: 'e7', to: 'e8', promotion: 'r' })).toBeNull()
    expect(evaluatePuzzleMove(puzzle, { from: 'e7', to: 'f8', promotion: 'q' })).toBeNull()
  })

  it.each(multiMovePuzzles)('has a legal multi-move sequence for $title', (puzzle) => {
    const pos = new Chess(puzzle.fen)
    for (const mv of puzzle.line) {
      const played = pos.move(mv)
      expect(played.san).toBeTruthy()
    }
  })
})

describe('training progress', () => {
  const puzzleId = puzzles[0].id

  it('expands the review interval after success and resets it after failure', () => {
    const first = attempt('first', puzzleId, 5, true)
    const second = attempt('second', puzzleId, 2, true)
    const retry = attempt('retry', puzzleId, 0, false)
    expect(reviewDueAt(puzzleId, [])).toBe(0)
    expect(reviewDueAt(puzzleId, [first])).toBe(first.at + 2 * day)
    expect(reviewDueAt(puzzleId, [first, second])).toBe(second.at + 4 * day)
    expect(reviewDueAt(puzzleId, [first, second, retry])).toBe(retry.at + day)
  })

  it('requires three recent attempts before flagging a theme', () => {
    const first = attempt('first', puzzleId, 1, false)
    const second = attempt('second', puzzleId, 2, false)
    const success = attempt('success', puzzleId, 0, true)
    const stale = attempt('stale', puzzleId, 31, false)
    expect(getTrainingPlan([first, second, stale], now).weaknesses).toEqual([])
    expect(getTrainingPlan([first, second, success, stale], now).weaknesses).toEqual([
      { theme: puzzles[0].theme, attempts: 3, solved: 1 },
    ])
    expect(getTrainingPlan([success, { ...success, id: 'extra' }], now).solvedToday).toBe(1)
  })

  it('keeps separate attempts and skips individual corrupt records', () => {
    const data = new Map<string, string>()
    const store: Storage = {
      get length() {
        return data.size
      },
      clear: () => data.clear(),
      getItem: (key: string) => data.get(key) ?? null,
      key: (index: number) => Array.from(data.keys())[index] ?? null,
      removeItem: (key: string) => {
        data.delete(key)
      },
      setItem: (key: string, value: string) => {
        data.set(key, value)
      },
    }
    const first = attempt('first', puzzleId, 1, false)
    const second = attempt('second', puzzleId, 0, true)
    data.set('gambit-training:v1:corrupt', 'not JSON')
    saveAttempt(first, store)
    saveAttempt(second, store)
    expect(loadAttempts(store)).toEqual([second, first])
  })

  it('counts solved puzzles from the offline pack and custom imports toward solvedToday', () => {
    const data = new Map<string, string>()
    const store: Storage = {
      get length() {
        return data.size
      },
      clear: () => data.clear(),
      getItem: (key: string) => data.get(key) ?? null,
      key: (index: number) => Array.from(data.keys())[index] ?? null,
      removeItem: (key: string) => {
        data.delete(key)
      },
      setItem: (key: string, value: string) => {
        data.set(key, value)
      },
    }
    const pack1 = attempt('p1', 'nf-12', 0, true)
    const pack2 = attempt('p2', 'lc-abc01', 0, true)
    saveAttempt(pack1, store)
    saveAttempt(pack2, store)
    expect(loadAttempts(store)).toHaveLength(2)
    expect(getTrainingPlan(loadAttempts(store), now).solvedToday).toBe(2)
  })

  it('tracks per-mode challenge high scores, labels, and deduplicated run history', () => {
    const data = new Map<string, string>()
    const store: Storage = {
      get length() {
        return data.size
      },
      clear: () => data.clear(),
      getItem: (key: string) => data.get(key) ?? null,
      key: (index: number) => Array.from(data.keys())[index] ?? null,
      removeItem: (key: string) => {
        data.delete(key)
      },
      setItem: (key: string, value: string) => {
        data.set(key, value)
      },
    }

    expect(formatChallengeModeLabel('rush3', 'vi')).toBe('Rush 3 phút')
    expect(formatChallengeModeLabel('rush5', 'vi')).toBe('Rush 5 phút')
    expect(formatChallengeModeLabel('survival', 'vi')).toBe('Survival')
    expect(formatChallengeModeLabel('streak', 'vi')).toBe('Chuỗi thắng')

    saveRushHighScore('survival', 3, store)
    saveRushHighScore('survival', 1, store)
    saveRushHighScore('rush3', 5, store)
    expect(loadRushHighScores(store)).toEqual({ rush3: 5, rush5: 0, survival: 3, streak: 0 })

    saveChallengeRun({ id: 'run-1', mode: 'survival', score: 1, strikes: 3, failedPuzzleIds: ['p1', 'p2', 'p3'], at: now }, store)
    saveChallengeRun({ id: 'run-1', mode: 'survival', score: 1, strikes: 3, failedPuzzleIds: ['p1', 'p2', 'p3'], at: now }, store)
    const history = loadChallengeHistory(store)
    expect(history).toHaveLength(1)
    expect(history[0].mode).toBe('survival')
    expect(history[0].failedPuzzleIds).toEqual(['p1', 'p2', 'p3'])
  })
})
