import { describe, expect, it } from 'vitest'
import { createGame, playMove } from './chess'
import { maxBackupBytes, readBackup } from './gameBackup'

describe('game backup validation', () => {
  it('round-trips a valid backup payload', () => {
    let game = createGame()
    game = playMove(game, { from: 'e2', to: 'e4' }) ?? game
    game = playMove(game, { from: 'e7', to: 'e5' }) ?? game
    const text = JSON.stringify({ version: 1, games: [game] })
    const restored = readBackup(text)
    expect(restored).toHaveLength(1)
    expect(restored[0].id).toBe(game.id)
    expect(restored[0].moves).toEqual(game.moves)
  })

  it('rejects unsupported future backup versions and duplicate IDs', () => {
    const game = createGame()
    expect(() => readBackup(JSON.stringify({ version: 99, games: [game] }))).toThrow('Unsupported backup version')
    expect(() => readBackup(JSON.stringify({ version: 1, games: [game, game] }))).toThrow('Duplicate game IDs')
  })

  it('rejects malformed moves, invalid timed results, and oversized payloads', () => {
    const game = createGame()
    expect(() =>
      readBackup(JSON.stringify({ version: 1, games: [{ ...game, moves: [{ from: 'z9', to: 'e4' }] }] })),
    ).toThrow()
    expect(() =>
      readBackup(JSON.stringify({ version: 1, games: [{ ...game, timedOutBy: 'w' }] })),
    ).toThrow('Invalid timed result')
    expect(() => readBackup(' '.repeat(maxBackupBytes + 1))).toThrow('10 MB')
  })
})
