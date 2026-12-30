import { Chess } from 'chess.js'
import type { MoveInput, Square } from './chess'
import type { PackPuzzle } from './puzzlePack'
import { VALIDATOR_VERSION, estimatePuzzleLevel, validatePuzzleCandidate } from './puzzleValidator'

export const GENERATOR_VERSION = 'v5.0'

export type GeneratorTheme =
  | 'Back rank'
  | 'Mate in 1'
  | 'Mate in 2'
  | 'Knight fork'
  | 'Pin'
  | 'Skewer'
  | 'Promotion'

export interface GenerateOptions {
  theme: GeneratorTheme
  level?: number
  count: number
  seed?: number
  side?: 'w' | 'b' | 'both'
  existingHashes?: Set<string>
  maxAttempts?: number
  maxMs?: number
}

export interface GenerateReport {
  accepted: PackPuzzle[]
  attemptedCount: number
  rejectedCount: number
  duplicateCount: number
  rejectionReasons: Record<string, number>
  elapsedMs: number
  seed: number
  generatorVersion: string
  validatorVersion: string
}

const FILES = 'abcdefgh'
const KNIGHT_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 2], [2, 1], [-1, 2], [-2, 1],
  [1, -2], [2, -1], [-1, -2], [-2, -1],
]

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function sq(f: number, r: number): Square {
  return `${FILES[f]}${r}` as Square
}

function boardFen(pieces: Array<[Square, string]>, turn: 'w' | 'b'): string | null {
  const board: Array<Array<string | null>> = Array.from({ length: 8 }, () => Array(8).fill(null))
  for (const [square, piece] of pieces) {
    const f = FILES.indexOf(square[0])
    const r = 8 - Number(square[1])
    if (f < 0 || f > 7 || r < 0 || r > 7) return null
    if (board[r][f]) return null
    board[r][f] = piece
  }
  const ranks = board.map((row) => {
    let s = ''
    let empty = 0
    for (const c of row) {
      if (!c) empty += 1
      else {
        if (empty) {
          s += empty
          empty = 0
        }
        s += c
      }
    }
    if (empty) s += empty
    return s
  })
  return `${ranks.join('/')} ${turn} - - 0 1`
}

function levelToProvisionalRating(level: number): number {
  const clamped = Math.max(1, Math.min(10, Math.round(level)))
  return 400 + clamped * 180
}

function simpleHash(fen: string, line: MoveInput[], goal: string): string {
  const pos = fen.split(' ').slice(0, 4).join(' ')
  const moves = line.map((m) => m.from + m.to + (m.promotion ?? '')).join(',')
  const raw = `${goal}|${pos}|${moves}`
  let h1 = 2166136261
  for (let i = 0; i < raw.length; i += 1) {
    h1 ^= raw.charCodeAt(i)
    h1 = Math.imul(h1, 16777619) >>> 0
  }
  return `gen-${h1.toString(16).padStart(8, '0')}`
}

