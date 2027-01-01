import { buildPosition, gameOutcome, importGamePgn, toUci } from './chess'
import type { Color, GameRecord } from './chess'

export const MAX_BULK_PGN_BYTES = 5 * 1024 * 1024
export const MAX_BULK_PGN_GAMES = 200

export interface BulkPgnPreviewResult {
  total: number
  valid: GameRecord[]
  invalid: Array<{ index: number; reason: string; snippet: string }>
  duplicateCount: number
}

/**
 * Splits a multi-game PGN text into individual game chunks safely without
 * splitting on comment text.
 */
export function splitBulkPgn(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').trim()
  if (!normalized) return []
  const chunks: string[] = []
  const lines = normalized.split('\n')
  let current: string[] = []
  let seenMoves = false
  let inComment = false

  for (const line of lines) {
    const trimmed = line.trim()
    if (!inComment && seenMoves && /^\[Event\s+"/.test(trimmed)) {
      const text = current.join('\n').trim()
      if (text) chunks.push(text)
      current = [line]
      seenMoves = false
      continue
    }
    current.push(line)
    for (const ch of line) {
      if (ch === '{') inComment = true
      else if (ch === '}') inComment = false
    }
    if (!inComment && trimmed.length > 0 && !trimmed.startsWith('[')) {
      seenMoves = true
    }
  }
  const tail = current.join('\n').trim()
  if (tail) chunks.push(tail)
  return chunks
}

/**
 * Computes a deterministic normalized fingerprint for deduplication across
 * formatting differences. When both player names and a complete date are
 * available they identify the game; otherwise moves and result are used.
 */
export function gameFingerprint(game: GameRecord): string {
  const fen = game.startingFen?.trim() ?? 'start'
  const uci = game.moves.map(toUci).join(' ')
  const outcome = gameOutcome(game, buildPosition(game))
  const res = outcome ? (outcome.winner === 'w' ? '1-0' : outcome.winner === 'b' ? '0-1' : '1/2-1/2') : '*'
  const headers = game.pgnHeaders ?? {}
  const white = headers.White?.trim().toLowerCase()
  const black = headers.Black?.trim().toLowerCase()
  const date = headers.Date?.trim()
  const identity = white && black && white !== '?' && black !== '?' && date && /^\d{4}\.\d{2}\.\d{2}$/.test(date)
    ? [white, black, date, headers.Round?.trim().toLowerCase() || '']
    : []
  return JSON.stringify([fen, uci, res, ...identity])
}

/**
 * Parses and previews a bulk PGN import without mutating existing games.
 * Caps file size and game count to keep browser memory responsive.
 */
export function previewBulkPgnImport(
  raw: string,
  existingGames: readonly GameRecord[],
  lang: 'vi' | 'en',
  playerColor?: Color,
): BulkPgnPreviewResult {
  if (raw.length > MAX_BULK_PGN_BYTES) {
    return {
      total: 1,
      valid: [],
      duplicateCount: 0,
      invalid: [
        {
          index: 1,
          reason:
            lang === 'vi'
              ? 'File PGN vượt giới hạn 5 MB.'
              : 'PGN file exceeds 5 MB limit.',
          snippet: raw.slice(0, 80),
        },
      ],
    }
  }

  const chunks = splitBulkPgn(raw).slice(0, MAX_BULK_PGN_GAMES)
  const seen = new Set<string>(existingGames.map(gameFingerprint))
  const valid: GameRecord[] = []
  const invalid: BulkPgnPreviewResult['invalid'] = []
  let duplicateCount = 0

  chunks.forEach((chunk, idx) => {
    try {
      const record = importGamePgn(chunk, lang, playerColor)
      const fp = gameFingerprint(record)
      if (seen.has(fp)) {
        duplicateCount += 1
        return
      }
      seen.add(fp)
      valid.push(record)
    } catch (err) {
      invalid.push({
        index: idx + 1,
        reason: err instanceof Error ? err.message : lang === 'vi' ? 'PGN không hợp lệ.' : 'Invalid PGN.',
        snippet: chunk.slice(0, 90).replace(/\n/g, ' '),
      })
    }
  })

  return {
    total: chunks.length,
    valid,
    invalid,
    duplicateCount,
  }
}

export interface ChessComFetchResult {
  ok: boolean
  pgn?: string
  archiveUrl?: string
  count?: number
  error?: string
}

/**
 * Optional read-only fetcher for finished public games via Chess.com's official PubAPI.
 * Never requests passwords, never scrapes HTML, and degrades cleanly on 404/429/offline.
 */
export async function fetchChessComPublicGames(
  rawUsername: string,
  lang: 'vi' | 'en',
  signal?: AbortSignal,
): Promise<ChessComFetchResult> {
  const username = rawUsername.trim().toLowerCase()
  if (!/^[a-z0-9_-]{3,25}$/.test(username)) {
    return {
      ok: false,
      error: lang === 'vi' ? 'Tên tài khoản Chess.com không hợp lệ.' : 'Invalid Chess.com username.',
    }
  }

  try {
    const archRes = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/archives`, {
      signal,
    })
    if (archRes.status === 404) {
      return { ok: false, error: lang === 'vi' ? 'Không tìm thấy tài khoản công khai này.' : 'Public account not found.' }
    }
    if (archRes.status === 429) {
      return { ok: false, error: lang === 'vi' ? 'Chess.com tạm giới hạn tốc độ (429). Thử lại sau.' : 'Rate limited by Chess.com (429). Please retry later.' }
    }
    if (!archRes.ok) {
      return { ok: false, error: lang === 'vi' ? 'Không thể kết nối Chess.com PubAPI.' : 'Could not reach Chess.com PubAPI.' }
    }
    const archJson = (await archRes.json()) as { archives?: string[] }
    const archives = archJson.archives ?? []
    if (archives.length === 0) {
      return { ok: false, error: lang === 'vi' ? 'Chưa có ván công khai nào.' : 'No public archives found.' }
    }

    const latestUrl = archives[archives.length - 1]
    const monthRes = await fetch(latestUrl, { signal })
    if (!monthRes.ok) {
      return { ok: false, error: lang === 'vi' ? 'Không thể tải danh sách ván tháng gần nhất.' : 'Could not load latest archive month.' }
    }
    const monthJson = (await monthRes.json()) as {
      games?: Array<{ pgn?: string; rules?: string; end_time?: number }>
    }
    const standardPgns = (monthJson.games ?? [])
      .filter((g) => g.pgn && (!g.rules || g.rules === 'chess'))
      .map((g) => g.pgn!.trim())

    if (standardPgns.length === 0) {
      return { ok: false, error: lang === 'vi' ? 'Không có ván cờ tiêu chuẩn nào trong tháng gần nhất.' : 'No standard finished games in the latest archive.' }
    }

    return {
      ok: true,
      pgn: standardPgns.slice(-50).join('\n\n'),
      archiveUrl: latestUrl,
      count: Math.min(50, standardPgns.length),
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: lang === 'vi' ? 'Đã hủy tải.' : 'Cancelled.' }
    }
    return {
      ok: false,
      error: lang === 'vi' ? 'Mất kết nối hoặc đang offline — bạn vẫn có thể nhập PGN thủ công.' : 'Offline or network error — manual PGN import remains available.',
    }
  }
}
