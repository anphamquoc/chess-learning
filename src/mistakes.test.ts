import { describe, expect, it } from 'vitest'
import { loadMistakes, reviewMistake, upsertMistake } from './mistakes'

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
})
