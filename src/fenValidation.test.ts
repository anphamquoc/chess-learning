import { describe, expect, it } from 'vitest'
import { validateFenWithReason } from './fenValidation'

describe('validateFenWithReason', () => {
  it('accepts valid positions including promotion, stalemate, checkmate, and black to move', () => {
    const cases = [
      '7k/P7/8/8/8/8/8/7K w - - 0 1',
      'N6k/8/8/8/8/8/8/7K b - - 0 1',
      '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
      'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3',
      'rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 2',
    ]
    for (const fen of cases) {
      const res = validateFenWithReason(fen, 'vi')
      expect(res.ok, fen).toBe(true)
      expect(res.fen).toBe(fen)
    }
  })

  it('rejects malformed strings with explicit format reasons', () => {
    expect(validateFenWithReason('', 'vi').ok).toBe(false)
    expect(validateFenWithReason('bad fen', 'vi').error).toContain('6 trường')
    expect(validateFenWithReason('bad fen', 'en').error).toContain('6 space-separated fields')

    const badRanks = validateFenWithReason('8/8/8/8/8/8/8 w - - 0 1', 'vi')
    expect(badRanks.ok).toBe(false)
    expect(badRanks.kind).toBe('format')

    const badTurn = validateFenWithReason('7k/P7/8/8/8/8/8/7K x - - 0 1', 'vi')
    expect(badTurn.ok).toBe(false)
    expect(badTurn.error).toContain('lượt đi')

    const badCastle = validateFenWithReason('7k/P7/8/8/8/8/8/7K w XYZ - 0 1', 'vi')
    expect(badCastle.ok).toBe(false)
    expect(badCastle.error).toContain('nhập thành')

    const badEp = validateFenWithReason('7k/P7/8/8/8/8/8/7K w - e4 0 1', 'vi')
    expect(badEp.ok).toBe(false)
    expect(badEp.error).toContain('bắt tốt qua đường')

    const badCounters = validateFenWithReason('7k/P7/8/8/8/8/8/7K w - - 0 0', 'vi')
    expect(badCounters.ok).toBe(false)
    expect(badCounters.error).toContain('fullmove')
  })

  it('rejects illegal chess positions with positional reasons', () => {
    const missingKing = validateFenWithReason('7k/8/8/8/8/8/8/8 w - - 0 1', 'vi')
    expect(missingKing.ok).toBe(false)
    expect(missingKing.error).toContain('Vua')

    const twoWhiteKings = validateFenWithReason('7k/8/8/8/8/8/4K3/7K w - - 0 1', 'vi')
    expect(twoWhiteKings.ok).toBe(false)
    expect(twoWhiteKings.error).toContain('Vua')

    const pawnOnFirstRank = validateFenWithReason('7k/8/8/8/8/8/8/P6K w - - 0 1', 'vi')
    expect(pawnOnFirstRank.ok).toBe(false)
    expect(pawnOnFirstRank.error).toContain('Tốt')
  })
})
