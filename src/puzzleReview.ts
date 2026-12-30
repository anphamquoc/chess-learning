import { Chess } from 'chess.js'
import type { Square } from './chess'
import type { PackPuzzle } from './puzzlePack'
import { findKnightForkTargets } from './puzzleValidator'
import type { Language } from './settings'

export interface LocalizedPuzzleCopy {
  title: string
  prompt: string
  isFallbackEnglish: boolean
}

export interface PostPuzzleExplanation {
  sanLine: string[]
  sanText: string
  summary: string
  tacticalNote: string
}

const TITLE_VI: Record<string, string> = {
  'The open file': 'Cột mở',
  'A supported queen': 'Hậu được bảo vệ',
  'A knight hits two': 'Mã tấn công đôi',
  'The first rank': 'Hàng ngang thứ nhất',
  'A cornered king': 'Vua bị dồn góc',
  'A checking jump': 'Cú nhảy chiếu đôi',
  'The last step': 'Bước cuối cùng',
  'Pin on the file': 'Ghim trên cột',
  'Long diagonal strike': 'Đòn xiên đường chéo dài',
  'Knight jump mate': 'Chiếu hết ngạt bằng Mã',
  'Back rank invasion': 'Xâm nhập hàng cuối',
  'Rook ladder mate': 'Chiếu hết thang bằng Xe',
  'Knight fork': 'Bắt đôi bằng Mã',
  'Smothered mate': 'Chiếu hết ngạt thở',
  'Diagonal pin': 'Ghim đường chéo',
  'Discovered check': 'Chiếu mở',
  'Queen double attack': 'Tấn công đôi bằng Hậu',
  'Knight underpromotion': 'Phong Mã bất ngờ',
  'Promotion tactic': 'Chiến thuật phong cấp',
  'Forced Mate in 2': 'Chiếu hết bắt buộc 2 nước',
  'Deflection tactic': 'Đòn đánh lạc hướng',
  'Arabian mate': 'Chiếu hết Ả Rập',
  'Master knight fork': 'Bắt đôi Mã cao cấp',
  'Pawn promotion': 'Phong cấp Tốt',
  'Ladder mate in 1': 'Chiếu hết thang 1 nước',
  'Protected queen mate': 'Chiếu hết Hậu được bảo vệ',
  'Forced ladder mate in 2': 'Chiếu hết thang 2 nước',
  'File pin capture': 'Ăn quân bị ghim trên cột',
  'File skewer': 'Xiên quân trên cột',
}

const THEME_VI: Record<string, string> = {
  'Back rank': 'Hàng cuối',
  backRankMate: 'Hàng cuối',
  'Mate in 1': 'Chiếu hết 1 nước',
  mateIn1: 'Chiếu hết 1 nước',
  'Mate in 2': 'Chiếu hết 2 nước',
  mateIn2: 'Chiếu hết 2 nước',
  'Smothered mate': 'Chiếu hết ngạt',
  'Queen and king': 'Hậu & Vua',
  'Knight fork': 'Bắt đôi Mã',
  fork: 'Bắt đôi',
  Pin: 'Ghim quân',
  pin: 'Ghim quân',
  Skewer: 'Xiên quân',
  skewer: 'Xiên quân',
  'Discovered check': 'Chiếu mở',
  'Double attack': 'Tấn công đôi',
  Deflection: 'Đánh lạc hướng',
  Promotion: 'Phong cấp',
  'Endgame tactics': 'Chiến thuật tàn cuộc',
  endgame: 'Tàn cuộc',
}

export function translateThemeLabel(theme: string, lang: Language): string {
  if (lang !== 'vi') return theme
  return THEME_VI[theme] ?? theme
}

