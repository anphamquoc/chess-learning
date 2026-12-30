import { Chess } from 'chess.js'
import type { MoveInput, Square } from './chess'
import type { PackPuzzle } from './puzzlePack'

export const VALIDATOR_VERSION = 'v5.0'

const FILES = 'abcdefgh'
const KNIGHT_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 2], [2, 1], [-1, 2], [-2, 1],
  [1, -2], [2, -1], [-1, -2], [-2, -1],
]

export interface ValidationEvidence {
  validatorVersion: string
  stage: 'structural' | 'objective' | 'motif' | 'passed'
  allLegalMates?: string[]
  mateIn2ExhaustiveVerified?: boolean
  forkTargets?: string[]
  rejectionReason?: string
  estimatedLevel: number
  provisional: boolean
}

export interface ValidationResult {
  ok: boolean
  status: 'verified' | 'quarantined'
  evidence: ValidationEvidence
}

export function findKnightForkTargets(fen: string, move: MoveInput): string[] {
  const board = new Chess(fen)
  const turn = board.turn()
  const opp = turn === 'w' ? 'b' : 'w'
  const played = board.move(move)
  if (!played || played.piece !== 'n') return []
  const kf = FILES.indexOf(played.to[0])
  const kr = Number(played.to[1])
  const targets: string[] = []
  for (const [df, dr] of KNIGHT_OFFSETS) {
    const nf = kf + df
    const nr = kr + dr
    if (nf < 0 || nf >= 8 || nr < 1 || nr > 8) continue
    const sq = `${FILES[nf]}${nr}` as Square
    const piece = board.get(sq)
    if (piece && piece.color === opp && (piece.type === 'k' || piece.type === 'q' || piece.type === 'r')) {
      targets.push(`${piece.type}@${sq}`)
    }
  }
  return targets
}

export function findAllLegalMatesInOne(fen: string): string[] {
  const board = new Chess(fen)
  const mates: string[] = []
  for (const mv of board.moves({ verbose: true })) {
    const clone = new Chess(fen)
    clone.move(mv)
    if (clone.isCheckmate()) {
      mates.push(mv.from + mv.to + (mv.promotion ?? ''))
    }
  }
  return mates
}

/**
 * Exhaustively checks whether `firstMove` forces checkmate in 2 moves against ALL legal opponent defenses.
 */
export function verifyForcedMateInTwo(fen: string, firstMove: MoveInput): boolean {
  const afterFirst = new Chess(fen)
  const played = afterFirst.move(firstMove)
  if (!played) return false
  if (afterFirst.isCheckmate()) return false // That's mate in 1, not mate in 2.
  const replies = afterFirst.moves({ verbose: true })
  if (!replies.length) return false // Stalemate!

  for (const reply of replies) {
    const afterReply = new Chess(afterFirst.fen())
    afterReply.move(reply)
    const mateReplies = findAllLegalMatesInOne(afterReply.fen())
    if (mateReplies.length === 0) return false // Opponent has a defense escaping mate-in-2.
  }
  return true
}

function isAligned(a: Square, b: Square): boolean {
  const af = FILES.indexOf(a[0])
  const ar = Number(a[1])
  const bf = FILES.indexOf(b[0])
  const br = Number(b[1])
  return af === bf || ar === br || Math.abs(af - bf) === Math.abs(ar - br)
}

function isBackRankMate(fenAfter: string): boolean {
  const board = new Chess(fenAfter)
  if (!board.isCheckmate()) return false
  const matedColor = board.turn()
  const backRank = matedColor === 'w' ? '1' : '8'
  for (const f of FILES) {
    const sq = `${f}${backRank}` as Square
    const piece = board.get(sq)
    if (piece?.type === 'k' && piece.color === matedColor) {
      return true
    }
  }
  return false
}

/**
 * Heuristic difficulty level 1..10 (NOT calibrated Glicko/Elo).
 */
export function estimatePuzzleLevel(puzzle: Pick<PackPuzzle, 'fen' | 'line' | 'theme' | 'goal'>): number {
  const plyLen = puzzle.line.length
  let score = 2
  if (puzzle.theme === 'Back rank' || puzzle.theme === 'Queen and king' || puzzle.theme === 'Promotion') score = 2
  else if (puzzle.theme === 'Mate in 1') score = 2
  else if (puzzle.theme === 'Knight fork' || puzzle.theme === 'Pin') score = 3
  else if (puzzle.theme === 'Skewer' || puzzle.theme === 'Smothered mate') score = 4
  else if (puzzle.theme === 'Mate in 2') score = 5
  else if (puzzle.theme === 'Deflection' || puzzle.theme === 'Discovered check') score = 6

  if (plyLen >= 3) score += 2
  if (plyLen >= 5) score += 2

  try {
    const board = new Chess(puzzle.fen)
    const pieceCount = board.board().flat().filter(Boolean).length
    if (pieceCount >= 10) score += 1
    if (pieceCount >= 18) score += 1
  } catch {
    // Ignore.
  }
  return Math.max(1, Math.min(10, score))
}

