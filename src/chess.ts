import { Chess, type PieceSymbol, type Square } from 'chess.js'
import { clockAfterMove, pauseClock, timeLeft } from './clock'
import type { GameClock } from './clock'
import { sanitizeFenCastling } from './fenValidation'

export type { Square } from 'chess.js'

export type Color = 'w' | 'b'
export type Promotion = 'q' | 'r' | 'b' | 'n'

export type MoveInput = {
  from: Square
  to: Square
  promotion?: Promotion
}

export type PlayVariant = 'standard' | 'coach' | 'guided' | 'test' | 'opening' | 'adaptive' | 'handicap' | 'eve'
export type GuidedFeedbackFrequency = 'every' | 'mistakes' | 'manual'
export type GuidedDetailLevel = 'basic' | 'detailed' | 'self'
export type GuidedConfig = {
  feedbackFrequency: GuidedFeedbackFrequency
  detailLevel: GuidedDetailLevel
  showEvalAfterFeedback?: boolean
  autoAddMistakesToSrs?: boolean
}
export type PgnResult = '1-0' | '0-1' | '1/2-1/2'

export type GameRecord = {
  id: string
  createdAt: string
  updatedAt: string
  moves: MoveInput[]
  startingFen?: string
  resignedBy?: Color
  timedOutBy?: Color
  drawAgreed?: boolean
  imported?: boolean
  importedResult?: PgnResult
  pgnHeaders?: Record<string, string>
  rawPgn?: string
  hasPgnAnnotations?: boolean
  clock?: GameClock
  mode?: 'local' | 'bot'
  playVariant?: PlayVariant
  guidedConfig?: GuidedConfig
  guidedTurns?: unknown[]
  guidedPending?: unknown | null
  botId?: string
  eveBotWhiteId?: string
  eveBotBlackId?: string
  handicapLabel?: string
  engineDepth?: number
  playerColor?: Color
  botElo?: number
  timeControlLabel?: string
  isPractice?: boolean
  practiceGoal?: 'win' | 'draw' | 'best'
  sourceGameId?: string
  sourcePly?: number
  favorite?: boolean
  collections?: string[]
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

export interface GameStartMeta {
  turn: Color
  fullmove: number
}

export interface MoveTableRow {
  moveNumber: number
  whitePly: number | null
  blackPly: number | null
}

/**
 * Extracts starting active side and fullmove number from a game's starting FEN
 * (defaults to White to move, move 1 for standard games).
 */
export function getGameStartMeta(record: Pick<GameRecord, 'startingFen'>): GameStartMeta {
  if (!record.startingFen) return { turn: 'w', fullmove: 1 }
  const parts = sanitizeFenCastling(record.startingFen).trim().split(/\s+/)
  const turn: Color = parts[1] === 'b' ? 'b' : 'w'
  const parsedFull = Number(parts[5])
  const fullmove = Number.isInteger(parsedFull) && parsedFull >= 1 ? parsedFull : 1
  return { turn, fullmove }
}

/**
 * Derives the true mover color and displayed move number for a 0-based ply index,
 * honoring custom starting FENs (e.g. Black to move on fullmove 2).
 */
export function getMoveAttribution(
  start: GameStartMeta,
  ply: number,
): { color: Color; moveNumber: number } {
  const color: Color =
    start.turn === 'w'
      ? ply % 2 === 0 ? 'w' : 'b'
      : ply % 2 === 0 ? 'b' : 'w'
  const offset = start.turn === 'w' ? 0 : 1
  const moveNumber = start.fullmove + Math.floor((ply + offset) / 2)
  return { color, moveNumber }
}

/**
 * Groups plies into standard chess move-table rows, leaving White's cell empty on the
 * opening row when a game starts from a Black-to-move FEN.
 */
export function buildMoveTableRows(totalPlies: number, start: GameStartMeta): MoveTableRow[] {
  if (totalPlies <= 0) return []
  const rows: MoveTableRow[] = []
  let ply = 0
  let moveNumber = start.fullmove
  if (start.turn === 'b') {
    rows.push({ moveNumber, whitePly: null, blackPly: 0 })
    ply = 1
    moveNumber += 1
  }
  while (ply < totalPlies) {
    const whitePly = ply
    const blackPly = ply + 1 < totalPlies ? ply + 1 : null
    rows.push({ moveNumber, whitePly, blackPly })
    ply += 2
    moveNumber += 1
  }
  return rows
}

export function buildPosition(record: GameRecord, ply = record.moves.length): Chess {
  const position = record.startingFen ? new Chess(sanitizeFenCastling(record.startingFen)) : new Chess()

  for (const move of record.moves.slice(0, Math.max(0, ply))) {
    position.move(move)
  }

  return position
}

export function playMove(record: GameRecord, move: MoveInput, now = Date.now()): GameRecord | null {
  const position = buildPosition(record)

  if (record.resignedBy || record.timedOutBy || record.drawAgreed || record.importedResult || position.isGameOver())
    return null
  const clock = record.clock
  if (clock && clock.startedAt === null) return null
  const settled = settleTimeout(record, now, position)
  if (settled !== record) return settled

  const isLegal = position
    .moves({ square: move.from, verbose: true })
    .some((candidate) => candidate.to === move.to && candidate.promotion === move.promotion)

  if (!isLegal) return null

  // Defense-in-depth: never permit castling if the matching same-color rook is missing.
  const movingPiece = position.get(move.from)
  if (movingPiece?.type === 'k' && Math.abs(move.from.charCodeAt(0) - move.to.charCodeAt(0)) === 2) {
    const rookSquare: Square =
      move.to === 'g1' ? 'h1' : move.to === 'c1' ? 'a1' : move.to === 'g8' ? 'h8' : 'a8'
    const rook = position.get(rookSquare)
    if (!rook || rook.type !== 'r' || rook.color !== movingPiece.color) return null
  }

  position.move(move)
  let nextClock = clock && clockAfterMove(clock, position.turn() === 'w' ? 'b' : 'w', now)
  if (nextClock && position.isGameOver()) nextClock = { ...nextClock, startedAt: null }
  const { rawPgn: _raw, hasPgnAnnotations: _ann, ...cleanRecord } = record
  void _raw
  void _ann
  return {
    ...cleanRecord,
    ...(nextClock && { clock: nextClock }),
    updatedAt: new Date(now).toISOString(),
    moves: [...record.moves, { ...move }],
  }
}

export function resign(record: GameRecord): GameRecord {
  const position = buildPosition(record)

  if (record.playVariant === 'eve') return record
  if (record.resignedBy || record.timedOutBy || record.drawAgreed || record.importedResult || position.isGameOver())
    return record
  const now = Date.now()
  const settled = settleTimeout(record, now, position)
  if (settled !== record) return settled

  return {
    ...record,
    ...(record.clock && { clock: pauseClock(record.clock, position.turn(), now) }),
    resignedBy: record.mode === 'bot' ? record.playerColor ?? 'w' : position.turn(),
    updatedAt: new Date(now).toISOString(),
  }
}

export function agreeDraw(record: GameRecord): GameRecord {
  const position = buildPosition(record)
  if (record.resignedBy || record.timedOutBy || record.drawAgreed || record.importedResult || position.isGameOver())
    return record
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

  if (record.importedResult === '1-0') {
    return { winner: 'w', reason: 'pgn result' }
  }
  if (record.importedResult === '0-1') {
    return { winner: 'b', reason: 'pgn result' }
  }
  if (record.importedResult === '1/2-1/2') {
    return { winner: null, reason: 'pgn result' }
  }

  return null
}

/**
 * Returns the user's side for personal win/loss/draw statistics, or `null` for
 * neutral games (local 2-player, EvE, or imported PGN without an assigned player color).
 */
export function getPersonalPlayerColor(record: GameRecord): Color | null {
  if (record.isPractice) return null
  if (record.playerColor === 'w' || record.playerColor === 'b') return record.playerColor
  if (record.mode === 'bot' && record.playVariant !== 'eve') return 'w'
  return null
}

export function classifyPersonalGameResult(
  record: GameRecord,
  position = buildPosition(record),
): 'win' | 'loss' | 'draw' | 'neutral' | 'active' {
  const outcome = gameOutcome(record, position)
  if (!outcome) return 'active'
  const playerColor = getPersonalPlayerColor(record)
  if (!playerColor) return 'neutral'
  if (outcome.winner === null) return 'draw'
  return outcome.winner === playerColor ? 'win' : 'loss'
}

export function undoMoves(record: GameRecord, count = 1): GameRecord {
  const removeCount = Math.max(0, Math.min(count, record.moves.length))
  if (
    removeCount === 0 &&
    !record.resignedBy &&
    !record.timedOutBy &&
    !record.drawAgreed &&
    !record.importedResult
  )
    return record
  const now = Date.now()
  const { resignedBy: _r, timedOutBy: _t, drawAgreed: _d, importedResult: _ir, rawPgn: _raw, hasPgnAnnotations: _ann, ...rest } = record
  void _r
  void _t
  void _d
  void _ir
  void _raw
  void _ann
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

export interface PgnAnnotationSummary {
  hasComments: boolean
  hasNags: boolean
  hasVariations: boolean
  hasAny: boolean
}

/**
 * Detects comments (`{...}` or `;...`), NAG glyphs (`$1`), and variations (`(...)`)
 * in PGN movetext while ignoring bracketed headers and parentheses inside comments.
 */
export function detectPgnAnnotations(pgnText: string): PgnAnnotationSummary {
  const withoutHeaders = pgnText.replace(/^\s*\[[^\]]*\]\s*$/gm, '')
  const hasComments = /\{[^}]*\}|;[^\r\n]*/.test(withoutHeaders)
  const withoutComments = withoutHeaders
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\r\n]*/g, ' ')
  const hasNags = /\$\d+/.test(withoutComments)
  const hasVariations = /\([^)]+\)/.test(withoutComments)
  return {
    hasComments,
    hasNags,
    hasVariations,
    hasAny: hasComments || hasNags || hasVariations,
  }
}

