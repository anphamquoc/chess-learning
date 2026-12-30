import { Chess } from 'chess.js'
import { buildPosition, fromUci, gameOutcome } from './chess'
import type { GameRecord, MoveInput } from './chess'
import type { EngineLine } from './engine'
import { scoreToCpEquivalent } from './reviewInsights'
import { appStorage } from './remoteStorage'

export type BotPersonality = 'beginner' | 'cautious' | 'aggressive' | 'positional' | 'tactical' | 'max'

export interface BotProfile {
  id: string
  name: string
  elo: number
  skillLevel: number
  depth: number
  personality: BotPersonality
  color: string
  styleVi: string
  styleEn: string
}

export const botProfiles: readonly BotProfile[] = [
  {
    id: 'minh',
    name: 'Minh',
    elo: 600,
    skillLevel: 1,
    depth: 2,
    personality: 'beginner',
    color: '#58a6ff',
    styleVi: 'Người mới tập',
    styleEn: 'Beginner',
  },
  {
    id: 'lan',
    name: 'Lan',
    elo: 1000,
    skillLevel: 4,
    depth: 5,
    personality: 'cautious',
    color: '#3fb97c',
    styleVi: 'Cẩn trọng',
    styleEn: 'Cautious',
  },
  {
    id: 'hung',
    name: 'Hùng',
    elo: 1300,
    skillLevel: 8,
    depth: 7,
    personality: 'aggressive',
    color: '#e3b341',
    styleVi: 'Thích tấn công',
    styleEn: 'Aggressive',
  },
  {
    id: 'trang',
    name: 'Trang',
    elo: 1500,
    skillLevel: 11,
    depth: 9,
    personality: 'positional',
    color: '#a371f7',
    styleVi: 'Vững chắc',
    styleEn: 'Positional',
  },
  {
    id: 'khanh',
    name: 'Khánh',
    elo: 1800,
    skillLevel: 15,
    depth: 12,
    personality: 'tactical',
    color: '#f0883e',
    styleVi: 'Chiến thuật',
    styleEn: 'Tactical',
  },
  {
    id: 'gm',
    name: 'Stockfish Pro',
    elo: 2200,
    skillLevel: 20,
    depth: 15,
    personality: 'max',
    color: '#f85149',
    styleVi: 'Tối đa sức mạnh',
    styleEn: 'Full strength',
  },
]

const MAX_DROP_CP: Record<BotPersonality, number> = {
  beginner: 180,
  cautious: 45,
  aggressive: 65,
  positional: 35,
  tactical: 50,
  max: 0,
}

const CENTER_FILES = new Set(['c', 'd', 'e', 'f'])

export function selectPersonalityMove(
  fen: string,
  lines: readonly EngineLine[],
  profile: BotProfile | undefined,
  rng: () => number = Math.random,
): MoveInput | null {
  const candidates: Array<{ move: MoveInput; san: string; cp: number; captured: boolean; check: boolean; castle: boolean }> = []
  for (const line of lines) {
    const first = line.pv?.[0]
    if (!first) continue
    const mv = fromUci(first)
    if (!mv) continue
    try {
      const board = new Chess(fen)
      const applied = board.move(mv)
      if (!applied) continue
      const cp = scoreToCpEquivalent(line.score) ?? 0
      candidates.push({
        move: mv,
        san: applied.san,
        cp,
        captured: Boolean(applied.captured),
        check: applied.san.includes('+') || applied.san.includes('#'),
        castle: applied.san.startsWith('O-O'),
      })
    } catch {
      // Skip any illegal or unparseable candidate.
    }
  }
  if (!candidates.length) return null
  if (!profile || profile.personality === 'max' || candidates.length === 1) {
    return candidates[0].move
  }

  const bestCp = Math.max(...candidates.map((c) => c.cp))
  const maxDrop = MAX_DROP_CP[profile.personality]
  const eligible = candidates.filter((c) => bestCp - c.cp <= maxDrop)
  const pool = eligible.length ? eligible : [candidates[0]]

  if (profile.personality === 'beginner') {
    const idx = Math.floor(Math.max(0, Math.min(0.9999, rng())) * pool.length)
    return pool[idx].move
  }

  let best = pool[0]
  let bestScore = -Infinity
  for (const cand of pool) {
    const dropPenalty = (bestCp - cand.cp) * 0.5
    let bonus = 0
    if (profile.personality === 'aggressive') {
      if (cand.check) bonus += 40
      if (cand.captured) bonus += 25
    } else if (profile.personality === 'tactical') {
      if (cand.check) bonus += 45
      if (cand.captured) bonus += 30
    } else if (profile.personality === 'cautious') {
      if (cand.castle) bonus += 35
      if (!cand.captured) bonus += 15
    } else if (profile.personality === 'positional') {
      if (cand.castle) bonus += 25
      if (CENTER_FILES.has(cand.move.to[0])) bonus += 20
      if (!cand.captured) bonus += 10
    }
    const score = bonus - dropPenalty
    if (score > bestScore) {
      bestScore = score
      best = cand
    }
  }
  return best.move
}

