import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { practiceScenarios } from './practice'

describe('practice center scenarios', () => {
  it('provides at least 12 valid playable scenarios across all 4 categories', () => {
    expect(practiceScenarios.length).toBeGreaterThanOrEqual(12)
    const cats = new Set(practiceScenarios.map((s) => s.category))
    expect(cats.has('conversion')).toBe(true)
    expect(cats.has('defense')).toBe(true)
    expect(cats.has('balanced')).toBe(true)
    expect(cats.has('attack')).toBe(true)

    for (const sc of practiceScenarios) {
      const chess = new Chess(sc.fen)
      expect(chess.isGameOver(), `Scenario ${sc.id} is already game over`).toBe(false)
      expect(chess.moves().length, `Scenario ${sc.id} has no legal moves`).toBeGreaterThan(0)
    }
  })
})
