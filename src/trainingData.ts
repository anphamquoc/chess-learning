import { Chess } from 'chess.js'
import type { MoveInput } from './chess'
import { appStorage } from './remoteStorage'

export type Theme =
  | 'Back rank'
  | 'Queen and king'
  | 'Knight fork'
  | 'Promotion'
  | 'Pin'
  | 'Skewer'
  | 'Discovered check'
  | 'Smothered mate'

export type Puzzle = {
  id: string
  title: string
  theme: Theme
  fen: string
  prompt: string
  goal: 'mate' | 'move'
  solution: MoveInput
  explanation: string
  rating?: number
}

// Original positions for this app. A mate puzzle accepts any legal checkmate.
export const puzzles: readonly Puzzle[] = [
  {
    id: 'open-file-white',
    title: 'The open file',
    theme: 'Back rank',
    fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
    prompt: 'White to move. Find checkmate in one.',
    goal: 'mate',
    solution: { from: 'a1', to: 'a8' },
    explanation: 'The rook checks along the eighth rank. Black’s pawns occupy the king’s escape squares.',
  },
  {
    id: 'supported-queen-white',
    title: 'A supported queen',
    theme: 'Queen and king',
    fen: '7k/8/5KQ1/8/8/8/8/8 w - - 0 1',
    prompt: 'White to move. Find checkmate in one.',
    goal: 'mate',
    solution: { from: 'g6', to: 'g7' },
    explanation: 'White’s king protects g7, and the queen covers the squares around Black’s king.',
  },
  {
    id: 'fork-white',
    title: 'A knight hits two',
    theme: 'Knight fork',
    fen: '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1',
    prompt: 'White to move. Use the knight to check the king and attack the queen.',
    goal: 'move',
    solution: { from: 'e4', to: 'f6' },
    explanation: 'The knight on f6 attacks e8 and d7. Black must answer the check.',
  },
  {
    id: 'open-file-black',
    title: 'The first rank',
    theme: 'Back rank',
    fen: 'r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1',
    prompt: 'Black to move. Find checkmate in one.',
    goal: 'mate',
    solution: { from: 'a8', to: 'a1' },
    explanation: 'The rook takes over the first rank while White’s pawns hem in the king.',
  },
  {
    id: 'supported-queen-black',
    title: 'A cornered king',
    theme: 'Queen and king',
    fen: '8/8/8/8/8/5kq1/8/7K b - - 0 1',
    prompt: 'Black to move. Find checkmate in one.',
    goal: 'mate',
    solution: { from: 'g3', to: 'g2' },
    explanation: 'Black’s king protects the queen on g2. The queen checks and covers both escape squares.',
  },
  {
    id: 'fork-black',
    title: 'A checking jump',
    theme: 'Knight fork',
    fen: '6k1/8/8/4n3/8/8/3Q4/4K3 b - - 0 1',
    prompt: 'Black to move. Use the knight to check the king and attack the queen.',
    goal: 'move',
    solution: { from: 'e5', to: 'f3' },
    explanation: 'From f3 the knight attacks e1 and d2 at the same time.',
  },
  {
    id: 'promotion-white',
    title: 'The last step',
    theme: 'Promotion',
    fen: '8/k3P3/5K2/8/8/8/8/8 w - - 0 1',
    prompt: 'White to move. Promote the pawn to a queen.',
    goal: 'move',
    solution: { from: 'e7', to: 'e8', promotion: 'q' },
    explanation:
      'A pawn must become a queen, rook, bishop, or knight on the farthest rank. This exercise asks for a queen.',
  },
  {
    id: 'pin-rook-white',
    title: 'Pin on the file',
    theme: 'Pin',
    fen: '4k3/4q3/8/8/8/8/4R3/6K1 w - - 0 1',
    prompt: 'White to move. Capture the pinned queen along the e-file.',
    goal: 'move',
    solution: { from: 'e2', to: 'e7' },
    explanation: 'The black queen is pinned to the king on e8 and cannot escape.',
    rating: 1050,
  },
  {
    id: 'skewer-bishop-white',
    title: 'Long diagonal strike',
    theme: 'Skewer',
    fen: '8/6q1/8/4k3/8/B7/8/7K w - - 0 1',
    prompt: 'White to move. Skewer the king and queen along the long diagonal.',
    goal: 'move',
    solution: { from: 'a3', to: 'b2' },
    explanation: 'Bb2+ checks the king on e5 and skewers the queen on g7.',
    rating: 1100,
  },
  {
    id: 'smothered-mate-white',
    title: 'Knight jump mate',
    theme: 'Smothered mate',
    fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1',
    prompt: 'White to move. Deliver smothered checkmate in one.',
    goal: 'mate',
    solution: { from: 'g5', to: 'f7' },
    explanation: 'From f7 the knight checks the king trapped by its own rook and pawns.',
    rating: 1250,
  },
  {
    id: 'back-rank-double-white',
    title: 'Back rank invasion',
    theme: 'Back rank',
    fen: '6k1/5ppp/8/8/8/5N2/8/R5K1 w - - 0 1',
    prompt: 'White to move. Deliver checkmate on the back rank.',
    goal: 'mate',
    solution: { from: 'a1', to: 'a8' },
    explanation: 'The rook invades the eighth rank while the black pawns block escape.',
    rating: 1150,
  },
  {
    id: 'ladder-mate-white',
    title: 'Rook ladder mate',
    theme: 'Back rank',
    fen: '6k1/1R6/8/8/8/8/8/R5K1 w - - 0 1',
    prompt: 'White to move. Deliver ladder checkmate in one.',
    goal: 'mate',
    solution: { from: 'a1', to: 'a8' },
    explanation: 'The rook on b7 cuts off the seventh rank while Ra8 delivers checkmate.',
    rating: 900,
  },
]

