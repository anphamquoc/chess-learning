import { describe, expect, it } from 'vitest'
import {
  computeValidCastlingMask,
  sanitizeFenCastling,
  validateFenWithReason,
} from './fenValidation'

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

  it('rejects impossible castling rights and duplicate flags (GJ16-01)', () => {
    // Missing rooks for all four flags
    const noRooks = validateFenWithReason('4k3/8/8/8/8/8/4P3/4K3 w KQkq - 0 1', 'vi')
    expect(noRooks.ok).toBe(false)
    expect(noRooks.kind).toBe('position')
    expect(noRooks.error).toContain('quyền nhập thành')
    expect(noRooks.error).toContain('K')

    // Missing rook on h1 only while claiming K
    const wrongCorner = validateFenWithReason('4k3/8/8/8/8/8/4P3/R3K3 w K - 0 1', 'vi')
    expect(wrongCorner.ok).toBe(false)

    // Opposite-color rook on h1
    const wrongColor = validateFenWithReason('4k3/8/8/8/8/8/4P3/4K2r w K - 0 1', 'vi')
    expect(wrongColor.ok).toBe(false)

    // King not on e1
    const movedKing = validateFenWithReason('4k3/8/8/8/8/8/4P3/3K3R w K - 0 1', 'vi')
    expect(movedKing.ok).toBe(false)

    // Duplicate castling flag
    const dupFlag = validateFenWithReason('4k3/8/8/8/8/8/4P3/4K2R w KK - 0 1', 'vi')
    expect(dupFlag.ok).toBe(false)

    // Valid White kingside and Black queenside rights
    expect(validateFenWithReason('4k3/8/8/8/8/8/4P3/4K2R w K - 0 1', 'vi').ok).toBe(true)
    expect(validateFenWithReason('r3k3/8/8/8/8/8/4P3/4K3 b q - 0 1', 'vi').ok).toBe(true)
  })

  it('computes valid castling mask and sanitizes legacy FENs without rooks (GJ16-01)', () => {
    expect(computeValidCastlingMask('4k3/8/8/8/8/8/8/4K3')).toEqual({
      K: false,
      Q: false,
      k: false,
      q: false,
    })
    expect(computeValidCastlingMask('r3k2r/8/8/8/8/8/8/R3K2R')).toEqual({
      K: true,
      Q: true,
      k: true,
      q: true,
    })
    expect(sanitizeFenCastling('4k3/8/8/8/8/8/4P3/4K3 w KQkq - 0 1')).toBe(
      '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1',
    )
    expect(sanitizeFenCastling('r3k3/8/8/8/8/8/4P3/4K2R w KQkq - 0 1')).toBe(
      'r3k3/8/8/8/8/8/4P3/4K2R w Kq - 0 1',
    )
  })
})
