import { Chess } from 'chess.js'
import { buildPosition, fromUci, gameOutcome, getGameStartMeta, getMoveAttribution, toUci } from './chess'
import type { Color, GameRecord } from './chess'
import type { EngineResult, EngineScore } from './engine'
import type { Language } from './settings'

export const REVIEW_METHOD_VERSION = 'v2'
export const MIN_PERFORMANCE_SAMPLE = 15

export type GamePhase = 'opening' | 'middlegame' | 'endgame'

export type MoveClass =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'

export interface MoveClassMeta {
  symbol: string
  color: string
  labelVi: string
  labelEn: string
}

export const moveClassMeta: Record<MoveClass, MoveClassMeta> = {
  book: { symbol: 'B', color: '#a89f91', labelVi: 'Khai cuộc sách', labelEn: 'Book' },
  brilliant: { symbol: '!!', color: '#26c6da', labelVi: 'Xuất sắc', labelEn: 'Brilliant' },
  great: { symbol: '!', color: '#58a6ff', labelVi: 'Nước hay', labelEn: 'Great' },
  best: { symbol: '★', color: '#3fb97c', labelVi: 'Tốt nhất', labelEn: 'Best' },
  good: { symbol: '✓', color: '#7ee787', labelVi: 'Tốt', labelEn: 'Good' },
  inaccuracy: { symbol: '?!', color: '#e3b341', labelVi: 'Thiếu chính xác', labelEn: 'Inaccuracy' },
  mistake: { symbol: '?', color: '#f0883e', labelVi: 'Sai lầm', labelEn: 'Mistake' },
  blunder: { symbol: '??', color: '#f85149', labelVi: 'Lỗi nặng', labelEn: 'Blunder' },
}

export function classifyReviewedMove(params: {
  lossCp: number
  isBook?: boolean
  playedUci?: string
  bestUci?: string | null
  isCheckmate?: boolean
}): MoveClass {
  if (params.isCheckmate) return 'best'
  if (params.isBook && params.lossCp <= 50) return 'book'
  if (params.lossCp <= 15) {
    if (params.playedUci && params.bestUci && params.playedUci === params.bestUci) return 'best'
    return 'best'
  }
  if (params.lossCp <= 50) return 'good'
  if (params.lossCp <= 100) return 'inaccuracy'
  if (params.lossCp <= 250) return 'mistake'
  return 'blunder'
}

/**
 * Converts a side-to-move engine score into White's centipawn perspective.
 * `mate 0` means the side to move is already checkmated, so White is -1000 when `turn === 'w'`
 * and +1000 when `turn === 'b'`.
 */
export function whiteCpFromScore(score: EngineScore | undefined, turn: 'w' | 'b'): number | null {
  if (!score) return null
  if (score.kind === 'mate') {
    if (score.value === 0) return turn === 'w' ? -1000 : 1000
    const whiteMate = turn === 'w' ? score.value : -score.value
    return whiteMate > 0 ? 1000 : -1000
  }
  return turn === 'w' ? score.value : -score.value
}

/**
 * Normalizes engine scores for terminal positions (checkmate, stalemate, draw)
 * so UI, accuracy, and SRS classification never depend on missing engine lines.
 */
export function canonicalizeTerminalScore(
  score: EngineScore | undefined,
  fen?: string,
): EngineScore | undefined {
  if (fen) {
    try {
      const chess = new Chess(fen)
      if (chess.isCheckmate()) return { kind: 'mate', value: 0 }
      if (
        chess.isStalemate() ||
        chess.isInsufficientMaterial() ||
        chess.isThreefoldRepetition() ||
        chess.isDraw()
      ) {
        return { kind: 'cp', value: 0 }
      }
    } catch {
      // Ignore invalid FEN and fall back to engine score.
    }
  }
  return score
}

/**
 * Formats an engine evaluation from White's perspective.
 * Guarantees `-M3` (never `M-3`) for negative mate scores.
 */
export function formatEngineScore(score: EngineScore | undefined, turn: 'w' | 'b'): string {
  if (!score) return '—'
  const whiteScore = turn === 'w' ? score.value : -score.value
  const sign = whiteScore > 0 ? '+' : whiteScore < 0 ? '-' : ''
  const abs = Math.abs(whiteScore)
  return score.kind === 'mate' ? `${sign}M${abs}` : `${sign}${(abs / 100).toFixed(2)}`
}

