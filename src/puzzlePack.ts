import { Chess } from 'chess.js'
import { fromUci } from './chess'
import type { MoveInput } from './chess'
import { puzzles } from './trainingData'
import { appStorage } from './remoteStorage'

export type PuzzleSourceType = 'curated' | 'lichess' | 'generated' | 'personal' | 'userImport'

export interface PackPuzzle {
  id: string
  title: string
  theme: string
  themes?: string[]
  openingTags?: string[]
  source?: PuzzleSourceType
  sourceId?: string
  contentVersion?: string
  schemaVersion?: number
  setupFen?: string
  setupMoveUci?: string
  canonicalHash?: string
  validatorVersion?: string
  validationStatus?: 'verified' | 'candidate' | 'quarantined'
  estimatedLevel?: number
  provisional?: boolean
  packIds?: string[]
  provenance?: {
    sourceUrl?: string
    license?: string
    generatorVersion?: string
    generatorSeed?: string | number
    sourceGameId?: string
    sourcePly?: number
  }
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
  themes?: string[]
  openingTags?: string[]
  source?: 'curated' | 'lichess' | 'personal'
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

export function loadCustomPuzzles(storage: Storage = appStorage): PackPuzzle[] {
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

export function saveCustomPuzzles(items: PackPuzzle[], storage: Storage = appStorage): void {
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

export function clearCustomPuzzles(storage: Storage = appStorage): void {
  try {
    storage.removeItem(CUSTOM_KEY)
  } catch {
    // Ignore.
  }
}

export interface ImportReport {
  valid: PackPuzzle[]
  invalidCount: number
  duplicateCount: number
}

export function parseLichessCsvWithReport(csvText: string, limit = 500): ImportReport {
  const splitCsvLine = (raw: string): string[] => {
    const clean = raw.replace(/^\uFEFF/, '')
    const cols: string[] = []
    let field = ''
    let inQuotes = false
    for (let i = 0; i < clean.length; i += 1) {
      const ch = clean[i]
      if (inQuotes) {
        if (ch === '"' && clean[i + 1] === '"') {
          field += '"'
          i += 1
        } else if (ch === '"') {
          inQuotes = false
        } else {
          field += ch
        }
      } else if (ch === '"') {
        inQuotes = true
      } else if (ch === ',') {
        cols.push(field)
        field = ''
      } else {
        field += ch
      }
    }
    cols.push(field)
    return cols
  }

  const lines = csvText.split(/\r?\n/)
  const valid: PackPuzzle[] = []
  const seen = new Set<string>()
  let invalidCount = 0
  let duplicateCount = 0
  for (let i = 0; i < lines.length && valid.length < limit; i += 1) {
    const line = lines[i].trim()
    if (!line) continue
    const cols = splitCsvLine(line)
    if (cols[0] === 'PuzzleId') continue
    if (cols.length < 4) {
      invalidCount += 1
      continue
    }
    const [puzzleId, fen, movesStr, ratingStr, , , , themesStr, , openingStr] = cols
    const allMoves = movesStr.trim().split(/\s+/).filter(Boolean)
    if (allMoves.length < 2) {
      invalidCount += 1
      continue
    }
    try {
      // Lichess format: moves[0] is opponent's last move leading into the puzzle.
      const setup = new Chess(fen.trim())
      const first = fromUci(allMoves[0])
      if (!first || !setup.move(first)) {
        invalidCount += 1
        continue
      }
      const puzzleFen = setup.fen()
      const solutionUci = allMoves.slice(1)
      const allThemes = (themesStr ?? 'Tactics').trim().split(/\s+/).filter(Boolean)
      const theme = allThemes[0] || 'Tactics'
      const openingTags = (openingStr ?? '').trim().split(/\s+/).filter(Boolean)
      const parsed = validatePackPuzzle(
        `lc-${puzzleId.trim()}`,
        `Lichess #${puzzleId.trim()}`,
        theme,
        puzzleFen,
        solutionUci,
        Number(ratingStr) || 1200,
        allThemes.includes('mateIn1') ? 'mate' : 'move',
      )
      if (!parsed) {
        invalidCount += 1
        continue
      }
      parsed.themes = allThemes
      parsed.source = 'lichess'
      if (openingTags.length) parsed.openingTags = openingTags
      const sig = `${parsed.fen}|${parsed.line.map((m) => m.from + m.to + (m.promotion ?? '')).join(',')}`
      if (seen.has(sig)) {
        duplicateCount += 1
        continue
      }
      seen.add(sig)
      valid.push(parsed)
    } catch {
      invalidCount += 1
    }
  }
  return { valid, invalidCount, duplicateCount }
}

export function parseLichessCsv(csvText: string, limit = 500): PackPuzzle[] {
  return parseLichessCsvWithReport(csvText, limit).valid
}

export function parsePuzzleJsonWithReport(jsonText: string, limit = 500): ImportReport {
  const parsed = JSON.parse(jsonText) as RawPackItem[]
  if (!Array.isArray(parsed)) throw new Error('JSON must be an array of puzzles.')
  const valid: PackPuzzle[] = []
  const seen = new Set<string>()
  let invalidCount = 0
  let duplicateCount = 0
  for (let i = 0; i < parsed.length && valid.length < limit; i += 1) {
    const item = parsed[i]
    if (!item || typeof item.fen !== 'string' || !Array.isArray(item.line)) {
      invalidCount += 1
      continue
    }
    const candidate = validatePackPuzzle(
      item.id ?? `imp-${i}`,
      item.title ?? `Puzzle ${i + 1}`,
      item.theme ?? 'Tactics',
      item.fen,
      item.line,
      Number(item.rating) || 1200,
      item.goal ?? 'move',
      item.prompt,
    )
    if (!candidate) {
      invalidCount += 1
      continue
    }
    const sig = `${candidate.fen}|${candidate.line.map((m) => m.from + m.to + (m.promotion ?? '')).join(',')}`
    if (seen.has(sig)) {
      duplicateCount += 1
      continue
    }
    seen.add(sig)
    valid.push(candidate)
  }
  return { valid, invalidCount, duplicateCount }
}

export function parsePuzzleJson(jsonText: string, limit = 500): PackPuzzle[] {
  return parsePuzzleJsonWithReport(jsonText, limit).valid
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
  options: {
    relativeOffset?: number | null
    statusFilter?: 'all' | 'unsolved' | 'favorite' | 'failed'
    learnerState?: { favorites: Set<string>; solved: Set<string>; failed: Set<string> }
  } = {},
): PackPuzzle | null {
  const { relativeOffset = null, statusFilter = 'all', learnerState } = options
  const targetRating = relativeOffset !== null ? userRating + relativeOffset : userRating
  const filtered = pool.filter((p) => {
    if (theme !== 'all' && p.theme !== theme && !(p.themes?.includes(theme))) return false
    if (statusFilter === 'unsolved' && learnerState?.solved.has(p.id)) return false
    if (statusFilter === 'favorite' && !learnerState?.favorites.has(p.id)) return false
    if (statusFilter === 'failed' && !learnerState?.failed.has(p.id)) return false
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
  if (eloBucket !== 'auto' && relativeOffset === null) {
    return source[Math.floor(Math.random() * source.length)]
  }
  return [...source].sort((a, b) => Math.abs(a.rating - targetRating) - Math.abs(b.rating - targetRating))[0]
}
