import { describe, expect, it } from 'vitest'
import { createGame } from './chess'
import {
  MIN_PERFORMANCE_SAMPLE,
  classifyGamePhase,
  classifyReviewedMove,
  computeMoveLossCp,
  computePhaseAccuracy,
  estimateGameElo,
  estimatePerformanceRating,
  evaluateReviewedMove,
  explainReviewedMove,
  exportAnnotatedReviewPgn,
  formatEngineScore,
  formatUciPvToSan,
  whiteCpFromScore,
} from './reviewInsights'

describe('review insights', () => {
  it('classifies moves by loss and book status without masking blunders as book', () => {
    expect(classifyReviewedMove({ lossCp: 10, isBook: true })).toBe('book')
    expect(classifyReviewedMove({ lossCp: 200, isBook: true })).toBe('mistake')
    expect(classifyReviewedMove({ lossCp: 935, isBook: true })).toBe('blunder')
    expect(classifyReviewedMove({ lossCp: 0, playedUci: 'e2e4', bestUci: 'e2e4' })).toBe('best')
    expect(classifyReviewedMove({ lossCp: 0, isCheckmate: true, isBook: true })).toBe('best')
    expect(classifyReviewedMove({ lossCp: 40 })).toBe('good')
    expect(classifyReviewedMove({ lossCp: 80 })).toBe('inaccuracy')
    expect(classifyReviewedMove({ lossCp: 150 })).toBe('mistake')
    expect(classifyReviewedMove({ lossCp: 320 })).toBe('blunder')
  })

  it('evaluates Fool’s Mate (1. f3 e5 2. g4 Qh4#) canonically with zero loss for Qh4# and blunder for g4 (GJ14-01)', () => {
    // Before 2. g4: White is slightly worse, after 2. g4 Black has mate in 1 (-M1 / +M1 from Black POV)
    const beforeG4Fen = 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2'
    const g4Eval = evaluateReviewedMove({
      fenBefore: beforeG4Fen,
      playedUci: 'g2g4',
      before: { bestMove: 'e2e3', score: { kind: 'cp', value: -65 }, depth: 8, engine: 'test' },
      after: { bestMove: 'd8h4', score: { kind: 'mate', value: 1 }, depth: 8, engine: 'test' },
      isBook: true,
    })
    expect(g4Eval.lossCp).toBe(935)
    expect(g4Eval.cls).toBe('blunder')
    expect(g4Eval.isBookEffective).toBe(false)
    expect(g4Eval.shouldAddMistake).toBe(true)

    // Before 2...Qh4#: Black has M1 (+1), after 2...Qh4# White is checkmated (mate 0 or missing score)
    const beforeMateFen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2'
    const mateWithZero = evaluateReviewedMove({
      fenBefore: beforeMateFen,
      playedUci: 'd8h4',
      before: { bestMove: 'd8h4', score: { kind: 'mate', value: 1 }, depth: 8, engine: 'test' },
      after: { bestMove: null, score: { kind: 'mate', value: 0 }, depth: 0, engine: 'test' },
      isBook: true,
    })
    expect(mateWithZero.isCheckmate).toBe(true)
    expect(mateWithZero.lossCp).toBe(0)
    expect(mateWithZero.cls).toBe('best')
    expect(mateWithZero.shouldAddMistake).toBe(false)

    const mateWithMissingScore = evaluateReviewedMove({
      fenBefore: beforeMateFen,
      playedUci: 'd8h4',
      before: { bestMove: 'd8h4', score: { kind: 'mate', value: 1 }, depth: 8, engine: 'test' },
      after: { bestMove: null, score: undefined, depth: 0, engine: 'test' },
      isBook: true,
    })
    expect(mateWithMissingScore.lossCp).toBe(0)
    expect(mateWithMissingScore.cls).toBe('best')
    expect(mateWithMissingScore.shouldAddMistake).toBe(false)

    // White mate-in-1 (Scholar/back-rank) check & terminal stalemate
    const whiteMateFen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1'
    const whiteMate = evaluateReviewedMove({
      fenBefore: whiteMateFen,
      playedUci: 'a1a8',
      before: { bestMove: 'a1a8', score: { kind: 'mate', value: 1 }, depth: 8, engine: 'test' },
      after: { bestMove: null, score: { kind: 'mate', value: 0 }, depth: 0, engine: 'test' },
    })
    expect(whiteMate.isCheckmate).toBe(true)
    expect(whiteMate.lossCp).toBe(0)
    expect(whiteMate.cls).toBe('best')
    expect(whiteMate.shouldAddMistake).toBe(false)

    // Mate-to-mate (winning mate to slower winning mate) is 0 loss
    expect(computeMoveLossCp({ kind: 'mate', value: 1 }, { kind: 'mate', value: -3 })).toBe(0)
    // Mate 0 from side-to-move POV means the side to move is checkmated
    expect(whiteCpFromScore({ kind: 'mate', value: 0 }, 'w')).toBe(-1000)
    expect(whiteCpFromScore({ kind: 'mate', value: 0 }, 'b')).toBe(1000)
  })

  it('never assigns middlegame or endgame accuracy to a 2-ply opening game (BUG-002)', () => {
    const empty = computePhaseAccuracy([], 0)
    expect(empty.opening).toBeNull()
    expect(empty.middlegame).toBeNull()
    expect(empty.endgame).toBeNull()

    const onePly = computePhaseAccuracy([{ ply: 0, lossCp: 5 }], 1)
    expect(onePly.opening).not.toBeNull()
    expect(onePly.middlegame).toBeNull()
    expect(onePly.endgame).toBeNull()

    const twoPly = computePhaseAccuracy(
      [
        { ply: 0, lossCp: 5, fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' },
        { ply: 1, lossCp: 10, fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1' },
      ],
      2,
    )
    expect(twoPly.opening).not.toBeNull()
    expect(twoPly.counts.opening).toBe(2)
    expect(twoPly.middlegame).toBeNull()
    expect(twoPly.counts.middlegame).toBe(0)
    expect(twoPly.endgame).toBeNull()
    expect(twoPly.counts.endgame).toBe(0)
  })

  it('classifies endgame-only custom positions as endgame regardless of ply', () => {
    expect(classifyGamePhase(0, '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1')).toBe('endgame')
    const phases = computePhaseAccuracy(
      [{ ply: 0, lossCp: 20, fenBefore: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1' }],
      1,
    )
    expect(phases.endgame).not.toBeNull()
    expect(phases.opening).toBeNull()
    expect(phases.middlegame).toBeNull()
  })

  it('withholds performance rating estimate for insufficient non-book samples (BUG-003)', () => {
    expect(estimateGameElo(100)).toBeGreaterThan(estimateGameElo(60))
    expect(estimatePerformanceRating({ accuracyPct: 99, nonBookCount: 1 })).toBeNull()
    expect(estimatePerformanceRating({ accuracyPct: 99, nonBookCount: MIN_PERFORMANCE_SAMPLE - 1 })).toBeNull()
    expect(estimatePerformanceRating({ accuracyPct: 90, nonBookCount: MIN_PERFORMANCE_SAMPLE })).toBe(estimateGameElo(90))
  })

  it('computes centipawn loss safely across cp and mate scores', () => {
    expect(computeMoveLossCp({ kind: 'cp', value: 50 }, { kind: 'cp', value: -50 })).toBe(0)
    expect(computeMoveLossCp({ kind: 'cp', value: 50 }, { kind: 'cp', value: 150 })).toBe(200)
    expect(computeMoveLossCp({ kind: 'mate', value: 3 }, { kind: 'cp', value: 0 })).toBe(1000)
    expect(computeMoveLossCp(undefined, { kind: 'cp', value: 0 })).toBeNull()
  })

  it('formats UCI principal variations into SAN with move numbers', () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    expect(formatUciPvToSan(startFen, ['e2e4', 'e7e5', 'g1f3'])).toBe('1. e4 e5 2. Nf3')
    const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
    expect(formatUciPvToSan(afterE4, ['e7e6', 'd2d4'])).toBe('1... e6 2. d4')
    expect(formatUciPvToSan(startFen, ['e2e4', 'badmove'])).toBe('1. e4 badmove')
  })

  it('exports annotated PGN with headers and blunder comments', () => {
    const game = {
      ...createGame(),
      moves: [
        { from: 'e2' as const, to: 'e4' as const },
        { from: 'e7' as const, to: 'e5' as const },
      ],
    }
    const pgn = exportAnnotatedReviewPgn(
      game,
      {
        0: {
          before: { bestMove: 'e2e4', score: { kind: 'cp', value: 20 }, engine: 'test' },
          after: { bestMove: 'e7e5', score: { kind: 'cp', value: -20 }, engine: 'test' },
        },
        1: {
          before: { bestMove: 'c7c5', score: { kind: 'cp', value: 10 }, engine: 'test' },
          after: { bestMove: 'g1f3', score: { kind: 'cp', value: 200 }, engine: 'test' },
        },
      },
      'C20 King Pawn',
    )
    expect(pgn).toContain('[Annotator "Gambit Journal (Stockfish.js)"]')
    expect(pgn).toContain('[Opening "C20 King Pawn"]')
    expect(pgn).toContain('Mistake (-210 cp), best: c5')
  })

  it('produces offline explanations for missed checkmate', () => {
    const text = explainReviewedMove({
      fenBefore: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
      playedUci: 'g1f1',
      bestUci: 'a1a8',
      lossCp: 800,
      cls: 'blunder',
      lang: 'vi',
    })
    expect(text).toContain('Ra8#')
  })

  it('formats centipawn and mate scores with correct sign placement', () => {
    expect(formatEngineScore({ kind: 'cp', value: 29 }, 'w')).toBe('+0.29')
    expect(formatEngineScore({ kind: 'cp', value: -29 }, 'w')).toBe('-0.29')
    expect(formatEngineScore({ kind: 'cp', value: 0 }, 'w')).toBe('0.00')
    expect(formatEngineScore({ kind: 'cp', value: 50 }, 'b')).toBe('-0.50')
    expect(formatEngineScore({ kind: 'mate', value: 3 }, 'w')).toBe('+M3')
    expect(formatEngineScore({ kind: 'mate', value: -3 }, 'w')).toBe('-M3')
    expect(formatEngineScore({ kind: 'mate', value: 2 }, 'b')).toBe('-M2')
    expect(formatEngineScore({ kind: 'mate', value: -2 }, 'b')).toBe('+M2')
    expect(formatEngineScore({ kind: 'mate', value: 0 }, 'w')).toBe('M0')
    expect(formatEngineScore(undefined, 'w')).toBe('—')
  })

  it('handles a long 60-ply game across opening, middlegame, and endgame phases', () => {
    const losses = Array.from({ length: 60 }, (_, ply) => ({
      ply,
      lossCp: ply < 20 ? 10 : ply < 40 ? 40 : 25,
      fenBefore:
        ply >= 40
          ? '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 21'
          : 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1',
    }))
    const phases = computePhaseAccuracy(losses, 60)
    expect(phases.counts.opening).toBe(20)
    expect(phases.counts.middlegame).toBe(20)
    expect(phases.counts.endgame).toBe(20)
    expect(phases.opening).toBeGreaterThan(phases.middlegame!)
    expect(phases.endgame).toBeGreaterThan(phases.middlegame!)
  })
})
