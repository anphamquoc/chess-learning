import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { adaptiveBotConfig, handicapPresets, updateAdaptiveElo } from './bots'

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

describe('bots & handicap presets', () => {
  it('defines only valid legal handicap FEN positions', () => {
    expect(handicapPresets.length).toBeGreaterThanOrEqual(6)
    for (const preset of handicapPresets) {
      const c = new Chess(preset.fen)
      expect(c.moves().length).toBeGreaterThan(0)
    }
  })

  it('adjusts adaptive Elo on wins and losses', () => {
    const store = memoryStorage()
    expect(updateAdaptiveElo('win', store)).toBe(1175)
    expect(updateAdaptiveElo('loss', store)).toBe(1115)
    const cfg = adaptiveBotConfig(1400)
    expect(cfg.skillLevel).toBeGreaterThanOrEqual(1)
    expect(cfg.skillLevel).toBeLessThanOrEqual(20)
  })
})
