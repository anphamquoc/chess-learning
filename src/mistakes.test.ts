import { describe, expect, it } from 'vitest'
import {
  countMistakesForGame,
  deleteMistakesForGame,
  detachMistakesForGame,
  loadMistakes,
  reviewMistake,
  sanitizeMistakes,
  upsertMistake,
} from './mistakes'

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k)
    },
    setItem: (k: string, v: string) => {
      map.set(k, v)
    },
  }
}

describe('mistake library & SRS', () => {
  it('deduplicates mistakes by FEN and best move and schedules SRS intervals', () => {
    const store = memoryStorage()
    const now = 1_700_000_000_000
    const first = upsertMistake(
      { fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', bestMove: 'e2e4', source: 'review', lossCp: 180 },
      now,
      store,
    )
    const second = upsertMistake(
      { fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', bestMove: 'e2e4', source: 'review', lossCp: 200 },
      now,
      store,
    )
    expect(first.id).toBe(second.id)
    expect(loadMistakes(store)).toHaveLength(1)

    const good1 = reviewMistake(first.id, 'good', now, store)
    expect(good1?.intervalDays).toBe(1)
    const good2 = reviewMistake(first.id, 'good', now, store)
    expect(good2?.intervalDays).toBe(3)
    const again = reviewMistake(first.id, 'again', now, store)
    expect(again?.repetitions).toBe(0)
    expect(again?.mastered).toBe(false)
  })

  it('removes false-positive review mistakes for checkmate/best moves while keeping valid mistakes (GJ14-01)', () => {
    const store = memoryStorage()
    const now = 1_700_000_000_000
    // False positive: Qh4# delivering checkmate
    upsertMistake(
      {
        fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
        bestMove: 'd8h4',
        playedMove: 'd8h4',
        source: 'review',
        lossCp: 1000,
        label: 'Qh4# (blunder)',
      },
      now,
      store,
    )
    // Valid blunder: 2. g4 allowing mate in 1
    upsertMistake(
      {
        fen: 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2',
        bestMove: 'e2e3',
        playedMove: 'g2g4',
        source: 'review',
        lossCp: 935,
        label: 'g4 (blunder)',
      },
      now,
      store,
    )
    // Valid manual SRS item
    upsertMistake(
      {
        fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
        bestMove: 'a1a8',
        source: 'manual',
        lossCp: 900,
      },
      now,
      store,
    )

    const removed = sanitizeMistakes(store)
    expect(removed).toBe(1)
    const remaining = loadMistakes(store)
    expect(remaining).toHaveLength(2)
    expect(remaining.some((m) => m.playedMove === 'd8h4')).toBe(false)
    expect(remaining.some((m) => m.playedMove === 'g2g4')).toBe(true)
    expect(remaining.some((m) => m.source === 'manual')).toBe(true)
  })

  it('preserves SRS schedule on reanalysis dedup, links extra source games, and safely detaches or deletes on game removal (GJ-ENH-03)', () => {
    const store = memoryStorage()
    const now = 1_700_000_000_000
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2'
    const first = upsertMistake(
      { fen, bestMove: 'e2e3', playedMove: 'g2g4', source: 'review', sourceGameId: 'g1', sourceGameLabel: 'Game 1', sourcePly: 2, lossCp: 935 },
      now,
      store,
    )
    const scheduled = reviewMistake(first.id, 'good', now, store)!
    expect(scheduled.intervalDays).toBe(1)
    expect(scheduled.repetitions).toBe(1)

    // Reanalyzing from a second game must NOT reset schedule or duplicate cards
    const second = upsertMistake(
      { fen, bestMove: 'e2e3', playedMove: 'g2g4', source: 'review', sourceGameId: 'g2', sourceGameLabel: 'Game 2', sourcePly: 2, lossCp: 935 },
      now + 10_000,
      store,
    )
    expect(second.id).toBe(first.id)
    expect(second.intervalDays).toBe(1)
    expect(second.repetitions).toBe(1)
    expect(second.dueAt).toBe(scheduled.dueAt)
    expect(second.extraSourceGames).toEqual([{ gameId: 'g2', ply: 2 }])
    expect(countMistakesForGame('g1', store)).toBe(1)

    // Detach preserves standalone snapshot with schedule intact
    expect(detachMistakesForGame('g1', store)).toBe(1)
    expect(countMistakesForGame('g1', store)).toBe(0)
    const detached = loadMistakes(store)[0]
    expect(detached.sourceGameId).toBe('g2')
    expect(detached.detached).not.toBe(true)
    expect(detached.intervalDays).toBe(1)

    // Delete removes only matching linked review mistakes
    const m2 = upsertMistake(
      { fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', bestMove: 'a1a8', source: 'review', sourceGameId: 'g3', sourcePly: 0 },
      now,
      store,
    )
    expect(m2.sourceGameId).toBe('g3')
    expect(deleteMistakesForGame('g3', store)).toBe(1)
    expect(loadMistakes(store)).toHaveLength(1)
    expect(loadMistakes(store)[0].id).toBe(first.id)
  })

  it('keeps shared cards and their schedule when either linked game is removed', () => {
    const store = memoryStorage()
    const input = { fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', bestMove: 'e2e4', source: 'review' as const, sourcePly: 0 }
    const card = upsertMistake({ ...input, sourceGameId: 'first' }, 1000, store)
    const scheduled = reviewMistake(card.id, 'good', 1000, store)!
    upsertMistake({ ...input, sourceGameId: 'second' }, 2000, store)
    expect(countMistakesForGame('second', store)).toBe(1)
    expect(deleteMistakesForGame('first', store)).toBe(1)
    expect(countMistakesForGame('first', store)).toBe(0)
    expect(countMistakesForGame('second', store)).toBe(1)
    expect(loadMistakes(store)[0].dueAt).toBe(scheduled.dueAt)
    expect(deleteMistakesForGame('second', store)).toBe(1)
    expect(loadMistakes(store)).toHaveLength(0)
  })
})
