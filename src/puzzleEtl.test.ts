import { describe, expect, it } from 'vitest'
import {
  canonicalPuzzleHash,
  parseCsvRow,
  processLichessRow,
  runEtlFromStream,
  stratifiedSamplePuzzles,
} from '../scripts/puzzles-etl.mjs'

describe('Lichess puzzle ETL pipeline', () => {
  it('parses quoted CSV fields and strips BOM', () => {
    const row = parseCsvRow('\uFEFFp1,fen,"e2e4 e7e5",1200,80,95,500,"fork mateIn1",https://example.com,"Italian_Game,Giuoco",')
    expect(row[0]).toBe('p1')
    expect(row[2]).toBe('e2e4 e7e5')
    expect(row[7]).toBe('fork mateIn1')
    expect(row[9]).toBe('Italian_Game,Giuoco')
  })

  it('applies setup move correctly including black-to-move and underpromotion', () => {
    const valid = processLichessRow([
      'abc01',
      '6k1/5ppp/8/8/8/8/R5PP/6K1 b - - 0 1',
      'g8h8 a2a8',
      '950',
      '70',
      '90',
      '100',
      'backRankMate mateIn1',
      '',
      'Open_Game',
      '',
    ])
    expect(valid.ok).toBe(true)
    if (valid.ok) {
      expect(valid.puzzle.id).toBe('lichess:abc01')
      expect(valid.puzzle.solverColor).toBe('w')
      expect(valid.puzzle.line).toEqual(['a2a8'])
      expect(valid.puzzle.themes).toEqual(['backRankMate', 'mateIn1'])
      expect(valid.puzzle.openingTags).toEqual(['Open_Game'])
      expect(valid.puzzle.canonicalHash).toBe(canonicalPuzzleHash(valid.puzzle.fen, valid.puzzle.line, valid.puzzle.goal))
      expect(valid.puzzle.setupFen).toBe('6k1/5ppp/8/8/8/8/R5PP/6K1 b - - 0 1')
      expect(valid.puzzle.setupMoveUci).toBe('g8h8')
    }

    const badMate = processLichessRow([
      'badm',
      '6k1/5ppp/8/8/8/8/R5PP/6K1 b - - 0 1',
      'g8h8 a2a7',
      '950',
      '70',
      '90',
      '100',
      'mateIn1',
    ])
    expect(badMate.ok).toBe(false)
    if (!badMate.ok) expect(badMate.reason).toBe('mate_in_1_not_checkmate')

    const underpromo = processLichessRow([
      'up01',
      '4k3/3P4/3q4/8/8/8/8/6K1 b - - 0 1',
      'e8f7 d7d8n',
      '1650',
    ])
    expect(underpromo.ok).toBe(true)
    if (underpromo.ok) {
      expect(underpromo.puzzle.line).toEqual(['d7d8n'])
    }
  })

  it('deduplicates and reconciles counts from streamed CSV input', async () => {
    const csvLines = [
      'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes',
      'ok1,6k1/5ppp/8/8/8/8/R5PP/6K1 b - - 0 1,g8h8 a2a8,950,70,90,100,backRankMate mateIn1',
      'dup1,6k1/5ppp/8/8/8/8/R5PP/6K1 b - - 0 1,g8h8 a2a8,950,70,90,100,backRankMate mateIn1',
      'bad1,not-a-fen,e2e4 e7e5,1000,70,90,100,fork',
    ]
    const report = await runEtlFromStream(csvLines)
    expect(report.totalRows).toBe(3)
    expect(report.validCount).toBe(2)
    expect(report.uniqueCount).toBe(1)
    expect(report.duplicateCount).toBe(1)
    expect(report.quarantinedCount).toBe(1)
    expect(report.byRatingBand.lt1000).toBe(1)
    expect(report.invalidSamples).toHaveLength(1)
  })

  it('stratified sampling is deterministic and balances rating bands', () => {
    const sample = [
      { id: 'a1', rating: 700, theme: 'mateIn1' },
      { id: 'a2', rating: 720, theme: 'mateIn1' },
      { id: 'a3', rating: 740, theme: 'mateIn1' },
      { id: 'b1', rating: 1300, theme: 'fork' },
      { id: 'c1', rating: 1900, theme: 'pin' },
    ]
    const pick1 = stratifiedSamplePuzzles(sample, 3, 7)
    const pick2 = stratifiedSamplePuzzles(sample, 3, 7)
    expect(pick1.map((x) => x.id)).toEqual(pick2.map((x) => x.id))
    expect(new Set(pick1.map((x) => x.theme)).size).toBe(3)
  })
})