function buildCandidate(
  theme: GeneratorTheme,
  turn: 'w' | 'b',
  rng: () => number,
  seq: number,
  seed: number,
  requestedLevel: number,
): PackPuzzle | null {
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)]
  const id = `gen-${seed}-${theme.toLowerCase().replace(/\s+/g, '-')}-${seq}`

  if (theme === 'Back rank') {
    const file = Math.floor(rng() * 5) // a..e
    const major = rng() < 0.65 ? (turn === 'w' ? 'R' : 'r') : (turn === 'w' ? 'Q' : 'q')
    const kingFile = rng() < 0.7 ? 6 : 7
    const pawnFiles = kingFile === 6 ? [5, 6, 7] : [6, 7]
    const pieces: Array<[Square, string]> = [
      [sq(kingFile, turn === 'w' ? 8 : 1), turn === 'w' ? 'k' : 'K'],
      ...pawnFiles.map((pf): [Square, string] => [sq(pf, turn === 'w' ? 7 : 2), turn === 'w' ? 'p' : 'P']),
      [sq(file, turn === 'w' ? 1 : 8), major],
      [sq(6, turn === 'w' ? 1 : 8), turn === 'w' ? 'K' : 'k'],
    ]
    const fen = boardFen(pieces, turn)
    if (!fen) return null
    const move: MoveInput = { from: sq(file, turn === 'w' ? 1 : 8), to: sq(file, turn === 'w' ? 8 : 1) }
    return {
      id,
      title: turn === 'w' ? `Back rank mate (${FILES[file]}8#)` : `First rank mate (${FILES[file]}1#)`,
      theme,
      themes: [theme, 'Mate in 1'],
      source: 'generated',
      fen,
      line: [move],
      rating: levelToProvisionalRating(requestedLevel),
      goal: 'mate',
      provisional: true,
      prompt: turn === 'w' ? 'White to move. Find checkmate in one.' : 'Black to move. Find checkmate in one.',
      provenance: { generatorVersion: GENERATOR_VERSION, generatorSeed: seed, license: 'original' },
    }
  }

  if (theme === 'Mate in 1') {
    // Two-rook ladder mate or queen+king mate
    if (rng() < 0.5) {
      const kFile = pick([5, 6, 7] as const)
      const guardFile = Math.floor(rng() * 3)
      const mateFile = (guardFile + 1 + Math.floor(rng() * 2)) % 5
      if (kFile <= Math.max(guardFile, mateFile)) return null
      const pieces: Array<[Square, string]> = [
        [sq(kFile, turn === 'w' ? 8 : 1), turn === 'w' ? 'k' : 'K'],
        [sq(guardFile, turn === 'w' ? 7 : 2), turn === 'w' ? 'R' : 'r'],
        [sq(mateFile, turn === 'w' ? 1 : 8), turn === 'w' ? 'R' : 'r'],
        [sq(4, turn === 'w' ? 1 : 8), turn === 'w' ? 'K' : 'k'],
      ]
      const fen = boardFen(pieces, turn)
      if (!fen) return null
      return {
        id,
        title: 'Ladder mate in 1',
        theme,
        themes: [theme],
        source: 'generated',
        fen,
        line: [{ from: sq(mateFile, turn === 'w' ? 1 : 8), to: sq(mateFile, turn === 'w' ? 8 : 1) }],
        rating: levelToProvisionalRating(requestedLevel),
        goal: 'mate',
        provisional: true,
        prompt: turn === 'w' ? 'White to move. Deliver checkmate in one.' : 'Black to move. Deliver checkmate in one.',
        provenance: { generatorVersion: GENERATOR_VERSION, generatorSeed: seed, license: 'original' },
      }
    }
    const qFile = 1 + Math.floor(rng() * 6)
    const pieces: Array<[Square, string]> = [
      [sq(qFile, turn === 'w' ? 8 : 1), turn === 'w' ? 'k' : 'K'],
      [sq(qFile, turn === 'w' ? 6 : 3), turn === 'w' ? 'K' : 'k'],
      [sq(qFile, turn === 'w' ? 1 : 8), turn === 'w' ? 'Q' : 'q'],
    ]
    const fen = boardFen(pieces, turn)
    if (!fen) return null
    return {
      id,
      title: 'Protected queen mate',
      theme,
      themes: [theme, 'Queen and king'],
      source: 'generated',
      fen,
      line: [{ from: sq(qFile, turn === 'w' ? 1 : 8), to: sq(qFile, turn === 'w' ? 7 : 2) }],
      rating: levelToProvisionalRating(requestedLevel),
      goal: 'mate',
      provisional: true,
      prompt: turn === 'w' ? 'White to move. Find checkmate in one.' : 'Black to move. Find checkmate in one.',
      provenance: { generatorVersion: GENERATOR_VERSION, generatorSeed: seed, license: 'original' },
    }
  }

  if (theme === 'Mate in 2') {
    // Classic forced two-rook ladder mate in 2 (exhaustively verified by validatePuzzleCandidate)
    const kFile = pick([4, 5, 6] as const)
    const r1File = pick([0, 1] as const)
    const r2File = pick([2, 3] as const)
    const r1Rank = turn === 'w' ? 3 : 6
    const r2Rank = turn === 'w' ? 2 : 7
    const pieces: Array<[Square, string]> = [
      [sq(kFile, turn === 'w' ? 8 : 1), turn === 'w' ? 'k' : 'K'],
      [sq(r1File, r1Rank), turn === 'w' ? 'R' : 'r'],
      [sq(r2File, r2Rank), turn === 'w' ? 'R' : 'r'],
      [sq(6, turn === 'w' ? 1 : 8), turn === 'w' ? 'K' : 'k'],
    ]
    const fen = boardFen(pieces, turn)
    if (!fen) return null
    const move1: MoveInput = { from: sq(r2File, r2Rank), to: sq(r2File, turn === 'w' ? 7 : 2) }
    const board = new Chess(fen)
    try {
      if (!board.move(move1)) return null
    } catch {
      return null
    }
    const replies = board.moves({ verbose: true })
    if (!replies.length) return null
    const reply = replies[0]
    board.move(reply)
    const mateMove = board.moves({ verbose: true }).find((m) => {
      const c = new Chess(board.fen())
      c.move(m)
      return c.isCheckmate()
    })
    if (!mateMove) return null
    return {
      id,
      title: 'Forced ladder mate in 2',
      theme,
      themes: [theme],
      source: 'generated',
      fen,
      line: [
        move1,
        { from: reply.from as Square, to: reply.to as Square },
        { from: mateMove.from as Square, to: mateMove.to as Square },
      ],
      rating: levelToProvisionalRating(Math.max(5, requestedLevel)),
      goal: 'mate',
      provisional: true,
      prompt: turn === 'w' ? 'White to move. Deliver checkmate in two.' : 'Black to move. Deliver checkmate in two.',
      provenance: { generatorVersion: GENERATOR_VERSION, generatorSeed: seed, license: 'original' },
    }
  }

  if (theme === 'Knight fork') {
    const lf = 1 + Math.floor(rng() * 6)
    const lr = 3 + Math.floor(rng() * 4)
    const candidates = KNIGHT_OFFSETS.map(([df, dr]) => [lf + df, lr + dr]).filter(
      ([f, r]) => f >= 0 && f < 8 && r >= 1 && r <= 8,
    )
    if (candidates.length < 3) return null
    // Shuffle candidate squares
    for (let i = candidates.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1))
      const tmp = candidates[i]
      candidates[i] = candidates[j]
      candidates[j] = tmp
    }
    const [kF, kR] = candidates[0]
    const [tF, tR] = candidates[1]
    const [sF, sR] = candidates[2]
    const targetPiece = rng() < 0.5 ? (turn === 'w' ? 'q' : 'Q') : (turn === 'w' ? 'r' : 'R')
    const safeKing: Square = kR <= 4 ? (turn === 'w' ? 'h8' : 'h1') : (turn === 'w' ? 'a1' : 'a8')
    const pieces: Array<[Square, string]> = [
      [sq(kF, kR), turn === 'w' ? 'k' : 'K'],
      [sq(tF, tR), targetPiece],
      [sq(sF, sR), turn === 'w' ? 'N' : 'n'],
      [safeKing, turn === 'w' ? 'K' : 'k'],
    ]
    const fen = boardFen(pieces, turn)
    if (!fen) return null
    return {
      id,
      title: 'Knight fork',
      theme,
      themes: [theme],
      source: 'generated',
      fen,
      line: [{ from: sq(sF, sR), to: sq(lf, lr) }],
      rating: levelToProvisionalRating(Math.max(3, requestedLevel)),
      goal: 'move',
      provisional: true,
      prompt: turn === 'w' ? 'White to move. Fork the king and valuable piece.' : 'Black to move. Fork the king and valuable piece.',
      provenance: { generatorVersion: GENERATOR_VERSION, generatorSeed: seed, license: 'original' },
    }
  }

  if (theme === 'Pin') {
    const f = Math.floor(rng() * 7)
    const oppKingSq = sq(f, turn === 'w' ? 8 : 1)
    const targetSq = sq(f, turn === 'w' ? 7 : 2)
    const attackerSq = sq(f, turn === 'w' ? 2 : 7)
    const safeKing = sq(f === 6 ? 5 : 6, turn === 'w' ? 1 : 8)
    const fen = boardFen(
      [
        [oppKingSq, turn === 'w' ? 'k' : 'K'],
        [targetSq, turn === 'w' ? 'q' : 'Q'],
        [attackerSq, turn === 'w' ? 'R' : 'r'],
        [safeKing, turn === 'w' ? 'K' : 'k'],
      ],
      turn,
    )
    if (!fen) return null
    return {
      id,
      title: 'File pin capture',
      theme,
      themes: [theme],
      source: 'generated',
      fen,
      line: [{ from: attackerSq, to: targetSq }],
      rating: levelToProvisionalRating(Math.max(3, requestedLevel)),
      goal: 'move',
      provisional: true,
      prompt: turn === 'w' ? 'White to move. Capture the pinned queen.' : 'Black to move. Capture the pinned queen.',
      provenance: { generatorVersion: GENERATOR_VERSION, generatorSeed: seed, license: 'original' },
    }
  }

  if (theme === 'Skewer') {
    const f = Math.floor(rng() * 6)
    const sf = f === 0 ? 1 : f - 1
    const fen = boardFen(
      [
        [sq(f, turn === 'w' ? 8 : 1), turn === 'w' ? 'q' : 'Q'],
        [sq(f, turn === 'w' ? 5 : 4), turn === 'w' ? 'k' : 'K'],
        [sq(sf, turn === 'w' ? 2 : 7), turn === 'w' ? 'R' : 'r'],
        ['h1', turn === 'w' ? 'K' : 'k'],
      ],
      turn,
    )
    if (!fen) return null
    return {
      id,
      title: 'File skewer',
      theme,
      themes: [theme],
      source: 'generated',
      fen,
      line: [{ from: sq(sf, turn === 'w' ? 2 : 7), to: sq(f, turn === 'w' ? 2 : 7) }],
      rating: levelToProvisionalRating(Math.max(4, requestedLevel)),
      goal: 'move',
      provisional: true,
      prompt: turn === 'w' ? 'White to move. Check the king to skewer the queen.' : 'Black to move. Check the king to skewer the queen.',
      provenance: { generatorVersion: GENERATOR_VERSION, generatorSeed: seed, license: 'original' },
    }
  }

  // Promotion
  const pf = Math.floor(rng() * 8)
  const kingFile = pf < 4 ? 7 : 0
  const fromSq = sq(pf, turn === 'w' ? 7 : 2)
  const toSq = sq(pf, turn === 'w' ? 8 : 1)
  const fen = boardFen(
    [
      [fromSq, turn === 'w' ? 'P' : 'p'],
      [sq(kingFile, turn === 'w' ? 7 : 2), turn === 'w' ? 'k' : 'K'],
      ['e1', turn === 'w' ? 'K' : 'k'],
    ],
    turn,
  )
  if (!fen) return null
  return {
    id,
    title: 'Pawn promotion',
    theme: 'Promotion',
    themes: ['Promotion'],
    source: 'generated',
    fen,
    line: [{ from: fromSq, to: toSq, promotion: 'q' }],
    rating: levelToProvisionalRating(Math.max(1, requestedLevel)),
    goal: 'move',
    provisional: true,
    prompt: turn === 'w' ? 'White to move. Promote the pawn to a queen.' : 'Black to move. Promote the pawn to a queen.',
    provenance: { generatorVersion: GENERATOR_VERSION, generatorSeed: seed, license: 'original' },
  }
}

