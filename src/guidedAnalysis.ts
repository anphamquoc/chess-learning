import { Chess } from 'chess.js'
import { fromUci, gameOutcome, buildPosition, getGameStartMeta, getMoveAttribution, toUci } from './chess'
import type { Color, GameRecord, MoveInput } from './chess'
import type { EngineResult, EngineScore } from './engine'
import { appStorage } from './remoteStorage'
import { canonicalizeTerminalScore, formatUciPvToSan, scoreToCpEquivalent } from './reviewInsights'

export type GuidedVerdict =
  | 'forced'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'ungraded'

export interface GuidedVerdictMeta {
  symbol: string
  color: string
  labelVi: string
  labelEn: string
}

export const guidedVerdictMeta: Record<GuidedVerdict, GuidedVerdictMeta> = {
  forced: { symbol: '□', color: '#8b949e', labelVi: 'Bắt buộc', labelEn: 'Forced' },
  best: { symbol: '★', color: '#3fb97c', labelVi: 'Tốt nhất', labelEn: 'Best' },
  excellent: { symbol: '!', color: '#58a6ff', labelVi: 'Rất tốt', labelEn: 'Excellent' },
  good: { symbol: '✓', color: '#7ee787', labelVi: 'Tốt', labelEn: 'Good' },
  inaccuracy: { symbol: '?!', color: '#e3b341', labelVi: 'Chưa chính xác', labelEn: 'Inaccuracy' },
  mistake: { symbol: '?', color: '#f0883e', labelVi: 'Sai lầm', labelEn: 'Mistake' },
  blunder: { symbol: '??', color: '#f85149', labelVi: 'Sai lầm nghiêm trọng', labelEn: 'Blunder' },
  ungraded: { symbol: '—', color: '#8b949e', labelVi: 'Chưa đánh giá', labelEn: 'Ungraded' },
}

export interface GuidedCandidateLine {
  rank: number
  uci: string
  san: string
  pvUci: string[]
  pvSan: string
  score: EngineScore | undefined
  humanScoreLabel: string
}

export interface GuidedMoveFeedback {
  verdict: GuidedVerdict
  lossCp: number | null
  beforeScore?: EngineScore
  afterScore?: EngineScore
  beforeHumanLabel: string
  afterHumanLabel: string
  playedUci: string
  playedSan: string
  bestUci: string | null
  bestSan: string | null
  candidates: GuidedCandidateLine[]
  preRevealSummaryVi: string
  preRevealSummaryEn: string
  postRevealDetailVi: string
  postRevealDetailEn: string
  isCheckmate: boolean
  isForced: boolean
  missedMate?: boolean
  allowedMate?: boolean
  missedMateIn?: number
  errorMessage?: string
}

export interface GuidedAttemptEntry {
  uci: string
  verdict: GuidedVerdict
  lossCp: number | null
}

export interface GuidedTurnRecord {
  ply: number
  fenBefore: string
  moveNumber: number
  color: Color
  firstAttemptUci: string
  firstAttemptVerdict: GuidedVerdict
  firstAttemptLossCp: number | null
  firstAttemptBeforeHumanLabel?: string
  firstAttemptAfterHumanLabel?: string
  firstAttemptMissedMate?: boolean
  firstAttemptAllowedMate?: boolean
  firstAttemptMissedMateIn?: number
  attempts: GuidedAttemptEntry[]
  hintLevel: 0 | 1 | 2 | 3
  revealed: boolean
  assisted: boolean
  ungraded: boolean
  acceptedUci: string | null
  bestUci: string | null
  bestPv: string[]
}

export interface GuidedPendingState {
  gameId: string
  ply: number
  beforeFen: string
  afterFen: string
  candidateMove: MoveInput
  attemptId: number
  status: 'evaluating' | 'feedback' | 'error'
  feedback: GuidedMoveFeedback | null
  hintLevel: 0 | 1 | 2 | 3
  revealed: boolean
  sandboxIndex: number | null
  errorText?: string
}

export interface GuidedPendingSnapshot {
  gameId: string
  ply: number
  beforeFen: string
  candidateMove: MoveInput
  hintLevel: 0 | 1 | 2 | 3
  revealed: boolean
}

export interface GuidedSrsCandidate {
  ply: number
  moveNumber: number
  color: Color
  fen: string
  bestMove: string
  bestSan: string
  playedMove: string
  playedSan: string
  lossCp: number
  verdict: GuidedVerdict
  missedMate?: boolean
  allowedMate?: boolean
  missedMateIn?: number
  scoreTransitionLabelVi?: string
  scoreTransitionLabelEn?: string
}

export interface GuidedDebriefSummary {
  resultLabelVi: string
  resultLabelEn: string
  totalHumanTurns: number
  analyzedFirstAttempt: number
  ungradedCount: number
  independentGoodCount: number
  independentAccuracyPct: number | null
  correctionsCount: number
  independentCorrectionsCount: number
  assistedCorrectionsCount: number
  hintsUsed: number
  revealsUsed: number
  topMistakes: GuidedSrsCandidate[]
}

