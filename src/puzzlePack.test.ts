import { describe, expect, it } from 'vitest'
import { parseLichessCsv, parsePuzzleJson, pickAdaptivePuzzle } from './puzzlePack'

describe('puzzle pack & importer', () => {
  it('parses Lichess CSV rows applying the opponent setup move', () => {
    const csv = [
      'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes',
      'abc01,6k1/5ppp/8/8/8/8/R5PP/6K1 b - - 0 1,g8h8 a2a8,950,70,90,100,backRankMate',
    ].join('\n')
    const parsed = parseLichessCsv(csv)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].line[0]).toEqual({ from: 'a2', to: 'a8' })
    expect(parsed[0].rating).toBe(950)
  })

  it('parses JSON puzzle packs and picks adaptive puzzles near user rating', () => {
    const json = JSON.stringify([
      { id: 'p1', title: 'Easy', theme: 'Back rank', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', line: ['a1a8'], rating: 800, goal: 'mate' },
      { id: 'p2', title: 'Mid', theme: 'Pin', fen: '4k3/4q3/8/8/8/8/4R3/6K1 w - - 0 1', line: ['e2e7'], rating: 1300 },
    ])
    const items = parsePuzzleJson(json)
    expect(items).toHaveLength(2)
    expect(pickAdaptivePuzzle(items, 1280, new Set(), 'auto', 'all')?.id).toBe('p2')
    expect(pickAdaptivePuzzle(items, 1280, new Set(['p2']), 'auto', 'all')?.id).toBe('p1')
  })
})