export function localizePuzzleCopy(
  puzzle: PackPuzzle,
  lang: Language,
  hideTheme = false,
): LocalizedPuzzleCopy {
  const turn = new Chess(puzzle.fen).turn()
  const sideText =
    lang === 'vi' ? (turn === 'w' ? 'Trắng đi.' : 'Đen đi.') : turn === 'w' ? 'White to move.' : 'Black to move.'

  if (hideTheme) {
    return {
      title: lang === 'vi' ? 'Câu đố chiến thuật' : 'Tactical puzzle',
      prompt: lang === 'vi' ? `${sideText} Tìm nước đi tốt nhất.` : `${sideText} Find the best move.`,
      isFallbackEnglish: false,
    }
  }

  if (lang === 'en') {
    return {
      title: puzzle.title,
      prompt: puzzle.prompt || `${sideText} Find the winning continuation.`,
      isFallbackEnglish: false,
    }
  }

  const mappedTitle = TITLE_VI[puzzle.title]
  const fallbackTitle = mappedTitle ?? (puzzle.title.startsWith('Lichess #') ? puzzle.title : `${translateThemeLabel(puzzle.theme, 'vi')} (${puzzle.title})`)
  const goalPrompt =
    puzzle.goal === 'mate'
      ? puzzle.line.length === 1
        ? `${sideText} Tìm nước chiếu hết trong 1 nước.`
        : `${sideText} Tìm chuỗi nước chiếu hết bắt buộc.`
      : `${sideText} Tìm nước đi chiến thuật tốt nhất.`

  return {
    title: fallbackTitle,
    prompt: goalPrompt,
    isFallbackEnglish: !mappedTitle && !puzzle.title.startsWith('Lichess #'),
  }
}

function getBlockingFriendlyPawns(board: Chess): Square[] {
  const matedColor = board.turn()
  const escapeRank = matedColor === 'w' ? 2 : 7
  let kingFile = -1
  const files = 'abcdefgh'
  const backRank = matedColor === 'w' ? 1 : 8
  for (let f = 0; f < 8; f += 1) {
    const p = board.get(`${files[f]}${backRank}` as Square)
    if (p?.type === 'k' && p.color === matedColor) {
      kingFile = f
      break
    }
  }
  if (kingFile < 0) return []
  const blockers: Square[] = []
  for (let df = -1; df <= 1; df += 1) {
    const nf = kingFile + df
    if (nf < 0 || nf > 7) continue
    const sq = `${files[nf]}${escapeRank}` as Square
    const piece = board.get(sq)
    if (piece?.type === 'p' && piece.color === matedColor) blockers.push(sq)
  }
  return blockers
}

/**
 * Generates a factual, rule-grounded post-puzzle explanation directly from chess.js state.
 * Never fabricates moves or relies on an LLM.
 */
