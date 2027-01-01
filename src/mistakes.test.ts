import { describe, expect, it } from 'vitest'
import { loadMistakes, reviewMistake, sanitizeMistakes, upsertMistake } from './mistakes'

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
})
