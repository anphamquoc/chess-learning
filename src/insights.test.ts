import { describe, expect, it } from 'vitest'
import { buildAdaptiveDailyPlan, computeSkillProfile, loadDailyPlanProgress, saveDailyPlanProgress } from './insights'

describe('insights & adaptive daily plan', () => {
  it('withholds scores when below minimum sample thresholds', () => {
    const profile = computeSkillProfile({
      gamesCompleted: 2,
      gamesWon: 2,
      puzzleAttempts: 4,
      puzzleSolved: 4,
      lessonsDone: 0,
      lessonsTotal: 30,
      endgamesVerified: 5,
      endgamesTotal: 40,
      middlegameDone: 3,
      middlegameTotal: 12,
      practiceDone: 2,
      practiceTotal: 12,
    })
    expect(profile.find((m) => m.id === 'tactics')?.score).toBeNull()
    expect(profile.find((m) => m.id === 'games')?.score).toBeNull()
    expect(profile.find((m) => m.id === 'lessons')?.score).toBeNull()
    expect(profile.find((m) => m.id === 'endgame')?.score).toBe(13)
    expect(profile.find((m) => m.id === 'middlegame')?.score).toBe(25)
    expect(profile.find((m) => m.id === 'practice')?.score).toBe(17)
  })

  it('allocates daily plan blocks within 15, 30, and 60 minute budgets', () => {
    for (const budget of [15, 30, 60] as const) {
      const blocks = buildAdaptiveDailyPlan(budget, {
        dueMistakes: 4,
        solvedToday: 1,
        dailyGoal: 3,
        weakestTheme: 'Knight fork',
        remainingLessons: 20,
        remainingEndgames: 35,
        remainingPractice: 10,
      })
      const total = blocks.reduce((sum, b) => sum + b.minutes, 0)
      expect(total).toBeLessThanOrEqual(budget)
      expect(blocks[0].id).toBe('srs')
      expect(blocks.some((b) => b.titleVi.includes('Knight fork'))).toBe(true)
    }
  })

  it('persists completed and skipped tasks for the same day and resets on the next day', () => {
    const values = new Map<string, string>()
    const storage: Storage = { get length() { return values.size }, clear: () => values.clear(), getItem: key => values.get(key) ?? null, key: index => [...values.keys()][index] ?? null, removeItem: key => { values.delete(key) }, setItem: (key, value) => { values.set(key, value) } }
    const today = new Date(2026, 11, 31, 12)
    saveDailyPlanProgress({ date: '2026-12-31', budgetMinutes: 30, completedIds: ['srs'], skippedIds: ['lesson'] }, storage)
    expect(loadDailyPlanProgress(storage, today)).toEqual({ date: '2026-12-31', budgetMinutes: 30, completedIds: ['srs'], skippedIds: ['lesson'] })
    expect(loadDailyPlanProgress(storage, new Date(2027, 0, 1, 12))).toEqual({ date: '2027-01-01', budgetMinutes: 20, completedIds: [], skippedIds: [] })
  })
})
