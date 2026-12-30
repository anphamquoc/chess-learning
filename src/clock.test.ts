import { describe, expect, it } from 'vitest'
import { clockAfterMove, createClock, formatClock, pauseClock, timeLeft } from './clock'

describe('Fischer clock', () => {
  const clock = { ...createClock({ minutes: 5, incrementSeconds: 2 }), startedAt: 1000 }

  it('charges only the active side by elapsed wall time', () => {
    expect(timeLeft(clock, 'w', 'w', 4000)).toBe(297_000)
    expect(timeLeft(clock, 'b', 'w', 4000)).toBe(300_000)
    expect(timeLeft(clock, 'w', 'w', 600_000)).toBe(0)
  })

  it('awards increment and switches the running side after a move', () => {
    const next = clockAfterMove(clock, 'w', 4000)
    expect(next.remaining.w).toBe(299_000)
    expect(timeLeft(next, 'b', 'b', 6000)).toBe(298_000)
  })

  it('freezes a paused clock and rounds the displayed seconds up', () => {
    const paused = pauseClock(clock, 'w', 4200)
    expect(timeLeft(paused, 'w', 'w', 9999)).toBe(296_800)
    expect(formatClock(296_800)).toBe('4:57')
  })
})