export function exportGamePgn(record: GameRecord, options: { preferRaw?: boolean } = {}): string {
  const { preferRaw = true } = options
  if (preferRaw && record.imported && record.rawPgn && record.hasPgnAnnotations) {
    return record.rawPgn
  }
  const position = buildPosition(record)
  const outcome = gameOutcome(record, position)
  const result = outcome
    ? outcome.winner === 'w'
      ? '1-0'
      : outcome.winner === 'b'
      ? '0-1'
      : '1/2-1/2'
    : '*'
  const fallbackDate = record.createdAt.slice(0, 10).replace(/-/g, '.')
  const fallbackWhite =
    record.mode === 'bot' ? (record.playerColor === 'b' ? `Stockfish (${record.botElo ?? `d${record.engineDepth ?? 8}`})` : 'Player') : 'White'
  const fallbackBlack =
    record.mode === 'bot' ? (record.playerColor === 'b' ? 'Player' : `Stockfish (${record.botElo ?? `d${record.engineDepth ?? 8}`})`) : 'Black'
  const saved = record.pgnHeaders ?? {}
  for (const [key, value] of Object.entries(saved)) {
    if (key === 'FEN' || key === 'SetUp' || key === 'Result') continue
    if (typeof value === 'string' && value.length > 0) position.setHeader(key, value)
  }
  position.setHeader('Event', saved.Event || 'Gambit Journal')
  if (saved.Site) position.setHeader('Site', saved.Site)
  position.setHeader('Date', saved.Date || fallbackDate)
  if (saved.Round) position.setHeader('Round', saved.Round)
  position.setHeader('White', saved.White || fallbackWhite)
  position.setHeader('Black', saved.Black || fallbackBlack)
  position.setHeader('Result', result)
  if (record.timeControlLabel && !saved.TimeControl) position.setHeader('TimeControl', record.timeControlLabel)
  return position.pgn()
}

const standardStartFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const validResultTokens = new Set(['1-0', '0-1', '1/2-1/2', '*'])

function extractRawPgnHeaderResult(pgnText: string): string | null {
  const match = /^\s*\[Result\s+"([^"]*)"\]/m.exec(pgnText)
  return match ? match[1].trim() : null
}

function extractMovetextResult(pgnText: string): string | null {
  const withoutHeaders = pgnText
    .replace(/^\s*\[[^\]]*\]\s*$/gm, '')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\r\n]*/g, ' ')
    .trim()
  const match = /(1-0|0-1|1\/2-1\/2|\*)\s*$/.exec(withoutHeaders)
  return match ? match[1] : null
}

function localizePgnError(error: unknown, lang: 'vi' | 'en'): string {
  const msg = error instanceof Error ? error.message : String(error ?? '')
  const invalidMoveMatch = /Invalid move in PGN:\s*([^\s.,;)]+)/i.exec(msg)
  if (invalidMoveMatch) {
    return lang === 'vi'
      ? `Nước đi PGN không hợp lệ: "${invalidMoveMatch[1]}". Hãy kiểm tra lại ký hiệu SAN và thứ tự lượt đi.`
      : `Invalid PGN move: "${invalidMoveMatch[1]}". Check SAN notation and turn order.`
  }
  const foundMatch = /Expected .+ but ("[^"]+"|end of input) found/i.exec(msg)
  if (foundMatch) {
    const token = foundMatch[1]
    return lang === 'vi'
      ? `Cú pháp PGN không hợp lệ quanh ký tự ${token}. Hãy kiểm tra lại số nước, ký hiệu quân và kết quả cuối ván.`
      : `Invalid PGN syntax near ${token}. Check move numbers, piece notation, and final result marker.`
  }
  if (/empty/i.test(msg)) {
    return lang === 'vi' ? 'Nội dung PGN trống.' : 'PGN is empty.'
  }
  if (/fen/i.test(msg)) {
    return lang === 'vi'
      ? 'Thẻ FEN trong PGN không hợp lệ.'
      : 'The FEN header in this PGN is invalid.'
  }
  return lang === 'vi'
    ? 'Không thể đọc PGN. Vui lòng kiểm tra định dạng thẻ [Header] và biên bản nước đi.'
    : 'Could not parse PGN. Please check the [Header] tags and move list.'
}

