import { buildPosition, gameOutcome } from './chess'
import type { GameRecord } from './chess'

export interface BotProfile {
  id: string
  name: string
  elo: number
  skillLevel: number
  depth: number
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
    color: '#f85149',
    styleVi: 'Tối đa sức mạnh',
    styleEn: 'Full strength',
  },
]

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

export function loadAdaptiveElo(storage: Storage = localStorage): number {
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
  storage: Storage = localStorage,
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
