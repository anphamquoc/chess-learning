import type { PackPuzzle } from './puzzlePack'
import { appStorage } from './remoteStorage'

export type RelativeOffset = -400 | -200 | 0 | 200 | 400

export type RatingFilter =
  | { kind: 'adaptive' }
  | { kind: 'relative'; offset: RelativeOffset }
  | { kind: 'range'; min?: number; max?: number }

export type AttemptStatus = 'all' | 'unseen' | 'unsolved' | 'incorrect' | 'favorite' | 'completed'
export type LengthFilter = 'all' | 'one' | 'multi'
export type SourceFilter = 'all' | 'curated' | 'lichess' | 'generated' | 'personal'

export interface TrainingFilters {
  rating: RatingFilter
  themeIds: string[]
  themeMatch: 'any' | 'all'
  status: AttemptStatus
  lengthFilter: LengthFilter
  sourceFilter?: SourceFilter
}

export interface TrainingPreferences {
  hideTheme: boolean
  hideRating: boolean
  autoNext: boolean
}

export interface SavedTrainingPreset {
  id: string
  name: string
  filters: TrainingFilters
  createdAt: string
}

export interface WoodpeckerSet {
  id: string
  name: string
  puzzleIds: string[]
  cycle: number
  cursor: number
  cycleSolved: number
  createdAt: string
}

export interface LearnerFilterState {
  favorites: Set<string>
  solved: Set<string>
  failed: Set<string>
  attempted?: Set<string>
  srsSeenIds?: Set<string>
}

export const DEFAULT_TRAINING_FILTERS: TrainingFilters = {
  rating: { kind: 'adaptive' },
  themeIds: [],
  themeMatch: 'any',
  status: 'all',
  lengthFilter: 'all',
  sourceFilter: 'all',
}

export const DEFAULT_TRAINING_PREFERENCES: TrainingPreferences = {
  hideTheme: false,
  hideRating: false,
  autoNext: false,
}

const FILTERS_KEY = 'gambit-training-filters:v2'
const PREFS_KEY = 'gambit-training-prefs:v2'
const PRESETS_KEY = 'gambit-training-presets:v1'
const WOODPECKER_KEY = 'gambit-woodpecker-sets:v1'

export function puzzleThemeKeys(puzzle: PackPuzzle): string[] {
  const set = new Set<string>()
  if (puzzle.theme) set.add(puzzle.theme)
  if (Array.isArray(puzzle.themes)) {
    for (const th of puzzle.themes) {
      if (th) set.add(th)
    }
  }
  return Array.from(set)
}

export function isRatingRangeValid(rating: RatingFilter): boolean {
  if (rating.kind !== 'range') return true
  if (rating.min !== undefined && rating.max !== undefined) {
    return rating.min <= rating.max
  }
  return true
}

export function filterPuzzles(
  pool: readonly PackPuzzle[],
  filters: TrainingFilters,
  learnerState: LearnerFilterState,
): PackPuzzle[] {
  if (!isRatingRangeValid(filters.rating)) return []
  const attempted = learnerState.attempted ?? new Set<string>([...learnerState.solved, ...learnerState.failed])
  const srsSeen = learnerState.srsSeenIds ?? new Set<string>()

  return pool.filter((p) => {
    if (
      filters.status === 'unseen' &&
      (attempted.has(p.id) || learnerState.solved.has(p.id) || learnerState.failed.has(p.id) || srsSeen.has(p.id))
    ) {
      return false
    }
    if (filters.status === 'unsolved' && learnerState.solved.has(p.id)) return false
    if (filters.status === 'completed' && !learnerState.solved.has(p.id)) return false
    if (filters.status === 'favorite' && !learnerState.favorites.has(p.id)) return false
    if (filters.status === 'incorrect' && !learnerState.failed.has(p.id) && !srsSeen.has(p.id)) return false

    if (filters.lengthFilter === 'one' && p.line.length !== 1) return false
    if (filters.lengthFilter === 'multi' && p.line.length <= 1) return false

    if (filters.sourceFilter && filters.sourceFilter !== 'all') {
      const src = p.source ?? 'curated'
      if (src !== filters.sourceFilter) return false
    }

    if (filters.themeIds.length > 0) {
      const keys = puzzleThemeKeys(p)
      const matched =
        filters.themeMatch === 'all'
          ? filters.themeIds.every((id) => keys.includes(id))
          : filters.themeIds.some((id) => keys.includes(id))
      if (!matched) return false
    }

    if (filters.rating.kind === 'range') {
      if (filters.rating.min !== undefined && p.rating < filters.rating.min) return false
      if (filters.rating.max !== undefined && p.rating > filters.rating.max) return false
    }

    return true
  })
}

/**
 * Selects the next puzzle strictly from `filtered`.
 * Prefers unseen puzzles first when `preferredUnseenExclude` is provided,
 * and returns `null` when `filtered` is empty — never silently falls back to unrelated puzzles.
 */
export function pickNextFromFiltered(
  filtered: readonly PackPuzzle[],
  userRating: number,
  ratingFilter: RatingFilter,
  excludeIds: Set<string>,
  attemptedIds?: Set<string>,
  dueSrsIds?: Set<string>,
  statusFilter?: AttemptStatus,
): PackPuzzle | null {
  if (!filtered.length) return null
  const fresh = filtered.filter((p) => !excludeIds.has(p.id))
  const candidates = fresh.length ? fresh : filtered
  const dueSrs = statusFilter !== 'unseen' && dueSrsIds ? candidates.filter((p) => dueSrsIds.has(p.id)) : []
  const unseen = attemptedIds ? candidates.filter((p) => !attemptedIds.has(p.id)) : []
  const source = dueSrs.length ? dueSrs : unseen.length ? unseen : candidates

  if (ratingFilter.kind === 'adaptive') {
    return [...source].sort((a, b) => Math.abs(a.rating - userRating) - Math.abs(b.rating - userRating))[0]
  }
  if (ratingFilter.kind === 'relative') {
    const target = userRating + ratingFilter.offset
    return [...source].sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target))[0]
  }
  return source[Math.floor(Math.random() * source.length)]
}

