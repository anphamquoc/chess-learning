import { Chess } from 'chess.js'
import { fromUci } from './chess'
import type { Language } from './settings'

export type MoveClass =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'

export interface MoveClassMeta {
  symbol: string
  color: string
  labelVi: string
  labelEn: string
}

export const moveClassMeta: Record<MoveClass, MoveClassMeta> = {
  book: { symbol: 'B', color: '#a89f91', labelVi: 'Khai cuộc sách', labelEn: 'Book' },
  brilliant: { symbol: '!!', color: '#26c6da', labelVi: 'Xuất sắc', labelEn: 'Brilliant' },
  great: { symbol: '!', color: '#58a6ff', labelVi: 'Nước hay', labelEn: 'Great' },
  best: { symbol: '★', color: '#3fb97c', labelVi: 'Tốt nhất', labelEn: 'Best' },
  good: { symbol: '✓', color: '#7ee787', labelVi: 'Tốt', labelEn: 'Good' },
  inaccuracy: { symbol: '?!', color: '#e3b341', labelVi: 'Thiếu chính xác', labelEn: 'Inaccuracy' },
  mistake: { symbol: '?', color: '#f0883e', labelVi: 'Sai lầm', labelEn: 'Mistake' },
  blunder: { symbol: '??', color: '#f85149', labelVi: 'Lỗi nặng', labelEn: 'Blunder' },
}

export function classifyReviewedMove(params: {
  lossCp: number
  isBook?: boolean
  playedUci?: string
  bestUci?: string | null
}): MoveClass {
  if (params.isBook) return 'book'
  if (params.lossCp <= 15) {
    if (params.playedUci && params.bestUci && params.playedUci === params.bestUci) return 'best'
    return 'best'
  }
  if (params.lossCp <= 50) return 'good'
  if (params.lossCp <= 100) return 'inaccuracy'
  if (params.lossCp <= 250) return 'mistake'
  return 'blunder'
}

export function estimateGameElo(accuracyPct: number): number {
  const clamped = Math.max(20, Math.min(100, accuracyPct))
  return Math.round((400 + (clamped - 20) * 25) / 25) * 25
}

export function computePhaseAccuracy(
  lossesByPly: Array<{ ply: number; lossCp: number }>,
  totalPlies: number,
): { opening: number | null; middlegame: number | null; endgame: number | null } {
  const openingEnd = Math.min(16, Math.ceil(totalPlies * 0.25))
  const endgameStart = Math.max(openingEnd + 1, Math.floor(totalPlies * 0.72))

  const avg = (items: number[]) =>
    items.length === 0
      ? null
      : Math.max(0, Math.min(100, Math.round(100 * Math.exp(-0.004 * (items.reduce((a, b) => a + b, 0) / items.length)))))

  const opening: number[] = []
  const middlegame: number[] = []
  const endgame: number[] = []
  for (const item of lossesByPly) {
    if (item.ply < openingEnd) opening.push(item.lossCp)
    else if (item.ply >= endgameStart) endgame.push(item.lossCp)
    else middlegame.push(item.lossCp)
  }

  return {
    opening: avg(opening),
    middlegame: avg(middlegame),
    endgame: avg(endgame),
  }
}

export function explainReviewedMove(params: {
  fenBefore: string
  playedUci?: string
  bestUci?: string | null
  lossCp: number | null
  cls: MoveClass
  lang: Language
}): string {
  const { fenBefore, playedUci, bestUci, lossCp, cls, lang } = params
  if (cls === 'book') {
    return lang === 'vi'
      ? 'Nước đi nằm trong lý thuyết khai cuộc phổ biến.'
      : 'A standard theoretical book move.'
  }

  try {
    const posBefore = new Chess(fenBefore)
    const played = playedUci ? fromUci(playedUci) : null
    const best = bestUci ? fromUci(bestUci) : null
    const playedMove = played ? posBefore.move(played) : null
    const posBest = new Chess(fenBefore)
    const bestMove = best ? posBest.move(best) : null

    if (cls === 'best' || cls === 'good') {
      if (playedMove?.san.includes('#')) {
        return lang === 'vi' ? 'Nước chiếu hết kết thúc ván đấu!' : 'Checkmate ends the game!'
      }
      if (playedMove?.captured) {
        return lang === 'vi'
          ? `${playedMove.san} là lựa chọn mạnh, giữ áp lực và cải thiện ưu thế lực lượng.`
          : `${playedMove.san} is a strong capture keeping control of the position.`
      }
      return lang === 'vi'
        ? `${playedMove?.san ?? 'Nước đi'} duy trì thế cờ tốt theo đánh giá của Stockfish.`
        : `${playedMove?.san ?? 'This move'} maintains a solid position according to Stockfish.`
    }

    if (bestMove?.san.includes('#')) {
      return lang === 'vi'
        ? `Bỏ lỡ nước chiếu hết ${bestMove.san}!`
        : `Missed a forced checkmate with ${bestMove.san}!`
    }

    if (bestMove?.captured && (!playedMove || !playedMove.captured)) {
      return lang === 'vi'
        ? `Mất khoảng ${lossCp ?? 0} cp — bỏ lỡ cơ hội ăn quân với ${bestMove.san}.`
        : `Lost ~${lossCp ?? 0} cp — missed winning material with ${bestMove.san}.`
    }

    if (playedMove && !playedMove.captured && lossCp !== null && lossCp >= 200) {
      return lang === 'vi'
        ? `${playedMove.san} làm mất lợi thế lớn (~${lossCp} cp). Tốt hơn nên đi ${bestMove?.san ?? bestUci}.`
        : `${playedMove.san} gives away a major advantage (~${lossCp} cp). ${bestMove?.san ?? bestUci} was stronger.`
    }

    return lang === 'vi'
      ? `Chênh lệch ~${lossCp ?? 0} cp so với nước tối ưu ${bestMove?.san ?? bestUci ?? ''}.`
      : `Roughly ${lossCp ?? 0} cp worse than ${bestMove?.san ?? bestUci ?? 'the engine choice'}.`
  } catch {
    return lang === 'vi'
      ? `Ước lượng mất ${lossCp ?? 0} centipawn.`
      : `Estimated loss of ${lossCp ?? 0} centipawns.`
  }
}
