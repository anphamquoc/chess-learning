import { describe, expect, it, vi } from 'vitest'
import { computeAdvancedStats } from './advancedStats'
import { createGame } from './chess'
import type { GameRecord } from './chess'
import type { EngineResult } from './engine'
import { readBackup } from './gameBackup'
import {
  buildGuidedDebrief,
  classifyGuidedMove,
  evaluateGuidedCandidate,
  extractGuidedSrsCandidates,
  formatHumanPovScore,
  markGuidedTurnAccepted,
  markGuidedTurnAssisted,
  recordGuidedAttempt,
} from './guidedAnalysis'
import { loadMistakes, upsertMistake } from './mistakes'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key)
    },
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

describe('guidedAnalysis human-POV score normalization', () => {
  it('formats White and Black scores strictly from human POV', () => {
    // White to move, White +1.20
    expect(formatHumanPovScore({ kind: 'cp', value: 120 }, 'w', 'w')).toBe('+1.20')
    expect(formatHumanPovScore({ kind: 'cp', value: 120 }, 'w', 'b')).toBe('-1.20')

    // Black to move, Black down -3 mate -> human Black sees -M3, human White sees +M3
    expect(formatHumanPovScore({ kind: 'mate', value: -3 }, 'b', 'b')).toBe('-M3')
    expect(formatHumanPovScore({ kind: 'mate', value: -3 }, 'b', 'w')).toBe('+M3')

    // mate 0 means side to move is checkmated
    expect(formatHumanPovScore({ kind: 'mate', value: 0 }, 'w', 'w')).toBe('-M0')
    expect(formatHumanPovScore({ kind: 'mate', value: 0 }, 'b', 'w')).toBe('+M0')
  })
})

describe('guidedAnalysis classification', () => {
  it('maps lossCp buckets and special states accurately', () => {
    expect(classifyGuidedMove({ lossCp: null, ungraded: true })).toBe('ungraded')
    expect(classifyGuidedMove({ lossCp: 0, isForced: true })).toBe('forced')
    expect(classifyGuidedMove({ lossCp: 500, isCheckmate: true })).toBe('best')
    expect(classifyGuidedMove({ lossCp: 10 })).toBe('best')
    expect(classifyGuidedMove({ lossCp: 25 })).toBe('excellent')
    expect(classifyGuidedMove({ lossCp: 50 })).toBe('good')
    expect(classifyGuidedMove({ lossCp: 90 })).toBe('inaccuracy')
    expect(classifyGuidedMove({ lossCp: 180 })).toBe('mistake')
    expect(classifyGuidedMove({ lossCp: 320 })).toBe('blunder')
  })
})