export type GuidedAnalyzeFn = (
  fen: string,
  opts: { depth: number; multiPv?: number; movetimeMs?: number },
) => Promise<EngineResult>

const TURNS_PREFIX = 'gambit-guided-turns:v1:'
const PENDING_PREFIX = 'gambit-guided-pending:v1:'

/**
 * Converts a side-to-move engine score into the human player's POV.
 * Positive always means good for the human player; negative means bad.
 */
export function humanScoreValue(
  score: EngineScore | undefined,
  fenTurn: Color,
  humanColor: Color,
): { kind: 'cp' | 'mate'; value: number } | null {
  if (!score) return null
  if (score.kind === 'mate' && score.value === 0) {
    // Side to move is checkmated.
    return { kind: 'mate', value: fenTurn === humanColor ? -0 : 0 }
  }
  const sameSide = fenTurn === humanColor
  return { kind: score.kind, value: sameSide ? score.value : -score.value }
}

/**
 * Formats an engine score strictly from the human player's POV.
 * Guarantees `-M3` / `+M3` (never `M-3`), and handles `mate 0` unambiguously.
 */
export function formatHumanPovScore(
  score: EngineScore | undefined,
  fenTurn: Color,
  humanColor: Color,
): string {
  if (!score) return '—'
  if (score.kind === 'mate' && score.value === 0) {
    return fenTurn === humanColor ? '-M0' : '+M0'
  }
  const sameSide = fenTurn === humanColor
  const val = sameSide ? score.value : -score.value
  const sign = val > 0 ? '+' : val < 0 ? '-' : ''
  const abs = Math.abs(val)
  return score.kind === 'mate' ? `${sign}M${abs}` : `${sign}${(abs / 100).toFixed(2)}`
}

/**
 * Converts a side-to-move engine score into centipawn equivalent from the human player's POV.
 */
export function humanCpEquivalent(
  score: EngineScore | undefined,
  fenTurn: Color,
  humanColor: Color,
): number | null {
  const sideCp = scoreToCpEquivalent(score)
  if (sideCp === null) return null
  return fenTurn === humanColor ? sideCp : -sideCp
}

export function classifyGuidedMove(params: {
  lossCp: number | null
  playedUci?: string
  bestUci?: string | null
  isCheckmate?: boolean
  isForced?: boolean
  ungraded?: boolean
}): GuidedVerdict {
  if (params.ungraded) return 'ungraded'
  if (params.isForced) return 'forced'
  if (params.isCheckmate) return 'best'
  if (params.playedUci && params.bestUci && params.playedUci === params.bestUci) return 'best'
  if (params.lossCp === null) return 'ungraded'
  if (params.lossCp <= 15) return 'best'
  if (params.lossCp <= 35) return 'excellent'
  if (params.lossCp <= 60) return 'good'
  if (params.lossCp <= 120) return 'inaccuracy'
  if (params.lossCp <= 250) return 'mistake'
  return 'blunder'
}

function getFenTurn(fen: string): Color {
  return fen.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w'
}

function getMoveSan(fen: string, uci: string): string {
  try {
    const chess = new Chess(fen)
    const mv = fromUci(uci)
    if (!mv) return uci
    return chess.move(mv)?.san ?? uci
  } catch {
    return uci
  }
}

function detectOpponentTacticalReply(afterFen: string, afterPv: readonly string[] | undefined, movedTo: string): boolean {
  const oppUci = afterPv?.[0]
  if (!oppUci) return false
  const oppMv = fromUci(oppUci)
  if (!oppMv) return false
  try {
    const chess = new Chess(afterFen)
    const res = chess.move(oppMv)
    if (!res) return false
    return Boolean(res.captured && res.to === movedTo)
  } catch {
    return false
  }
}

/**
 * Generates grounded explanations.
 * INVARIANT: `preRevealSummaryVi` / `preRevealSummaryEn` NEVER contain `bestSan`, `bestUci`, or PV moves.
 */
