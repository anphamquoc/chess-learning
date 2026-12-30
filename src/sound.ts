export type ChessSound = 'move' | 'capture' | 'check' | 'castle' | 'gameOver'

let audioCtx: AudioContext | null = null

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx) audioCtx = new Ctor()
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {})
  }
  return audioCtx
}

function tone(
  ctx: AudioContext,
  frequency: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'triangle',
  startOffset = 0,
  endFrequency?: number,
) {
  const now = ctx.currentTime + startOffset
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(frequency, now)
  if (endFrequency !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFrequency), now + duration)
  }
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + duration + 0.02)
}

export function playChessSound(kind: ChessSound, enabled = true): void {
  if (!enabled) return
  try {
    const ctx = getContext()
    if (!ctx) return
    switch (kind) {
      case 'move':
        tone(ctx, 210, 0.065, 0.14, 'triangle', 0, 115)
        tone(ctx, 640, 0.025, 0.04, 'sine', 0, 320)
        break
      case 'capture':
        tone(ctx, 180, 0.09, 0.2, 'triangle', 0, 75)
        tone(ctx, 420, 0.05, 0.08, 'square', 0, 160)
        break
      case 'castle':
        tone(ctx, 220, 0.06, 0.13, 'triangle', 0, 125)
        tone(ctx, 260, 0.06, 0.13, 'triangle', 0.075, 145)
        break
      case 'check':
        tone(ctx, 520, 0.12, 0.1, 'sine', 0, 440)
        tone(ctx, 660, 0.11, 0.07, 'triangle', 0.04, 520)
        break
      case 'gameOver':
        tone(ctx, 392, 0.18, 0.1, 'triangle', 0, 392)
        tone(ctx, 330, 0.22, 0.1, 'triangle', 0.12, 330)
        tone(ctx, 262, 0.34, 0.12, 'triangle', 0.25, 246)
        break
    }
  } catch {
    // Ignore audio errors on locked browsers.
  }
}