/**
 * Internal centipawn-equivalent conversion for loss calculation.
 * Mate scores are clamped to ±1000cp so mate transitions never produce NaN or null.
 * `mate 0` means the side to move is checkmated (-1000).
 */
export function scoreToCpEquivalent(score: EngineScore | undefined): number | null {
  if (!score) return null
  if (score.kind === 'mate') {
    return score.value > 0 ? 1000 : -1000
  }
  return Math.max(-1000, Math.min(1000, score.value))
}

export interface EvaluatedReviewedMove {
  lossCp: number | null
  cls: MoveClass | null
  isBookEffective: boolean
  isCheckmate: boolean
  shouldAddMistake: boolean
}

/**
 * Canonical evaluation of a played move used consistently across Review UI,
 * accuracy summaries, annotated PGN export, and SRS mistake generation.
 */
export function evaluateReviewedMove(params: {
  fenBefore: string
  playedUci?: string
  before?: EngineResult
  after?: EngineResult | null
  isBook?: boolean
}): EvaluatedReviewedMove {
  const { fenBefore, playedUci, before, after, isBook } = params
  let fenAfter: string | undefined
  let isCheckmate = false
  if (playedUci) {
    try {
      const chess = new Chess(fenBefore)
      const mv = fromUci(playedUci)
      if (mv && chess.move(mv)) {
        fenAfter = chess.fen()
        isCheckmate = chess.isCheckmate()
      }
    } catch {
      // Fall back to engine scores if FEN/move cannot be parsed.
    }
  }

  const afterScore = canonicalizeTerminalScore(after?.score, fenAfter)
  let lossCp: number | null
  if (isCheckmate) {
    lossCp = 0
  } else if (playedUci && before?.bestMove && playedUci === before.bestMove) {
    lossCp = 0
  } else {
    lossCp = computeMoveLossCp(before?.score, afterScore)
  }

  const cls =
    lossCp !== null
      ? classifyReviewedMove({
          lossCp,
          isBook,
          playedUci,
          bestUci: before?.bestMove,
          isCheckmate,
        })
      : null

  const shouldAddMistake = Boolean(
    cls &&
      (cls === 'mistake' || cls === 'blunder') &&
      lossCp !== null &&
      lossCp >= 100 &&
      before?.bestMove &&
      playedUci !== before.bestMove &&
      !isCheckmate,
  )

  return {
    lossCp,
    cls,
    isBookEffective: cls === 'book',
    isCheckmate,
    shouldAddMistake,
  }
}

/**
 * Computes centipawn loss from the side-to-move's perspective before and after a move.
 * Because engine scores are always reported from the side to move, `before + after`
 * represents the change in advantage lost by the mover.
 */
export function computeMoveLossCp(
  before: EngineScore | undefined,
  after: EngineScore | undefined,
): number | null {
  const b = scoreToCpEquivalent(before)
  const a = scoreToCpEquivalent(after)
  if (b === null || a === null) return null
  return Math.max(0, Math.min(1000, b + a))
}

/**
 * Internal linear performance rating approximation based on accuracy percentage.
 * This is an internal Gambit Journal metric — NOT an official FIDE, Chess.com, or Lichess rating.
 */
export function estimateGameElo(accuracyPct: number): number {
  const clamped = Math.max(20, Math.min(100, accuracyPct))
  return Math.round((400 + (clamped - 20) * 25) / 25) * 25
}

/**
 * Returns an estimated performance rating only when there are at least
 * `MIN_PERFORMANCE_SAMPLE` non-book, non-forced analyzed moves for that side.
 */
export function estimatePerformanceRating(params: {
  accuracyPct: number
  nonBookCount: number
}): number | null {
  if (params.nonBookCount < MIN_PERFORMANCE_SAMPLE) return null
  return estimateGameElo(params.accuracyPct)
}

/**
 * Classifies a position into opening, middlegame, or endgame.
 * Uses material count when `fenBefore` is provided so endgame-only custom positions
 * are never mislabeled as opening, and short opening games never leak into middlegame.
 */
