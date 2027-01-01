import { loadMistakes } from './mistakes'
import {
  loadAllProgress,
  loadFinalizedAttempts,
  loadRatingLedger,
} from './puzzleLifecycle'
import type { PuzzleAttempt, PuzzleProgress, RatingLedgerEntry } from './puzzleLifecycle'
import type { PackPuzzle } from './puzzlePack'
import { loadChallengeHistory, loadRushHighScores } from './trainingData'
import type { RushMode } from './trainingData'

export interface GroupAccuracyRow {
  key: string
  attempts: number
  independentSolves: number
  assistedSolves: number
  failed: number
  rate: number | null
  avgDurationMs: number | null
}

export interface PuzzleAnalyticsSnapshot {
  installedUnique: number
  independentlySolvedInScope: number
  attemptedInScope: number
  seenInScope: number
  notSolvedInScope: number
  unseenInScope: number
  masteredInScope: number
  allTimeSolved: number
  allTimeAttempted: number
  dueSrsCount: number
  firstAttemptIndependentAccuracy: {
    rate: number | null
    independentFirstSolves: number
    eligibleFirstAttempts: number
  }
  hintRate: number | null
  revealRate: number | null
  skipRate: number | null
  byTheme: GroupAccuracyRow[]
  byRatingBand: GroupAccuracyRow[]
  bySource: GroupAccuracyRow[]
  ratingTrend: RatingLedgerEntry[]
  weakThemes: Array<{ theme: string; attempts: number; independentSolves: number; rate: number }>
  rushHighScores: Record<RushMode, number>
}

function ratingBandLabel(rating: number): string {
  if (rating < 1000) return '<1000'
  if (rating < 1400) return '1000–1399'
  if (rating < 1800) return '1400–1799'
  if (rating < 2200) return '1800–2199'
  return '2200+'
}