export function importGamePgn(pgnText: string, lang: 'vi' | 'en' = 'en', playerColor?: Color): GameRecord {
  const trimmed = pgnText.trim()
  if (!trimmed) throw new Error(lang === 'vi' ? 'Nội dung PGN trống.' : 'PGN is empty.')

  const headerResultRaw = extractRawPgnHeaderResult(trimmed)
  const movetextResult = extractMovetextResult(trimmed)
  if (headerResultRaw && !validResultTokens.has(headerResultRaw)) {
    throw new Error(
      lang === 'vi'
        ? `Thẻ Result trong PGN không hợp lệ: "${headerResultRaw}" (chỉ chấp nhận 1-0, 0-1, 1/2-1/2 hoặc *).`
        : `Invalid PGN Result header: "${headerResultRaw}" (expected 1-0, 0-1, 1/2-1/2, or *).`,
    )
  }
  if (
    headerResultRaw &&
    movetextResult &&
    headerResultRaw !== '*' &&
    movetextResult !== '*' &&
    headerResultRaw !== movetextResult
  ) {
    throw new Error(
      lang === 'vi'
        ? `Kết quả trong thẻ Result (${headerResultRaw}) mâu thuẫn với ký hiệu cuối biên bản (${movetextResult}).`
        : `PGN Result header (${headerResultRaw}) conflicts with movetext termination marker (${movetextResult}).`,
    )
  }

  const chess = new Chess()
  try {
    chess.loadPgn(trimmed)
  } catch (err) {
    throw new Error(localizePgnError(err, lang), { cause: err })
  }

  const verbose = chess.history({ verbose: true })
  const rawHeaders = chess.getHeaders()
  const pgnHeaders: Record<string, string> = {}
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (typeof value === 'string' && value.trim().length > 0 && key.length <= 40 && value.length <= 200) {
      pgnHeaders[key] = value.trim()
    }
  }

  const declaredResult =
    (headerResultRaw && headerResultRaw !== '*' ? headerResultRaw : undefined) ??
    (movetextResult && movetextResult !== '*' ? movetextResult : undefined)

  if (chess.isCheckmate() && declaredResult) {
    const checkmateWinner = chess.turn() === 'w' ? '0-1' : '1-0'
    if (declaredResult !== checkmateWinner) {
      throw new Error(
        lang === 'vi'
          ? `Kết quả PGN (${declaredResult}) mâu thuẫn với thế chiếu hết trên bàn cờ (${checkmateWinner}).`
          : `PGN result (${declaredResult}) conflicts with checkmate on the board (${checkmateWinner}).`,
      )
    }
  }

  const startingFen = pgnHeaders.FEN && pgnHeaders.FEN !== standardStartFen ? pgnHeaders.FEN : undefined
  const record = createGame()
  const moves: MoveInput[] = verbose.map((m) => ({
    from: m.from,
    to: m.to,
    ...(m.promotion && { promotion: m.promotion as Promotion }),
  }))
  const importedResult: PgnResult | undefined =
    declaredResult === '1-0' || declaredResult === '0-1' || declaredResult === '1/2-1/2'
      ? declaredResult
      : undefined
  if (importedResult) pgnHeaders.Result = importedResult

  const eventTag = pgnHeaders.Event && pgnHeaders.Event !== '?' ? pgnHeaders.Event.slice(0, 40) : undefined
  const annotations = detectPgnAnnotations(trimmed)
  return {
    ...record,
    moves,
    ...(startingFen && { startingFen }),
    ...(importedResult && { importedResult }),
    ...(importedResult === '1/2-1/2' && !chess.isGameOver() && { drawAgreed: true }),
    ...(Object.keys(pgnHeaders).length > 0 && { pgnHeaders }),
    ...(trimmed.length <= 200_000 && { rawPgn: trimmed }),
    ...(annotations.hasAny && { hasPgnAnnotations: true }),
    imported: true,
    mode: 'local',
    ...(playerColor && { playerColor }),
    ...(eventTag && { tags: [eventTag] }),
  }
}