export function classifyGamePhase(ply: number, fenBefore?: string): GamePhase {
  if (fenBefore) {
    try {
      const chess = new Chess(fenBefore)
      const values: Record<string, number> = { q: 9, r: 5, b: 3, n: 3 }
      let material = 0
      let queens = 0
      for (const row of chess.board()) {
        for (const piece of row) {
          if (!piece) continue
          const v = values[piece.type] ?? 0
          material += v
          if (piece.type === 'q') queens += 1
        }
      }
      if (material <= 24 || (queens === 0 && material <= 26)) return 'endgame'
    } catch {
      // Fall back to ply-based heuristic if FEN cannot be parsed.
    }
  }
  if (ply < 20) return 'opening'
  if (!fenBefore && ply >= 60) return 'endgame'
  return 'middlegame'
}

export function computePhaseAccuracy(
  lossesByPly: Array<{ ply: number; lossCp: number; fenBefore?: string }>,
  _totalPlies?: number,
): {
  opening: number | null
  middlegame: number | null
  endgame: number | null
  counts: { opening: number; middlegame: number; endgame: number }
} {
  void _totalPlies
  const avg = (items: number[]) =>
    items.length === 0
      ? null
      : Math.max(0, Math.min(100, Math.round(100 * Math.exp(-0.004 * (items.reduce((a, b) => a + b, 0) / items.length)))))

  const opening: number[] = []
  const middlegame: number[] = []
  const endgame: number[] = []
  for (const item of lossesByPly) {
    const phase = classifyGamePhase(item.ply, item.fenBefore)
    if (phase === 'opening') opening.push(item.lossCp)
    else if (phase === 'endgame') endgame.push(item.lossCp)
    else middlegame.push(item.lossCp)
  }

  return {
    opening: avg(opening),
    middlegame: avg(middlegame),
    endgame: avg(endgame),
    counts: {
      opening: opening.length,
      middlegame: middlegame.length,
      endgame: endgame.length,
    },
  }
}

export function formatUciPvToSan(fen: string, pv: readonly string[], maxMoves = 8): string {
  if (!pv.length) return ''
  try {
    const chess = new Chess(fen)
    const parts: string[] = []
    let plyOffset = 0
    for (const raw of pv.slice(0, maxMoves)) {
      const mv = fromUci(raw.trim())
      if (!mv) {
        parts.push(raw)
        break
      }
      const turn = chess.turn()
      const moveNum = chess.moveNumber()
      const applied = chess.move(mv)
      if (!applied) {
        parts.push(raw)
        break
      }
      if (turn === 'w') {
        parts.push(`${moveNum}. ${applied.san}`)
      } else if (plyOffset === 0) {
        parts.push(`${moveNum}... ${applied.san}`)
      } else {
        parts.push(applied.san)
      }
      plyOffset += 1
    }
    return parts.join(' ')
  } catch {
    return pv.slice(0, maxMoves).join(' ')
  }
}

export function exportAnnotatedReviewPgn(
  game: GameRecord,
  records: Record<number, { before: EngineResult; after: EngineResult | null }>,
  openingName?: string,
): string {
  const chess = game.startingFen ? new Chess(game.startingFen) : new Chess()
  const outcome = gameOutcome(game, buildPosition(game))
  const result = outcome
    ? outcome.winner === 'w'
      ? '1-0'
      : outcome.winner === 'b'
      ? '0-1'
      : '1/2-1/2'
    : '*'

  chess.setHeader('Event', 'Gambit Journal Review')
  chess.setHeader('Date', game.createdAt.slice(0, 10).replace(/-/g, '.'))
  chess.setHeader('Result', result)
  chess.setHeader('Annotator', 'Gambit Journal (Stockfish.js)')
  if (openingName) chess.setHeader('Opening', openingName)

  for (let i = 0; i < game.moves.length; i += 1) {
    const move = game.moves[i]
    const beforeFen = chess.fen()
    const applied = chess.move(move)
    if (!applied) break
    const rec = records[i]
    const ev = evaluateReviewedMove({
      fenBefore: beforeFen,
      playedUci: `${move.from}${move.to}${move.promotion ?? ''}`,
      before: rec?.before,
      after: rec?.after,
    })
    if (ev.lossCp !== null && ev.cls && ev.lossCp >= 51) {
      const cls = ev.cls
      const loss = ev.lossCp
      let bestSan = rec?.before.bestMove ?? ''
      if (bestSan) {
        try {
          const b = new Chess(beforeFen)
          const parsedBest = fromUci(bestSan)
          const bm = parsedBest ? b.move(parsedBest) : null
          if (bm) bestSan = bm.san
        } catch {
          // Keep UCI fallback.
        }
      }
      const label = moveClassMeta[cls].labelEn
      chess.setComment(bestSan ? `${label} (-${loss} cp), best: ${bestSan}` : `${label} (-${loss} cp)`)
    }
  }
  return chess.pgn()
}

