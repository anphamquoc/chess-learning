import { dailyGoal, loadAttempts, loadPuzzleRating, saveAttempt } from './trainingData'
import { appStorage } from './remoteStorage'

export const RATING_POLICY_VERSION = 'v2-independent-first'

export type AttemptOutcome =
  | 'SOLVED'
  | 'ASSISTED'
  | 'FAILED'
  | 'SKIPPED'
  | 'REVEALED'
  | 'ABANDONED'

export type MasteryState = 'NEW' | 'LEARNING' | 'REVIEW' | 'MASTERED'

export type TrainingMode =
  | 'rated'
  | 'practice'
  | 'rush'
  | 'survival'
  | 'streak'
  | 'srs'
  | 'woodpecker'
  | 'other'

export interface PuzzleAttempt {
  attemptId: string
  profileId: string
  puzzleId: string
  contentVersion: string
  sessionId: string
  mode: TrainingMode
  state: 'IN_PROGRESS' | 'FINALIZED'
  outcome?: AttemptOutcome
  startedAt: string
  finishedAt?: string
  movesUci: string[]
  wrongMoveCount: number
  hintCount: number
  solutionRevealed: boolean
  independentFirstCorrect?: boolean
  activeDurationMs?: number
  ratingPolicyVersion: string
  ratingDelta?: number
  ratedEligible: boolean
}

export interface PuzzleProgress {
  profileId: string
  puzzleId: string
  latestOutcome?: AttemptOutcome
  everSolvedIndependently: boolean
  attempts: number
  independentSolves: number
  assistedSolves: number
  failedAttempts: number
  firstSolvedAt?: string
  lastSolvedAt?: string
  lastAttemptAt?: string
  masteryState: MasteryState
  isFavorite: boolean
  srsId?: string
  revision: number
}

export interface RatingLedgerEntry {
  attemptId: string
  puzzleId: string
  mode: TrainingMode
  ratingPolicyVersion: string
  ratingBefore: number
  ratingAfter: number
  delta: number
  at: string
}

export interface FinalizeAttemptInput {
  attemptId: string
  puzzleId: string
  contentVersion?: string
  sessionId?: string
  mode?: TrainingMode
  outcome: AttemptOutcome
  movesUci?: string[]
  wrongMoveCount?: number
  hintCount?: number
  solutionRevealed?: boolean
  startedAt?: string
  activeDurationMs?: number
  puzzleRating?: number
  isProvisional?: boolean
  isRatedMode?: boolean
  now?: number
  profileId?: string
}

export interface FinalizeAttemptResult {
  alreadyFinalized: boolean
  attempt: PuzzleAttempt
  progress: PuzzleProgress
  ratingBefore: number
  ratingAfter: number
  ratingDelta: number
}

const ATTEMPT_PREFIX_V2 = 'gambit-puzzle-attempts:v2:'
const PROGRESS_KEY_V2 = 'gambit-puzzle-progress:v2'
const LEDGER_KEY_V2 = 'gambit-rating-ledger:v2'
const MIGRATED_KEY_V2 = 'gambit-lifecycle-migrated:v2'
const RATING_KEY_V1 = 'gambit-puzzle-rating:v1'
const FAVORITES_KEY_V1 = 'gambit-puzzle-favorites:v1'
const SOLVED_KEY_V1 = 'gambit-puzzle-solved:v1'
const FAILED_KEY_V1 = 'gambit-puzzle-failed:v1'

const DEFAULT_PROFILE = 'local'

function safeStorage(storage?: Storage): Storage | null {
  if (storage) return storage
  try {
    return appStorage
  } catch {
    return null
  }
}

function readJson<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(storage: Storage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

function readIdArray(storage: Storage, key: string): string[] {
  const parsed = readJson<unknown>(storage, key, [])
  return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0) : []
}

function addToIdSet(storage: Storage, key: string, id: string): void {
  const set = new Set(readIdArray(storage, key))
  set.add(id)
  writeJson(storage, key, [...set])
}

function computeNextRating(current: number, solved: boolean, puzzleRating: number): number {
  const expected = 1 / (1 + 10 ** ((puzzleRating - current) / 400))
  return Math.max(400, Math.min(3200, Math.round(current + 24 * ((solved ? 1 : 0) - expected))))
}

