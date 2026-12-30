import { describe, expect, it } from 'vitest'
import type { PackPuzzle } from './puzzlePack'
import { buildPostPuzzleExplanation, localizePuzzleCopy } from './puzzleReview'

const ra8Fixture: PackPuzzle = {
  id: 'open-file-white',
  title: 'The open file',
  theme: 'Back rank',
  fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
  line: [{ from: 'a1', to: 'a8' }],
  rating: 750,
  goal: 'mate',
  prompt: 'White to move. Find checkmate in one.',
}

describe('puzzleReview (v5 Phase 5)', () => {
  it('explains Ra8# back-rank mate concretely with blocking pawns f7, g7, h7', () => {
    const vi = buildPostPuzzleExplanation(ra8Fixture, 'vi')
    expect(vi.sanText).toBe('Ra8#')
    expect(vi.tacticalNote).toContain('f7')
    expect(vi.tacticalNote).toContain('g7')
    expect(vi.tacticalNote).toContain('h7')

    const en = buildPostPuzzleExplanation(ra8Fixture, 'en')
    expect(en.sanText).toBe('Ra8#')
    expect(en.tacticalNote).toContain('f7')
  })

  it('localizes title and prompt to Vietnamese and hides spoilers when hideTheme is true', () => {
    const normal = localizePuzzleCopy(ra8Fixture, 'vi', false)
    expect(normal.title).toBe('Cột mở')
    expect(normal.isFallbackEnglish).toBe(false)

    const hidden = localizePuzzleCopy(ra8Fixture, 'vi', true)
    expect(hidden.title).toBe('Câu đố chiến thuật')
    expect(hidden.prompt).not.toContain('chiếu hết')
  })
})
