import { describe, expect, it } from 'vitest'
import { classifyReviewedMove, computePhaseAccuracy, estimateGameElo, explainReviewedMove } from './reviewInsights'

describe('review insights', () => {
  it('classifies moves by loss and book status', () => {
    expect(classifyReviewedMove({ lossCp: 200, isBook: true })).toBe('book')
    expect(classifyReviewedMove({ lossCp: 0, playedUci: 'e2e4', bestUci: 'e2e4' })).toBe('best')
    expect(classifyReviewedMove({ lossCp: 40 })).toBe('good')
    expect(classifyReviewedMove({ lossCp: 80 })).toBe('inaccuracy')
    expect(classifyReviewedMove({ lossCp: 150 })).toBe('mistake')
    expect(classifyReviewedMove({ lossCp: 320 })).toBe('blunder')
  })

  it('estimates game Elo and phase accuracies', () => {
    expect(estimateGameElo(100)).toBeGreaterThan(estimateGameElo(60))
    const phases = computePhaseAccuracy(
      [
        { ply: 0, lossCp: 10 },
        { ply: 10, lossCp: 50 },
        { ply: 18, lossCp: 120 },
      ],
      20,
    )
    expect(phases.opening).not.toBeNull()
    expect(phases.middlegame).not.toBeNull()
    expect(phases.endgame).not.toBeNull()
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
})
