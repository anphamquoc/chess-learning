import { describe, expect, it } from 'vitest'
import { computeAdvancedStats, computeSkillMap } from './advancedStats'
import { createGame, importGamePgn } from './chess'
import { finalizeAttempt } from './puzzleLifecycle'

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

describe('advancedStats & skillMap (GJ-ENH-07, GJ-ENH-08)', () => {
  it('excludes neutral, unfinished, and practice games from personal denominators and reports N/A clocks', () => {
    const winW = importGamePgn('[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 1-0', 'vi', 'w')
    const lossB = importGamePgn('[Result "1-0"]\n\n1. d4 d5 1-0', 'vi', 'b')
    const neutral = importGamePgn('[Result "1-0"]\n\n1. c4 c5 1-0', 'vi')
    const ongoing = { ...createGame(), mode: 'bot' as const, playerColor: 'w' as const, moves: [{ from: 'e2' as const, to: 'e4' as const }] }
    const practice = { ...importGamePgn('[Result "1-0"]\n\n1. e4 e5 1-0', 'vi', 'w'), isPractice: true }

    const res = computeAdvancedStats([winW, lossB, neutral, ongoing, practice], {
      days: 'all',
      color: 'all',
      source: 'all',
    })
    expect(res.includedGames).toBe(2)
    expect(res.wins).toBe(1)
    expect(res.losses).toBe(1)
    expect(res.winRatePct).toBe(50)
    expect(res.excludedNeutral).toBe(1)
    expect(res.excludedUnfinished).toBe(1)
    expect(res.excludedPractice).toBe(1)
    expect(res.clockStats).toEqual({ available: false, reason: 'no_clock_data' })
  })

  it('builds evidence-based skill map without fabricating 0% fail scores on insufficient samples', () => {
    const store = memoryStorage()
    const emptyMap = computeSkillMap(store)
    const tacticsEmpty = emptyMap.find((e) => e.id === 'tactics')!
    expect(tacticsEmpty.score).toBeNull()
    expect(tacticsEmpty.status).toBe('insufficient')

    const timeEmpty = emptyMap.find((e) => e.id === 'time')!
    expect(timeEmpty.score).toBeNull()
    expect(timeEmpty.status).toBe('insufficient')

    for (let i = 0; i < 5; i += 1) {
      finalizeAttempt({ attemptId: `sk-${i}`, puzzleId: `p-${i}`, outcome: i < 4 ? 'SOLVED' : 'FAILED', puzzleRating: 1200 }, store)
    }
    const filled = computeSkillMap(store)
    const tacticsFilled = filled.find((e) => e.id === 'tactics')!
    expect(tacticsFilled.score).toBe(80)
    expect(tacticsFilled.status).toBe('solid')
  })

  it('applies color, source and time filters to the current and previous periods', () => {
    const now = Date.parse('2027-01-15T12:00:00Z')
    const base = importGamePgn('[Result "1-0"]\n\n1. e4 e5 1-0', 'en', 'w')
    const day = 86_400_000
    const games = [
      { ...base, id: 'current', updatedAt: new Date(now - day).toISOString() },
      { ...base, id: 'previous', updatedAt: new Date(now - 10 * day).toISOString() },
      { ...base, id: 'black', playerColor: 'b' as const, updatedAt: new Date(now - day).toISOString() },
      { ...base, id: 'bot', imported: false, mode: 'bot' as const, updatedAt: new Date(now - day).toISOString() },
    ]
    const stats = computeAdvancedStats(games, { days: 7, color: 'w', source: 'imported', now })
    expect(stats.includedGames).toBe(1)
    expect(stats.wins).toBe(1)
    expect(stats.previousPeriodWinRatePct).toBe(100)
    expect(stats.clockStats).toEqual({ available: false, reason: 'no_clock_data' })
  })
})
