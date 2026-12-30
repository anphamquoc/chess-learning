import { Chess } from 'chess.js'
import { fromUci } from './chess'
import type { MoveInput } from './chess'
import { puzzles } from './trainingData'

export interface PackPuzzle {
  id: string
  title: string
  theme: string
  fen: string
  line: MoveInput[]
  rating: number
  goal: 'mate' | 'move'
  prompt?: string
}

interface RawPackItem {
  id: string
  title: string
  theme: string
  fen: string
  line: string[]
  rating: number
  goal?: 'mate' | 'move'
  prompt?: string
}

const CUSTOM_KEY = 'gambit-custom-puzzles:v1'
let cachedPack: PackPuzzle[] | null = null
let packPromise: Promise<PackPuzzle[]> | null = null

export function builtinPackPuzzles(): PackPuzzle[] {
  return puzzles.map((p) => ({
    id: p.id,
    title: p.title,
    theme: p.theme,
    fen: p.fen,
    line: [p.solution],
    rating: p.rating ?? 1000,
    goal: p.goal,
    prompt: p.prompt,
  }))
}

function validatePackPuzzle(
  id: string,
  title: string,
  theme: string,
  fen: string,
  uciLine: string[],
  rating: number,
  goal: 'mate' | 'move' = 'move',
  prompt?: string,
): PackPuzzle | null {
  try {
    const chess = new Chess(fen)
    const line: MoveInput[] = []
    for (const uci of uciLine) {
      const mv = fromUci(uci.trim())
      if (!mv) return null
      const applied = chess.move(mv)
      if (!applied) return null
      line.push(mv)
    }
    if (!line.length) return null
    if (goal === 'mate' && !chess.isCheckmate()) return null
    return {
      id,
      title,
      theme,
      fen,
      line,
      rating: Number.isFinite(rating) ? Math.max(400, Math.min(3200, Math.round(rating))) : 1200,
      goal,
      prompt,
    }
  } catch {
    return null
  }
}

