import { describe, expect, it } from 'vitest'
import { generatePuzzles } from './puzzleGenerator'
import { validatePuzzleCandidate } from './puzzleValidator'

describe('puzzleValidator & puzzleGenerator (v5 Phase 7)', () => {
  it('quarantines the historical invalid f4->d3 knight fork motif', () => {
    const res = validatePuzzleCandidate({
      id: 'bad-nf',
      title: 'Broken fork',
      theme: 'Knight fork',
      fen: '4k3/8/8/8/5n2/8/8/R3K3 b - - 0 1',
      line: [{ from: 'f4', to: 'd3' }],
      rating: 1100,
      goal: 'move',
    })
    expect(res.ok).toBe(false)
    expect(res.status).toBe('quarantined')
    expect(res.evidence.rejectionReason).toBe('invalid_knight_fork')
  })

  it('verifies Ra8# back-rank mate and enumerates all legal mates', () => {
    const res = validatePuzzleCandidate({
      id: 'open-file-white',
      title: 'The open file',
      theme: 'Back rank',
      fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
      line: [{ from: 'a1', to: 'a8' }],
      rating: 750,
      goal: 'mate',
    })
    expect(res.ok).toBe(true)
    expect(res.evidence.allLegalMates).toContain('a1a8')
  })

  it('generates deterministic, verified provisional puzzles under bounded budget', () => {
    const run1 = generatePuzzles({ theme: 'Back rank', count: 5, seed: 123, level: 2 })
    const run2 = generatePuzzles({ theme: 'Back rank', count: 5, seed: 123, level: 2 })
    expect(run1.accepted.length).toBeGreaterThanOrEqual(4)
    expect(run1.accepted.map((p) => p.fen)).toEqual(run2.accepted.map((p) => p.fen))
    for (const p of run1.accepted) {
      expect(p.source).toBe('generated')
      expect(p.provisional).toBe(true)
      expect(validatePuzzleCandidate(p).ok).toBe(true)
    }
  })

  it('generates exhaustively verified Knight fork and Mate in 2 puzzles', () => {
    const forks = generatePuzzles({ theme: 'Knight fork', count: 5, seed: 99 })
    expect(forks.accepted.length).toBeGreaterThanOrEqual(3)
    for (const p of forks.accepted) {
      expect(validatePuzzleCandidate(p).ok).toBe(true)
    }

    const m2 = generatePuzzles({ theme: 'Mate in 2', count: 3, seed: 55 })
    expect(m2.accepted.length).toBeGreaterThanOrEqual(1)
    for (const p of m2.accepted) {
      const check = validatePuzzleCandidate(p)
      expect(check.ok).toBe(true)
      expect(check.evidence.mateIn2ExhaustiveVerified).toBe(true)
    }
  })

  it('respects maxAttempts budget and stops cleanly', () => {
    const report = generatePuzzles({ theme: 'Back rank', count: 999, seed: 7, maxAttempts: 15 })
    expect(report.attemptedCount).toBeLessThanOrEqual(15)
    expect(report.accepted.length).toBeLessThanOrEqual(15)
  })
})