export function buildPostPuzzleExplanation(puzzle: PackPuzzle, lang: Language): PostPuzzleExplanation {
  const chess = new Chess(puzzle.fen)
  const sanLine: string[] = []
  let firstMoveSan = ''
  let lastWasMate = false
  let promotedTo = ''
  let capturedPiece = ''

  for (let i = 0; i < puzzle.line.length; i += 1) {
    const mv = puzzle.line[i]
    try {
      const applied = chess.move(mv)
      if (!applied) break
      sanLine.push(applied.san)
      if (i === 0) {
        firstMoveSan = applied.san
        if (applied.promotion) promotedTo = applied.promotion.toUpperCase()
        if (applied.captured) capturedPiece = applied.captured.toUpperCase()
      }
      lastWasMate = chess.isCheckmate()
    } catch {
      break
    }
  }

  const sanText = sanLine.join(' ')
  const themeText = translateThemeLabel(puzzle.theme, lang)

  if (lastWasMate && (puzzle.theme === 'Back rank' || puzzle.themes?.includes('backRankMate'))) {
    const blockers = getBlockingFriendlyPawns(chess)
    const pawnList = blockers.length ? blockers.join(', ') : ''
    if (lang === 'vi') {
      return {
        sanLine,
        sanText,
        summary: `${firstMoveSan} là nước chiếu hết hàng cuối.`,
        tacticalNote: pawnList
          ? `Vua đối phương bị kẹt ở hàng cuối do các Tốt ${pawnList} chặn đường thoát.`
          : 'Vua đối phương không còn ô thoát ở hàng cuối.',
      }
    }
    return {
      sanLine,
      sanText,
      summary: `${firstMoveSan} delivers back-rank checkmate.`,
      tacticalNote: pawnList
        ? `The opponent king is trapped on the back rank because its own pawns on ${pawnList} block escape.`
        : 'The opponent king has no escape squares from the back rank check.',
    }
  }

  if (lastWasMate) {
    return lang === 'vi'
      ? {
          sanLine,
          sanText,
          summary: `Chuỗi ${sanText} kết thúc bằng chiếu hết (${themeText}).`,
          tacticalNote: 'Vua đối phương bị chiếu và không có nước đỡ hợp lệ nào.',
        }
      : {
          sanLine,
          sanText,
          summary: `The line ${sanText} ends in checkmate (${themeText}).`,
          tacticalNote: 'The opponent king is in check with no legal escape or block.',
        }
  }

  if (puzzle.theme === 'Knight fork') {
    const targets = findKnightForkTargets(puzzle.fen, puzzle.line[0])
    const names = targets.map((t) => {
      const [type, sq] = t.split('@')
      const pieceName =
        lang === 'vi'
          ? type === 'k' ? 'Vua' : type === 'q' ? 'Hậu' : 'Xe'
          : type === 'k' ? 'King' : type === 'q' ? 'Queen' : 'Rook'
      return `${pieceName} (${sq})`
    })
    return lang === 'vi'
      ? {
          sanLine,
          sanText,
          summary: `${firstMoveSan} thực hiện đòn bắt đôi bằng Mã.`,
          tacticalNote: names.length
            ? `Từ ô mới, Mã tấn công đồng thời ${names.join(' và ')}.`
            : 'Mã tấn công đồng thời hai mục tiêu giá trị cao.',
        }
      : {
          sanLine,
          sanText,
          summary: `${firstMoveSan} executes a knight fork.`,
          tacticalNote: names.length
            ? `From its landing square, the knight simultaneously attacks ${names.join(' and ')}.`
            : 'The knight attacks two high-value targets at once.',
        }
  }

  if (promotedTo) {
    return lang === 'vi'
      ? {
          sanLine,
          sanText,
          summary: `${firstMoveSan} phong cấp thành ${promotedTo === 'Q' ? 'Hậu' : promotedTo === 'N' ? 'Mã' : promotedTo}.`,
          tacticalNote: 'Phong cấp tạo ưu thế lực lượng quyết định hoặc đe dọa chiếu hết.',
        }
      : {
          sanLine,
          sanText,
          summary: `${firstMoveSan} promotes to a ${promotedTo === 'Q' ? 'Queen' : promotedTo === 'N' ? 'Knight' : promotedTo}.`,
          tacticalNote: 'Promoting converts the passed pawn into decisive material.',
        }
  }

  if (capturedPiece) {
    return lang === 'vi'
      ? {
          sanLine,
          sanText,
          summary: `${firstMoveSan} khai thác đòn ${themeText} để ăn quân.`,
          tacticalNote: 'Quân bị ghim hoặc không được bảo vệ đầy đủ khiến đối phương chịu thiệt hại vật chất.',
        }
      : {
          sanLine,
          sanText,
          summary: `${firstMoveSan} wins material via ${themeText}.`,
          tacticalNote: 'Exploiting the tactical motif leaves the opponent unable to defend the target.',
        }
  }

  return lang === 'vi'
    ? {
        sanLine,
        sanText,
        summary: `Lời giải chuẩn (${themeText}): ${sanText}.`,
        tacticalNote: 'Nước đi tạo áp lực quyết định mà đối phương không thể hóa giải.',
      }
    : {
        sanLine,
        sanText,
        summary: `Verified solution (${themeText}): ${sanText}.`,
        tacticalNote: 'This move creates a decisive tactical threat.',
      }
}
