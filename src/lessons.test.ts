import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { chessLessons } from './lessons'

describe('interactive lessons', () => {
  it('contains only legal verified exercises', () => {
    expect(chessLessons.length).toBeGreaterThanOrEqual(30)
    for (const lesson of chessLessons) {
      expect(lesson.exercises.length).toBeGreaterThan(0)
      for (const ex of lesson.exercises) {
        const pos = new Chess(ex.fen)
        const move = pos.move(ex.solution)
        expect(move.san).toBeTruthy()
        if (ex.goal === 'mate') expect(pos.isCheckmate()).toBe(true)
      }
    }
  })
})