export function explainReviewedMove(params: {
  fenBefore: string
  playedUci?: string
  bestUci?: string | null
  lossCp: number | null
  cls: MoveClass
  lang: Language
}): string {
  const { fenBefore, playedUci, bestUci, lossCp, cls, lang } = params
  if (cls === 'book') {
    return lang === 'vi'
      ? 'Nước đi nằm trong lý thuyết khai cuộc phổ biến.'
      : 'A standard theoretical book move.'
  }

  try {
    const posBefore = new Chess(fenBefore)
    const played = playedUci ? fromUci(playedUci) : null
    const best = bestUci ? fromUci(bestUci) : null
    const playedMove = played ? posBefore.move(played) : null
    const posBest = new Chess(fenBefore)
    const bestMove = best ? posBest.move(best) : null

    if (cls === 'best' || cls === 'good') {
      if (playedMove?.san.includes('#')) {
        return lang === 'vi' ? 'Nước chiếu hết kết thúc ván đấu!' : 'Checkmate ends the game!'
      }
      if (playedMove?.captured) {
        return lang === 'vi'
          ? `${playedMove.san} là lựa chọn mạnh, giữ áp lực và cải thiện ưu thế lực lượng.`
          : `${playedMove.san} is a strong capture keeping control of the position.`
      }
      return lang === 'vi'
        ? `${playedMove?.san ?? 'Nước đi'} duy trì thế cờ tốt theo đánh giá của Stockfish.`
        : `${playedMove?.san ?? 'This move'} maintains a solid position according to Stockfish.`
    }

    if (bestMove?.san.includes('#')) {
      return lang === 'vi'
        ? `Bỏ lỡ nước chiếu hết ${bestMove.san}!`
        : `Missed a forced checkmate with ${bestMove.san}!`
    }

    if (bestMove?.captured && (!playedMove || !playedMove.captured)) {
      return lang === 'vi'
        ? `Mất khoảng ${lossCp ?? 0} cp — bỏ lỡ cơ hội ăn quân với ${bestMove.san}.`
        : `Lost ~${lossCp ?? 0} cp — missed winning material with ${bestMove.san}.`
    }

    if (playedMove && !playedMove.captured && lossCp !== null && lossCp >= 200) {
      return lang === 'vi'
        ? `${playedMove.san} làm mất lợi thế lớn (~${lossCp} cp). Tốt hơn nên đi ${bestMove?.san ?? bestUci}.`
        : `${playedMove.san} gives away a major advantage (~${lossCp} cp). ${bestMove?.san ?? bestUci} was stronger.`
    }

    return lang === 'vi'
      ? `Chênh lệch ~${lossCp ?? 0} cp so với nước tối ưu ${bestMove?.san ?? bestUci ?? ''}.`
      : `Roughly ${lossCp ?? 0} cp worse than ${bestMove?.san ?? bestUci ?? 'the engine choice'}.`
  } catch {
    return lang === 'vi'
      ? `Ước lượng mất ${lossCp ?? 0} centipawn.`
      : `Estimated loss of ${lossCp ?? 0} centipawns.`
  }
}

export type CriticalMomentKind =
  | 'mate_missed'
  | 'allowed_mate'
  | 'missed_win'
  | 'blunder'
  | 'mistake'
  | 'inaccuracy'

export type CriticalSideFilter = 'user' | 'both' | 'w' | 'b'

export interface CriticalMoment {
  ply: number
  moveNumber: number
  color: Color
  san: string
  playedUci: string
  bestUci: string | null
  fenBefore: string
  evalBeforeLabel: string
  evalAfterLabel: string
  lossCp: number
  cls: MoveClass
  kind: CriticalMomentKind
  phase: GamePhase
  engineVersion: string
  engineDepth: number | null
  analyzedAt: number | null
  pvSan: string
  suggestedGoal: 'win' | 'draw' | 'best'
  reasonVi: string
  reasonEn: string
}

const CRITICAL_PRIORITY: Record<CriticalMomentKind, number> = {
  mate_missed: 6,
  allowed_mate: 5,
  missed_win: 4,
  blunder: 3,
  mistake: 2,
  inaccuracy: 1,
}

