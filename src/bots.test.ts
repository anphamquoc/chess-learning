import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { adaptiveBotConfig, getBotById, handicapPresets, selectPersonalityMove, updateAdaptiveElo } from './bots'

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

  it('selects distinct legal moves based on bot personality', () => {
    // Position where White can castle kingside (quiet) or check on b5 (forcing)
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 4'
    const lines = [
      { multipv: 1, depth: 8, score: { kind: 'cp' as const, value: 40 }, pv: ['e1g1'] }, // O-O (castle)
      { multipv: 2, depth: 8, score: { kind: 'cp' as const, value: 30 }, pv: ['c4f7'] }, // Bxf7+ (check & capture)
    ]
    const cautious = getBotById('lan')
    const aggressive = getBotById('hung')
    expect(selectPersonalityMove(fen, lines, cautious)).toEqual({ from: 'e1', to: 'g1' })
    expect(selectPersonalityMove(fen, lines, aggressive)).toEqual({ from: 'c4', to: 'f7' })
    expect(selectPersonalityMove(fen, lines, getBotById('gm'))).toEqual({ from: 'e1', to: 'g1' })
  })
})