export function evaluatePuzzleMove(puzzle: Puzzle, move: MoveInput): { position: Chess; san: string } | null {
  const position = new Chess(puzzle.fen)
  const legal = position
    .moves({ square: move.from, verbose: true })
    .find((candidate) => candidate.to === move.to && candidate.promotion === move.promotion)
  if (!legal) return null

  const played = position.move(move)
  const correct =
    puzzle.goal === 'mate'
      ? position.isCheckmate()
      : move.from === puzzle.solution.from &&
        move.to === puzzle.solution.to &&
        move.promotion === puzzle.solution.promotion
  return correct ? { position, san: played.san } : null
}

export type Attempt = {
  id: string
  puzzleId: string
  at: number
  solved: boolean
}

const attemptPrefix = 'gambit-training:v1:'
const dayMs = 24 * 60 * 60 * 1000
export const reviewWindowDays = 30
export const weaknessMinimum = 3
export const dailyGoal = 3

function isAttempt(value: unknown): value is Attempt {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Partial<Attempt>
  return (
    typeof entry.id === 'string' &&
    typeof entry.puzzleId === 'string' &&
    entry.puzzleId.trim().length > 0 &&
    entry.puzzleId.length <= 64 &&
    typeof entry.at === 'number' &&
    Number.isFinite(entry.at) &&
    typeof entry.solved === 'boolean'
  )
}

export function loadAttempts(storage: Storage = appStorage): Attempt[] {
  const attempts: Attempt[] = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (!key?.startsWith(attemptPrefix)) continue
    const saved = storage.getItem(key)
    if (!saved) continue
    try {
      const entry: unknown = JSON.parse(saved)
      if (isAttempt(entry) && key === attemptPrefix + entry.id) attempts.push(entry)
    } catch {
      // Other records remain readable if an individual entry is corrupt.
    }
  }
  return attempts.sort((first, second) => second.at - first.at)
}

export function saveAttempt(attempt: Attempt, storage: Storage = appStorage) {
  // A key per attempt prevents other open tabs from overwriting the attempt list.
  storage.setItem(attemptPrefix + attempt.id, JSON.stringify(attempt))
}

export function reviewDueAt(puzzleId: string, attempts: readonly Attempt[]): number {
  const history = attempts.filter((attempt) => attempt.puzzleId === puzzleId).sort((a, b) => b.at - a.at)
  if (!history.length) return 0

  const firstFailure = history.findIndex(({ solved }) => !solved)
  const streak = firstFailure < 0 ? history.length : firstFailure
  const intervalDays = Math.min(30, 2 ** Math.min(streak, 5))
  return history[0].at + intervalDays * dayMs
}