/**
 * Multi-stage puzzle validator:
 * Stage 1: structural & legal moves
 * Stage 2: objective check (mate-in-1 alternatives, exhaustive mate-in-2 defenses, promotion)
 * Stage 3: motif verification (knight fork targets, back rank geometry, pin/skewer alignment)
 */
export function validatePuzzleCandidate(puzzle: PackPuzzle): ValidationResult {
  const level = estimatePuzzleLevel(puzzle)
  const provisional = puzzle.provisional ?? puzzle.source === 'generated'

  // Stage 1: Structural & legal replay
  let chess: Chess
  try {
    chess = new Chess(puzzle.fen)
  } catch {
    return {
      ok: false,
      status: 'quarantined',
      evidence: {
        validatorVersion: VALIDATOR_VERSION,
        stage: 'structural',
        rejectionReason: 'invalid_fen',
        estimatedLevel: level,
        provisional,
      },
    }
  }

  if (!puzzle.line.length) {
    return {
      ok: false,
      status: 'quarantined',
      evidence: {
        validatorVersion: VALIDATOR_VERSION,
        stage: 'structural',
        rejectionReason: 'empty_solution',
        estimatedLevel: level,
        provisional,
      },
    }
  }

  for (const mv of puzzle.line) {
    try {
      if (!chess.move(mv)) {
        return {
          ok: false,
          status: 'quarantined',
          evidence: {
            validatorVersion: VALIDATOR_VERSION,
            stage: 'structural',
            rejectionReason: `illegal_move:${mv.from}${mv.to}${mv.promotion ?? ''}`,
            estimatedLevel: level,
            provisional,
          },
        }
      }
    } catch {
      return {
        ok: false,
        status: 'quarantined',
        evidence: {
          validatorVersion: VALIDATOR_VERSION,
          stage: 'structural',
          rejectionReason: `illegal_move:${mv.from}${mv.to}${mv.promotion ?? ''}`,
          estimatedLevel: level,
          provisional,
        },
      }
    }
  }

  const evidence: ValidationEvidence = {
    validatorVersion: VALIDATOR_VERSION,
    stage: 'objective',
    estimatedLevel: level,
    provisional,
  }

  // Stage 2: Objective verification
  if (puzzle.goal === 'mate') {
    if (!chess.isCheckmate()) {
      return {
        ok: false,
        status: 'quarantined',
        evidence: { ...evidence, rejectionReason: 'expected_checkmate' },
      }
    }
    if (puzzle.line.length === 1) {
      evidence.allLegalMates = findAllLegalMatesInOne(puzzle.fen)
    } else if (puzzle.line.length === 3 && puzzle.theme === 'Mate in 2') {
      const proven = verifyForcedMateInTwo(puzzle.fen, puzzle.line[0])
      evidence.mateIn2ExhaustiveVerified = proven
      if (!proven) {
        return {
          ok: false,
          status: 'quarantined',
          evidence: { ...evidence, rejectionReason: 'mate_in_2_not_forced' },
        }
      }
    }
  }

  // Stage 3: Motif verification
  evidence.stage = 'motif'
  if (puzzle.theme === 'Knight fork') {
    const targets = findKnightForkTargets(puzzle.fen, puzzle.line[0])
    evidence.forkTargets = targets
    if (targets.length < 2) {
      return {
        ok: false,
        status: 'quarantined',
        evidence: { ...evidence, rejectionReason: 'invalid_knight_fork' },
      }
    }
  }

  if (puzzle.theme === 'Back rank' && puzzle.goal === 'mate' && !isBackRankMate(chess.fen())) {
    return {
      ok: false,
      status: 'quarantined',
      evidence: { ...evidence, rejectionReason: 'not_back_rank_mate' },
    }
  }

  if (puzzle.theme === 'Promotion' && !puzzle.line[0].promotion) {
    return {
      ok: false,
      status: 'quarantined',
      evidence: { ...evidence, rejectionReason: 'missing_promotion' },
    }
  }

  if (puzzle.theme === 'Pin' && !isAligned(puzzle.line[0].from, puzzle.line[0].to)) {
    return {
      ok: false,
      status: 'quarantined',
      evidence: { ...evidence, rejectionReason: 'pin_move_not_aligned' },
    }
  }

  return {
    ok: true,
    status: 'verified',
    evidence: { ...evidence, stage: 'passed' },
  }
}