/**
 * Extracts evidence-backed critical moments from already-analyzed moves.
 * Never fabricates a tactical motif unless confirmed by mate/capture evidence;
 * otherwise labels clearly as unclassified with the engine line.
 */
export function extractCriticalMoments(params: {
  game: GameRecord
  notation: readonly string[]
  records: Record<number, { before: EngineResult; after: EngineResult | null }>
  openingLength?: number
  userColor: Color | null
  sideFilter: CriticalSideFilter
  limit?: number
}): CriticalMoment[] {
  const { game, notation, records, openingLength = 0, userColor, sideFilter, limit } = params
  const startMeta = getGameStartMeta(game)
  const effectiveFilter: CriticalSideFilter =
    sideFilter === 'user' && !userColor ? 'both' : sideFilter
  const moments: CriticalMoment[] = []

  for (let i = 0; i < game.moves.length; i += 1) {
    const rec = records[i]
    const mv = game.moves[i]
    if (!rec || !mv) continue
    const attr = getMoveAttribution(startMeta, i)
    if (effectiveFilter === 'user' && userColor && attr.color !== userColor) continue
    if ((effectiveFilter === 'w' || effectiveFilter === 'b') && attr.color !== effectiveFilter) continue

    const posBefore = buildPosition(game, i)
    const fenBefore = posBefore.fen()
    const playedUci = toUci(mv)
    const ev = evaluateReviewedMove({
      fenBefore,
      playedUci,
      before: rec.before,
      after: rec.after,
      isBook: i < openingLength,
    })
    if (
      ev.lossCp === null ||
      !ev.cls ||
      (ev.cls !== 'inaccuracy' && ev.cls !== 'mistake' && ev.cls !== 'blunder')
    ) {
      continue
    }

    const beforeScore = rec.before.score
    const afterScore = rec.after?.score
    const afterTurn: Color = attr.color === 'w' ? 'b' : 'w'
    const beforeCp = scoreToCpEquivalent(beforeScore)
    const afterCpForMover = afterScore ? -1 * (scoreToCpEquivalent(afterScore) ?? 0) : null

    let kind: CriticalMomentKind = ev.cls
    if (beforeScore?.kind === 'mate' && beforeScore.value > 0 && !ev.isCheckmate) {
      kind = 'mate_missed'
    } else if (
      afterScore?.kind === 'mate' &&
      afterScore.value > 0 &&
      !(beforeScore?.kind === 'mate' && beforeScore.value < 0)
    ) {
      kind = 'allowed_mate'
    } else if (beforeCp !== null && beforeCp >= 250 && afterCpForMover !== null && afterCpForMover <= 100) {
      kind = 'missed_win'
    }

    let bestSan = rec.before.bestMove ?? ''
    let bestCaptures = false
    if (rec.before.bestMove) {
      try {
        const b = new Chess(fenBefore)
        const parsed = fromUci(rec.before.bestMove)
        const bm = parsed ? b.move(parsed) : null
        if (bm) {
          bestSan = bm.san
          bestCaptures = Boolean(bm.captured)
        }
      } catch {
        // Keep UCI fallback.
      }
    }

    const pvSan = formatUciPvToSan(fenBefore, rec.before.pv ?? (rec.before.bestMove ? [rec.before.bestMove] : []), 5)
    const reasonVi =
      kind === 'mate_missed'
        ? `Bỏ lỡ chiếu hết bắt buộc (${bestSan || 'xem PV'}).`
        : kind === 'allowed_mate'
          ? `Để đối thủ có chiếu hết bắt buộc — tốt hơn: ${bestSan || 'xem PV'}.`
          : kind === 'missed_win'
            ? `Đánh rơi ưu thế thắng (~${ev.lossCp} cp)${bestSan ? `, nên đi ${bestSan}` : ''}.`
            : bestCaptures && bestSan
              ? `Bỏ lỡ nước ăn quân ${bestSan} (~${ev.lossCp} cp).`
              : `Chưa phân loại chiến thuật — mất ~${ev.lossCp} cp, xem dòng engine${bestSan ? ` (${bestSan})` : ''}.`

    const reasonEn =
      kind === 'mate_missed'
        ? `Missed forced checkmate (${bestSan || 'see PV'}).`
        : kind === 'allowed_mate'
          ? `Allowed forced checkmate — stronger: ${bestSan || 'see PV'}.`
          : kind === 'missed_win'
            ? `Lost a winning advantage (~${ev.lossCp} cp)${bestSan ? `, best was ${bestSan}` : ''}.`
            : bestCaptures && bestSan
              ? `Missed capture ${bestSan} (~${ev.lossCp} cp).`
              : `Unclassified tactic — lost ~${ev.lossCp} cp, check engine line${bestSan ? ` (${bestSan})` : ''}.`

    const suggestedGoal: 'win' | 'draw' | 'best' =
      beforeScore?.kind === 'mate' && beforeScore.value > 0
        ? 'win'
        : beforeCp !== null && beforeCp >= 180
          ? 'win'
          : beforeCp !== null && beforeCp <= -150
            ? 'draw'
            : 'best'

    moments.push({
      ply: i,
      moveNumber: attr.moveNumber,
      color: attr.color,
      san: notation[i] ?? playedUci,
      playedUci,
      bestUci: rec.before.bestMove,
      fenBefore,
      evalBeforeLabel: formatEngineScore(beforeScore, attr.color),
      evalAfterLabel: formatEngineScore(afterScore, afterTurn),
      lossCp: ev.lossCp,
      cls: ev.cls,
      kind,
      phase: classifyGamePhase(i, fenBefore),
      engineVersion: rec.before.engine,
      engineDepth: rec.before.depth ?? null,
      analyzedAt: rec.before.analyzedAt ?? null,
      pvSan,
      suggestedGoal,
      reasonVi,
      reasonEn,
    })
  }

  moments.sort(
    (a, b) =>
      CRITICAL_PRIORITY[b.kind] - CRITICAL_PRIORITY[a.kind] ||
      b.lossCp - a.lossCp ||
      a.ply - b.ply,
  )
  return limit ? moments.slice(0, limit) : moments
}