function dayKeyFromIso(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function emptyProgress(puzzleId: string, profileId = DEFAULT_PROFILE): PuzzleProgress {
  return {
    profileId,
    puzzleId,
    everSolvedIndependently: false,
    attempts: 0,
    independentSolves: 0,
    assistedSolves: 0,
    failedAttempts: 0,
    masteryState: 'NEW',
    isFavorite: false,
    revision: 0,
  }
}

export function loadAllProgress(storage?: Storage): Record<string, PuzzleProgress> {
  const s = safeStorage(storage)
  if (!s) return {}
  const raw = readJson<Record<string, PuzzleProgress>>(s, PROGRESS_KEY_V2, {})
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
}

export function loadRatingLedger(storage?: Storage): Record<string, RatingLedgerEntry> {
  const s = safeStorage(storage)
  if (!s) return {}
  const raw = readJson<Record<string, RatingLedgerEntry>>(s, LEDGER_KEY_V2, {})
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
}

export function loadFinalizedAttempts(storage?: Storage): PuzzleAttempt[] {
  const s = safeStorage(storage)
  if (!s) return []
  const attempts: PuzzleAttempt[] = []
  for (let i = 0; i < s.length; i += 1) {
    const key = s.key(i)
    if (!key?.startsWith(ATTEMPT_PREFIX_V2)) continue
    const raw = readJson<PuzzleAttempt | null>(s, key, null)
    if (
      raw &&
      typeof raw.attemptId === 'string' &&
      typeof raw.puzzleId === 'string' &&
      raw.state === 'FINALIZED' &&
      key === ATTEMPT_PREFIX_V2 + raw.attemptId
    ) {
      attempts.push(raw)
    }
  }
  return attempts.sort((a, b) => (b.finishedAt ?? b.startedAt).localeCompare(a.finishedAt ?? a.startedAt))
}

export function getPuzzleProgress(puzzleId: string, storage?: Storage): PuzzleProgress | null {
  const all = loadAllProgress(storage)
  return all[puzzleId] ?? null
}

/**
 * Non-destructively migrates legacy v1 solved/failed/favorite sets and training attempts
 * into the sparse v2 progress projection.
 * NEVER fabricates unknown assists/hints or MASTERED status, and NEVER deletes v1 keys.
 */
export function migrateLegacyPuzzleState(storage?: Storage): {
  migrated: boolean
  importedEntries: number
} {
  const s = safeStorage(storage)
  if (!s) return { migrated: false, importedEntries: 0 }
  if (s.getItem(MIGRATED_KEY_V2) === '1') {
    return { migrated: false, importedEntries: 0 }
  }

  const progress = loadAllProgress(s)
  const solvedIds = readIdArray(s, SOLVED_KEY_V1)
  const failedIds = readIdArray(s, FAILED_KEY_V1)
  const favoriteIds = readIdArray(s, FAVORITES_KEY_V1)
  const legacyAttempts = loadAttempts(s)

  const touched = new Set<string>()
  const ensure = (id: string): PuzzleProgress => {
    touched.add(id)
    if (!progress[id]) progress[id] = emptyProgress(id)
    return progress[id]
  }

  // Group legacy attempts by puzzleId in chronological order.
  const sortedLegacy = [...legacyAttempts].sort((a, b) => a.at - b.at)
  for (const att of sortedLegacy) {
    const p = ensure(att.puzzleId)
    const iso = new Date(att.at).toISOString()
    p.attempts += 1
    p.lastAttemptAt = iso
    if (att.solved) {
      p.everSolvedIndependently = true
      p.independentSolves += 1
      p.firstSolvedAt ??= iso
      p.lastSolvedAt = iso
      p.latestOutcome = 'SOLVED'
      if (p.masteryState === 'NEW') p.masteryState = 'LEARNING'
    } else {
      p.failedAttempts += 1
      p.latestOutcome = 'FAILED'
      p.masteryState = p.everSolvedIndependently ? 'REVIEW' : 'LEARNING'
    }
    p.revision += 1
  }

  for (const id of solvedIds) {
    const p = ensure(id)
    if (!p.everSolvedIndependently) {
      p.everSolvedIndependently = true
      p.independentSolves = Math.max(1, p.independentSolves)
      p.attempts = Math.max(1, p.attempts)
      p.latestOutcome ??= 'SOLVED'
      if (p.masteryState === 'NEW') p.masteryState = 'LEARNING'
      p.revision += 1
    }
  }

  for (const id of failedIds) {
    const p = ensure(id)
    if (p.failedAttempts === 0) {
      p.failedAttempts = 1
      p.attempts = Math.max(p.attempts, p.everSolvedIndependently ? p.attempts : 1)
      if (!p.everSolvedIndependently) {
        p.latestOutcome ??= 'FAILED'
        p.masteryState = 'LEARNING'
      }
      p.revision += 1
    }
  }

  // Favorites are strictly independent — do NOT create attempts or mark solved!
  for (const id of favoriteIds) {
    const p = ensure(id)
    p.isFavorite = true
    p.revision += 1
  }

  writeJson(s, PROGRESS_KEY_V2, progress)
  s.setItem(MIGRATED_KEY_V2, '1')
  return { migrated: true, importedEntries: touched.size }
}

function applyAttemptToProgress(
  prev: PuzzleProgress,
  attempt: PuzzleAttempt,
  solvedDistinctDays: Set<string>,
): PuzzleProgress {
  const next: PuzzleProgress = { ...prev }
  const outcome = attempt.outcome
  const finishedAt = attempt.finishedAt ?? attempt.startedAt

  if (!outcome || outcome === 'ABANDONED') {
    next.lastAttemptAt = finishedAt
    next.revision += 1
    return next
  }

  next.attempts += 1
  next.latestOutcome = outcome
  next.lastAttemptAt = finishedAt

  if (outcome === 'SOLVED' && attempt.independentFirstCorrect) {
    next.everSolvedIndependently = true
    next.independentSolves += 1
    next.firstSolvedAt ??= finishedAt
    next.lastSolvedAt = finishedAt
    solvedDistinctDays.add(dayKeyFromIso(finishedAt))
    if (next.independentSolves >= 2 && solvedDistinctDays.size >= 2) {
      next.masteryState = 'MASTERED'
    } else if (next.masteryState === 'NEW' || next.masteryState === 'REVIEW') {
      next.masteryState = 'LEARNING'
    }
  } else if (outcome === 'ASSISTED') {
    next.assistedSolves += 1
    if (next.everSolvedIndependently) {
      next.masteryState = 'REVIEW'
    } else {
      next.masteryState = 'LEARNING'
    }
  } else if (outcome === 'FAILED' || outcome === 'REVEALED') {
    next.failedAttempts += 1
    next.masteryState = next.everSolvedIndependently ? 'REVIEW' : 'LEARNING'
  } else if (outcome === 'SKIPPED') {
    if (next.masteryState === 'NEW') next.masteryState = 'LEARNING'
  }

  next.revision += 1
  return next
}

function collectDistinctSolvedDays(
  puzzleId: string,
  allAttempts: readonly PuzzleAttempt[],
): Set<string> {
  const days = new Set<string>()
  for (const a of allAttempts) {
    if (a.puzzleId === puzzleId && a.outcome === 'SOLVED' && a.independentFirstCorrect) {
      days.add(dayKeyFromIso(a.finishedAt ?? a.startedAt))
    }
  }
  return days
}

/**
 * Generates a unique attempt ID suitable for idempotency keys.
 */
export function createAttemptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Atomically finalizes a puzzle attempt with strict exactly-once semantics.
 * Calling again with the same `attemptId` returns the existing finalized record
 * without mutating rating, ledger, progress, or daily goal counts.
 */
export function finalizeAttempt(
  input: FinalizeAttemptInput,
  storage?: Storage,
): FinalizeAttemptResult {
  const s = safeStorage(storage)
  const now = input.now ?? Date.now()
  const finishedAt = new Date(now).toISOString()
  const profileId = input.profileId ?? DEFAULT_PROFILE

  if (!s) {
    const attempt: PuzzleAttempt = {
      attemptId: input.attemptId,
      profileId,
      puzzleId: input.puzzleId,
      contentVersion: input.contentVersion ?? '1',
      sessionId: input.sessionId ?? 'default',
      mode: input.mode ?? 'rated',
      state: 'FINALIZED',
      outcome: input.outcome,
      startedAt: input.startedAt ?? finishedAt,
      finishedAt,
      movesUci: input.movesUci ?? [],
      wrongMoveCount: input.wrongMoveCount ?? 0,
      hintCount: input.hintCount ?? 0,
      solutionRevealed: Boolean(input.solutionRevealed),
      independentFirstCorrect:
        input.outcome === 'SOLVED' &&
        (input.wrongMoveCount ?? 0) === 0 &&
        (input.hintCount ?? 0) === 0 &&
        !input.solutionRevealed,
      activeDurationMs: input.activeDurationMs,
      ratingPolicyVersion: RATING_POLICY_VERSION,
      ratingDelta: 0,
      ratedEligible: false,
    }
    return {
      alreadyFinalized: false,
      attempt,
      progress: emptyProgress(input.puzzleId, profileId),
      ratingBefore: 1200,
      ratingAfter: 1200,
      ratingDelta: 0,
    }
  }

  migrateLegacyPuzzleState(s)

  const attemptKey = ATTEMPT_PREFIX_V2 + input.attemptId
  const existing = readJson<PuzzleAttempt | null>(s, attemptKey, null)
  const ledger = loadRatingLedger(s)
  const progressMap = loadAllProgress(s)
  const currentRating = loadPuzzleRating(s)

  // Strict exactly-once guard
  if (existing && existing.state === 'FINALIZED') {
    const existingLedger = ledger[input.attemptId]
    return {
      alreadyFinalized: true,
      attempt: existing,
      progress: progressMap[existing.puzzleId] ?? emptyProgress(existing.puzzleId, profileId),
      ratingBefore: existingLedger?.ratingBefore ?? currentRating,
      ratingAfter: existingLedger?.ratingAfter ?? currentRating,
      ratingDelta: existingLedger?.delta ?? 0,
    }
  }

  const wrongMoveCount = Math.max(0, input.wrongMoveCount ?? 0)
  const hintCount = Math.max(0, input.hintCount ?? 0)
  const solutionRevealed = Boolean(input.solutionRevealed) || input.outcome === 'REVEALED'

  // Enforce independence rule: wrong moves, hints, or reveal downgrade SOLVED -> ASSISTED
  let finalOutcome: AttemptOutcome = input.outcome
  if (finalOutcome === 'SOLVED' && (wrongMoveCount > 0 || hintCount > 0 || solutionRevealed)) {
    finalOutcome = 'ASSISTED'
  }
  const independentFirstCorrect =
    finalOutcome === 'SOLVED' && wrongMoveCount === 0 && hintCount === 0 && !solutionRevealed

  const prevProgress = progressMap[input.puzzleId] ?? emptyProgress(input.puzzleId, profileId)
  const mode = input.mode ?? 'rated'
  const isRatedMode = input.isRatedMode ?? mode === 'rated'
  const isProvisional = Boolean(input.isProvisional)

  // Rating policy v2-independent-first:
  // - Never rate provisional/generated puzzles.
  // - Never double-rate previously independently solved puzzles.
  // - SKIPPED and ABANDONED do not silently penalize rating.
  // - ASSISTED only penalizes if a prior mistake hasn't already been recorded in ledger for this attempt.
  const hasLedgerKey = Object.hasOwn(ledger, input.attemptId)
  const puzzleRating = input.puzzleRating ?? 1200
  const ratingBefore = currentRating
  let ratedEligible = false
  let ratingAfter = currentRating
  let ratingDelta = 0

  if (!hasLedgerKey && isRatedMode && !isProvisional && !prevProgress.everSolvedIndependently) {
    if (finalOutcome === 'SOLVED' && independentFirstCorrect) {
      ratedEligible = true
      ratingAfter = computeNextRating(currentRating, true, puzzleRating)
      ratingDelta = ratingAfter - ratingBefore
    } else if (finalOutcome === 'FAILED' || finalOutcome === 'REVEALED' || finalOutcome === 'ASSISTED') {
      ratedEligible = true
      ratingAfter = computeNextRating(currentRating, false, puzzleRating)
      ratingDelta = ratingAfter - ratingBefore
    }
  }

  const attempt: PuzzleAttempt = {
    attemptId: input.attemptId,
    profileId,
    puzzleId: input.puzzleId,
    contentVersion: input.contentVersion ?? '1',
    sessionId: input.sessionId ?? 'default',
    mode,
    state: 'FINALIZED',
    outcome: finalOutcome,
    startedAt: input.startedAt ?? finishedAt,
    finishedAt,
    movesUci: input.movesUci ?? [],
    wrongMoveCount,
    hintCount,
    solutionRevealed,
    independentFirstCorrect,
    activeDurationMs: input.activeDurationMs,
    ratingPolicyVersion: RATING_POLICY_VERSION,
    ratingDelta,
    ratedEligible,
  }

  // Persist attempt record first using its unique key
  writeJson(s, attemptKey, attempt)

  // Persist idempotent rating ledger entry if eligible
  if (ratedEligible) {
    ledger[input.attemptId] = {
      attemptId: input.attemptId,
      puzzleId: input.puzzleId,
      mode,
      ratingPolicyVersion: RATING_POLICY_VERSION,
      ratingBefore,
      ratingAfter,
      delta: ratingDelta,
      at: finishedAt,
    }
    writeJson(s, LEDGER_KEY_V2, ledger)
    s.setItem(RATING_KEY_V1, String(ratingAfter))
  }

  // Update sparse progress projection
  const allAttempts = loadFinalizedAttempts(s)
  const solvedDays = collectDistinctSolvedDays(input.puzzleId, allAttempts)
  const nextProgress = applyAttemptToProgress(prevProgress, attempt, solvedDays)
  progressMap[input.puzzleId] = nextProgress
  writeJson(s, PROGRESS_KEY_V2, progressMap)

  // Legacy v1 compatibility sync (without duplicating daily goal entries)
  if (finalOutcome === 'SOLVED' && independentFirstCorrect) {
    addToIdSet(s, SOLVED_KEY_V1, input.puzzleId)
    saveAttempt({ id: input.attemptId, puzzleId: input.puzzleId, at: now, solved: true }, s)
  } else if (finalOutcome === 'FAILED' || finalOutcome === 'REVEALED' || finalOutcome === 'ASSISTED') {
    addToIdSet(s, FAILED_KEY_V1, input.puzzleId)
    saveAttempt({ id: input.attemptId, puzzleId: input.puzzleId, at: now, solved: false }, s)
  }

  return {
    alreadyFinalized: false,
    attempt,
    progress: nextProgress,
    ratingBefore,
    ratingAfter,
    ratingDelta,
  }
}

/**
 * Toggles favorite independently of attempt history, solved status, or mastery.
 */
export function toggleProgressFavorite(puzzleId: string, storage?: Storage): {
  isFavorite: boolean
  favorites: Set<string>
} {
  const s = safeStorage(storage)
  if (!s) return { isFavorite: false, favorites: new Set() }
  migrateLegacyPuzzleState(s)

  const favSet = new Set(readIdArray(s, FAVORITES_KEY_V1))
  const isFavorite = !favSet.has(puzzleId)
  if (isFavorite) favSet.add(puzzleId)
  else favSet.delete(puzzleId)
  writeJson(s, FAVORITES_KEY_V1, [...favSet])

  const progressMap = loadAllProgress(s)
  const prev = progressMap[puzzleId] ?? emptyProgress(puzzleId)
  progressMap[puzzleId] = {
    ...prev,
    isFavorite,
    revision: prev.revision + 1,
  }
  writeJson(s, PROGRESS_KEY_V2, progressMap)

  return { isFavorite, favorites: favSet }
}

/**
 * Rebuilds the sparse progress projection from finalized v2 attempts, favorites,
 * and preserved legacy v1 baseline sets (useful for recovery/audits).
 */
export function rebuildProgressFromAttempts(storage?: Storage): Record<string, PuzzleProgress> {
  const s = safeStorage(storage)
  if (!s) return {}

  const rebuilt: Record<string, PuzzleProgress> = {}
  const solvedDaysByPuzzle = new Map<string, Set<string>>()

  const ensure = (id: string): PuzzleProgress => {
    if (!rebuilt[id]) rebuilt[id] = emptyProgress(id)
    return rebuilt[id]
  }

  const v2Attempts = loadFinalizedAttempts(s).sort((a, b) =>
    (a.finishedAt ?? a.startedAt).localeCompare(b.finishedAt ?? b.startedAt),
  )
  const v2Ids = new Set(v2Attempts.map((a) => a.attemptId))

  // 1) Replay finalized v2 attempts in chronological order (authoritative log).
  const v2CoveredSolved = new Set<string>()
  const v2CoveredFailed = new Set<string>()
  for (const att of v2Attempts) {
    const days = solvedDaysByPuzzle.get(att.puzzleId) ?? new Set<string>()
    solvedDaysByPuzzle.set(att.puzzleId, days)
    rebuilt[att.puzzleId] = applyAttemptToProgress(ensure(att.puzzleId), att, days)
    if (att.outcome === 'SOLVED' && att.independentFirstCorrect) v2CoveredSolved.add(att.puzzleId)
    if (att.outcome === 'FAILED' || att.outcome === 'REVEALED' || att.outcome === 'ASSISTED') {
      v2CoveredFailed.add(att.puzzleId)
    }
  }

  // 2) Replay legacy v1 attempts that do NOT already exist as v2 attempts
  const legacyAttempts = loadAttempts(s)
    .filter((a) => !v2Ids.has(a.id))
    .sort((a, b) => a.at - b.at)

  for (const att of legacyAttempts) {
    const p = ensure(att.puzzleId)
    const iso = new Date(att.at).toISOString()
    p.attempts += 1
    p.lastAttemptAt = iso
    if (att.solved) {
      p.everSolvedIndependently = true
      p.independentSolves += 1
      p.firstSolvedAt ??= iso
      p.lastSolvedAt = iso
      p.latestOutcome = 'SOLVED'
      if (p.masteryState === 'NEW') p.masteryState = 'LEARNING'
      v2CoveredSolved.add(att.puzzleId)
    } else {
      p.failedAttempts += 1
      p.latestOutcome = 'FAILED'
      p.masteryState = p.everSolvedIndependently ? 'REVIEW' : 'LEARNING'
      v2CoveredFailed.add(att.puzzleId)
    }
    p.revision += 1
  }

  // 3) Backfill legacy v1 solved/failed IDs ONLY if not already covered by attempts
  for (const id of readIdArray(s, SOLVED_KEY_V1)) {
    if (v2CoveredSolved.has(id)) continue
    const p = ensure(id)
    if (!p.everSolvedIndependently) {
      p.everSolvedIndependently = true
      p.independentSolves = Math.max(1, p.independentSolves)
      p.attempts = Math.max(1, p.attempts)
      p.latestOutcome ??= 'SOLVED'
      if (p.masteryState === 'NEW') p.masteryState = 'LEARNING'
      p.revision += 1
    }
  }
  for (const id of readIdArray(s, FAILED_KEY_V1)) {
    if (v2CoveredFailed.has(id)) continue
    const p = ensure(id)
    if (p.failedAttempts === 0) {
      p.failedAttempts = 1
      p.attempts = Math.max(p.attempts, p.everSolvedIndependently ? p.attempts : 1)
      if (!p.everSolvedIndependently) {
        p.latestOutcome ??= 'FAILED'
        p.masteryState = 'LEARNING'
      }
      p.revision += 1
    }
  }

  // Reapply independent favorites
  for (const id of readIdArray(s, FAVORITES_KEY_V1)) {
    const p = ensure(id)
    p.isFavorite = true
    p.revision += 1
  }

  writeJson(s, PROGRESS_KEY_V2, rebuilt)
  return rebuilt
}

export function deriveLearnerSetsFromProgress(storage?: Storage): {
  favorites: Set<string>
  solved: Set<string>
  failed: Set<string>
  attempted: Set<string>
  mastered: Set<string>
} {
  const s = safeStorage(storage)
  if (!s) {
    return {
      favorites: new Set(),
      solved: new Set(),
      failed: new Set(),
      attempted: new Set(),
      mastered: new Set(),
    }
  }
  migrateLegacyPuzzleState(s)
  const map = loadAllProgress(s)
  const favorites = new Set<string>()
  const solved = new Set<string>()
  const failed = new Set<string>()
  const attempted = new Set<string>()
  const mastered = new Set<string>()

  for (const [id, p] of Object.entries(map)) {
    if (p.isFavorite) favorites.add(id)
    if (p.everSolvedIndependently) solved.add(id)
    if (p.failedAttempts > 0 || p.latestOutcome === 'FAILED' || p.latestOutcome === 'REVEALED') failed.add(id)
    if (p.attempts > 0) attempted.add(id)
    if (p.masteryState === 'MASTERED') mastered.add(id)
  }
  return { favorites, solved, failed, attempted, mastered }
}

export interface DailyPuzzleSummary {
  dayKey: string
  dailyGoal: number
  uniqueSolvedToday: number
  uniqueIndependentToday: number
  attemptsToday: number
  goalReached: boolean
  totalAttemptsAllTime: number
  uniqueSolvedAllTime: number
  uniqueAttemptedAllTime: number
  masteredAllTime: number
}

export function localDayKey(timestamp: number = Date.now()): string {
  const d = new Date(timestamp)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function getPuzzleAttemptHistory(puzzleId: string, storage?: Storage): PuzzleAttempt[] {
  const s = safeStorage(storage)
  if (!s || !puzzleId) return []
  return loadFinalizedAttempts(s)
    .filter((att) => att.puzzleId === puzzleId)
    .sort((a, b) => (b.finishedAt ?? b.startedAt).localeCompare(a.finishedAt ?? a.startedAt))
}

export function computeDailyPuzzleSummary(now = Date.now(), storage?: Storage): DailyPuzzleSummary {
  const s = safeStorage(storage)
  const today = localDayKey(now)
  if (!s) {
    return {
      dayKey: today,
      dailyGoal,
      uniqueSolvedToday: 0,
      uniqueIndependentToday: 0,
      attemptsToday: 0,
      goalReached: false,
      totalAttemptsAllTime: 0,
      uniqueSolvedAllTime: 0,
      uniqueAttemptedAllTime: 0,
      masteredAllTime: 0,
    }
  }

  migrateLegacyPuzzleState(s)
  const v2Attempts = loadFinalizedAttempts(s)
  const seenAttemptIds = new Set<string>()
  const uniqueSolvedSet = new Set<string>()
  const uniqueIndepSet = new Set<string>()
  let attemptsToday = 0

  for (const att of v2Attempts) {
    if (seenAttemptIds.has(att.attemptId)) continue
    seenAttemptIds.add(att.attemptId)
    const day = dayKeyFromIso(att.finishedAt ?? att.startedAt)
    if (day !== today) continue
    if (att.outcome === 'ABANDONED') continue
    attemptsToday += 1
    if (att.outcome === 'SOLVED' || att.outcome === 'ASSISTED') {
      uniqueSolvedSet.add(att.puzzleId)
    }
    if (att.outcome === 'SOLVED') {
      uniqueIndepSet.add(att.puzzleId)
    }
  }

  // Include legacy v1 attempts only when not already represented in v2
  for (const leg of loadAttempts(s)) {
    if (seenAttemptIds.has(leg.id)) continue
    seenAttemptIds.add(leg.id)
    if (localDayKey(leg.at) !== today) continue
    attemptsToday += 1
    if (leg.solved) {
      uniqueSolvedSet.add(leg.puzzleId)
      uniqueIndepSet.add(leg.puzzleId)
    }
  }

  const progressMap = loadAllProgress(s)
  let uniqueSolvedAllTime = 0
  let uniqueAttemptedAllTime = 0
  let masteredAllTime = 0
  for (const p of Object.values(progressMap)) {
    if (p.everSolvedIndependently) uniqueSolvedAllTime += 1
    if (p.attempts > 0) uniqueAttemptedAllTime += 1
    if (p.masteryState === 'MASTERED') masteredAllTime += 1
  }

  const uniqueSolvedToday = uniqueSolvedSet.size
  return {
    dayKey: today,
    dailyGoal,
    uniqueSolvedToday,
    uniqueIndependentToday: uniqueIndepSet.size,
    attemptsToday,
    goalReached: uniqueSolvedToday >= dailyGoal,
    totalAttemptsAllTime: seenAttemptIds.size,
    uniqueSolvedAllTime,
    uniqueAttemptedAllTime,
    masteredAllTime,
  }
}

export function formatDailyGoalText(summary: DailyPuzzleSummary, lang: 'vi' | 'en'): string {
  if (summary.goalReached) {
    return lang === 'vi'
      ? `Đã đạt mục tiêu ${summary.dailyGoal}/${summary.dailyGoal} · ${summary.uniqueSolvedToday} câu duy nhất hôm nay (${summary.attemptsToday} lượt)`
      : `Goal reached ${summary.dailyGoal}/${summary.dailyGoal} · ${summary.uniqueSolvedToday} unique today (${summary.attemptsToday} attempts)`
  }
  return lang === 'vi'
    ? `${summary.uniqueSolvedToday}/${summary.dailyGoal} câu duy nhất hôm nay (${summary.attemptsToday} lượt)`
    : `${summary.uniqueSolvedToday}/${summary.dailyGoal} unique today (${summary.attemptsToday} attempts)`
}
