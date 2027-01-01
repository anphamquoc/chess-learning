import { Chess } from 'chess.js'
import { toUci } from './chess'
import type { MoveInput } from './chess'

export function applyRepertoireMove(position: Chess, move: MoveInput, expected: MoveInput, alternatives: readonly string[]): { kind: 'main' | 'alternative' | 'wrong'; fen?: string } {
  const uci = toUci(move)
  if (uci !== toUci(expected) && !alternatives.includes(uci)) return { kind: 'wrong' }
  try {
    const next = new Chess(position.fen())
    next.move(move)
    return { kind: uci === toUci(expected) ? 'main' : 'alternative', fen: next.fen() }
  } catch {
    return { kind: 'wrong' }
  }
}
