import { Chess } from 'chess.js'
import { fromUci } from './chess'
import type { MoveInput } from './chess'
import { appStorage } from './remoteStorage'

export type MistakeSource = 'review' | 'puzzle' | 'manual'
export type SrsRating = 'again' | 'hard' | 'good' | 'easy'

export interface MistakeItem {
  id: string
  fen: string
  bestMove: string
  playedMove?: string
  lossCp?: number
  source: MistakeSource
  sourceGameId?: string
  sourceGameLabel?: string
  sourcePly?: number
  extraSourceGames?: Array<{ gameId: string; ply: number }>
  mistakeKind?: string
  detached?: boolean
  puzzleId?: string
  objective?: 'mate' | 'move'
  schedulerVersion?: string
  label?: string
  intervalDays: number
  ease: number
  repetitions: number
  dueAt: number
  mastered: boolean
  createdAt: number
  lastReviewedAt?: number
}

const KEY_PREFIX = 'gambit-mistakes:v1:'
const DAY_MS = 86_400_000

function safeId(input: string): string {
  let hash = 5381
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0
  }
  return hash.toString(36)
}

const RETIRED_MISTAKES = new Set<string>([
  '4k3/8/8/8/5n2/8/8/R3K3 b - - 0 1|f4d3',
  '4k2r/8/8/5N2/8/8/8/4K3 w - - 0 1|f5g7',
])

export function sanitizeMistakes(storage: Storage = appStorage): number {
  let removed = 0
  const keysToRemove: string[] = []
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (!key?.startsWith(KEY_PREFIX)) continue
      const raw = storage.getItem(key)
      if (!raw) continue
      try {
        const parsed = JSON.parse(raw) as MistakeItem
        if (!parsed || typeof parsed.id !== 'string' || typeof parsed.fen !== 'string' || typeof parsed.bestMove !== 'string') {
          keysToRemove.push(key)
          continue
        }
        if (RETIRED_MISTAKES.has(`${parsed.fen}|${parsed.bestMove}`)) {
          keysToRemove.push(key)
          continue
        }
        const mv = fromUci(parsed.bestMove)
        if (!mv) {
          keysToRemove.push(key)
          continue
        }
        const chess = new Chess(parsed.fen)
        if (!chess.move(mv)) {
          keysToRemove.push(key)
          continue
        }
        // Repair false-positive review mistakes (e.g., played the best move or delivered checkmate).
        if (parsed.source === 'review' && parsed.playedMove) {
          if (parsed.playedMove === parsed.bestMove) {
            keysToRemove.push(key)
            continue
          }
          const playedMv = fromUci(parsed.playedMove)
          if (playedMv) {
            const afterPlayed = new Chess(parsed.fen)
            if (afterPlayed.move(playedMv) && afterPlayed.isCheckmate()) {
              keysToRemove.push(key)
              continue
            }
          }
        }
      } catch {
        keysToRemove.push(key)
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key)
      removed += 1
    }
  } catch {
    return removed
  }
  return removed
}

export function loadMistakes(storage: Storage = appStorage): MistakeItem[] {
  sanitizeMistakes(storage)
  const items: MistakeItem[] = []
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (!key?.startsWith(KEY_PREFIX)) continue
      const raw = storage.getItem(key)
      if (!raw) continue
      try {
        const parsed = JSON.parse(raw) as MistakeItem
        if (parsed && typeof parsed.id === 'string' && typeof parsed.fen === 'string' && typeof parsed.bestMove === 'string') {
          items.push(parsed)
        }
      } catch {
        // Skip corrupt entries.
      }
    }
  } catch {
    return []
  }
  return items.sort((a, b) => a.dueAt - b.dueAt)
}