export function loadCustomPuzzles(storage: Storage = localStorage): PackPuzzle[] {
  try {
    const raw = storage.getItem(CUSTOM_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as RawPackItem[]
    if (!Array.isArray(parsed)) return []
    const out: PackPuzzle[] = []
    for (const item of parsed) {
      const valid = validatePackPuzzle(
        item.id,
        item.title,
        item.theme,
        item.fen,
        item.line,
        item.rating,
        item.goal ?? 'move',
        item.prompt,
      )
      if (valid) out.push(valid)
    }
    return out
  } catch {
    return []
  }
}

export function saveCustomPuzzles(items: PackPuzzle[], storage: Storage = localStorage): void {
  const compact: RawPackItem[] = items.slice(0, 1000).map((p) => ({
    id: p.id,
    title: p.title,
    theme: p.theme,
    fen: p.fen,
    line: p.line.map((m) => m.from + m.to + (m.promotion ?? '')),
    rating: p.rating,
    goal: p.goal,
    prompt: p.prompt,
  }))
  storage.setItem(CUSTOM_KEY, JSON.stringify(compact))
}

export function clearCustomPuzzles(storage: Storage = localStorage): void {
  try {
    storage.removeItem(CUSTOM_KEY)
  } catch {
    // Ignore.
  }
}

export function parseLichessCsv(csvText: string, limit = 500): PackPuzzle[] {
  const lines = csvText.split(/\r?\n/)
  const out: PackPuzzle[] = []
  for (let i = 0; i < lines.length && out.length < limit; i += 1) {
    const line = lines[i].trim()
    if (!line || line.startsWith('PuzzleId,')) continue
    const cols = line.split(',')
    if (cols.length < 4) continue
    const [puzzleId, fen, movesStr, ratingStr, , , , themesStr] = cols
    const allMoves = movesStr.trim().split(/\s+/).filter(Boolean)
    if (allMoves.length < 2) continue
    try {
      // Lichess format: moves[0] is opponent's last move leading into the puzzle.
      const setup = new Chess(fen.trim())
      const first = fromUci(allMoves[0])
      if (!first || !setup.move(first)) continue
      const puzzleFen = setup.fen()
      const solutionUci = allMoves.slice(1)
      const theme = (themesStr ?? 'Tactics').trim().split(/\s+/)[0] || 'Tactics'
      const valid = validatePackPuzzle(
        `lc-${puzzleId.trim()}`,
        `Lichess #${puzzleId.trim()}`,
        theme,
        puzzleFen,
        solutionUci,
        Number(ratingStr) || 1200,
        'move',
      )
      if (valid) out.push(valid)
    } catch {
      // Skip invalid CSV row.
    }
  }
  return out
}

export function parsePuzzleJson(jsonText: string, limit = 500): PackPuzzle[] {
  const parsed = JSON.parse(jsonText) as RawPackItem[]
  if (!Array.isArray(parsed)) throw new Error('JSON must be an array of puzzles.')
  const out: PackPuzzle[] = []
  for (let i = 0; i < parsed.length && out.length < limit; i += 1) {
    const item = parsed[i]
    if (!item || typeof item.fen !== 'string' || !Array.isArray(item.line)) continue
    const valid = validatePackPuzzle(
      item.id ?? `imp-${i}`,
      item.title ?? `Puzzle ${i + 1}`,
      item.theme ?? 'Tactics',
      item.fen,
      item.line,
      Number(item.rating) || 1200,
      item.goal ?? 'move',
      item.prompt,
    )
    if (valid) out.push(valid)
  }
  return out
}

export async function loadOfflinePuzzlePack(): Promise<PackPuzzle[]> {
  if (!packPromise) {
    packPromise = fetch('/data/puzzles.json')
      .then((res) => (res.ok ? (res.json() as Promise<RawPackItem[]>) : []))
      .then((raw) => {
        const loaded: PackPuzzle[] = []
        for (const item of raw) {
          const valid = validatePackPuzzle(
            item.id,
            item.title,
            item.theme,
            item.fen,
            item.line,
            item.rating,
            item.goal ?? 'move',
            item.prompt,
          )
          if (valid) loaded.push(valid)
        }
        const merged = new Map<string, PackPuzzle>()
        for (const p of builtinPackPuzzles()) merged.set(p.id, p)
        for (const p of loaded) merged.set(p.id, p)
        cachedPack = Array.from(merged.values()).sort((a, b) => a.rating - b.rating)
        return cachedPack
      })
      .catch(() => {
        cachedPack = builtinPackPuzzles()
        return cachedPack
      })
  }
  const base = await packPromise
  const custom = loadCustomPuzzles()
  if (!custom.length) return base
  const merged = new Map<string, PackPuzzle>()
  for (const p of base) merged.set(p.id, p)
  for (const p of custom) merged.set(p.id, p)
  return Array.from(merged.values()).sort((a, b) => a.rating - b.rating)
}

export function pickAdaptivePuzzle(
  pool: readonly PackPuzzle[],
  userRating: number,
  excludeIds: Set<string>,
  eloBucket = 'auto',
  theme = 'all',
): PackPuzzle | null {
  const filtered = pool.filter((p) => {
    if (theme !== 'all' && p.theme !== theme) return false
    if (eloBucket === 'lt1000') return p.rating < 1000
    if (eloBucket === '1000-1400') return p.rating >= 1000 && p.rating < 1400
    if (eloBucket === '1400-1800') return p.rating >= 1400 && p.rating < 1800
    if (eloBucket === 'gt1800') return p.rating >= 1800
    return true
  })
  const candidates = filtered.length ? filtered : pool
  const fresh = candidates.filter((p) => !excludeIds.has(p.id))
  const source = fresh.length ? fresh : candidates
  if (!source.length) return null
  if (eloBucket !== 'auto') return source[Math.floor(Math.random() * source.length)]
  return [...source].sort((a, b) => Math.abs(a.rating - userRating) - Math.abs(b.rating - userRating))[0]
}
