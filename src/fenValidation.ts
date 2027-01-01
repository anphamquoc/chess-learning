import { Chess, validateFen } from 'chess.js'
import type { Language } from './settings'

export interface FenValidationResult {
  ok: boolean
  fen?: string
  error?: string
  kind?: 'format' | 'position'
}

export interface CastlingMask {
  K: boolean
  Q: boolean
  k: boolean
  q: boolean
}

function parsePlacementGrid(placement: string): Array<Array<string | null>> | null {
  const ranks = placement.split('/')
  if (ranks.length !== 8) return null
  const grid: Array<Array<string | null>> = []
  for (const rank of ranks) {
    const row: Array<string | null> = []
    for (const ch of rank) {
      if (/[1-8]/.test(ch)) {
        const count = Number(ch)
        for (let i = 0; i < count; i += 1) row.push(null)
      } else if (/[pnbrqkPNBRQK]/.test(ch)) {
        row.push(ch)
      } else {
        return null
      }
    }
    if (row.length !== 8) return null
    grid.push(row)
  }
  return grid
}

/**
 * Computes which castling rights are structurally possible from King/Rook home squares:
 * - White King on e1 ([7][4]) + Rook on h1 ([7][7]) for `K`, a1 ([7][0]) for `Q`.
 * - Black King on e8 ([0][4]) + Rook on h8 ([0][7]) for `k`, a8 ([0][0]) for `q`.
 */
export function computeValidCastlingMask(placement: string): CastlingMask {
  const grid = parsePlacementGrid(placement)
  if (!grid) return { K: false, Q: false, k: false, q: false }
  const whiteKingHome = grid[7][4] === 'K'
  const blackKingHome = grid[0][4] === 'k'
  return {
    K: whiteKingHome && grid[7][7] === 'R',
    Q: whiteKingHome && grid[7][0] === 'R',
    k: blackKingHome && grid[0][7] === 'r',
    q: blackKingHome && grid[0][0] === 'r',
  }
}

export function formatCastlingMask(mask: CastlingMask): string {
  return `${mask.K ? 'K' : ''}${mask.Q ? 'Q' : ''}${mask.k ? 'k' : ''}${mask.q ? 'q' : ''}` || '-'
}

export function getInvalidCastlingFlags(placement: string, castling: string): Array<keyof CastlingMask> {
  if (!castling || castling === '-') return []
  const mask = computeValidCastlingMask(placement)
  const invalid: Array<keyof CastlingMask> = []
  for (const flag of ['K', 'Q', 'k', 'q'] as const) {
    if (castling.includes(flag) && !mask[flag]) invalid.push(flag)
  }
  return invalid
}

/**
 * Strips impossible castling flags (missing King or same-color Rook on home square)
 * from a FEN string without throwing. Idempotent and safe for legacy/stored positions.
 */
export function sanitizeFenCastling(fen: string): string {
  const trimmed = fen.trim()
  const parts = trimmed.split(/\s+/)
  if (parts.length !== 6) return fen
  const mask = computeValidCastlingMask(parts[0])
  const current = parts[2]
  if (current === '-') return trimmed
  const sanitized = formatCastlingMask({
    K: current.includes('K') && mask.K,
    Q: current.includes('Q') && mask.Q,
    k: current.includes('k') && mask.k,
    q: current.includes('q') && mask.q,
  })
  if (sanitized === current) return trimmed
  parts[2] = sanitized
  return parts.join(' ')
}

/**
 * Validates a FEN string and returns a clear, localized reason distinguishing
 * syntax/structural issues from chess-position legality issues.
 * Never mutates or silently auto-corrects invalid input.
 */