describe('evaluateGuidedCandidate', () => {
  it('detects terminal checkmate immediately without calling engine', async () => {
    const analyze = vi.fn<() => Promise<EngineResult>>()
    // Scholar's mate position: Qxf7#
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'
    const res = await evaluateGuidedCandidate({
      beforeFen: fen,
      candidateMove: { from: 'h5', to: 'f7' },
      humanColor: 'w',
      analyzePosition: analyze,
    })
    expect(res.verdict).toBe('best')
    expect(res.isCheckmate).toBe(true)
    expect(analyze).not.toHaveBeenCalled()
  })

  it('detects forced single legal move without calling engine', async () => {
    const analyze = vi.fn<() => Promise<EngineResult>>()
    // White King on h1 has only g1? No, checkmate? Wait: Kh1 blocked by pawn g2, h2 -> only g1.
    const fen = '6k1/8/8/8/8/8/6PP/r6K w - - 0 1'
    // Wait: a1-h1 attacks g1 and h1 -> legal move is nothing? No, Rook on a1 attacks g1, so let's put Rook on a2 -> only? Better: king on h1, pawn h2, g1 covered by Rb1? No.
    // Put White king on h1, White pawns on g2 and h2, Black rook on h8? Wait h1 is in check along h-file, only g1.
    const forcedFen = '6kr/8/8/8/8/8/6PP/7K w - - 0 1'
    // h2 blocks h8 rook. Use Black queen on g3 giving check?
    // Simplest: Black pawn? No, just king on a1, pawns on a2 & b2, black rook on c1 -> wait b1 is attacked.
    // King on h1, White pawn on h2, g2, Black knight on f2 -> only g1.
    const oneMoveFen = '7k/8/8/8/8/8/5nPP/7K w - - 0 1'
    const res = await evaluateGuidedCandidate({
      beforeFen: oneMoveFen,
      candidateMove: { from: 'h1', to: 'g1' },
      humanColor: 'w',
      analyzePosition: analyze,
    })
    expect(res.verdict).toBe('forced')
    expect(res.isForced).toBe(true)
    expect(analyze).not.toHaveBeenCalled()
    void fen
    void forcedFen
  })

  it('does NOT leak bestSan/bestUci in pre-reveal explanation for suboptimal moves', async () => {
    const beforeFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    const analyze = vi.fn(async (fen: string): Promise<EngineResult> => {
      if (fen === beforeFen) {
        return {
          engine: 'Stockfish test',
          bestMove: 'e2e4',
          score: { kind: 'cp', value: 35 },
          pv: ['e2e4', 'e7e5', 'g1f3'],
          lines: [
            { multipv: 1, score: { kind: 'cp', value: 35 }, pv: ['e2e4', 'e7e5', 'g1f3'] },
            { multipv: 2, score: { kind: 'cp', value: 30 }, pv: ['d2d4', 'd7d5'] },
          ],
        }
      }
      // After f2f3, Black to move is +2.20 (+220 cp) -> White is -220 cp (loss 255 -> blunder)
      return {
        engine: 'Stockfish test',
        bestMove: 'e7e5',
        score: { kind: 'cp', value: 220 },
        pv: ['e7e5'],
      }
    })

    const res = await evaluateGuidedCandidate({
      beforeFen,
      candidateMove: { from: 'f2', to: 'f3' },
      humanColor: 'w',
      analyzePosition: analyze,
    })
    expect(res.verdict).toBe('blunder')
    expect(res.bestSan).toBe('e4')
    expect(res.preRevealSummaryVi).not.toContain('e4')
    expect(res.preRevealSummaryVi).not.toContain('e2e4')
    expect(res.preRevealSummaryEn).not.toContain('e4')
    expect(res.preRevealSummaryEn).not.toContain('e2e4')
    expect(res.postRevealDetailVi).toContain('e4')
  })

  it('returns ungraded (never blunder) when engine throws or times out', async () => {
    const beforeFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    const analyze = vi.fn(async (): Promise<EngineResult> => {
      throw new Error('worker crashed')
    })

    const res = await evaluateGuidedCandidate({
      beforeFen,
      candidateMove: { from: 'e2', to: 'e4' },
      humanColor: 'w',
      analyzePosition: analyze,
    })
    expect(res.verdict).toBe('ungraded')
    expect(res.lossCp).toBeNull()
    expect(res.errorMessage).toBe('worker crashed')
  })
})