export function getTrainingPlan(attempts: readonly Attempt[], now = Date.now()) {
  const due = puzzles.filter(({ id }) => reviewDueAt(id, attempts) <= now)
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const solvedToday = new Set(
    attempts.filter(({ at, solved }) => solved && at >= +start && at <= now).map(({ puzzleId }) => puzzleId),
  ).size

  const recent = attempts.filter(({ at }) => at >= now - reviewWindowDays * dayMs && at <= now)
  const themes = new Map<Theme, { attempts: number; solved: number }>()
  for (const attempt of recent) {
    const theme = puzzles.find(({ id }) => id === attempt.puzzleId)?.theme
    if (!theme) continue
    const totals = themes.get(theme) ?? { attempts: 0, solved: 0 }
    totals.attempts += 1
    if (attempt.solved) totals.solved += 1
    themes.set(theme, totals)
  }
  const weaknesses = Array.from(themes, ([theme, totals]) => ({ theme, ...totals }))
    .filter(({ attempts, solved }) => attempts >= weaknessMinimum && solved / attempts < 0.7)
    .sort((first, second) => first.solved / first.attempts - second.solved / second.attempts)
  return { due, solvedToday, weaknesses }
}

const RATING_KEY = 'gambit-puzzle-rating:v1'

export function loadPuzzleRating(storage: Storage = appStorage): number {
  try {
    const raw = storage.getItem(RATING_KEY)
    const parsed = raw ? Number(raw) : NaN
    return Number.isFinite(parsed) && parsed >= 400 && parsed <= 3200 ? Math.round(parsed) : 1200
  } catch {
    return 1200
  }
}

export function updatePuzzleRating(
  solved: boolean,
  puzzleRating = 1200,
  storage: Storage = appStorage,
): number {
  const current = loadPuzzleRating(storage)
  const expected = 1 / (1 + 10 ** ((puzzleRating - current) / 400))
  const next = Math.max(400, Math.min(3200, Math.round(current + 24 * ((solved ? 1 : 0) - expected))))
  try {
    storage.setItem(RATING_KEY, String(next))
  } catch {
    // Ignore.
  }
  return next
}

export function getTrainingStreak(attempts: readonly Attempt[], now = Date.now()): number {
  const days = new Set<string>()
  for (const a of attempts) {
    const d = new Date(a.at)
    days.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`)
  }
  let streak = 0
  const cursor = new Date(now)
  cursor.setHours(0, 0, 0, 0)
  for (let i = 0; i < 365; i += 1) {
    const key = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`
    if (days.has(key)) {
      streak += 1
      cursor.setDate(cursor.getDate() - 1)
    } else if (i === 0) {
      cursor.setDate(cursor.getDate() - 1)
    } else {
      break
    }
  }
  return streak
}

export type MultiMovePuzzle = {
  id: string
  title: string
  theme: Theme
  fen: string
  prompt: string
  /** Alternating moves: [user1, reply1, user2, ...] */
  line: MoveInput[]
  rating: number
}

export const multiMovePuzzles: readonly MultiMovePuzzle[] = [
  {
    id: 'mm-ladder-2',
    title: 'Two-rook squeeze',
    theme: 'Back rank',
    fen: '6k1/8/8/8/8/R7/1R6/6K1 w - - 0 1',
    prompt: 'Push the black king to the back rank and finish with mate.',
    line: [
      { from: 'b2', to: 'b7' },
      { from: 'g8', to: 'f8' },
      { from: 'a3', to: 'a8' },
    ],
    rating: 1050,
  },
  {
    id: 'mm-queen-mate-2',
    title: 'Box the king',
    theme: 'Queen and king',
    fen: '6k1/8/5K2/8/8/8/8/5Q2 w - - 0 1',
    prompt: 'Cut off the king and prepare checkmate.',
    line: [
      { from: 'f1', to: 'g2' },
      { from: 'g8', to: 'h8' },
      { from: 'g2', to: 'g7' },
    ],
    rating: 1100,
  },
  {
    id: 'mm-promote-mate-2',
    title: 'Promote with mate threat',
    theme: 'Promotion',
    fen: '7k/4P3/5K2/8/8/8/8/8 w - - 0 1',
    prompt: 'Promote the pawn and deliver checkmate on the next move.',
    line: [
      { from: 'e7', to: 'e8', promotion: 'q' },
      { from: 'h8', to: 'h7' },
      { from: 'e8', to: 'g6' },
    ],
    rating: 1200,
  },
]

