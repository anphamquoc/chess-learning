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

export interface TrainingBackupPreview {
  schemaVersion: number
  exportedAt: string | null
  puzzleRating: number | null
  attemptsCount: number
  progressCount: number
  mistakesCount: number
  personalPuzzlesCount: number
  presetsCount: number
}

export function previewPersonalTrainingBackup(jsonText: string): TrainingBackupPreview {
  if (new TextEncoder().encode(jsonText).byteLength > MAX_TRAINING_BACKUP_BYTES) {
    throw new Error('Training backup exceeds 10 MB limit.')
  }
  const parsed = JSON.parse(jsonText) as Partial<PersonalTrainingBackup>
  if (!parsed || parsed.schemaVersion !== 1 || parsed.kind !== 'gambit-training-backup') {
    throw new Error('Unsupported or invalid training backup format.')
  }
  return {
    schemaVersion: parsed.schemaVersion,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
    puzzleRating: typeof parsed.puzzleRating === 'number' ? Math.round(parsed.puzzleRating) : null,
    attemptsCount: Array.isArray(parsed.attempts) ? parsed.attempts.length : 0,
    progressCount: parsed.progress && typeof parsed.progress === 'object' ? Object.keys(parsed.progress).length : 0,
    mistakesCount: Array.isArray(parsed.mistakes) ? parsed.mistakes.length : 0,
    personalPuzzlesCount: Array.isArray(parsed.personalPuzzles) ? parsed.personalPuzzles.length : 0,
    presetsCount: Array.isArray(parsed.presets) ? parsed.presets.length : 0,
  }
}

const TRAINING_PREFIXES = ['gambit-puzzle-attempts:v2:', 'gambit-training:v1:', 'gambit-mistakes:v1:']
const TRAINING_KEYS = [
  'gambit-puzzle-progress:v2',
  'gambit-rating-ledger:v2',
  'gambit-puzzle-favorites:v1',
  'gambit-puzzle-solved:v1',
  'gambit-puzzle-failed:v1',
  'gambit-rush-best:v1',
  'gambit-puzzle-rating:v1',
]

function isTrainingKey(key: string): boolean {
  return TRAINING_KEYS.includes(key) || TRAINING_PREFIXES.some((p) => key.startsWith(p))
}

function snapshotTrainingKeys(storage: Storage): Map<string, string> {
  const snap = new Map<string, string>()
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i)
    if (!key || !isTrainingKey(key)) continue
    const val = storage.getItem(key)
    if (val !== null) snap.set(key, val)
  }
  return snap
}

function restoreTrainingSnapshot(storage: Storage, snap: Map<string, string>): void {
  const existing: string[] = []
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i)
    if (key && isTrainingKey(key)) existing.push(key)
  }
  for (const key of existing) storage.removeItem(key)
  for (const [key, val] of snap) {
    try {
      storage.setItem(key, val)
    } catch {
      // Best-effort restore for remaining keys.
    }
  }
}

export async function importPersonalTrainingBackup(
  jsonText: string,
  storage: Storage = appStorage,
  options: { mode?: 'merge' | 'replace' } = {},
): Promise<{
  mode: 'merge' | 'replace'
  mergedAttempts: number
  mergedMistakes: number
  mergedPersonalPuzzles: number
  conflictsSkipped: number
}> {
  const mode = options.mode === 'replace' ? 'replace' : 'merge'
  if (new TextEncoder().encode(jsonText).byteLength > MAX_TRAINING_BACKUP_BYTES) {
    throw new Error('Training backup exceeds 10 MB limit.')
  }
  const parsed = JSON.parse(jsonText) as Partial<PersonalTrainingBackup>
  if (!parsed || parsed.schemaVersion !== 1 || parsed.kind !== 'gambit-training-backup') {
    throw new Error('Unsupported or invalid training backup format.')
  }

  const snapshot = snapshotTrainingKeys(storage)
  try {
    if (mode === 'replace') {
      const toRemove: string[] = []
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i)
        if (key && isTrainingKey(key)) toRemove.push(key)
      }
      for (const key of toRemove) storage.removeItem(key)
    }

    let mergedAttempts = 0
    let conflictsSkipped = 0
    for (const att of parsed.attempts ?? []) {
      if (!att || typeof att.attemptId !== 'string' || att.state !== 'FINALIZED') continue
      const key = `gambit-puzzle-attempts:v2:${att.attemptId}`
      if (mode === 'merge' && storage.getItem(key)) {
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

    // Merge mistakes (keep existing newer review in merge mode)
    let mergedMistakes = 0
    for (const m of parsed.mistakes ?? []) {
      if (!m || typeof m.id !== 'string' || typeof m.fen !== 'string' || typeof m.bestMove !== 'string') continue
      const key = `gambit-mistakes:v1:${m.id}`
      const existingRaw = storage.getItem(key)
      if (!existingRaw || mode === 'replace') {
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

    // Keep highest Rush scores per mode (or replace in replace mode)
    const curHigh = loadRushHighScores(storage)
    const incomingHigh = parsed.rushHighScores ?? { rush3: 0, rush5: 0, survival: 0, streak: 0 }
    storage.setItem(
      'gambit-rush-best:v1',
      JSON.stringify(
        mode === 'replace'
          ? {
              rush3: incomingHigh.rush3 || 0,
              rush5: incomingHigh.rush5 || 0,
              survival: incomingHigh.survival || 0,
              streak: incomingHigh.streak || 0,
            }
          : {
              rush3: Math.max(curHigh.rush3, incomingHigh.rush3 || 0),
              rush5: Math.max(curHigh.rush5, incomingHigh.rush5 || 0),
              survival: Math.max(curHigh.survival, incomingHigh.survival || 0),
              streak: Math.max(curHigh.streak, incomingHigh.streak || 0),
            },
      ),
    )

    if (typeof parsed.puzzleRating === 'number' && parsed.puzzleRating >= 400 && parsed.puzzleRating <= 3200) {
      if (mode === 'replace' || !storage.getItem('gambit-puzzle-rating:v1')) {
        storage.setItem('gambit-puzzle-rating:v1', String(Math.round(parsed.puzzleRating)))
      }
    }

    rebuildProgressFromAttempts(storage)
    return { mode, mergedAttempts, mergedMistakes, mergedPersonalPuzzles, conflictsSkipped }
  } catch (err) {
    restoreTrainingSnapshot(storage, snapshot)
    throw err
  }
}