export function computePuzzleAnalytics(
  installedPool: readonly PackPuzzle[],
  options: {
    progressMap?: Record<string, PuzzleProgress>
    attempts?: PuzzleAttempt[]
    ledger?: Record<string, RatingLedgerEntry>
    storage?: Storage
    now?: number
  } = {},
): PuzzleAnalyticsSnapshot {
  const s = options.storage
  const now = options.now ?? Date.now()
  const progressMap = options.progressMap ?? loadAllProgress(s)
  const attempts = options.attempts ?? loadFinalizedAttempts(s)
  const ledger = options.ledger ?? loadRatingLedger(s)

  const installedById = new Map<string, PackPuzzle>()
  for (const p of installedPool) installedById.set(p.id, p)

  // Match Training's Unseen filter exactly by including cross-mode Survival/Rush/Streak/SRS IDs.
  const crossModeSeenIds = new Set<string>()
  let dueSrsCount = 0
  try {
    const mistakes = loadMistakes(s)
    for (const m of mistakes) {
      if (m.puzzleId) crossModeSeenIds.add(m.puzzleId)
      if (!m.mastered && m.dueAt <= now) dueSrsCount += 1
    }
  } catch {
    dueSrsCount = 0
  }
  try {
    for (const run of loadChallengeHistory(s)) {
      for (const pid of run.failedPuzzleIds) {
        if (pid) crossModeSeenIds.add(pid)
      }
    }
  } catch {
    // Ignore storage read errors.
  }

  let independentlySolvedInScope = 0
  let attemptedInScope = 0
  let seenInScope = 0
  let unseenInScope = 0
  let masteredInScope = 0

  for (const [id] of installedById) {
    const prog = progressMap[id]
    const seenInProgress = Boolean(
      prog && (prog.attempts > 0 || prog.everSolvedIndependently || prog.latestOutcome),
    )
    const isSeen = seenInProgress || crossModeSeenIds.has(id)
    if (!isSeen) {
      unseenInScope += 1
      continue
    }
    seenInScope += 1
    if ((prog?.attempts ?? 0) > 0 || crossModeSeenIds.has(id)) attemptedInScope += 1
    if (prog?.everSolvedIndependently) independentlySolvedInScope += 1
    if (prog?.masteryState === 'MASTERED') masteredInScope += 1
  }

  let allTimeSolved = 0
  const allTimeAttemptedIds = new Set<string>(crossModeSeenIds)
  for (const prog of Object.values(progressMap)) {
    if (prog.everSolvedIndependently) allTimeSolved += 1
    if (prog.attempts > 0) allTimeAttemptedIds.add(prog.puzzleId)
  }
  const allTimeAttempted = allTimeAttemptedIds.size

  // First-attempt independent accuracy (strict denominator: excludes ABANDONED & SKIPPED)
  const firstByPuzzle = new Map<string, PuzzleAttempt>()
  const chronological = [...attempts].sort((a, b) =>
    (a.finishedAt ?? a.startedAt).localeCompare(b.finishedAt ?? b.startedAt),
  )
  for (const att of chronological) {
    if (att.outcome === 'ABANDONED') continue
    if (!firstByPuzzle.has(att.puzzleId)) firstByPuzzle.set(att.puzzleId, att)
  }

  let eligibleFirstAttempts = 0
  let independentFirstSolves = 0
  let hintCountTotal = 0
  let revealCountTotal = 0
  let skipCountTotal = 0
  let nonAbandonedCount = 0

  const groupAgg = (map: Map<string, { attempts: number; indep: number; assisted: number; failed: number; durSum: number; durCount: number }>, key: string, att: PuzzleAttempt) => {
    const cur = map.get(key) ?? { attempts: 0, indep: 0, assisted: 0, failed: 0, durSum: 0, durCount: 0 }
    if (att.outcome !== 'ABANDONED' && att.outcome !== 'SKIPPED') {
      cur.attempts += 1
      if (att.outcome === 'SOLVED' && att.independentFirstCorrect) cur.indep += 1
      else if (att.outcome === 'ASSISTED') cur.assisted += 1
      else if (att.outcome === 'FAILED' || att.outcome === 'REVEALED') cur.failed += 1
    }
    if (typeof att.activeDurationMs === 'number' && att.activeDurationMs >= 0) {
      cur.durSum += att.activeDurationMs
      cur.durCount += 1
    }
    map.set(key, cur)
  }

  const themeMap = new Map<string, { attempts: number; indep: number; assisted: number; failed: number; durSum: number; durCount: number }>()
  const bandMap = new Map<string, { attempts: number; indep: number; assisted: number; failed: number; durSum: number; durCount: number }>()
  const sourceMap = new Map<string, { attempts: number; indep: number; assisted: number; failed: number; durSum: number; durCount: number }>()

  for (const att of chronological) {
    if (att.outcome === 'ABANDONED') continue
    nonAbandonedCount += 1
    if (att.hintCount > 0) hintCountTotal += 1
    if (att.outcome === 'REVEALED' || att.solutionRevealed) revealCountTotal += 1
    if (att.outcome === 'SKIPPED') skipCountTotal += 1

    const meta = installedById.get(att.puzzleId)
    const themeKey = meta?.theme ?? 'Unknown'
    const bandKey = meta ? ratingBandLabel(meta.rating) : 'Unknown'
    const sourceKey = meta?.provisional ? 'generated (provisional)' : (meta?.source ?? 'historical')
    groupAgg(themeMap, themeKey, att)
    groupAgg(bandMap, bandKey, att)
    groupAgg(sourceMap, sourceKey, att)
  }

  for (const att of firstByPuzzle.values()) {
    if (att.outcome === 'SKIPPED' || att.outcome === 'ABANDONED') continue
    eligibleFirstAttempts += 1
    if (att.outcome === 'SOLVED' && att.independentFirstCorrect) {
      independentFirstSolves += 1
    }
  }

  const finalizeRows = (
    map: Map<string, { attempts: number; indep: number; assisted: number; failed: number; durSum: number; durCount: number }>,
  ): GroupAccuracyRow[] =>
    Array.from(map.entries())
      .map(([key, v]) => ({
        key,
        attempts: v.attempts,
        independentSolves: v.indep,
        assistedSolves: v.assisted,
        failed: v.failed,
        rate: v.attempts > 0 ? Math.round((v.indep / v.attempts) * 100) : null,
        avgDurationMs: v.durCount > 0 ? Math.round(v.durSum / v.durCount) : null,
      }))
      .sort((a, b) => b.attempts - a.attempts || a.key.localeCompare(b.key))

  const byTheme = finalizeRows(themeMap)
  const weakThemes = byTheme
    .filter((row) => row.key !== 'Unknown' && row.attempts >= 3 && row.rate !== null && row.rate < 70)
    .map((row) => ({
      theme: row.key,
      attempts: row.attempts,
      independentSolves: row.independentSolves,
      rate: row.rate!,
    }))
    .sort((a, b) => a.rate - b.rate)

  const ratingTrend = Object.values(ledger).sort((a, b) => a.at.localeCompare(b.at))

  return {
    installedUnique: installedById.size,
    independentlySolvedInScope,
    attemptedInScope,
    seenInScope,
    notSolvedInScope: Math.max(0, installedById.size - independentlySolvedInScope),
    unseenInScope,
    masteredInScope,
    allTimeSolved,
    allTimeAttempted,
    dueSrsCount,
    firstAttemptIndependentAccuracy: {
      rate: eligibleFirstAttempts > 0 ? Math.round((independentFirstSolves / eligibleFirstAttempts) * 100) : null,
      independentFirstSolves,
      eligibleFirstAttempts,
    },
    hintRate: nonAbandonedCount > 0 ? Math.round((hintCountTotal / nonAbandonedCount) * 100) : null,
    revealRate: nonAbandonedCount > 0 ? Math.round((revealCountTotal / nonAbandonedCount) * 100) : null,
    skipRate: nonAbandonedCount > 0 ? Math.round((skipCountTotal / nonAbandonedCount) * 100) : null,
    byTheme,
    byRatingBand: finalizeRows(bandMap),
    bySource: finalizeRows(sourceMap),
    ratingTrend,
    weakThemes,
    rushHighScores: loadRushHighScores(s),
  }
}
