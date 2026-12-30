import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { masterGames } from './masterGames'

describe('master games library', () => {
  it('replays every classic game legally from start to finish', () => {
    expect(masterGames.length).toBeGreaterThanOrEqual(8)
    for (const game of masterGames) {
      const chess = new Chess()
      for (let i = 0; i < game.movesSan.length; i += 1) {
        const applied = chess.move(game.movesSan[i])
        expect(applied, `Illegal move #${i + 1} (${game.movesSan[i]}) in ${game.id}`).toBeTruthy()
      }
      for (const plyKey of Object.keys(game.keyNotes)) {
        const ply = Number(plyKey)
        expect(ply >= 0 && ply < game.movesSan.length, `Invalid note ply ${ply} in ${game.id}`).toBe(true)
      }
    }
  })
})