describe('guided turn tracking, debrief, SRS, backup & stats isolation', () => {
  it('preserves firstAttempt on retry and computes debrief + deduped SRS', () => {
    const storage = createMemoryStorage()
    const baseFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    let turns = recordGuidedAttempt({
      turns: [],
      ply: 0,
      fenBefore: baseFen,
      moveNumber: 1,
      color: 'w',
      uci: 'f2f3',
      verdict: 'blunder',
      lossCp: 260,
      bestUci: 'e2e4',
      bestPv: ['e2e4', 'e7e5'],
    })
    turns = markGuidedTurnAssisted(turns, 0, { hintLevel: 2 })
    // User retries and plays best move
    turns = recordGuidedAttempt({
      turns,
      ply: 0,
      fenBefore: baseFen,
      moveNumber: 1,
      color: 'w',
      uci: 'e2e4',
      verdict: 'best',
      lossCp: 0,
      bestUci: 'e2e4',
      bestPv: ['e2e4', 'e7e5'],
    })
    turns = markGuidedTurnAccepted(turns, 0, 'e2e4')

    expect(turns[0].firstAttemptUci).toBe('f2f3')
    expect(turns[0].firstAttemptVerdict).toBe('blunder')
    expect(turns[0].attempts.length).toBe(2)
    expect(turns[0].assisted).toBe(true)

    const game: GameRecord = {
      ...createGame(),
      mode: 'bot',
      playVariant: 'guided',
      playerColor: 'w',
      resignedBy: 'w',
    }
    const debrief = buildGuidedDebrief(game, turns)
    expect(debrief.analyzedFirstAttempt).toBe(1)
    expect(debrief.independentAccuracyPct).toBe(0)
    expect(debrief.correctionsCount).toBe(1)
    expect(debrief.hintsUsed).toBe(1)

    const srsCandidates = extractGuidedSrsCandidates(game, turns)
    expect(srsCandidates).toHaveLength(1)
    const first = upsertMistake(
      { fen: srsCandidates[0].fen, bestMove: srsCandidates[0].bestMove, source: 'review' },
      1_700_000_000_000,
      storage,
    )
    const second = upsertMistake(
      { fen: srsCandidates[0].fen, bestMove: srsCandidates[0].bestMove, source: 'review' },
      1_700_000_010_000,
      storage,
    )
    expect(loadMistakes(storage)).toHaveLength(1)
    expect(second.dueAt).toBe(first.dueAt)
  })

  it('preserves guidedConfig in backup and excludes guided games from competitive stats', () => {
    const guidedGame: GameRecord = {
      ...createGame(),
      mode: 'bot',
      playVariant: 'guided',
      playerColor: 'w',
      resignedBy: 'b',
      guidedConfig: {
        feedbackFrequency: 'every',
        detailLevel: 'detailed',
        showEvalAfterFeedback: true,
      },
    }
    const backup = readBackup(
      JSON.stringify({ version: 1, games: [guidedGame] }),
    )
    expect(backup[0].playVariant).toBe('guided')
    expect(backup[0].guidedConfig).toEqual({
      feedbackFrequency: 'every',
      detailLevel: 'detailed',
      showEvalAfterFeedback: true,
    })

    const stats = computeAdvancedStats(backup, { days: 'all', color: 'all', source: 'all' })
    expect(stats.includedGames).toBe(0)
    expect(stats.excludedPractice).toBe(1)
  })

  it('GJ26-03 & GJ26-04: hint 3 marks revealed/assisted and missed mate uses typed transition label', async () => {
    const blackMateFen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2'
    const analyze = vi.fn(async (fen: string): Promise<EngineResult> => {
      if (fen === blackMateFen) {
        return {
          engine: 'Stockfish test',
          bestMove: 'd8h4',
          score: { kind: 'mate', value: 1 },
          pv: ['d8h4'],
          lines: [{ multipv: 1, score: { kind: 'mate', value: 1 }, pv: ['d8h4'] }],
        }
      }
      return {
        engine: 'Stockfish test',
        bestMove: 'd2d3',
        score: { kind: 'cp', value: -193 },
        pv: ['d2d3'],
      }
    })

    const res = await evaluateGuidedCandidate({
      beforeFen: blackMateFen,
      candidateMove: { from: 'a7', to: 'a6' },
      humanColor: 'b',
      analyzePosition: analyze,
    })
    expect(res.missedMate).toBe(true)
    expect(res.missedMateIn).toBe(1)

    let turns = recordGuidedAttempt({
      turns: [],
      ply: 0,
      fenBefore: blackMateFen,
      moveNumber: 2,
      color: 'b',
      uci: 'a7a6',
      verdict: res.verdict,
      lossCp: res.lossCp,
      beforeHumanLabel: res.beforeHumanLabel,
      afterHumanLabel: res.afterHumanLabel,
      missedMate: res.missedMate,
      missedMateIn: res.missedMateIn,
      bestUci: res.bestUci,
      bestPv: ['d8h4'],
    })
    // Simulate Hint 3 revealing the exact move
    turns = markGuidedTurnAssisted(turns, 0, { hintLevel: 3, revealed: true })
    turns = recordGuidedAttempt({
      turns,
      ply: 0,
      fenBefore: blackMateFen,
      moveNumber: 2,
      color: 'b',
      uci: 'd8h4',
      verdict: 'best',
      lossCp: 0,
      bestUci: 'd8h4',
      bestPv: ['d8h4'],
    })
    turns = markGuidedTurnAccepted(turns, 0, 'd8h4')

    const game: GameRecord = {
      ...createGame(),
      mode: 'bot',
      playVariant: 'guided',
      playerColor: 'b',
      startingFen: blackMateFen,
    }
    const debrief = buildGuidedDebrief(game, turns)
    expect(debrief.revealsUsed).toBe(1)
    expect(debrief.independentCorrectionsCount).toBe(0)
    expect(debrief.assistedCorrectionsCount).toBe(1)

    const cands = extractGuidedSrsCandidates(game, turns)
    expect(cands[0].scoreTransitionLabelVi).toContain('Bỏ lỡ mate-in-1')
    expect(cands[0].scoreTransitionLabelVi).not.toContain('cp')
  })

  it('GJ26-06: produces verified teaching explanation for opening central pawn move', async () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    const analyze = vi.fn(async (): Promise<EngineResult> => ({
      engine: 'Stockfish test',
      bestMove: 'e2e4',
      score: { kind: 'cp', value: 30 },
      pv: ['e2e4', 'e7e5'],
      lines: [{ multipv: 1, score: { kind: 'cp', value: 30 }, pv: ['e2e4', 'e7e5'] }],
    }))
    const res = await evaluateGuidedCandidate({
      beforeFen: startFen,
      candidateMove: { from: 'e2', to: 'e4' },
      humanColor: 'w',
      analyzePosition: analyze,
    })
    expect(res.preRevealSummaryVi).toContain('kiểm soát trung tâm')
    expect(res.preRevealSummaryEn).toContain('central space')
  })
})