export type RushMode = 'rush3' | 'rush5' | 'survival' | 'streak'
const RUSH_BEST_KEY = 'gambit-rush-best:v1'
const CHALLENGE_HISTORY_KEY = 'gambit-challenge-history:v1'
const MAX_CHALLENGE_HISTORY = 30

export interface ChallengeRunRecord {
  id: string
  mode: RushMode
  score: number
  strikes: number
  failedPuzzleIds: string[]
  at: number
}

export function formatChallengeModeLabel(mode: RushMode, lang: 'vi' | 'en'): string {
  switch (mode) {
    case 'rush3':
      return lang === 'vi' ? 'Rush 3 phút' : 'Rush 3m'
    case 'rush5':
      return lang === 'vi' ? 'Rush 5 phút' : 'Rush 5m'
    case 'survival':
      return 'Survival'
    case 'streak':
      return lang === 'vi' ? 'Chuỗi thắng' : 'Streak'
  }
}

export function loadChallengeHistory(storage: Storage = appStorage): ChallengeRunRecord[] {
  try {
    const raw = storage.getItem(CHALLENGE_HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is ChallengeRunRecord => {
        if (!item || typeof item !== 'object') return false
        const r = item as Partial<ChallengeRunRecord>
        return (
          typeof r.id === 'string' &&
          (r.mode === 'rush3' || r.mode === 'rush5' || r.mode === 'survival' || r.mode === 'streak') &&
          typeof r.score === 'number' &&
          Number.isFinite(r.score) &&
          typeof r.strikes === 'number' &&
          Number.isFinite(r.strikes) &&
          Array.isArray(r.failedPuzzleIds) &&
          typeof r.at === 'number' &&
          Number.isFinite(r.at)
        )
      })
      .sort((a, b) => b.at - a.at)
  } catch {
    return []
  }
}

export function saveChallengeRun(
  run: ChallengeRunRecord,
  storage: Storage = appStorage,
): ChallengeRunRecord[] {
  const existing = loadChallengeHistory(storage)
  if (existing.some((item) => item.id === run.id)) return existing
  const next = [run, ...existing].sort((a, b) => b.at - a.at).slice(0, MAX_CHALLENGE_HISTORY)
  try {
    storage.setItem(CHALLENGE_HISTORY_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota errors.
  }
  return next
}

export function loadRushHighScores(storage: Storage = appStorage): Record<RushMode, number> {
  try {
    const raw = storage.getItem(RUSH_BEST_KEY)
    if (!raw) return { rush3: 0, rush5: 0, survival: 0, streak: 0 }
    const parsed = JSON.parse(raw) as Partial<Record<RushMode, number>>
    return {
      rush3: typeof parsed.rush3 === 'number' ? parsed.rush3 : 0,
      rush5: typeof parsed.rush5 === 'number' ? parsed.rush5 : 0,
      survival: typeof parsed.survival === 'number' ? parsed.survival : 0,
      streak: typeof parsed.streak === 'number' ? parsed.streak : 0,
    }
  } catch {
    return { rush3: 0, rush5: 0, survival: 0, streak: 0 }
  }
}

export function saveRushHighScore(
  mode: RushMode,
  score: number,
  storage: Storage = appStorage,
): Record<RushMode, number> {
  const current = loadRushHighScores(storage)
  if (score > current[mode]) {
    const next = { ...current, [mode]: score }
    try {
      storage.setItem(RUSH_BEST_KEY, JSON.stringify(next))
    } catch {
      // Ignore.
    }
    return next
  }
  return current
}
