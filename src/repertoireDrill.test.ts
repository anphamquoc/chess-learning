import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { applyRepertoireMove } from './repertoireDrill'

describe('repertoire alternatives', () => {
  it('accepts a legal alternative without jumping back to the main line', () => {
    const position = new Chess()
    const result = applyRepertoireMove(position, { from: 'd2', to: 'd4' }, { from: 'e2', to: 'e4' }, ['d2d4'])
    expect(result.kind).toBe('alternative')
    expect(result.fen).toBe('rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1')
    expect(applyRepertoireMove(position, { from: 'c2', to: 'c4' }, { from: 'e2', to: 'e4' }, ['d2d4']).kind).toBe('wrong')
  })
})
