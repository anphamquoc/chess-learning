import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { endgameExercises } from './endgames'
import { starterMistakes } from './mistakes'

describe('endgame exercises & starter mistakes', () => {
  it('defines only valid legal endgame FEN positions', () => {
    expect(endgameExercises.length).toBeGreaterThanOrEqual(40)
    for (const ex of endgameExercises) {
      const pos = new Chess(ex.fen)
      expect(pos.moves().length).toBeGreaterThan(0)
    }
  })

  it('defines only valid legal starter mistakes', () => {
    expect(starterMistakes.length).toBe(10)
    for (const item of starterMistakes) {
      const pos = new Chess(item.fen)
      const move = pos.move({
        from: item.bestMove.slice(0, 2),
        to: item.bestMove.slice(2, 4),
        ...(item.bestMove[4] && { promotion: item.bestMove[4] as 'q' | 'r' | 'b' | 'n' }),
      })
      expect(move.san).toBeTruthy()
    }
  })
})