export function validateFenWithReason(raw: string, lang: Language): FenValidationResult {
  const trimmed = raw.trim()
  if (!trimmed) {
    return {
      ok: false,
      kind: 'format',
      error: lang === 'vi' ? 'FEN không hợp lệ: chuỗi trống.' : 'Invalid FEN: input is empty.',
    }
  }

  const parts = trimmed.split(/\s+/)
  if (parts.length !== 6) {
    return {
      ok: false,
      kind: 'format',
      error:
        lang === 'vi'
          ? `FEN không hợp lệ: cần đúng 6 trường cách nhau bởi dấu cách (hiện có ${parts.length}).`
          : `Invalid FEN: expected 6 space-separated fields (got ${parts.length}).`,
    }
  }

  const [placement, turn, castling, enPassant, halfmove, fullmove] = parts
  const ranks = placement.split('/')
  if (ranks.length !== 8) {
    return {
      ok: false,
      kind: 'format',
      error:
        lang === 'vi'
          ? `FEN không hợp lệ: bàn cờ phải có 8 hàng ngăn bằng "/" (hiện có ${ranks.length}).`
          : `Invalid FEN: board placement must have 8 ranks separated by "/" (got ${ranks.length}).`,
    }
  }

  if (turn !== 'w' && turn !== 'b') {
    return {
      ok: false,
      kind: 'format',
      error:
        lang === 'vi'
          ? `FEN không hợp lệ: lượt đi phải là "w" hoặc "b" (hiện là "${turn}").`
          : `Invalid FEN: side to move must be "w" or "b" (got "${turn}").`,
    }
  }

  if (!/^(?:-|[KQkq]{1,4})$/.test(castling) || (castling !== '-' && new Set(castling).size !== castling.length)) {
    return {
      ok: false,
      kind: 'format',
      error:
        lang === 'vi'
          ? `FEN không hợp lệ: quyền nhập thành không đúng định dạng ("${castling}").`
          : `Invalid FEN: invalid castling rights ("${castling}").`,
    }
  }

  if (!/^(?:-|[a-h][36])$/.test(enPassant)) {
    return {
      ok: false,
      kind: 'format',
      error:
        lang === 'vi'
          ? `FEN không hợp lệ: ô bắt tốt qua đường phải là "-" hoặc ô hàng 3/6 ("${enPassant}").`
          : `Invalid FEN: en passant square must be "-" or a rank 3/6 square ("${enPassant}").`,
    }
  }

  if (!/^\d+$/.test(halfmove) || !/^[1-9]\d*$/.test(fullmove)) {
    return {
      ok: false,
      kind: 'format',
      error:
        lang === 'vi'
          ? 'FEN không hợp lệ: halfmove phải ≥ 0 và fullmove phải ≥ 1.'
          : 'Invalid FEN: halfmove must be ≥ 0 and fullmove must be ≥ 1.',
    }
  }

  // Structural/legality validation from chess.js
  const checked = validateFen(trimmed)
  if (!checked.ok) {
    const reason = checked.error ?? 'Invalid FEN position.'
    return {
      ok: false,
      kind: /rank|square|file|field|piece|half|full|turn|castling|en passant/i.test(reason)
        ? 'format'
        : 'position',
      error:
        lang === 'vi'
          ? `FEN không hợp lệ: ${localizeChessJsFenError(reason)}`
          : `Invalid FEN: ${reason}`,
    }
  }

  // Check additional positional rules chess.js may accept
  let whiteKings = 0
  let blackKings = 0
  for (const ch of placement) {
    if (ch === 'K') whiteKings += 1
    else if (ch === 'k') blackKings += 1
  }
  if (whiteKings !== 1 || blackKings !== 1) {
    return {
      ok: false,
      kind: 'position',
      error:
        lang === 'vi'
          ? `FEN không hợp lệ: mỗi bên phải có đúng 1 Vua (Trắng: ${whiteKings}, Đen: ${blackKings}).`
          : `Invalid FEN: each side must have exactly 1 king (White: ${whiteKings}, Black: ${blackKings}).`,
    }
  }

  if (/[pP]/.test(ranks[0]) || /[pP]/.test(ranks[7])) {
    return {
      ok: false,
      kind: 'position',
      error:
        lang === 'vi'
          ? 'FEN không hợp lệ: không thể có quân Tốt trên hàng 1 hoặc hàng 8.'
          : 'Invalid FEN: pawns cannot be placed on the 1st or 8th rank.',
    }
  }

  const invalidCastling = getInvalidCastlingFlags(placement, castling)
  if (invalidCastling.length > 0) {
    return {
      ok: false,
      kind: 'position',
      error:
        lang === 'vi'
          ? `FEN không hợp lệ: quyền nhập thành (${invalidCastling.join(', ')}) không khớp với vị trí Vua/Xe (thiếu Vua hoặc Xe cùng màu ở ô gốc).`
          : `Invalid FEN: castling rights (${invalidCastling.join(', ')}) do not match King/Rook placement (missing same-color King or Rook on home square).`,
    }
  }

  try {
    const chess = new Chess(trimmed)
    return { ok: true, fen: chess.fen() }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to load position.'
    return {
      ok: false,
      kind: 'position',
      error: lang === 'vi' ? `FEN không hợp lệ: ${localizeChessJsFenError(msg)}` : `Invalid FEN: ${msg}`,
    }
  }
}

function localizeChessJsFenError(error: string): string {
  const lower = error.replace(/^invalid fen:\s*/i, '').toLowerCase()
  if (lower.includes('missing white king')) return 'thiếu Vua Trắng.'
  if (lower.includes('missing black king')) return 'thiếu Vua Đen.'
  if (lower.includes('too many white kings') || lower.includes('two white kings') || lower.includes('more than one white king'))
    return 'có nhiều hơn 1 Vua Trắng.'
  if (lower.includes('too many black kings') || lower.includes('two black kings') || lower.includes('more than one black king'))
    return 'có nhiều hơn 1 Vua Đen.'
  if (lower.includes('too many squares') || lower.includes('not enough squares'))
    return 'số ô trên một hàng không bằng 8.'
  if (lower.includes('consecutive digits')) return 'có hai chữ số liên tiếp trong mô tả hàng.'
  if (lower.includes('invalid piece')) return 'ký hiệu quân cờ không hợp lệ.'
  if (lower.includes('pawn') && (lower.includes('edge row') || lower.includes('1st') || lower.includes('8th') || lower.includes('rank')))
    return 'không thể có quân Tốt trên hàng 1 hoặc hàng 8.'
  if (lower.includes('castling')) return 'quyền nhập thành không khớp với vị trí Vua/Xe.'
  if (lower.includes('en passant')) return 'ô bắt tốt qua đường không hợp lệ.'
  if (lower.includes('opponent king') || lower.includes('in check'))
    return 'Vua của bên vừa đi đang bị chiếu (thế cờ không hợp lệ).'
  return error.replace(/^invalid fen:\s*/i, '')
}