/**
 * Generates progressive, evidence-based retry hints without exposing the answer early.
 */
export function buildGuidedRetryHint(params: {
  fenBefore: string
  bestUci: string
  pv?: readonly string[]
  beforeScore?: EngineScore
  level: 1 | 2 | 3
  lang: Language
}): { text: string; highlightFrom?: string; showArrow: boolean } {
  const { fenBefore, bestUci, pv, beforeScore, level, lang } = params
  const parsed = fromUci(bestUci)
  if (!parsed) {
    return { text: lang === 'vi' ? 'Tìm nước đi mạnh nhất theo thế cờ.' : 'Find the strongest move.', showArrow: false }
  }
  if (level === 1) {
    const isMate = beforeScore?.kind === 'mate' && beforeScore.value > 0
    let isCapture = false
    try {
      const c = new Chess(fenBefore)
      isCapture = Boolean(c.move(parsed)?.captured)
    } catch {
      // Ignore.
    }
    if (isMate) {
      return {
        text: lang === 'vi' ? 'Gợi ý 1/3 · Mục tiêu: tìm nước chiếu hết bắt buộc.' : 'Hint 1/3 · Goal: find the forced checkmate.',
        showArrow: false,
      }
    }
    if (isCapture) {
      return {
        text: lang === 'vi' ? 'Gợi ý 1/3 · Mục tiêu: chú ý đòn ăn quân / thắng lực lượng.' : 'Hint 1/3 · Goal: look for a winning capture.',
        showArrow: false,
      }
    }
    return {
      text:
        lang === 'vi'
          ? 'Gợi ý 1/3 · Mục tiêu: tìm nước cải thiện thế cờ hoặc hóa giải mối đe dọa.'
          : 'Hint 1/3 · Goal: find the move that improves your position or stops a threat.',
      showArrow: false,
    }
  }
  if (level === 2) {
    return {
      text:
        lang === 'vi'
          ? `Gợi ý 2/3 · Chú ý quân cờ ở ô ${parsed.from}.`
          : `Hint 2/3 · Focus on the piece on ${parsed.from}.`,
      highlightFrom: parsed.from,
      showArrow: false,
    }
  }
  const pvSan = formatUciPvToSan(fenBefore, pv?.length ? pv : [bestUci], 4)
  return {
    text:
      lang === 'vi'
        ? `Gợi ý 3/3 · Đường chính: ${pvSan || bestUci}`
        : `Hint 3/3 · Main line: ${pvSan || bestUci}`,
    highlightFrom: parsed.from,
    showArrow: true,
  }
}