function describeVerifiedGoodMove(beforeFen: string, playedSan: string): { vi: string; en: string } | null {
  try {
    const chess = new Chess(beforeFen)
    const mv = chess.move(playedSan)
    if (!mv) return null
    if (mv.flags.includes('k') || mv.flags.includes('q')) {
      return {
        vi: `Nhập thành (${playedSan}) đưa Vua vào vị trí an toàn và kết nối Xe.`,
        en: `Castling (${playedSan}) tucks your King into safety and connects the Rooks.`,
      }
    }
    const homeRank = mv.color === 'w' ? '1' : '8'
    if (mv.piece === 'p' && ['e4', 'd4', 'e5', 'd5'].includes(mv.to)) {
      return {
        vi: `${playedSan} kiểm soát trung tâm và mở đường cho các quân nhẹ phát triển.`,
        en: `${playedSan} claims central space and opens lines for piece development.`,
      }
    }
    if ((mv.piece === 'n' || mv.piece === 'b') && mv.from.endsWith(homeRank) && !mv.to.endsWith(homeRank)) {
      return {
        vi: `${playedSan} phát triển quân nhẹ ra ô tích cực, tăng kiểm soát trung tâm.`,
        en: `${playedSan} develops a minor piece to an active square, contesting the center.`,
      }
    }
    if (chess.inCheck()) {
      return {
        vi: `${playedSan} tạo nước chiếu gây áp lực trực tiếp lên Vua đối phương.`,
        en: `${playedSan} delivers a forcing check against the opponent's King.`,
      }
    }
    if (mv.captured) {
      return {
        vi: `${playedSan} là nước ăn quân hợp lý, giữ được cấu trúc và thế cờ thuận lợi.`,
        en: `${playedSan} is a sound capture that maintains a favorable position.`,
      }
    }
  } catch {
    return null
  }
  return null
}

