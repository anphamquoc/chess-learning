import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import puzzlesJson from '../public/data/puzzles.json'
import { sanitizeMistakes } from './mistakes'
import {
  builtinPackPuzzles,
  parseLichessCsv,
  parseLichessCsvWithReport,
  parsePuzzleJson,
  parsePuzzleJsonWithReport,
  pickAdaptivePuzzle,
} from './puzzlePack'

function knightForkTargets(fen: string, from: string, to: string, promotion?: string): string[] {
  const board = new Chess(fen)
  const startTurn = board.turn()
  const opp = startTurn === 'w' ? 'b' : 'w'
  const mv = board.move({ from, to, ...(promotion && { promotion }) })
  if (!mv || mv.piece !== 'n') return []
  const files = 'abcdefgh'
  const kf = files.indexOf(mv.to[0])
  const kr = Number(mv.to[1])
  const targets: string[] = []
  for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
    const nf = kf + df
    const nr = kr + dr
    if (nf < 0 || nf >= 8 || nr < 1 || nr > 8) continue
    const sq = files[nf] + nr
    const piece = board.get(sq as Parameters<Chess['get']>[0])
    if (piece && piece.color === opp && (piece.type === 'k' || piece.type === 'q' || piece.type === 'r')) {
      targets.push(`${piece.type}@${sq}`)
    }
  }
  return targets
}

function createMemoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => {
      data.delete(key)
    },
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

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

  it('parses Fool’s Mate Lichess fixture with Black to move, accepting Qh4# and rejecting d7d5 (GJ14-02)', () => {
    const csv = [
      'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes',
      'fools1,rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2,g2g4 d8h4,450,70,95,500,mateIn1 oneMove',
    ].join('\n')
    const parsed = parseLichessCsv(csv)
    expect(parsed).toHaveLength(1)
    const p = parsed[0]
    const pos = new Chess(p.fen)
    expect(pos.turn()).toBe('b')
    expect(p.line[0]).toEqual({ from: 'd8', to: 'h4' })
    const mateMove = pos.move(p.line[0])
    expect(mateMove?.san).toBe('Qh4#')
    expect(pos.isCheckmate()).toBe(true)

    const wrongPos = new Chess(p.fen)
    wrongPos.move({ from: 'd7', to: 'd5' })
    expect(wrongPos.isCheckmate()).toBe(false)
    expect(p.line[0].from + p.line[0].to).not.toBe('d7d5')
  })

  it('quarantines invalid and duplicate rows during import', () => {
    const csv = [
      'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes',
      'ok1,6k1/5ppp/8/8/8/8/R5PP/6K1 b - - 0 1,g8h8 a2a8,950,70,90,100,backRankMate',
      'dup1,6k1/5ppp/8/8/8/8/R5PP/6K1 b - - 0 1,g8h8 a2a8,950,70,90,100,backRankMate',
      'bad1,invalid-fen,e2e4 e7e5,1000,70,90,100,mate',
    ].join('\n')
    const csvReport = parseLichessCsvWithReport(csv)
    expect(csvReport.valid).toHaveLength(1)
    expect(csvReport.duplicateCount).toBe(1)
    expect(csvReport.invalidCount).toBe(1)

    const jsonReport = parsePuzzleJsonWithReport(
      JSON.stringify([
        { id: 'j1', title: 'Valid', theme: 'Back rank', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', line: ['a1a8'], rating: 800, goal: 'mate' },
        { id: 'j2', title: 'Dup', theme: 'Back rank', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', line: ['a1a8'], rating: 800, goal: 'mate' },
        { id: 'j3', title: 'Bad move', theme: 'Back rank', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', line: ['a1a9'], rating: 800 },
      ]),
    )
    expect(jsonReport.valid).toHaveLength(1)
    expect(jsonReport.duplicateCount).toBe(1)
    expect(jsonReport.invalidCount).toBe(1)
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

  it('verifies all bundled puzzles and builtin puzzles for legality and motif accuracy (BUG-001)', () => {
    const raw = puzzlesJson as Array<{
      id: string
      theme: string
      fen: string
      line: string[]
      goal?: 'mate' | 'move'
    }>
    expect(raw.length).toBeGreaterThanOrEqual(250)
    const buckets = { lt1000: 0, mid: 0, strong: 0, master: 0 }
    for (const p of raw as Array<{ rating?: number }>) {
      const rating = p.rating ?? 1200
      if (rating < 1000) buckets.lt1000 += 1
      else if (rating < 1400) buckets.mid += 1
      else if (rating < 1800) buckets.strong += 1
      else buckets.master += 1
    }
    expect(buckets.lt1000).toBeGreaterThanOrEqual(20)
    expect(buckets.mid).toBeGreaterThanOrEqual(20)
    expect(buckets.strong).toBeGreaterThanOrEqual(20)
    expect(buckets.master).toBeGreaterThanOrEqual(15)
    const seen = new Set<string>()
    for (const p of raw) {
      const sig = `${p.fen}|${p.line.join(',')}`
      expect(seen.has(sig), `Duplicate puzzle ${p.id}`).toBe(false)
      seen.add(sig)
      const chess = new Chess(p.fen)
      for (const uci of p.line) {
        const mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] && { promotion: uci[4] }) })
        expect(mv, `Illegal move ${uci} in ${p.id}`).toBeTruthy()
      }
      if (p.goal === 'mate' || p.theme === 'Mate in 1' || p.theme === 'Mate in 2' || p.theme === 'Smothered mate') {
        expect(chess.isCheckmate(), `Expected checkmate for ${p.id}`).toBe(true)
      }
      if (p.theme === 'Knight fork') {
        const targets = knightForkTargets(p.fen, p.line[0].slice(0, 2), p.line[0].slice(2, 4), p.line[0][4])
        expect(targets.length, `Knight fork ${p.id} attacks only: ${targets.join(',')}`).toBeGreaterThanOrEqual(2)
      }
    }

    for (const p of builtinPackPuzzles()) {
      const chess = new Chess(p.fen)
      for (const mv of p.line) {
        expect(chess.move(mv), `Illegal builtin move in ${p.id}`).toBeTruthy()
      }
      if (p.goal === 'mate') expect(chess.isCheckmate(), `Expected mate in builtin ${p.id}`).toBe(true)
      if (p.theme === 'Knight fork') {
        const targets = knightForkTargets(p.fen, p.line[0].from, p.line[0].to, p.line[0].promotion)
        expect(targets.length, `Builtin knight fork ${p.id}`).toBeGreaterThanOrEqual(2)
      }
    }
  })

  it('sanitizes retired defective mistake records while preserving valid entries', () => {
    const storage = createMemoryStorage()
    storage.setItem(
      'gambit-mistakes:v1:oldbad',
      JSON.stringify({
        id: 'oldbad',
        fen: '4k3/8/8/8/5n2/8/8/R3K3 b - - 0 1',
        bestMove: 'f4d3',
        source: 'puzzle',
        intervalDays: 0,
        ease: 2.5,
        repetitions: 0,
        dueAt: 0,
        mastered: false,
        createdAt: 0,
      }),
    )
    storage.setItem(
      'gambit-mistakes:v1:valid1',
      JSON.stringify({
        id: 'valid1',
        fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
        bestMove: 'a1a8',
        source: 'puzzle',
        intervalDays: 0,
        ease: 2.5,
        repetitions: 0,
        dueAt: 0,
        mastered: false,
        createdAt: 0,
      }),
    )
    const removed = sanitizeMistakes(storage)
    expect(removed).toBe(1)
    expect(storage.getItem('gambit-mistakes:v1:oldbad')).toBeNull()
    expect(storage.getItem('gambit-mistakes:v1:valid1')).not.toBeNull()
  })
})
