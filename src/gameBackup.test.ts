import { describe, expect, it } from 'vitest'
import { createGame, importGamePgn, playMove } from './chess'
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

  it('preserves imported PGN result and headers across backup validation (v13)', () => {
    const imported = importGamePgn(
      '[Event "QA v13"]\n[White "QA White"]\n[Black "QA Black"]\n[Result "1-0"]\n\n1. e4 e5 1-0',
      'vi',
    )
    const restored = readBackup(JSON.stringify({ version: 1, games: [imported] }))
    expect(restored[0].imported).toBe(true)
    expect(restored[0].importedResult).toBe('1-0')
    expect(restored[0].pgnHeaders?.White).toBe('QA White')
    expect(restored[0].pgnHeaders?.Black).toBe('QA Black')
    expect(restored[0].pgnHeaders?.Event).toBe('QA v13')
  })

  it('preserves rawPgn and hasPgnAnnotations across backup validation (GJ24-01)', () => {
    const raw =
      '[Event "QA v24"]\n[Result "1-0"]\n\n1. e4 $1 {Center control} (1. d4 d5) e5 1-0'
    const imported = importGamePgn(raw, 'vi')
    const restored = readBackup(JSON.stringify({ version: 1, games: [imported] }))
    expect(restored[0].hasPgnAnnotations).toBe(true)
    expect(restored[0].rawPgn).toBe(raw)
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