export function upsertMistake(
  input: {
    fen: string
    bestMove: string | MoveInput
    playedMove?: string
    lossCp?: number
    source: MistakeSource
    sourceGameId?: string
    sourceGameLabel?: string
    sourcePly?: number
    mistakeKind?: string
    puzzleId?: string
    objective?: 'mate' | 'move'
    label?: string
  },
  now = Date.now(),
  storage: Storage = appStorage,
): MistakeItem {
  const bestUci =
    typeof input.bestMove === 'string'
      ? input.bestMove
      : input.bestMove.from + input.bestMove.to + (input.bestMove.promotion ?? '')
  const id = safeId(`${input.fen}|${bestUci}`)
  const key = KEY_PREFIX + id
  let existing: MistakeItem | null = null
  try {
    const raw = storage.getItem(key)
    if (raw) existing = JSON.parse(raw) as MistakeItem
  } catch {
    existing = null
  }
  const extraSourceGames = (() => {
    if (!existing) return undefined
    const prev = Array.isArray(existing.extraSourceGames) ? [...existing.extraSourceGames] : []
    if (
      input.sourceGameId &&
      input.sourcePly !== undefined &&
      existing.sourceGameId &&
      (input.sourceGameId !== existing.sourceGameId || input.sourcePly !== existing.sourcePly) &&
      !prev.some((g) => g.gameId === input.sourceGameId && g.ply === input.sourcePly)
    ) {
      prev.push({ gameId: input.sourceGameId, ply: input.sourcePly })
    }
    return prev.length > 0 ? prev : existing.extraSourceGames
  })()
  const item: MistakeItem = existing
    ? {
        ...existing,
        lossCp: input.lossCp ?? existing.lossCp,
        playedMove: input.playedMove ?? existing.playedMove,
        sourceGameId: existing.sourceGameId ?? input.sourceGameId,
        sourceGameLabel: existing.sourceGameLabel ?? input.sourceGameLabel,
        sourcePly: existing.sourcePly ?? input.sourcePly,
        detached: existing.sourceGameId || input.sourceGameId ? false : existing.detached,
        ...(extraSourceGames ? { extraSourceGames } : {}),
        mistakeKind: input.mistakeKind ?? existing.mistakeKind,
        puzzleId: input.puzzleId ?? existing.puzzleId,
        objective: input.objective ?? existing.objective,
        schedulerVersion: existing.schedulerVersion ?? 'sm2-v1',
        label: existing.label ?? input.label,
      }
    : {
        id,
        fen: input.fen,
        bestMove: bestUci,
        playedMove: input.playedMove,
        lossCp: input.lossCp,
        source: input.source,
        sourceGameId: input.sourceGameId,
        sourceGameLabel: input.sourceGameLabel,
        sourcePly: input.sourcePly,
        mistakeKind: input.mistakeKind,
        puzzleId: input.puzzleId,
        objective: input.objective,
        schedulerVersion: 'sm2-v1',
        label: input.label,
        intervalDays: 0,
        ease: 2.5,
        repetitions: 0,
        dueAt: now,
        mastered: false,
        createdAt: now,
      }
  try {
    storage.setItem(key, JSON.stringify(item))
  } catch {
    // Ignore storage quota errors.
  }
  return item
}

export function countMistakesForGame(gameId: string, storage: Storage = appStorage): number {
  return loadMistakes(storage).filter((m) => hasSourceGame(m, gameId)).length
}

function hasSourceGame(item: MistakeItem, gameId: string): boolean {
  return item.source === 'review' && (item.sourceGameId === gameId || Boolean(item.extraSourceGames?.some((source) => source.gameId === gameId)))
}

function withoutSourceGame(item: MistakeItem, gameId: string): MistakeItem {
  const remaining = (item.extraSourceGames ?? []).filter((source) => source.gameId !== gameId)
  if (item.sourceGameId !== gameId) return { ...item, extraSourceGames: remaining }
  const next = remaining.shift()
  return { ...item, sourceGameId: next?.gameId, sourcePly: next?.ply, sourceGameLabel: undefined, extraSourceGames: remaining, detached: !next }
}

/**
 * Preserves personal SRS drills as standalone snapshots when their source game is deleted.
 * Never alters SM-2 scheduling or unrelated puzzle progress.
 */
export function detachMistakesForGame(gameId: string, storage: Storage = appStorage): number {
  let updated = 0
  try {
    for (const item of loadMistakes(storage)) {
      if (hasSourceGame(item, gameId)) {
        storage.setItem(
          KEY_PREFIX + item.id,
          JSON.stringify(withoutSourceGame(item, gameId)),
        )
        updated += 1
      }
    }
  } catch {
    return updated
  }
  return updated
}

export function deleteMistakesForGame(gameId: string, storage: Storage = appStorage): number {
  let removed = 0
  try {
    for (const item of loadMistakes(storage)) {
      if (hasSourceGame(item, gameId)) {
        const remaining = withoutSourceGame(item, gameId)
        if (remaining.sourceGameId) storage.setItem(KEY_PREFIX + item.id, JSON.stringify(remaining))
        else storage.removeItem(KEY_PREFIX + item.id)
        removed += 1
      }
    }
  } catch {
    return removed
  }
  return removed
}