export function getBotById(id: string | undefined): BotProfile | undefined {
  return botProfiles.find((bot) => bot.id === id)
}

export interface BotRecordStat {
  bot: BotProfile
  wins: number
  draws: number
  losses: number
}

export function computeBotStats(games: readonly GameRecord[]): BotRecordStat[] {
  const map = new Map<string, BotRecordStat>()
  for (const bot of botProfiles) {
    map.set(bot.id, { bot, wins: 0, draws: 0, losses: 0 })
  }
  for (const game of games) {
    if (game.mode !== 'bot' || !game.botId) continue
    const entry = map.get(game.botId)
    if (!entry) continue
    const outcome = gameOutcome(game, buildPosition(game))
    if (!outcome) continue
    if (outcome.winner === null) entry.draws += 1
    else if (outcome.winner === (game.playerColor ?? 'w')) entry.wins += 1
    else entry.losses += 1
  }
  return Array.from(map.values())
}

export interface HandicapPreset {
  id: string
  labelVi: string
  labelEn: string
  fen: string
  playerColor: 'w' | 'b'
}

export const handicapPresets: readonly HandicapPreset[] = [
  {
    id: 'bot-f7',
    labelVi: 'Bot chấp tốt f7',
    labelEn: 'Bot odds: f7 pawn',
    fen: 'rnbqkbnr/ppppp1pp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    playerColor: 'w',
  },
  {
    id: 'bot-knight',
    labelVi: 'Bot chấp Mã b8',
    labelEn: 'Bot odds: b8 knight',
    fen: 'r1bqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    playerColor: 'w',
  },
  {
    id: 'bot-rook',
    labelVi: 'Bot chấp Xe a8',
    labelEn: 'Bot odds: a8 rook',
    fen: '1nbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQk - 0 1',
    playerColor: 'w',
  },
  {
    id: 'bot-queen',
    labelVi: 'Bot chấp Hậu d8',
    labelEn: 'Bot odds: d8 queen',
    fen: 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    playerColor: 'w',
  },
  {
    id: 'player-knight',
    labelVi: 'Bạn chấp Mã b1',
    labelEn: 'Player odds: b1 knight',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/R1BQKBNR w KQkq - 0 1',
    playerColor: 'w',
  },
  {
    id: 'player-rook',
    labelVi: 'Bạn chấp Xe a1',
    labelEn: 'Player odds: a1 rook',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NBQKBNR w KQk - 0 1',
    playerColor: 'w',
  },
]

const ADAPTIVE_KEY = 'gambit-adaptive-elo:v1'

export function loadAdaptiveElo(storage: Storage = appStorage): number {
  try {
    const raw = storage.getItem(ADAPTIVE_KEY)
    const parsed = raw ? Number(raw) : NaN
    return Number.isFinite(parsed) && parsed >= 600 && parsed <= 2200 ? Math.round(parsed) : 1100
  } catch {
    return 1100
  }
}

export function updateAdaptiveElo(
  result: 'win' | 'draw' | 'loss',
  storage: Storage = appStorage,
): number {
  const current = loadAdaptiveElo(storage)
  const delta = result === 'win' ? 75 : result === 'loss' ? -60 : 0
  const next = Math.max(600, Math.min(2200, current + delta))
  try {
    storage.setItem(ADAPTIVE_KEY, String(next))
  } catch {
    // Ignore.
  }
  return next
}

export function adaptiveBotConfig(elo: number): { skillLevel: number; depth: number } {
  const clamped = Math.max(600, Math.min(2200, elo))
  const ratio = (clamped - 600) / 1600
  return {
    skillLevel: Math.max(1, Math.min(20, Math.round(1 + ratio * 19))),
    depth: Math.max(2, Math.min(14, Math.round(2 + ratio * 12))),
  }
}
