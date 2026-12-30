import { describe, expect, it } from 'vitest'
import { detectOpening, getOpeningContinuations } from './openings'

describe('opening explorer', () => {
  it('detects the most specific matching ECO opening', () => {
    expect(detectOpening(['e4', 'c5'])?.eco).toBe('B20')
    expect(detectOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3'])?.eco).toBe('C54')
    expect(detectOpening(['d4', 'd5', 'Bf4'])?.name).toBe('London System')
    expect(detectOpening([])).toBeNull()
  })

  it('returns book continuations for a prefix', () => {
    const next = getOpeningContinuations(['e4', 'e5', 'Nf3', 'Nc6']).map((c) => c.san)
    expect(next).toContain('Bc4')
    expect(next).toContain('Bb5')
    expect(next).toContain('d4')
  })
})