export function reviewMistake(
  id: string,
  rating: SrsRating,
  now = Date.now(),
  storage: Storage = appStorage,
): MistakeItem | null {
  const key = KEY_PREFIX + id
  let item: MistakeItem | null
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    item = JSON.parse(raw) as MistakeItem
  } catch {
    return null
  }
  if (!item) return null

  let { intervalDays, ease, repetitions, mastered } = item
  switch (rating) {
    case 'again':
      repetitions = 0
      intervalDays = 0.25
      ease = Math.max(1.3, ease - 0.2)
      mastered = false
      break
    case 'hard':
      repetitions = Math.max(1, repetitions)
      intervalDays = Math.max(1, Math.round((intervalDays || 1) * 1.2))
      ease = Math.max(1.3, ease - 0.15)
      break
    case 'good':
      repetitions += 1
      intervalDays = repetitions === 1 ? 1 : repetitions === 2 ? 3 : Math.round(intervalDays * ease)
      break
    case 'easy':
      repetitions += 1
      ease = Math.min(3.0, ease + 0.15)
      intervalDays = repetitions === 1 ? 4 : Math.round(Math.max(2, intervalDays) * ease * 1.3)
      if (intervalDays >= 21) mastered = true
      break
  }

  const next: MistakeItem = {
    ...item,
    intervalDays,
    ease,
    repetitions,
    mastered,
    lastReviewedAt: now,
    dueAt: now + Math.round(intervalDays * DAY_MS),
  }
  try {
    storage.setItem(key, JSON.stringify(next))
  } catch {
    // Ignore quota errors.
  }
  return next
}

export function toggleMistakeMastered(id: string, storage: Storage = appStorage): void {
  const key = KEY_PREFIX + id
  try {
    const raw = storage.getItem(key)
    if (!raw) return
    const item = JSON.parse(raw) as MistakeItem
    storage.setItem(key, JSON.stringify({ ...item, mastered: !item.mastered }))
  } catch {
    // Ignore.
  }
}

export function deleteMistake(id: string, storage: Storage = appStorage): void {
  try {
    storage.removeItem(KEY_PREFIX + id)
  } catch {
    // Ignore.
  }
}

export interface StarterMistake {
  fen: string
  bestMove: string
  lossCp: number
  labelVi: string
  labelEn: string
}

export const starterMistakes: readonly StarterMistake[] = [
  {
    fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
    bestMove: 'a1a8',
    lossCp: 900,
    labelVi: 'Bỏ lỡ chiếu hết hàng cuối',
    labelEn: 'Missed back rank mate',
  },
  {
    fen: '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1',
    bestMove: 'e4f6',
    lossCp: 700,
    labelVi: 'Bỏ lỡ đòn bắt đôi Mã',
    labelEn: 'Missed knight fork',
  },
  {
    fen: '4k3/4q3/8/8/8/8/4R3/6K1 w - - 0 1',
    bestMove: 'e2e7',
    lossCp: 900,
    labelVi: 'Không ăn Hậu bị ghim',
    labelEn: 'Missed pinned queen',
  },
  {
    fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1',
    bestMove: 'g5f7',
    lossCp: 900,
    labelVi: 'Bỏ lỡ chiếu hết ngạt thở',
    labelEn: 'Missed smothered mate',
  },
  {
    fen: '6k1/8/8/8/3q4/8/1B6/6K1 w - - 0 1',
    bestMove: 'b2d4',
    lossCp: 900,
    labelVi: 'Không ăn Hậu đường chéo',
    labelEn: 'Missed hanging queen',
  },
  {
    fen: '6k1/1R6/8/8/8/8/8/R5K1 w - - 0 1',
    bestMove: 'a1a8',
    lossCp: 900,
    labelVi: 'Bỏ lỡ chiếu hết thang 2 Xe',
    labelEn: 'Missed two-rook ladder mate',
  },
  {
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 2 3',
    bestMove: 'h5f7',
    lossCp: 900,
    labelVi: 'Bỏ lỡ chiếu hết f7',
    labelEn: 'Missed f7 mate',
  },
  {
    fen: '8/k3P3/5K2/8/8/8/8/8 w - - 0 1',
    bestMove: 'e7e8q',
    lossCp: 800,
    labelVi: 'Quên phong cấp thành Hậu',
    labelEn: 'Missed queen promotion',
  },
  {
    fen: '7k/8/5KQ1/8/8/8/8/8 w - - 0 1',
    bestMove: 'g6g7',
    lossCp: 900,
    labelVi: 'Bỏ lỡ chiếu hết Hậu + Vua',
    labelEn: 'Missed queen mate',
  },
  {
    fen: '6k1/8/8/4n3/8/8/3Q4/4K3 b - - 0 1',
    bestMove: 'e5f3',
    lossCp: 700,
    labelVi: 'Đen bỏ lỡ bắt đôi Hậu',
    labelEn: 'Black missed queen fork',
  },
]

export function seedStarterMistakes(lang: 'vi' | 'en', storage: Storage = appStorage): number {
  let added = 0
  for (const item of starterMistakes) {
    upsertMistake(
      {
        fen: item.fen,
        bestMove: item.bestMove,
        lossCp: item.lossCp,
        source: 'manual',
        label: lang === 'vi' ? item.labelVi : item.labelEn,
      },
      Date.now(),
      storage,
    )
    added += 1
  }
  return added
}
