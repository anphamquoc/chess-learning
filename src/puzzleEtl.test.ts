import { describe, expect, it } from 'vitest'
import { parseCsvRow, processLichessRow, runEtlFromStream } from '../scripts/puzzles-etl.mjs'

describe('Lichess puzzle ETL pipeline', () => {
  it('parses quoted CSV fields and strips BOM', () => {
    const row = parseCsvRow('\uFEFFp1,fen,"e2e4 e7e5",1200,80,95,500,"fork mateIn1",https://example.com,"Italian_Game,Giuoco",')
    expect(row[0]).toBe('p1')
    expect(row[2]).toBe('e2e4 e7e5')
    expect(row[7]).toBe('fork mateIn1')
    expect(row[9]).toBe('Italian_Game,Giuoco')
  })

  it('applies setup move correctly including black-to-move and underpromotion', () => {
    // White setup g8h8 -> Black to move mate is NOT possible here, test White setup -> Black plays e5f3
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
    }

    // Invalid mateIn1 claim must be quarantined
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

    // Underpromotion fixture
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
  })
})
