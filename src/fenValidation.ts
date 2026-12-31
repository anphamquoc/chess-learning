import { Chess, validateFen } from 'chess.js'
import type { Language } from './settings'

export interface FenValidationResult {
  ok: boolean
  fen?: string
  error?: string
  kind?: 'format' | 'position'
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

  if (!/^(?:-|[KQkq]{1,4})$/.test(castling)) {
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
