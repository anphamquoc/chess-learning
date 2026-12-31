import { describe, expect, it } from 'vitest'
import type { PackPuzzle } from './puzzlePack'
import {
  DEFAULT_TRAINING_FILTERS,
  countActiveFilters,
  filterPuzzles,
  loadTrainingFilters,
  pickNextFromFiltered,
  saveTrainingFilters,
} from './trainingFilters'
import type { LearnerFilterState, TrainingFilters } from './trainingFilters'

const samplePool: PackPuzzle[] = [
  { id: 'p1', title: 'P1', theme: 'Back rank', themes: ['Back rank', 'Mate in 1'], fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', line: [{ from: 'a1', to: 'a8' }], rating: 800, goal: 'mate' },
  { id: 'p2', title: 'P2', theme: 'Knight fork', themes: ['Knight fork'], fen: '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1', line: [{ from: 'e4', to: 'f6' }], rating: 1200, goal: 'move' },
  { id: 'p3', title: 'P3', theme: 'Mate in 2', themes: ['Mate in 2', 'Back rank'], fen: '6k1/8/8/8/8/R7/1R6/6K1 w - - 0 1', line: [{ from: 'b2', to: 'b7' }, { from: 'g8', to: 'f8' }, { from: 'a3', to: 'a8' }], rating: 1600, goal: 'mate' },
]

const emptyState: LearnerFilterState = {
  favorites: new Set(['p2']),
  solved: new Set(['p1']),
  failed: new Set(['p3']),
}

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => {
      map.delete(k)
    },
    setItem: (k, v) => {
      map.set(k, v)
    },
  }
}

describe('trainingFilters model', () => {
  it('supports mutually exclusive rating modes and rejects inverted ranges', () => {
    const ranged = filterPuzzles(samplePool, { ...DEFAULT_TRAINING_FILTERS, rating: { kind: 'range', min: 1000, max: 1400 } }, emptyState)
    expect(ranged.map((p) => p.id)).toEqual(['p2'])

    const inverted = filterPuzzles(samplePool, { ...DEFAULT_TRAINING_FILTERS, rating: { kind: 'range', min: 1500, max: 1000 } }, emptyState)
    expect(inverted).toEqual([])
    expect(pickNextFromFiltered(inverted, 1200, { kind: 'adaptive' }, new Set())).toBeNull()
  })

  it('supports ANY (OR) and ALL (AND) multi-theme matching without duplicate counting', () => {
    const anyMatch = filterPuzzles(samplePool, { ...DEFAULT_TRAINING_FILTERS, themeIds: ['Back rank', 'Mate in 1'], themeMatch: 'any' }, emptyState)
    expect(anyMatch.map((p) => p.id)).toEqual(['p1', 'p3'])

    const allMatch = filterPuzzles(samplePool, { ...DEFAULT_TRAINING_FILTERS, themeIds: ['Back rank', 'Mate in 1'], themeMatch: 'all' }, emptyState)
    expect(allMatch.map((p) => p.id)).toEqual(['p1'])
  })

  it('counts only non-default filter dimensions and persists committed filters', () => {
    expect(countActiveFilters(DEFAULT_TRAINING_FILTERS)).toBe(0)
    const custom: TrainingFilters = {
      rating: { kind: 'relative', offset: 200 },
      themeIds: ['Knight fork'],
      themeMatch: 'any',
      status: 'favorite',
      lengthFilter: 'one',
    }
    expect(countActiveFilters(custom)).toBe(4)

    const store = memoryStorage()
    saveTrainingFilters(custom, store)
    expect(loadTrainingFilters(store)).toEqual(custom)
  })

  it('excludes Survival/SRS-seen puzzles from Unseen filter and never lets SRS priority override Unseen', () => {
    const stateWithSrs: LearnerFilterState = {
      favorites: new Set(),
      solved: new Set(['p1']),
      failed: new Set(),
      attempted: new Set(['p1']),
      srsSeenIds: new Set(['p2']),
    }

    const unseen = filterPuzzles(
      samplePool,
      { ...DEFAULT_TRAINING_FILTERS, status: 'unseen' },
      stateWithSrs,
    )
    expect(unseen.map((p) => p.id)).toEqual(['p3'])

    const incorrect = filterPuzzles(
      samplePool,
      { ...DEFAULT_TRAINING_FILTERS, status: 'incorrect' },
      stateWithSrs,
    )
    expect(incorrect.map((p) => p.id)).toEqual(['p2'])

    // Even if caller passes a due SRS id inside candidates, status='unseen' ignores SRS priority
    const picked = pickNextFromFiltered(
      [samplePool[1], samplePool[2]],
      1200,
      { kind: 'adaptive' },
      new Set(),
      new Set(['p2']),
      new Set(['p2']),
      'unseen',
    )
    expect(picked?.id).toBe('p3')
  })
})
