import { loadMistakes } from './mistakes'
import type { MistakeItem } from './mistakes'
import {
  loadAllProgress,
  loadFinalizedAttempts,
  loadRatingLedger,
  rebuildProgressFromAttempts,
} from './puzzleLifecycle'
import type { PuzzleAttempt, PuzzleProgress, RatingLedgerEntry } from './puzzleLifecycle'
import type { PackPuzzle } from './puzzlePack'
import { loadInstalledPacks, loadPersonalPuzzles, pinPersonalPuzzle } from './puzzleStore'
import type { InstalledPackRecord } from './puzzleStore'
import { loadPuzzleRating, loadRushHighScores } from './trainingData'
import type { RushMode } from './trainingData'
import { loadSavedPresets } from './trainingFilters'
import type { SavedTrainingPreset } from './trainingFilters'
import { appStorage } from './remoteStorage'

const LAST_BACKUP_KEY = 'gambit-training-last-backup:v1'
const MAX_TRAINING_BACKUP_BYTES = 10_000_000

export interface PersonalTrainingBackup {
  schemaVersion: 1
  kind: 'gambit-training-backup'
  exportedAt: string
  puzzleRating: number
  rushHighScores: Record<RushMode, number>
  attempts: PuzzleAttempt[]
  progress: Record<string, PuzzleProgress>
  ratingLedger: Record<string, RatingLedgerEntry>
  mistakes: MistakeItem[]
  personalPuzzles: PackPuzzle[]
  presets: SavedTrainingPreset[]
  installedPackRefs: Array<Pick<InstalledPackRecord, 'id' | 'releaseId' | 'name' | 'uniqueCount'>>
}

export function loadLastBackupAt(storage: Storage = appStorage): string | null {
  try {
    return storage.getItem(LAST_BACKUP_KEY)
  } catch {
    return null
  }
}

export async function exportPersonalTrainingBackup(storage: Storage = appStorage): Promise<PersonalTrainingBackup> {
  const exportedAt = new Date().toISOString()
  const [personalPuzzles, installedPacks] = await Promise.all([loadPersonalPuzzles(), loadInstalledPacks()])
  const backup: PersonalTrainingBackup = {
    schemaVersion: 1,
    kind: 'gambit-training-backup',
    exportedAt,
    puzzleRating: loadPuzzleRating(storage),
    rushHighScores: loadRushHighScores(storage),
    attempts: loadFinalizedAttempts(storage),
    progress: loadAllProgress(storage),
    ratingLedger: loadRatingLedger(storage),
    mistakes: loadMistakes(storage),
    personalPuzzles,
    presets: loadSavedPresets(storage),
    installedPackRefs: installedPacks.map((p) => ({
      id: p.id,
      releaseId: p.releaseId,
      name: p.name,
      uniqueCount: p.uniqueCount,
    })),
  }
  try {
    storage.setItem(LAST_BACKUP_KEY, exportedAt)
  } catch {
    // Ignore quota errors.
  }
  return backup
}

export async function importPersonalTrainingBackup(
  jsonText: string,
  storage: Storage = appStorage,
): Promise<{
  mergedAttempts: number
  mergedMistakes: number
  mergedPersonalPuzzles: number
  conflictsSkipped: number
}> {
  if (new TextEncoder().encode(jsonText).byteLength > MAX_TRAINING_BACKUP_BYTES) {
    throw new Error('Training backup exceeds 10 MB limit.')
  }
  const parsed = JSON.parse(jsonText) as Partial<PersonalTrainingBackup>
  if (!parsed || parsed.schemaVersion !== 1 || parsed.kind !== 'gambit-training-backup') {
    throw new Error('Unsupported or invalid training backup format.')
  }

  let mergedAttempts = 0
  let conflictsSkipped = 0
  for (const att of parsed.attempts ?? []) {
    if (!att || typeof att.attemptId !== 'string' || att.state !== 'FINALIZED') continue
    const key = `gambit-puzzle-attempts:v2:${att.attemptId}`
    if (storage.getItem(key)) {
      conflictsSkipped += 1
      continue
    }
    storage.setItem(key, JSON.stringify(att))
    mergedAttempts += 1
  }

  // Merge rating ledger idempotently by attemptId
  const ledger = loadRatingLedger(storage)
  for (const [attemptId, entry] of Object.entries(parsed.ratingLedger ?? {})) {
    if (!Object.hasOwn(ledger, attemptId) && entry && typeof entry.delta === 'number') {
      ledger[attemptId] = entry
    }
  }
  storage.setItem('gambit-rating-ledger:v2', JSON.stringify(ledger))

  // Merge favorites non-destructively
  const favRaw = storage.getItem('gambit-puzzle-favorites:v1')
  const favSet = new Set<string>(favRaw ? (JSON.parse(favRaw) as string[]) : [])
  for (const [pid, prog] of Object.entries(parsed.progress ?? {})) {
    if (prog?.isFavorite) favSet.add(pid)
  }
  storage.setItem('gambit-puzzle-favorites:v1', JSON.stringify([...favSet]))

  // Merge mistakes (keep existing newer review)
  let mergedMistakes = 0
  for (const m of parsed.mistakes ?? []) {
    if (!m || typeof m.id !== 'string' || typeof m.fen !== 'string' || typeof m.bestMove !== 'string') continue
    const key = `gambit-mistakes:v1:${m.id}`
    const existingRaw = storage.getItem(key)
    if (!existingRaw) {
      storage.setItem(key, JSON.stringify(m))
      mergedMistakes += 1
    } else {
      const existing = JSON.parse(existingRaw) as MistakeItem
      if ((m.lastReviewedAt ?? 0) > (existing.lastReviewedAt ?? 0)) {
        storage.setItem(key, JSON.stringify(m))
        mergedMistakes += 1
      }
    }
  }

  // Restore personal/generated puzzles into protected store
  let mergedPersonalPuzzles = 0
  for (const p of parsed.personalPuzzles ?? []) {
    if (p && typeof p.id === 'string' && typeof p.fen === 'string') {
      await pinPersonalPuzzle(p)
      mergedPersonalPuzzles += 1
    }
  }

  // Keep highest Rush scores per mode
  const curHigh = loadRushHighScores(storage)
  const incomingHigh = parsed.rushHighScores ?? { rush3: 0, rush5: 0, survival: 0, streak: 0 }
  storage.setItem(
    'gambit-rush-best:v1',
    JSON.stringify({
      rush3: Math.max(curHigh.rush3, incomingHigh.rush3 || 0),
      rush5: Math.max(curHigh.rush5, incomingHigh.rush5 || 0),
      survival: Math.max(curHigh.survival, incomingHigh.survival || 0),
      streak: Math.max(curHigh.streak, incomingHigh.streak || 0),
    }),
  )

  if (typeof parsed.puzzleRating === 'number' && parsed.puzzleRating >= 400 && parsed.puzzleRating <= 3200) {
    if (!storage.getItem('gambit-puzzle-rating:v1')) {
      storage.setItem('gambit-puzzle-rating:v1', String(Math.round(parsed.puzzleRating)))
    }
  }

  rebuildProgressFromAttempts(storage)
  return { mergedAttempts, mergedMistakes, mergedPersonalPuzzles, conflictsSkipped }
}