function buildGuidedExplanation(params: {
  verdict: GuidedVerdict
  lossCp: number | null
  beforeScore?: EngineScore
  afterScore?: EngineScore
  beforeTurn: Color
  afterTurn: Color
  humanColor: Color
  beforeFen?: string
  afterFen: string
  afterPv?: readonly string[]
  movedTo: string
  playedSan: string
  bestSan: string | null
  bestPvSan: string
  isCheckmate: boolean
  isForced: boolean
}): {
  preRevealSummaryVi: string
  preRevealSummaryEn: string
  postRevealDetailVi: string
  postRevealDetailEn: string
} {
  const {
    verdict,
    lossCp,
    beforeScore,
    afterScore,
    beforeTurn,
    afterTurn,
    humanColor,
    beforeFen,
    afterFen,
    afterPv,
    movedTo,
    playedSan,
    bestSan,
    bestPvSan,
    isCheckmate,
    isForced,
  } = params

  const postLineVi = bestSan
    ? bestPvSan
      ? `Nước tốt nhất: ${bestSan}. Biến gợi ý: ${bestPvSan}.`
      : `Nước tốt nhất: ${bestSan}.`
    : 'Chưa có biến gợi ý chi tiết.'
  const postLineEn = bestSan
    ? bestPvSan
      ? `Best move: ${bestSan}. Main line: ${bestPvSan}.`
      : `Best move: ${bestSan}.`
    : 'No detailed variation available.'

  if (verdict === 'ungraded') {
    return {
      preRevealSummaryVi: 'Không thể đánh giá nước này kịp thời (engine bận hoặc hết thời gian). Nước này sẽ không bị tính là sai.',
      preRevealSummaryEn: 'Could not evaluate this move in time (engine busy or timed out). It will not be counted as an error.',
      postRevealDetailVi: 'Bạn có thể thử lại hoặc tiếp tục ván không đánh giá.',
      postRevealDetailEn: 'You can retry or continue ungraded.',
    }
  }
  if (isForced) {
    return {
      preRevealSummaryVi: `Đây là nước đi hợp lệ duy nhất (${playedSan}).`,
      preRevealSummaryEn: `This is the only legal move (${playedSan}).`,
      postRevealDetailVi: `Nước bắt buộc: ${playedSan}.`,
      postRevealDetailEn: `Forced move: ${playedSan}.`,
    }
  }
  if (isCheckmate) {
    return {
      preRevealSummaryVi: `Xuất sắc! ${playedSan} chiếu hết đối thủ.`,
      preRevealSummaryEn: `Checkmate! ${playedSan} ends the game.`,
      postRevealDetailVi: `Nước chiếu hết: ${playedSan}.`,
      postRevealDetailEn: `Checkmating move: ${playedSan}.`,
    }
  }
  if (verdict === 'best') {
    const motif = beforeFen ? describeVerifiedGoodMove(beforeFen, playedSan) : null
    return {
      preRevealSummaryVi: motif
        ? `${motif.vi} Đây là lựa chọn tốt nhất (hoặc tương đương) của engine.`
        : `${playedSan} là lựa chọn tốt nhất (hoặc tương đương tốt nhất) trong thế cờ này.`,
      preRevealSummaryEn: motif
        ? `${motif.en} This is the engine's top choice (or practically equal).`
        : `${playedSan} is the best (or practically equal to best) move in this position.`,
      postRevealDetailVi: postLineVi,
      postRevealDetailEn: postLineEn,
    }
  }
  if (verdict === 'excellent') {
    const motif = beforeFen ? describeVerifiedGoodMove(beforeFen, playedSan) : null
    return {
      preRevealSummaryVi: motif
        ? `${motif.vi} Nước này rất gần lựa chọn tối ưu của engine.`
        : `${playedSan} là nước rất tốt, gần sát lựa chọn tối ưu của engine.`,
      preRevealSummaryEn: motif
        ? `${motif.en} Very close to the engine's top choice.`
        : `${playedSan} is an excellent move, very close to the engine's top choice.`,
      postRevealDetailVi: postLineVi,
      postRevealDetailEn: postLineEn,
    }
  }
  if (verdict === 'good') {
    const motif = beforeFen ? describeVerifiedGoodMove(beforeFen, playedSan) : null
    return {
      preRevealSummaryVi: motif
        ? `${motif.vi} Thế cờ vẫn được giữ an toàn.`
        : `${playedSan} là nước ổn và giữ thế cờ an toàn.`,
      preRevealSummaryEn: motif
        ? `${motif.en} Your position remains solid.`
        : `${playedSan} is a solid move that maintains a safe position.`,
      postRevealDetailVi: postLineVi,
      postRevealDetailEn: postLineEn,
    }
  }

  // Suboptimal moves: inaccuracy / mistake / blunder — strictly NO spoiler of bestSan/bestUci/PV!
  const beforeHumanMate =
    beforeScore?.kind === 'mate'
      ? (beforeTurn === humanColor ? beforeScore.value : -beforeScore.value)
      : null
  const afterHumanMate =
    afterScore?.kind === 'mate'
      ? afterScore.value === 0
        ? afterTurn === humanColor ? -1 : 1
        : (afterTurn === humanColor ? afterScore.value : -afterScore.value)
      : null

  const missedMate = beforeHumanMate !== null && beforeHumanMate > 0 && (afterHumanMate === null || afterHumanMate <= 0)
  const allowedMate = afterHumanMate !== null && afterHumanMate < 0 && (beforeHumanMate === null || beforeHumanMate >= 0)
  const hangsMovedPiece = detectOpponentTacticalReply(afterFen, afterPv, movedTo)

  const approxVi = lossCp !== null ? ` (~${lossCp} cp)` : ''
  const approxEn = lossCp !== null ? ` (~${lossCp} cp)` : ''

  if (missedMate) {
    return {
      preRevealSummaryVi: `Thế cờ có cơ hội chiếu hết bắt buộc nhưng ${playedSan} đã bỏ lỡ. Hãy thử tìm đòn dứt điểm mạnh hơn.`,
      preRevealSummaryEn: `There was a forced checkmate available, and ${playedSan} missed it. Look for a more forcing continuation.`,
      postRevealDetailVi: postLineVi,
      postRevealDetailEn: postLineEn,
    }
  }
  if (allowedMate) {
    return {
      preRevealSummaryVi: `Cẩn thận! Sau ${playedSan}, đối thủ có thể chiếu hết bắt buộc. Hãy thử tìm nước phòng thủ an toàn hơn.`,
      preRevealSummaryEn: `Careful! After ${playedSan}, your opponent has a forced checkmate. Try a safer defense.`,
      postRevealDetailVi: postLineVi,
      postRevealDetailEn: postLineEn,
    }
  }
  if (hangsMovedPiece) {
    return {
      preRevealSummaryVi: `Quân vừa đi tới ô ${movedTo} có thể bị đối thủ ăn mất${approxVi}. Kiểm tra lại các ô được bảo vệ trước khi đi.`,
      preRevealSummaryEn: `The piece moved to ${movedTo} may be captured by your opponent${approxEn}. Double-check defenders before moving.`,
      postRevealDetailVi: postLineVi,
      postRevealDetailEn: postLineEn,
    }
  }
  return {
    preRevealSummaryVi: `Engine đánh giá ${playedSan} kém hơn lựa chọn tốt nhất${approxVi}, chưa xác định được motif cụ thể. Dùng gợi ý hoặc xem phân tích để hiểu rõ hơn.`,
    preRevealSummaryEn: `The engine evaluates ${playedSan} as worse than the best choice${approxEn}, with no single verified motif. Use a hint or open analysis to inspect the idea.`,
    postRevealDetailVi: postLineVi,
    postRevealDetailEn: postLineEn,
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('guided_eval_timeout')), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

export async function evaluateGuidedCandidate(params: {
  beforeFen: string
  candidateMove: MoveInput
  humanColor: Color
  analyzePosition: GuidedAnalyzeFn
  depth?: number
  timeoutMs?: number
}): Promise<GuidedMoveFeedback> {
  const { beforeFen, candidateMove, humanColor, analyzePosition, depth = 10, timeoutMs = 6500 } = params
  const playedUci = toUci(candidateMove)
  const beforeTurn = getFenTurn(beforeFen)

  const chess = new Chess(beforeFen)
  const legalMoves = chess.moves({ verbose: true })
  const isForced = legalMoves.length === 1

  const playedObj = chess.move(candidateMove)
  if (!playedObj) {
    throw new Error('Illegal candidate move.')
  }
  const playedSan = playedObj.san
  const afterFen = chess.fen()
  const afterTurn = getFenTurn(afterFen)
  const isCheckmate = chess.isCheckmate()

  if (isForced || isCheckmate) {
    const verdict: GuidedVerdict = isForced ? 'forced' : 'best'
    const termScore: EngineScore | undefined = isCheckmate ? { kind: 'mate', value: 0 } : undefined
    const expl = buildGuidedExplanation({
      verdict,
      lossCp: 0,
      afterScore: termScore,
      beforeTurn,
      afterTurn,
      humanColor,
      afterFen,
      movedTo: candidateMove.to,
      playedSan,
      bestSan: playedSan,
      bestPvSan: playedSan,
      isCheckmate,
      isForced,
    })
    return {
      verdict,
      lossCp: 0,
      afterScore: termScore,
      beforeHumanLabel: '—',
      afterHumanLabel: termScore ? formatHumanPovScore(termScore, afterTurn, humanColor) : '—',
      playedUci,
      playedSan,
      bestUci: playedUci,
      bestSan: playedSan,
      candidates: [
        {
          rank: 1,
          uci: playedUci,
          san: playedSan,
          pvUci: [playedUci],
          pvSan: playedSan,
          score: termScore,
          humanScoreLabel: termScore ? formatHumanPovScore(termScore, afterTurn, humanColor) : '—',
        },
      ],
      ...expl,
      isCheckmate,
      isForced,
    }
  }

  try {
    const beforeRes = await withTimeout(
      analyzePosition(beforeFen, { depth, multiPv: 3 }),
      timeoutMs,
    )
    const beforeScore = canonicalizeTerminalScore(beforeRes.score, beforeFen)
    const bestUci = beforeRes.bestMove ?? beforeRes.lines?.[0]?.pv?.[0] ?? null
    const bestSan = bestUci ? getMoveSan(beforeFen, bestUci) : null

    const candidates: GuidedCandidateLine[] = (beforeRes.lines?.length
      ? beforeRes.lines.slice(0, 3)
      : bestUci
        ? [{ score: beforeScore, pv: beforeRes.pv ?? [bestUci] }]
        : []
    ).map((line, idx) => {
      const uci = line.pv?.[0] ?? (idx === 0 ? bestUci ?? '' : '')
      const pvUci = line.pv?.length ? line.pv.slice(0, 6) : uci ? [uci] : []
      return {
        rank: idx + 1,
        uci,
        san: uci ? getMoveSan(beforeFen, uci) : '—',
        pvUci,
        pvSan: formatUciPvToSan(beforeFen, pvUci, 6),
        score: line.score,
        humanScoreLabel: formatHumanPovScore(line.score, beforeTurn, humanColor),
      }
    })

    const isTerminalAfter =
      chess.isStalemate() ||
      chess.isInsufficientMaterial() ||
      chess.isThreefoldRepetition() ||
      chess.isDraw()

    let afterScore: EngineScore | undefined
    let afterPv: string[] | undefined

    if (bestUci && playedUci === bestUci) {
      afterScore = beforeScore
      const lossCp = 0
      const expl = buildGuidedExplanation({
        verdict: 'best',
        lossCp,
        beforeScore,
        afterScore,
        beforeTurn,
        afterTurn,
        humanColor,
        beforeFen,
        afterFen,
        movedTo: candidateMove.to,
        playedSan,
        bestSan,
        bestPvSan: candidates[0]?.pvSan ?? bestSan ?? '',
        isCheckmate: false,
        isForced: false,
      })
      return {
        verdict: 'best',
        lossCp,
        beforeScore,
        afterScore,
        beforeHumanLabel: formatHumanPovScore(beforeScore, beforeTurn, humanColor),
        afterHumanLabel: formatHumanPovScore(beforeScore, beforeTurn, humanColor),
        playedUci,
        playedSan,
        bestUci,
        bestSan,
        candidates,
        ...expl,
        isCheckmate: false,
        isForced: false,
      }
    }

    if (isTerminalAfter) {
      afterScore = canonicalizeTerminalScore(undefined, afterFen)
    } else {
      const matchedCandidate = candidates.find((c) => c.uci === playedUci)
      if (matchedCandidate?.score) {
        afterScore = matchedCandidate.score
      }
      const afterRes = await withTimeout(
        analyzePosition(afterFen, { depth: Math.max(7, depth - 1), multiPv: 1 }),
        timeoutMs,
      )
      afterScore = canonicalizeTerminalScore(afterRes.score, afterFen) ?? afterScore
      afterPv = afterRes.pv ?? (afterRes.bestMove ? [afterRes.bestMove] : undefined)
    }

    const beforeHumanCp = humanCpEquivalent(beforeScore, beforeTurn, humanColor)
    const afterHumanCp = isTerminalAfter
      ? humanCpEquivalent(afterScore, afterTurn, humanColor)
      : humanCpEquivalent(afterScore, afterTurn, humanColor)

    const lossCp =
      beforeHumanCp !== null && afterHumanCp !== null
        ? Math.max(0, Math.round(beforeHumanCp - afterHumanCp))
        : null

    const verdict = classifyGuidedMove({
      lossCp,
      playedUci,
      bestUci,
      isCheckmate: false,
      isForced: false,
      ungraded: lossCp === null,
    })

    const beforeHumanMate =
      beforeScore?.kind === 'mate'
        ? (beforeTurn === humanColor ? beforeScore.value : -beforeScore.value)
        : null
    const afterHumanMate =
      afterScore?.kind === 'mate'
        ? afterScore.value === 0
          ? afterTurn === humanColor ? -1 : 1
          : (afterTurn === humanColor ? afterScore.value : -afterScore.value)
        : null
    const missedMate =
      beforeHumanMate !== null && beforeHumanMate > 0 && (afterHumanMate === null || afterHumanMate <= 0)
    const allowedMate =
      afterHumanMate !== null && afterHumanMate < 0 && (beforeHumanMate === null || beforeHumanMate >= 0)
    const missedMateIn = missedMate && beforeHumanMate !== null ? Math.abs(beforeHumanMate) : undefined

    const expl = buildGuidedExplanation({
      verdict,
      lossCp,
      beforeScore,
      afterScore,
      beforeTurn,
      afterTurn,
      humanColor,
      beforeFen,
      afterFen,
      afterPv,
      movedTo: candidateMove.to,
      playedSan,
      bestSan,
      bestPvSan: candidates[0]?.pvSan ?? bestSan ?? '',
      isCheckmate: false,
      isForced: false,
    })

    return {
      verdict,
      lossCp,
      beforeScore,
      afterScore,
      beforeHumanLabel: formatHumanPovScore(beforeScore, beforeTurn, humanColor),
      afterHumanLabel: formatHumanPovScore(afterScore, afterTurn, humanColor),
      playedUci,
      playedSan,
      bestUci,
      bestSan,
      candidates,
      ...expl,
      isCheckmate: false,
      isForced: false,
      ...(missedMate ? { missedMate: true } : {}),
      ...(allowedMate ? { allowedMate: true } : {}),
      ...(missedMateIn !== undefined ? { missedMateIn } : {}),
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'guided_eval_error'
    const expl = buildGuidedExplanation({
      verdict: 'ungraded',
      lossCp: null,
      beforeTurn,
      afterTurn,
      humanColor,
      afterFen,
      movedTo: candidateMove.to,
      playedSan,
      bestSan: null,
      bestPvSan: '',
      isCheckmate: false,
      isForced: false,
    })
    return {
      verdict: 'ungraded',
      lossCp: null,
      beforeHumanLabel: '—',
      afterHumanLabel: '—',
      playedUci,
      playedSan,
      bestUci: null,
      bestSan: null,
      candidates: [],
      ...expl,
      isCheckmate: false,
      isForced: false,
      errorMessage: message,
    }
  }
}

export function loadGuidedTurns(gameId: string, storage: Storage = appStorage): GuidedTurnRecord[] {
  try {
    const raw = storage.getItem(TURNS_PREFIX + gameId)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as GuidedTurnRecord[]) : []
  } catch {
    return []
  }
}

export function saveGuidedTurns(
  gameId: string,
  turns: GuidedTurnRecord[],
  storage: Storage = appStorage,
): void {
  try {
    storage.setItem(TURNS_PREFIX + gameId, JSON.stringify(turns))
  } catch {
    // Ignore quota errors.
  }
}

/**
 * Records a candidate attempt for a given ply.
 * CRITICAL INVARIANT: `firstAttemptUci`, `firstAttemptVerdict`, and `firstAttemptLossCp`
 * are captured ONLY once on the first attempt and NEVER overwritten by retries.
 */
export function recordGuidedAttempt(params: {
  turns: GuidedTurnRecord[]
  ply: number
  fenBefore: string
  moveNumber: number
  color: Color
  uci: string
  verdict: GuidedVerdict
  lossCp: number | null
  beforeHumanLabel?: string
  afterHumanLabel?: string
  missedMate?: boolean
  allowedMate?: boolean
  missedMateIn?: number
  bestUci: string | null
  bestPv: string[]
}): GuidedTurnRecord[] {
  const {
    turns,
    ply,
    fenBefore,
    moveNumber,
    color,
    uci,
    verdict,
    lossCp,
    beforeHumanLabel,
    afterHumanLabel,
    missedMate,
    allowedMate,
    missedMateIn,
    bestUci,
    bestPv,
  } = params
  const idx = turns.findIndex((t) => t.ply === ply)
  if (idx === -1) {
    return [
      ...turns,
      {
        ply,
        fenBefore,
        moveNumber,
        color,
        firstAttemptUci: uci,
        firstAttemptVerdict: verdict,
        firstAttemptLossCp: lossCp,
        ...(beforeHumanLabel ? { firstAttemptBeforeHumanLabel: beforeHumanLabel } : {}),
        ...(afterHumanLabel ? { firstAttemptAfterHumanLabel: afterHumanLabel } : {}),
        ...(missedMate ? { firstAttemptMissedMate: true } : {}),
        ...(allowedMate ? { firstAttemptAllowedMate: true } : {}),
        ...(missedMateIn !== undefined ? { firstAttemptMissedMateIn: missedMateIn } : {}),
        attempts: [{ uci, verdict, lossCp }],
        hintLevel: 0 as const,
        revealed: false,
        assisted: false,
        ungraded: verdict === 'ungraded',
        acceptedUci: null,
        bestUci,
        bestPv,
      },
    ].sort((a, b) => a.ply - b.ply)
  }
  const existing = turns[idx]
  const updated: GuidedTurnRecord = {
    ...existing,
    attempts: [...existing.attempts, { uci, verdict, lossCp }],
    ungraded: existing.ungraded && verdict === 'ungraded',
    bestUci: existing.bestUci ?? bestUci,
    bestPv: existing.bestPv.length ? existing.bestPv : bestPv,
  }
  return turns.map((t, i) => (i === idx ? updated : t))
}

export function markGuidedTurnAssisted(
  turns: GuidedTurnRecord[],
  ply: number,
  patch: { hintLevel?: 0 | 1 | 2 | 3; revealed?: boolean },
): GuidedTurnRecord[] {
  return turns.map((t) => {
    if (t.ply !== ply) return t
    const hintLevel = patch.hintLevel !== undefined ? (Math.max(t.hintLevel, patch.hintLevel) as 0 | 1 | 2 | 3) : t.hintLevel
    const revealed = patch.revealed ? true : t.revealed
    return {
      ...t,
      hintLevel,
      revealed,
      assisted: t.assisted || hintLevel > 0 || revealed,
    }
  })
}

export function markGuidedTurnAccepted(
  turns: GuidedTurnRecord[],
  ply: number,
  acceptedUci: string,
  ungraded = false,
): GuidedTurnRecord[] {
  return turns.map((t) =>
    t.ply === ply
      ? { ...t, acceptedUci, ...(ungraded ? { ungraded: true } : {}) }
      : t,
  )
}

export function loadGuidedPending(
  gameId: string,
  storage: Storage = appStorage,
): GuidedPendingSnapshot | null {
  try {
    const raw = storage.getItem(PENDING_PREFIX + gameId)
    if (!raw) return null
    const parsed = JSON.parse(raw) as GuidedPendingSnapshot
    if (
      !parsed ||
      parsed.gameId !== gameId ||
      typeof parsed.ply !== 'number' ||
      typeof parsed.beforeFen !== 'string' ||
      !parsed.candidateMove
    ) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function saveGuidedPending(
  gameId: string,
  pending: GuidedPendingSnapshot | null,
  storage: Storage = appStorage,
): void {
  try {
    if (!pending) storage.removeItem(PENDING_PREFIX + gameId)
    else storage.setItem(PENDING_PREFIX + gameId, JSON.stringify(pending))
  } catch {
    // Ignore quota errors.
  }
}

export function clearGuidedGameData(gameId: string, storage: Storage = appStorage): void {
  try {
    storage.removeItem(TURNS_PREFIX + gameId)
    storage.removeItem(PENDING_PREFIX + gameId)
  } catch {
    // Ignore.
  }
}

export function extractGuidedSrsCandidates(
  game: GameRecord,
  turns: readonly GuidedTurnRecord[],
): GuidedSrsCandidate[] {
  void game
  const out: GuidedSrsCandidate[] = []
  for (const t of turns) {
    if (
      t.firstAttemptVerdict !== 'mistake' &&
      t.firstAttemptVerdict !== 'blunder'
    ) {
      continue
    }
    if (!t.bestUci || t.bestUci === t.firstAttemptUci) continue
    try {
      const c = new Chess(t.fenBefore)
      const bestMv = fromUci(t.bestUci)
      if (!bestMv || !c.move(bestMv)) continue
    } catch {
      continue
    }
    const scoreTransitionLabelVi = t.firstAttemptMissedMate
      ? t.firstAttemptMissedMateIn
        ? `Bỏ lỡ mate-in-${t.firstAttemptMissedMateIn}${t.firstAttemptAfterHumanLabel ? ` (Mate → ${t.firstAttemptAfterHumanLabel})` : ''}`
        : `Bỏ lỡ chiếu hết${t.firstAttemptAfterHumanLabel ? ` (Mate → ${t.firstAttemptAfterHumanLabel})` : ''}`
      : t.firstAttemptAllowedMate
        ? `Để lộ chiếu hết${t.firstAttemptBeforeHumanLabel && t.firstAttemptAfterHumanLabel ? ` (${t.firstAttemptBeforeHumanLabel} → ${t.firstAttemptAfterHumanLabel})` : ''}`
        : `-${t.firstAttemptLossCp ?? 0} cp`
    const scoreTransitionLabelEn = t.firstAttemptMissedMate
      ? t.firstAttemptMissedMateIn
        ? `Missed mate-in-${t.firstAttemptMissedMateIn}${t.firstAttemptAfterHumanLabel ? ` (Mate → ${t.firstAttemptAfterHumanLabel})` : ''}`
        : `Missed mate${t.firstAttemptAfterHumanLabel ? ` (Mate → ${t.firstAttemptAfterHumanLabel})` : ''}`
      : t.firstAttemptAllowedMate
        ? `Allowed mate${t.firstAttemptBeforeHumanLabel && t.firstAttemptAfterHumanLabel ? ` (${t.firstAttemptBeforeHumanLabel} → ${t.firstAttemptAfterHumanLabel})` : ''}`
        : `-${t.firstAttemptLossCp ?? 0} cp`
    out.push({
      ply: t.ply,
      moveNumber: t.moveNumber,
      color: t.color,
      fen: t.fenBefore,
      bestMove: t.bestUci,
      bestSan: getMoveSan(t.fenBefore, t.bestUci),
      playedMove: t.firstAttemptUci,
      playedSan: getMoveSan(t.fenBefore, t.firstAttemptUci),
      lossCp: t.firstAttemptLossCp ?? 0,
      verdict: t.firstAttemptVerdict,
      ...(t.firstAttemptMissedMate ? { missedMate: true } : {}),
      ...(t.firstAttemptAllowedMate ? { allowedMate: true } : {}),
      ...(t.firstAttemptMissedMateIn !== undefined ? { missedMateIn: t.firstAttemptMissedMateIn } : {}),
      scoreTransitionLabelVi,
      scoreTransitionLabelEn,
    })
  }
  return out.sort((a, b) => b.lossCp - a.lossCp || a.ply - b.ply)
}

export function buildGuidedDebrief(
  game: GameRecord,
  turns: readonly GuidedTurnRecord[],
): GuidedDebriefSummary {
  const outcome = gameOutcome(game, buildPosition(game))
  const humanColor: Color = game.playerColor ?? 'w'
  const resultLabelVi = !outcome
    ? 'Đang chơi'
    : outcome.winner === null
      ? 'Hòa'
      : outcome.winner === humanColor
        ? 'Bạn thắng'
        : 'Bạn thua'
  const resultLabelEn = !outcome
    ? 'In progress'
    : outcome.winner === null
      ? 'Draw'
      : outcome.winner === humanColor
        ? 'You won'
        : 'You lost'

  const analyzed = turns.filter((t) => t.firstAttemptVerdict !== 'ungraded')
  const ungradedCount = turns.filter((t) => t.firstAttemptVerdict === 'ungraded' || t.ungraded).length
  const independentGoodCount = analyzed.filter(
    (t) =>
      t.firstAttemptVerdict === 'forced' ||
      t.firstAttemptVerdict === 'best' ||
      t.firstAttemptVerdict === 'excellent' ||
      t.firstAttemptVerdict === 'good',
  ).length
  const independentAccuracyPct = analyzed.length
    ? Math.round((independentGoodCount / analyzed.length) * 100)
    : null

  const isCorrected = (t: GuidedTurnRecord) => {
    const firstBad =
      t.firstAttemptVerdict === 'inaccuracy' ||
      t.firstAttemptVerdict === 'mistake' ||
      t.firstAttemptVerdict === 'blunder'
    const last = t.attempts.at(-1)
    const endedGood =
      last &&
      (last.verdict === 'best' || last.verdict === 'excellent' || last.verdict === 'good')
    return firstBad && Boolean(endedGood || (t.acceptedUci && t.acceptedUci === t.bestUci))
  }
  const independentCorrectionsCount = turns.filter((t) => isCorrected(t) && !t.assisted && !t.revealed).length
  const assistedCorrectionsCount = turns.filter((t) => isCorrected(t) && (t.assisted || t.revealed)).length
  const correctionsCount = independentCorrectionsCount + assistedCorrectionsCount

  const hintsUsed = turns.filter((t) => t.hintLevel > 0).length
  const revealsUsed = turns.filter((t) => t.revealed || t.hintLevel >= 3).length
  const topMistakes = extractGuidedSrsCandidates(game, turns).slice(0, 3)

  return {
    resultLabelVi,
    resultLabelEn,
    totalHumanTurns: turns.length,
    analyzedFirstAttempt: analyzed.length,
    ungradedCount,
    independentGoodCount,
    independentAccuracyPct,
    correctionsCount,
    independentCorrectionsCount,
    assistedCorrectionsCount,
    hintsUsed,
    revealsUsed,
    topMistakes,
  }
}

export function getGuidedSandboxFen(
  beforeFen: string,
  pvUci: readonly string[],
  stepIndex: number,
): string {
  const chess = new Chess(beforeFen)
  const limit = Math.max(0, Math.min(stepIndex, pvUci.length))
  for (let i = 0; i < limit; i += 1) {
    const mv = fromUci(pvUci[i])
    if (!mv) break
    if (!chess.move(mv)) break
  }
  return chess.fen()
}

export function getGuidedTurnMeta(game: GameRecord, ply: number): { moveNumber: number; color: Color } {
  return getMoveAttribution(getGameStartMeta(game), ply)
}
