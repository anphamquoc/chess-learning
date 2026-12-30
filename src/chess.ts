import { Chess, type PieceSymbol, type Square } from 'chess.js'
import { clockAfterMove, pauseClock, timeLeft } from './clock'
import type { GameClock } from './clock'

export type { Square } from 'chess.js'

export type Color = 'w' | 'b'
export type Promotion = 'q' | 'r' | 'b' | 'n'

export type MoveInput = {
  from: Square
  to: Square
  promotion?: Promotion
}

export type PlayVariant = 'standard' | 'coach' | 'opening' | 'adaptive' | 'handicap' | 'eve'

export type GameRecord = {
  id: string
  createdAt: string
  updatedAt: string
  moves: MoveInput[]
  startingFen?: string
  resignedBy?: Color
  timedOutBy?: Color
  drawAgreed?: boolean
  clock?: GameClock
  mode?: 'local' | 'bot'
  playVariant?: PlayVariant
  botId?: string
  eveBotWhiteId?: string
  eveBotBlackId?: string
  handicapLabel?: string
  engineDepth?: number
  playerColor?: Color
  botElo?: number
  timeControlLabel?: string
  favorite?: boolean
  tags?: string[]
  notes?: string
}

export type GameOutcome = {
  winner: Color | null
  reason: string
}

export function toUci(move: MoveInput): string {
  return move.from + move.to + (move.promotion ?? '')
}

export function fromUci(move: string): MoveInput | null {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) return null
  const promotion = move[4] as Promotion | undefined
  return { from: move.slice(0, 2) as Square, to: move.slice(2, 4) as Square, ...(promotion && { promotion }) }
}

export function createGame(): GameRecord {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
  const now = new Date().toISOString()

  return { id, createdAt: now, updatedAt: now, moves: [] }
}

export function buildPosition(record: GameRecord, ply = record.moves.length): Chess {
  const position = record.startingFen ? new Chess(record.startingFen) : new Chess()

  for (const move of record.moves.slice(0, Math.max(0, ply))) {
    position.move(move)
  }

  return position
}

export function playMove(record: GameRecord, move: MoveInput, now = Date.now()): GameRecord | null {
  const position = buildPosition(record)

  if (record.resignedBy || record.timedOutBy || record.drawAgreed || position.isGameOver()) return null
  const clock = record.clock
  if (clock && clock.startedAt === null) return null
  const settled = settleTimeout(record, now, position)
  if (settled !== record) return settled

  const isLegal = position
    .moves({ square: move.from, verbose: true })
    .some((candidate) => candidate.to === move.to && candidate.promotion === move.promotion)

  if (!isLegal) return null

  position.move(move)
  let nextClock = clock && clockAfterMove(clock, position.turn() === 'w' ? 'b' : 'w', now)
  if (nextClock && position.isGameOver()) nextClock = { ...nextClock, startedAt: null }
  return {
    ...record,
    ...(nextClock && { clock: nextClock }),
    updatedAt: new Date(now).toISOString(),
    moves: [...record.moves, { ...move }],
  }
}

export function resign(record: GameRecord): GameRecord {
  const position = buildPosition(record)

  if (record.resignedBy || record.timedOutBy || record.drawAgreed || position.isGameOver()) return record
  const now = Date.now()
  const settled = settleTimeout(record, now, position)
  if (settled !== record) return settled

  return {
    ...record,
    ...(record.clock && { clock: pauseClock(record.clock, position.turn(), now) }),
    resignedBy: position.turn(),
    updatedAt: new Date(now).toISOString(),
  }
}

export function agreeDraw(record: GameRecord): GameRecord {
  const position = buildPosition(record)
  if (record.resignedBy || record.timedOutBy || record.drawAgreed || position.isGameOver()) return record
  const now = Date.now()
  const settled = settleTimeout(record, now, position)
  if (settled !== record) return settled
  return {
    ...record,
    ...(record.clock && { clock: pauseClock(record.clock, position.turn(), now) }),
    drawAgreed: true,
    updatedAt: new Date(now).toISOString(),
  }
}

export function settleTimeout(
  record: GameRecord,
  now = Date.now(),
  position = buildPosition(record),
): GameRecord {
  const clock = record.clock
  if (!clock || clock.startedAt === null || record.timedOutBy || record.resignedBy || position.isGameOver())
    return record
  const turn = position.turn()
  if (timeLeft(clock, turn, turn, now) > 0) return record
  return {
    ...record,
    clock: pauseClock(clock, turn, now),
    timedOutBy: turn,
    updatedAt: new Date(now).toISOString(),
  }
}

