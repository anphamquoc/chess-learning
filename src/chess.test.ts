import { describe, expect, it } from 'vitest'
import { summarizeDashboardGames } from './dashboardStats'

import {
  agreeDraw,
  buildMoveTableRows,
  buildPosition,
  classifyPersonalGameResult,
  createGame,
  detectPgnAnnotations,
  exportGamePgn,
  gameOutcome,
  getGameStartMeta,
  getMaterialState,
  getMoveAttribution,
  importGamePgn,
  playMove,
  resign,
  undoMoves,
  type GameRecord,
  type MoveInput,
} from './chess'

function playSequence(...moves: Array<[MoveInput['from'], MoveInput['to']]>): GameRecord {
  return moves.reduce((record, [from, to]) => {
    const next = playMove(record, { from, to })

    if (!next) throw new Error(`Illegal test move ${from}${to}`)

    return next
  }, createGame())
}

describe('local chess games', () => {
  it('enforces whose turn it is and leaves the original record untouched', () => {
    const record = createGame()

    expect(playMove(record, { from: 'e7', to: 'e5' })).toBeNull()
    expect(playMove(record, { from: 'e2', to: 'e5' })).toBeNull()
    expect(playMove(record, { from: 'e2', to: 'e4', promotion: 'q' })).toBeNull()
    expect(playMove(record, { from: 'e2', to: 'e4' })?.moves).toEqual([
      { from: 'e2', to: 'e4' },
    ])
    expect(record.moves).toEqual([])
  })

  it('reconstructs the board at a requested ply with SAN history', () => {
    const record = playSequence(['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'])

    expect(buildPosition(record, 0).turn()).toBe('w')
    expect(buildPosition(record, 2).history()).toEqual(['e4', 'e5'])
    expect(buildPosition(record).history()).toEqual(['e4', 'e5', 'Nf3'])
  })

  it('moves both the king and rook when castling', () => {
    const record = playSequence(
      ['e2', 'e4'],
      ['e7', 'e5'],
      ['g1', 'f3'],
      ['b8', 'c6'],
      ['f1', 'c4'],
      ['g8', 'f6'],
      ['e1', 'g1'],
    )
    const position = buildPosition(record)

    expect(position.get('g1')).toEqual({ type: 'k', color: 'w' })
    expect(position.get('f1')).toEqual({ type: 'r', color: 'w' })
    expect(position.history().at(-1)).toBe('O-O')
  })

  it('preserves the last move needed for en passant after reload', () => {
    const record = playSequence(['e2', 'e4'], ['a7', 'a6'], ['e4', 'e5'], ['d7', 'd5'])
    const resumed: GameRecord = JSON.parse(JSON.stringify(record))
    const captured = playMove(resumed, { from: 'e5', to: 'd6' })

    if (!captured) throw new Error('Expected en passant to succeed')

    const position = buildPosition(captured)

    expect(position.get('d5')).toBeUndefined()
    expect(position.get('d6')).toEqual({ type: 'p', color: 'w' })
    expect(position.history().at(-1)).toBe('exd6')
  })

  it('requires a promotion choice and supports underpromotion', () => {
    const record = playSequence(
      ['a2', 'a4'],
      ['h7', 'h5'],
      ['a4', 'a5'],
      ['h5', 'h4'],
      ['a5', 'a6'],
      ['h4', 'h3'],
      ['a6', 'b7'],
      ['h3', 'g2'],
    )

    expect(playMove(record, { from: 'b7', to: 'a8' })).toBeNull()

    const promoted = playMove(record, { from: 'b7', to: 'a8', promotion: 'n' })

    if (!promoted) throw new Error('Expected knight promotion to succeed')

    expect(buildPosition(promoted).get('a8')).toEqual({ type: 'n', color: 'w' })
  })

  it('reports checkmate and prevents further actions', () => {
    const record = playSequence(['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4'])

    expect(gameOutcome(record)).toEqual({ winner: 'b', reason: 'checkmate' })
    expect(playMove(record, { from: 'a2', to: 'a3' })).toBeNull()
    expect(resign(record)).toBe(record)
  })

  it('detects threefold repetition from moves restored after reload', () => {
    const record = playSequence(
      ['g1', 'f3'],
      ['g8', 'f6'],
      ['f3', 'g1'],
      ['f6', 'g8'],
      ['g1', 'f3'],
      ['g8', 'f6'],
      ['f3', 'g1'],
      ['f6', 'g8'],
    )
    const resumed: GameRecord = JSON.parse(JSON.stringify(record))

    expect(gameOutcome(resumed)).toEqual({ winner: null, reason: 'threefold repetition' })
    expect(playMove(resumed, { from: 'e2', to: 'e4' })).toBeNull()
  })

  it('records resignation for the side to move without adding a move', () => {
    const record = playSequence(['e2', 'e4'])
    const ended = resign(record)

    expect(gameOutcome(record)).toBeNull()
    expect(ended.moves).toBe(record.moves)
    expect(gameOutcome(ended)).toEqual({ winner: 'w', reason: 'resignation' })
    expect(playMove(ended, { from: 'e7', to: 'e5' })).toBeNull()
    expect(resign(ended)).toBe(ended)
  })

  it.each(['standard', 'coach', 'test'] as const)('resigns the human side on either turn in %s mode', (playVariant) => {
    for (const playerColor of ['w', 'b'] as const) {
      for (const moves of [[], [['e2', 'e4']] as Array<[MoveInput['from'], MoveInput['to']]>]) {
        const game = { ...playSequence(...moves), mode: 'bot' as const, playerColor, playVariant }
        const ended = resign(game)
        const reloaded: GameRecord = JSON.parse(JSON.stringify(ended))
        const winner = playerColor === 'w' ? 'b' : 'w'
        const result = playerColor === 'w' ? '0-1' : '1-0'
        expect(reloaded.resignedBy).toBe(playerColor)
        expect(gameOutcome(reloaded)).toEqual({ winner, reason: 'resignation' })
        expect(classifyPersonalGameResult(reloaded)).toBe('loss')
        expect(exportGamePgn(reloaded)).toContain(`[Result "${result}"]`)
        expect(reloaded.moves).toHaveLength(moves.length)
        expect(resign(ended)).toBe(ended)
        expect(playMove(ended, { from: moves.length ? 'e7' : 'e2', to: moves.length ? 'e5' : 'e4' })).toBeNull()
      }
    }
  })

  it('does not resign either side of a bot-vs-bot game', () => {
    const game = { ...createGame(), mode: 'bot' as const, playVariant: 'eve' as const }
    expect(resign(game)).toBe(game)
  })

  it('undoes moves and clears resignation state', () => {
    const record = playSequence(['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'])
    const resigned = resign(record)
    const undone = undoMoves(resigned, 2)

    expect(undone.moves).toHaveLength(1)
    expect(gameOutcome(undone)).toBeNull()
  })

  it('calculates captured pieces and material advantage', () => {
    const record = playSequence(['e2', 'e4'], ['d7', 'd5'], ['e4', 'd5'])
    const material = getMaterialState(buildPosition(record))

    expect(material.capturedByWhite).toEqual(['p'])
    expect(material.capturedByBlack).toEqual([])
    expect(material.whiteAdvantage).toBe(1)
  })

  it('exports valid PGN text with headers', () => {
    const record = playSequence(['e2', 'e4'], ['e7', 'e5'])
    const pgn = exportGamePgn(record)

    expect(pgn).toContain('[Event "Gambit Journal"]')
    expect(pgn).toContain('1. e4 e5')
  })

  it('supports draw agreement and importing PGN games', () => {
    const record = playSequence(['e2', 'e4'], ['e7', 'e5'])
    const drawn = agreeDraw(record)
    expect(gameOutcome(drawn)).toEqual({ winner: null, reason: 'draw agreement' })

    const imported = importGamePgn('[Event "Test"]\n\n1. d4 d5 2. c4 e6 *')
    expect(imported.moves).toHaveLength(4)
    expect(buildPosition(imported).history()).toEqual(['d4', 'd5', 'c4', 'e6'])
  })

  it('supports games starting from a custom FEN', () => {
    const base = createGame()
    const custom: GameRecord = { ...base, startingFen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1' }
    const next = playMove(custom, { from: 'e2', to: 'e4' })
    expect(next).not.toBeNull()
    expect(buildPosition(next!).get('e4')).toEqual({ type: 'p', color: 'w' })
  })

  it('rejects castling through check and handles stalemate and insufficient material', () => {
    const castleBlocked: GameRecord = {
      ...createGame(),
      startingFen: '4k3/8/8/8/8/8/5r2/4K2R w K - 0 1',
    }
    expect(playMove(castleBlocked, { from: 'e1', to: 'g1' })).toBeNull()

    const stalemate: GameRecord = {
      ...createGame(),
      startingFen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
    }
    expect(gameOutcome(stalemate)).toEqual({ winner: null, reason: 'stalemate' })

    const insufficient: GameRecord = {
      ...createGame(),
      startingFen: '8/8/8/8/8/8/4K3/4k3 w - - 0 1',
    }
    expect(gameOutcome(insufficient)).toEqual({ winner: null, reason: 'insufficient material' })
  })

  it('treats timeout against bare king as draw and against mating material as loss', () => {
    const drawTimeout: GameRecord = {
      ...createGame(),
      startingFen: '8/8/8/8/8/8/4KP2/4k3 w - - 0 1',
      timedOutBy: 'w',
    }
    expect(gameOutcome(drawTimeout)).toEqual({ winner: null, reason: 'timeout' })

    const winTimeout: GameRecord = {
      ...createGame(),
      startingFen: '4k2r/8/8/8/8/8/4K3/8 w - - 0 1',
      timedOutBy: 'w',
    }
    expect(gameOutcome(winTimeout)).toEqual({ winner: 'b', reason: 'timeout' })
  })

  it('round-trips FEN for all four promotion pieces, castling, and en passant', () => {
    const base: GameRecord = {
      ...createGame(),
      startingFen: '7k/P7/8/8/8/8/8/7K w - - 0 1',
    }
    for (const promo of ['q', 'r', 'b', 'n'] as const) {
      expect(playMove(base, { from: 'a7', to: 'a8' })).toBeNull()
      const next = playMove(base, { from: 'a7', to: 'a8', promotion: promo })
      expect(next).not.toBeNull()
      const fen = buildPosition(next!).fen()
      expect(fen).toBe(`${promo.toUpperCase()}6k/8/8/8/8/8/8/7K b - - 0 1`)
      if (promo === 'n') {
        expect(gameOutcome(next!)).toEqual({ winner: null, reason: 'insufficient material' })
      }
    }

    const epGame: GameRecord = {
      ...createGame(),
      startingFen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2',
    }
    const afterEp = playMove(epGame, { from: 'e5', to: 'd6' })
    expect(afterEp).not.toBeNull()
    expect(buildPosition(afterEp!).fen()).toBe('4k3/8/3P4/8/8/8/8/4K3 b - - 0 2')

    const castleGame: GameRecord = {
      ...createGame(),
      startingFen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1',
    }
    const afterCastle = playMove(castleGame, { from: 'e1', to: 'g1' })
    expect(afterCastle).not.toBeNull()
    expect(buildPosition(afterCastle!).fen()).toBe('r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1')
  })

  it('preserves Result and metadata headers across PGN import/export round-trip (v13)', () => {
    const samplePgn = [
      '[Event "QA v13"]',
      '[Site "Hà Nội"]',
      '[Date "2026.12.31"]',
      '[Round "2"]',
      '[White "QA White"]',
      '[Black "QA Black"]',
      '[Result "1-0"]',
      '[ECO "C50"]',
      '',
      '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 1-0',
    ].join('\n')

    const imported = importGamePgn(samplePgn, 'vi')
    expect(imported.imported).toBe(true)
    expect(imported.importedResult).toBe('1-0')
    expect(imported.pgnHeaders?.Event).toBe('QA v13')
    expect(imported.pgnHeaders?.Site).toBe('Hà Nội')
    expect(imported.pgnHeaders?.Date).toBe('2026.12.31')
    expect(imported.pgnHeaders?.Round).toBe('2')
    expect(imported.pgnHeaders?.White).toBe('QA White')
    expect(imported.pgnHeaders?.Black).toBe('QA Black')
    expect(imported.pgnHeaders?.ECO).toBe('C50')
    expect(gameOutcome(imported)).toEqual({ winner: 'w', reason: 'pgn result' })
    expect(playMove(imported, { from: 'd2', to: 'd3' })).toBeNull()

    const exported = exportGamePgn(imported)
    expect(exported).toContain('[Event "QA v13"]')
    expect(exported).toContain('[Site "Hà Nội"]')
    expect(exported).toContain('[Date "2026.12.31"]')
    expect(exported).toContain('[Round "2"]')
    expect(exported).toContain('[White "QA White"]')
    expect(exported).toContain('[Black "QA Black"]')
    expect(exported).toContain('[ECO "C50"]')
    expect(exported).toContain('[Result "1-0"]')
    expect(exported.trim().endsWith('1-0')).toBe(true)

    const reimported = importGamePgn(exported, 'vi')
    expect(gameOutcome(reimported)).toEqual({ winner: 'w', reason: 'pgn result' })
    expect(reimported.moves).toEqual(imported.moves)
    expect(reimported.pgnHeaders?.White).toBe('QA White')

    const blackWin = importGamePgn('[Result "0-1"]\n\n1. e4 e5 0-1', 'vi')
    expect(gameOutcome(blackWin)).toEqual({ winner: 'b', reason: 'pgn result' })
    const ongoing = importGamePgn('[Result "*"]\n\n1. e4 e5 *', 'vi')
    expect(gameOutcome(ongoing)).toBeNull()
  })

  it('rejects conflicting PGN results and localizes parser errors in Vietnamese (v13)', () => {
    expect(() => importGamePgn('1. e4 e5 2. Qh9', 'vi')).toThrow(/PGN|Qh9|9/)
    expect(() => importGamePgn('1. e4 e5 2. Qh9', 'vi')).not.toThrow(/Expected .* but/)
    expect(() => importGamePgn('[Result "1-0"]\n\n1. e4 e5 0-1', 'vi')).toThrow(/mâu thuẫn/)
    expect(() =>
      importGamePgn('[Result "1-0"]\n\n1. f3 e5 2. g4 Qh4# 1-0', 'vi'),
    ).toThrow(/mâu thuẫn.*0-1/)
    expect(() => importGamePgn('', 'vi')).toThrow(/trống/)
  })

  it('classifies neutral imported PGNs separately from personal wins/losses/draws (GJ14-03)', () => {
    const neutralWin = importGamePgn('[Result "1-0"]\n\n1. e4 e5 1-0', 'vi')
    expect(neutralWin.playerColor).toBeUndefined()
    expect(classifyPersonalGameResult(neutralWin)).toBe('neutral')

    const neutralBlack = importGamePgn('[Result "0-1"]\n\n1. e4 e5 0-1', 'vi')
    expect(classifyPersonalGameResult(neutralBlack)).toBe('neutral')

    const neutralDraw = importGamePgn('[Result "1/2-1/2"]\n\n1. e4 e5 1/2-1/2', 'vi')
    expect(classifyPersonalGameResult(neutralDraw)).toBe('neutral')

    const asWhiteWin = importGamePgn('[Result "1-0"]\n\n1. e4 e5 1-0', 'vi', 'w')
    expect(asWhiteWin.playerColor).toBe('w')
    expect(classifyPersonalGameResult(asWhiteWin)).toBe('win')

    const asBlackLoss = importGamePgn('[Result "1-0"]\n\n1. e4 e5 1-0', 'vi', 'b')
    expect(asBlackLoss.playerColor).toBe('b')
    expect(classifyPersonalGameResult(asBlackLoss)).toBe('loss')

    const asBlackDraw = importGamePgn('[Result "1/2-1/2"]\n\n1. e4 e5 1/2-1/2', 'vi', 'b')
    expect(asBlackDraw.playerColor).toBe('b')
    expect(classifyPersonalGameResult(asBlackDraw)).toBe('draw')
  })

  it('blocks illegal castling when startingFen has bogus castling flags without matching rooks (GJ16-01)', () => {
    const missingWhiteRooks: GameRecord = {
      ...createGame(),
      startingFen: '4k3/8/8/8/8/8/4P3/4K3 w KQkq - 0 1',
    }
    expect(playMove(missingWhiteRooks, { from: 'e1', to: 'g1' })).toBeNull()
    expect(playMove(missingWhiteRooks, { from: 'e1', to: 'c1' })).toBeNull()

    const missingBlackRooks: GameRecord = {
      ...createGame(),
      startingFen: '4k3/8/8/8/8/8/4P3/4K3 b KQkq - 0 1',
    }
    expect(playMove(missingBlackRooks, { from: 'e8', to: 'g8' })).toBeNull()
    expect(playMove(missingBlackRooks, { from: 'e8', to: 'c8' })).toBeNull()

    // Positive controls: both colors, both sides with matching rooks
    const validAll: GameRecord = {
      ...createGame(),
      startingFen: 'r3k2r/8/8/8/8/8/4P3/R3K2R w KQkq - 0 1',
    }
    expect(buildPosition(playMove(validAll, { from: 'e1', to: 'g1' })!).fen()).toBe(
      'r3k2r/8/8/8/8/8/4P3/R4RK1 b kq - 1 1',
    )
    expect(buildPosition(playMove(validAll, { from: 'e1', to: 'c1' })!).fen()).toBe(
      'r3k2r/8/8/8/8/8/4P3/2KR3R b kq - 1 1',
    )
    const validBlack: GameRecord = {
      ...createGame(),
      startingFen: 'r3k2r/8/8/8/8/8/4P3/R3K2R b KQkq - 0 1',
    }
    expect(buildPosition(playMove(validBlack, { from: 'e8', to: 'g8' })!).fen()).toBe(
      'r4rk1/8/8/8/8/8/4P3/R3K2R w KQ - 1 2',
    )
    expect(buildPosition(playMove(validBlack, { from: 'e8', to: 'c8' })!).fen()).toBe(
      '2kr3r/8/8/8/8/8/4P3/R3K2R w KQ - 1 2',
    )
  })

  it('attributes move colors and fullmove numbers correctly from custom Black/White starting FENs (GJ19-01)', () => {
    const blackStart = {
      startingFen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
    }
    const metaB = getGameStartMeta(blackStart)
    expect(metaB).toEqual({ turn: 'b', fullmove: 2 })
    expect(getMoveAttribution(metaB, 0)).toEqual({ color: 'b', moveNumber: 2 })
    expect(buildMoveTableRows(1, metaB)).toEqual([{ moveNumber: 2, whitePly: null, blackPly: 0 }])

    // Multi-ply starting from Black at move 10
    const blackMove10 = getGameStartMeta({
      startingFen: '4k3/8/8/8/8/8/4P3/4K3 b - - 0 10',
    })
    expect(getMoveAttribution(blackMove10, 0)).toEqual({ color: 'b', moveNumber: 10 })
    expect(getMoveAttribution(blackMove10, 1)).toEqual({ color: 'w', moveNumber: 11 })
    expect(getMoveAttribution(blackMove10, 2)).toEqual({ color: 'b', moveNumber: 11 })
    expect(buildMoveTableRows(3, blackMove10)).toEqual([
      { moveNumber: 10, whitePly: null, blackPly: 0 },
      { moveNumber: 11, whitePly: 1, blackPly: 2 },
    ])

    // White start with custom fullmove != 1
    const whiteMove15 = getGameStartMeta({
      startingFen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 15',
    })
    expect(getMoveAttribution(whiteMove15, 0)).toEqual({ color: 'w', moveNumber: 15 })
    expect(getMoveAttribution(whiteMove15, 1)).toEqual({ color: 'b', moveNumber: 15 })
    expect(getMoveAttribution(whiteMove15, 2)).toEqual({ color: 'w', moveNumber: 16 })
    expect(buildMoveTableRows(3, whiteMove15)).toEqual([
      { moveNumber: 15, whitePly: 0, blackPly: 1 },
      { moveNumber: 16, whitePly: 2, blackPly: null },
    ])

    // Standard start
    const std = getGameStartMeta({})
    expect(std).toEqual({ turn: 'w', fullmove: 1 })
    expect(buildMoveTableRows(4, std)).toEqual([
      { moveNumber: 1, whitePly: 0, blackPly: 1 },
      { moveNumber: 2, whitePly: 2, blackPly: 3 },
    ])
  })

  it('detects and preserves raw PGN comments, NAGs, variations, and UTF-8 across import/export (GJ24-01)', () => {
    const annotated = [
      '[Event "QA v24 annotated"]',
      '[Site "QA"]',
      '[Date "2027.01.02"]',
      '[Round "1"]',
      '[White "QA v24 White"]',
      '[Black "QA v24 Black"]',
      '[Result "1-0"]',
      '',
      '1. e4 $1 {Center control · Kiểm soát trung tâm} (1. d4 d5 (1... Nf6)) e5 2. Nf3 Nc6 3. Bb5 a6 1-0',
    ].join('\n')

    expect(detectPgnAnnotations(annotated)).toEqual({
      hasComments: true,
      hasNags: true,
      hasVariations: true,
      hasAny: true,
    })

    const plain = '[Event "Plain (friendly)"]\n[Result "1-0"]\n\n1. e4 e5 1-0'
    expect(detectPgnAnnotations(plain).hasAny).toBe(false)

    const imported = importGamePgn(annotated, 'vi')
    expect(imported.hasPgnAnnotations).toBe(true)
    expect(imported.rawPgn).toBe(annotated)
    expect(imported.moves).toHaveLength(6)

    const exported = exportGamePgn(imported)
    expect(exported).toContain('$1')
    expect(exported).toContain('{Center control · Kiểm soát trung tâm}')
    expect(exported).toContain('(1. d4 d5 (1... Nf6))')
    expect(exported).toContain('[Result "1-0"]')

    // Explicit mainline-only export omits annotations
    const mainline = exportGamePgn(imported, { preferRaw: false })
    expect(mainline).not.toContain('$1')
    expect(mainline).not.toContain('{Center control')

    // Mutating moves clears stale rawPgn
    const edited = undoMoves(imported, 1)
    expect(edited.rawPgn).toBeUndefined()
    expect(edited.hasPgnAnnotations).toBeUndefined()
  })
})
describe('dashboard game categories', () => {
  it('separates completed practice games from neutral games and personal WDL', () => {
    const win = importGamePgn('[Result "1-0"]\n\n1. e4 e5 1-0', 'en', 'w')
    const neutral = importGamePgn('[Result "0-1"]\n\n1. e4 e5 0-1', 'en')
    const practice = { ...win, isPractice: true }
    const stats = summarizeDashboardGames([win, neutral, practice])
    expect(stats).toMatchObject({ wins: 1, draws: 0, losses: 0, personalCompleted: 1, neutralCompleted: 1, practiceCompleted: 1, completed: 3 })
  })
})