/**
 * Generates deterministic, validated, provisional tactical puzzles under strict attempt/time budgets.
 * Never publishes quarantined/unverified candidates.
 */
export function generatePuzzles(options: GenerateOptions): GenerateReport {
  const {
    theme,
    level = 3,
    count,
    seed = 42,
    side = 'both',
    existingHashes,
    maxAttempts = Math.max(50, count * 20),
    maxMs = 500,
  } = options
  const start = Date.now()
  const rng = mulberry32(seed)
  const seen = new Set<string>(existingHashes ?? [])
  const accepted: PackPuzzle[] = []
  const rejectionReasons: Record<string, number> = {}
  let attemptedCount = 0
  let rejectedCount = 0
  let duplicateCount = 0

  while (accepted.length < count && attemptedCount < maxAttempts && Date.now() - start < maxMs) {
    attemptedCount += 1
    const turn: 'w' | 'b' = side === 'both' ? (rng() < 0.5 ? 'w' : 'b') : side
    const candidate = buildCandidate(theme, turn, rng, attemptedCount, seed, level)
    if (!candidate) {
      rejectedCount += 1
      rejectionReasons.construction_failed = (rejectionReasons.construction_failed ?? 0) + 1
      continue
    }

    const hash = simpleHash(candidate.fen, candidate.line, candidate.goal)
    if (seen.has(hash)) {
      duplicateCount += 1
      continue
    }

    const validation = validatePuzzleCandidate(candidate)
    if (!validation.ok) {
      rejectedCount += 1
      const reason = validation.evidence.rejectionReason ?? 'validation_failed'
      rejectionReasons[reason] = (rejectionReasons[reason] ?? 0) + 1
      continue
    }

    seen.add(hash)
    accepted.push({
      ...candidate,
      canonicalHash: hash,
      validatorVersion: VALIDATOR_VERSION,
      validationStatus: 'verified',
      estimatedLevel: estimatePuzzleLevel(candidate),
      provisional: true,
    })
  }

  return {
    accepted,
    attemptedCount,
    rejectedCount,
    duplicateCount,
    rejectionReasons,
    elapsedMs: Date.now() - start,
    seed,
    generatorVersion: GENERATOR_VERSION,
    validatorVersion: VALIDATOR_VERSION,
  }
}