export function gameOutcome(record: GameRecord, position = buildPosition(record)): GameOutcome | null {
  const turn = position.turn()

  if (position.isCheckmate()) {
    return { winner: turn === 'w' ? 'b' : 'w', reason: 'checkmate' }
  }
  if (position.isStalemate()) return { winner: null, reason: 'stalemate' }
  if (position.isInsufficientMaterial()) return { winner: null, reason: 'insufficient material' }

  // Casual games automatically draw at these claim thresholds.
  if (position.isThreefoldRepetition()) return { winner: null, reason: 'threefold repetition' }
  if (position.isDrawByFiftyMoves()) return { winner: null, reason: 'fifty-move rule' }

  if (record.drawAgreed) {
    return { winner: null, reason: 'draw agreement' }
  }

  if (record.resignedBy) {
    return { winner: record.resignedBy === 'w' ? 'b' : 'w', reason: 'resignation' }
  }

  if (record.timedOutBy) {
    const opponent = record.timedOutBy === 'w' ? 'b' : 'w'
    const hasOtherPiece = position
      .board()
      .some((row) => row.some((piece) => piece?.color === opponent && piece.type !== 'k'))
    return { winner: hasOtherPiece ? opponent : null, reason: 'timeout' }
  }

  return null
}

export function undoMoves(record: GameRecord, count = 1): GameRecord {
  const removeCount = Math.max(0, Math.min(count, record.moves.length))
  if (removeCount === 0 && !record.resignedBy && !record.timedOutBy && !record.drawAgreed) return record
  const now = Date.now()
  const { resignedBy: _r, timedOutBy: _t, drawAgreed: _d, ...rest } = record
  void _r
  void _t
  void _d
  return {
    ...rest,
    moves: record.moves.slice(0, record.moves.length - removeCount),
    ...(record.clock && { clock: { ...record.clock, startedAt: null } }),
    updatedAt: new Date(now).toISOString(),
  }
}

const pieceValues: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const startingCounts: Record<Exclude<PieceSymbol, 'k'>, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 }
const captureOrder: Exclude<PieceSymbol, 'k'>[] = ['q', 'r', 'b', 'n', 'p']

export interface MaterialState {
  capturedByWhite: PieceSymbol[]
  capturedByBlack: PieceSymbol[]
  whiteAdvantage: number
}

export function getMaterialState(position: Chess): MaterialState {
  const whiteCounts: Record<Exclude<PieceSymbol, 'k'>, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 }
  const blackCounts: Record<Exclude<PieceSymbol, 'k'>, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 }
  let whiteSum = 0
  let blackSum = 0

  for (const row of position.board()) {
    for (const piece of row) {
      if (!piece || piece.type === 'k') continue
      if (piece.color === 'w') {
        whiteCounts[piece.type] += 1
        whiteSum += pieceValues[piece.type]
      } else {
        blackCounts[piece.type] += 1
        blackSum += pieceValues[piece.type]
      }
    }
  }

  const capturedByWhite: PieceSymbol[] = []
  const capturedByBlack: PieceSymbol[] = []
  for (const type of captureOrder) {
    const blackMissing = Math.max(0, startingCounts[type] - blackCounts[type])
    const whiteMissing = Math.max(0, startingCounts[type] - whiteCounts[type])
    for (let i = 0; i < blackMissing; i += 1) capturedByWhite.push(type)
    for (let i = 0; i < whiteMissing; i += 1) capturedByBlack.push(type)
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdvantage: whiteSum - blackSum,
  }
}

export function exportGamePgn(record: GameRecord): string {
  const position = buildPosition(record)
  const outcome = gameOutcome(record, position)
  const result = outcome
    ? outcome.winner === 'w'
      ? '1-0'
      : outcome.winner === 'b'
      ? '0-1'
      : '1/2-1/2'
    : '*'
  const date = record.createdAt.slice(0, 10).replace(/-/g, '.')
  const whiteName =
    record.mode === 'bot' ? (record.playerColor === 'b' ? `Stockfish (${record.botElo ?? `d${record.engineDepth ?? 8}`})` : 'Player') : 'White'
  const blackName =
    record.mode === 'bot' ? (record.playerColor === 'b' ? 'Player' : `Stockfish (${record.botElo ?? `d${record.engineDepth ?? 8}`})`) : 'Black'
  position.setHeader('Event', 'Gambit Journal')
  position.setHeader('Date', date)
  position.setHeader('White', whiteName)
  position.setHeader('Black', blackName)
  position.setHeader('Result', result)
  if (record.timeControlLabel) position.setHeader('TimeControl', record.timeControlLabel)
  return position.pgn()
}

const standardStartFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export function importGamePgn(pgnText: string): GameRecord {
  const trimmed = pgnText.trim()
  if (!trimmed) throw new Error('PGN is empty.')
  const chess = new Chess()
  chess.loadPgn(trimmed)
  const verbose = chess.history({ verbose: true })
  const headers = chess.getHeaders()
  const startingFen = headers.FEN && headers.FEN !== standardStartFen ? headers.FEN : undefined
  const record = createGame()
  const moves: MoveInput[] = verbose.map((m) => ({
    from: m.from,
    to: m.to,
    ...(m.promotion && { promotion: m.promotion as Promotion }),
  }))
  const result = headers.Result
  return {
    ...record,
    moves,
    ...(startingFen && { startingFen }),
    ...(result === '1/2-1/2' && !chess.isGameOver() && { drawAgreed: true }),
    mode: 'local',
    ...(headers.Event && { tags: [headers.Event.slice(0, 40)] }),
  }
}
