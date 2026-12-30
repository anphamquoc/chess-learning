import type { Color } from './chess'

export type TimeControl = { minutes: number; incrementSeconds: number }
export type GameClock = {
  remaining: Record<Color, number>
  incrementMs: number
  startedAt: number | null
}

export function createClock(control: TimeControl): GameClock {
  const remainingMs = control.minutes * 60_000
  return {
    remaining: { w: remainingMs, b: remainingMs },
    incrementMs: control.incrementSeconds * 1000,
    startedAt: null,
  }
}

export function timeLeft(clock: GameClock, color: Color, turn: Color, now: number): number {
  const elapsed = clock.startedAt !== null && turn === color ? Math.max(0, now - clock.startedAt) : 0
  return Math.max(0, clock.remaining[color] - elapsed)
}

export function pauseClock(clock: GameClock, turn: Color, now: number): GameClock {
  return {
    ...clock,
    remaining: { ...clock.remaining, [turn]: timeLeft(clock, turn, turn, now) },
    startedAt: null,
  }
}

export function clockAfterMove(clock: GameClock, turn: Color, now: number): GameClock {
  const remaining = timeLeft(clock, turn, turn, now) + clock.incrementMs
  return { ...clock, remaining: { ...clock.remaining, [turn]: remaining }, startedAt: now }
}

export function formatClock(milliseconds: number): string {
  const seconds = Math.ceil(milliseconds / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