/**
 * Counts active non-default filter dimensions (excludes display preferences like hideTheme).
 */
export function countActiveFilters(filters: TrainingFilters): number {
  let count = 0
  if (filters.rating.kind !== 'adaptive') count += 1
  if (filters.themeIds.length > 0) count += 1
  if (filters.status !== 'all') count += 1
  if (filters.lengthFilter !== 'all') count += 1
  if (filters.sourceFilter && filters.sourceFilter !== 'all') count += 1
  return count
}

export function normalizeTrainingFilters(raw: unknown): TrainingFilters {
  if (!raw || typeof raw !== 'object') return DEFAULT_TRAINING_FILTERS
  const obj = raw as Partial<TrainingFilters>
  let rating: RatingFilter = { kind: 'adaptive' }
  if (obj.rating && typeof obj.rating === 'object') {
    const r = obj.rating as RatingFilter
    if (r.kind === 'relative' && [-400, -200, 0, 200, 400].includes(r.offset)) {
      rating = { kind: 'relative', offset: r.offset }
    } else if (r.kind === 'range') {
      const min = typeof r.min === 'number' && Number.isFinite(r.min) ? Math.max(400, Math.min(3500, Math.round(r.min))) : undefined
      const max = typeof r.max === 'number' && Number.isFinite(r.max) ? Math.max(400, Math.min(3500, Math.round(r.max))) : undefined
      rating = { kind: 'range', ...(min !== undefined && { min }), ...(max !== undefined && { max }) }
    }
  }
  const themeIds = Array.isArray(obj.themeIds)
    ? Array.from(new Set(obj.themeIds.filter((x): x is string => typeof x === 'string' && x.length > 0)))
    : []
  const themeMatch: 'any' | 'all' = obj.themeMatch === 'all' ? 'all' : 'any'
  const status: AttemptStatus =
    obj.status === 'unseen' ||
    obj.status === 'unsolved' ||
    obj.status === 'incorrect' ||
    obj.status === 'favorite' ||
    obj.status === 'completed'
      ? obj.status
      : 'all'
  const lengthFilter: LengthFilter = obj.lengthFilter === 'one' || obj.lengthFilter === 'multi' ? obj.lengthFilter : 'all'
  const sourceFilter: SourceFilter | undefined =
    obj.sourceFilter === 'curated' ||
    obj.sourceFilter === 'lichess' ||
    obj.sourceFilter === 'generated' ||
    obj.sourceFilter === 'personal'
      ? obj.sourceFilter
      : undefined
  return { rating, themeIds, themeMatch, status, lengthFilter, ...(sourceFilter ? { sourceFilter } : {}) }
}

export function loadTrainingFilters(storage: Storage = appStorage): TrainingFilters {
  try {
    const raw = storage.getItem(FILTERS_KEY)
    return raw ? normalizeTrainingFilters(JSON.parse(raw)) : DEFAULT_TRAINING_FILTERS
  } catch {
    return DEFAULT_TRAINING_FILTERS
  }
}

export function saveTrainingFilters(filters: TrainingFilters, storage: Storage = appStorage): void {
  try {
    storage.setItem(FILTERS_KEY, JSON.stringify(filters))
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadTrainingPreferences(storage: Storage = appStorage): TrainingPreferences {
  try {
    const raw = storage.getItem(PREFS_KEY)
    if (!raw) return DEFAULT_TRAINING_PREFERENCES
    const obj = JSON.parse(raw) as Partial<TrainingPreferences>
    return {
      hideTheme: obj.hideTheme === true,
      hideRating: obj.hideRating === true,
      autoNext: obj.autoNext === true,
    }
  } catch {
    return DEFAULT_TRAINING_PREFERENCES
  }
}

export function saveTrainingPreferences(prefs: TrainingPreferences, storage: Storage = appStorage): void {
  try {
    storage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadSavedPresets(storage: Storage = appStorage): SavedTrainingPreset[] {
  try {
    const raw = storage.getItem(PRESETS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedTrainingPreset[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveTrainingPreset(name: string, filters: TrainingFilters, storage: Storage = appStorage): SavedTrainingPreset[] {
  const existing = loadSavedPresets(storage)
  const preset: SavedTrainingPreset = {
    id: `preset-${Date.now().toString(36)}`,
    name: name.trim().slice(0, 48) || 'Preset',
    filters: normalizeTrainingFilters(filters),
    createdAt: new Date().toISOString(),
  }
  const next = [preset, ...existing].slice(0, 20)
  try {
    storage.setItem(PRESETS_KEY, JSON.stringify(next))
  } catch {
    // Ignore quota errors.
  }
  return next
}

export function deleteTrainingPreset(id: string, storage: Storage = appStorage): SavedTrainingPreset[] {
  const next = loadSavedPresets(storage).filter((p) => p.id !== id)
  try {
    storage.setItem(PRESETS_KEY, JSON.stringify(next))
  } catch {
    // Ignore quota errors.
  }
  return next
}

export function loadWoodpeckerSets(storage: Storage = appStorage): WoodpeckerSet[] {
  try {
    const raw = storage.getItem(WOODPECKER_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as WoodpeckerSet[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveWoodpeckerSets(sets: WoodpeckerSet[], storage: Storage = appStorage): void {
  try {
    storage.setItem(WOODPECKER_KEY, JSON.stringify(sets.slice(0, 10)))
  } catch {
    // Ignore quota errors.
  }
}
