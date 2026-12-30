import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { middlegameScenarios } from './middlegame'

describe('middlegame strategy scenarios', () => {
  it('defines at least 12 valid legal positional scenarios', () => {
    expect(middlegameScenarios.length).toBeGreaterThanOrEqual(12)
    for (const sc of middlegameScenarios) {
      expect(sc.plans.some((p) => p.correct), `Scenario ${sc.id} needs a correct plan`).toBe(true)
      expect(sc.acceptableMoves.length, `Scenario ${sc.id} needs acceptable moves`).toBeGreaterThan(0)
      for (const mv of sc.acceptableMoves) {
        const chess = new Chess(sc.fen)
        const applied = chess.move(mv)
        expect(applied, `Illegal move in middlegame scenario ${sc.id}`).toBeTruthy()
      }
    }
  })
})
