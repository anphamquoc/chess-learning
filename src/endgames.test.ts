import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import {
  endgameExercises,
  loadCompletedEndgames,
  loadSelfReportedEndgames,
  markEndgameCompleted,
  markEndgameSelfReported,
} from './endgames'
import { starterMistakes } from './mistakes'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => {
      map.delete(key)
    },
    setItem: (key, value) => {
      map.set(key, value)
    },
  }
}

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

  it('keeps self-reported endgame progress separate from move-verified completion', () => {
    const storage = createMemoryStorage()
    markEndgameSelfReported('kq-mate', storage)
    expect(loadSelfReportedEndgames(storage).has('kq-mate')).toBe(true)
    expect(loadCompletedEndgames(storage).has('kq-mate')).toBe(false)

    markEndgameCompleted('q-corner-mate', storage)
    expect(loadCompletedEndgames(storage).has('q-corner-mate')).toBe(true)
    expect(loadSelfReportedEndgames(storage).has('q-corner-mate')).toBe(false)

    const corner = endgameExercises.find((e) => e.id === 'q-corner-mate')!
    const pos = new Chess(corner.fen)
    const mate = pos.move('Qg7')
    expect(mate.san).toBe('Qg7#')
    expect(pos.isCheckmate()).toBe(true)
  })
})
