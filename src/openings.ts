import { Chess } from 'chess.js'
import { buildPosition, gameOutcome, getPersonalPlayerColor, toUci } from './chess'
import type { Color, GameRecord } from './chess'

export interface OpeningEntry {
  eco: string
  name: string
  moves: string[]
  summaryVi: string
  summaryEn: string
  planVi: string
  planEn: string
}

export const openingBook: readonly OpeningEntry[] = [
  {
    eco: 'C50',
    name: 'Italian Game',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
    summaryVi: 'Khai cuộc cổ điển nhắm trực tiếp vào điểm yếu f7.',
    summaryEn: 'Classical opening targeting the f7 square immediately.',
    planVi: 'Phát triển nhanh, nhập thành sớm và chuẩn bị d3/c3 mở trung tâm.',
    planEn: 'Develop rapidly, castle early, and prepare c3 + d4.',
  },
  {
    eco: 'C54',
    name: 'Giuoco Piano',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3'],
    summaryVi: 'Thế cờ cân bằng, nhấn mạnh cấu trúc tốt trung tâm.',
    summaryEn: 'Balanced classical line emphasizing central pawn play.',
    planVi: 'Xây dựng trung tâm d4 và điều động mã qua d2-f1-g3.',
    planEn: 'Build a d4 center and maneuver the knight via d2-f1-g3.',
  },
  {
    eco: 'C60',
    name: 'Ruy Lopez',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
    summaryVi: 'Một trong những khai cuộc sâu sắc và phổ biến nhất lịch sử cờ vua.',
    summaryEn: 'One of the richest and most popular classical openings.',
    planVi: 'Gây áp lực lên mã c6 và gián tiếp kiểm soát ô e5.',
    planEn: 'Pressure the c6 knight and indirectly contest e5.',
  },
  {
    eco: 'C65',
    name: 'Ruy Lopez: Berlin Defense',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'],
    summaryVi: 'Phòng thủ cực kỳ vững chắc của Đen ở cấp độ đỉnh cao.',
    summaryEn: 'Ultra-solid Black defense favored at top level.',
    planVi: 'Sẵn sàng đổi hậu vào tàn cuộc có cặp tượng.',
    planEn: 'Willing to enter a solid queenless middlegame with the bishop pair.',
  },
  {
    eco: 'C45',
    name: 'Scotch Game',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'],
    summaryVi: 'Mở trung tâm sớm để giành không gian và thế chủ động.',
    summaryEn: 'Early central break aiming for space and initiative.',
    planVi: 'Sau exd4 Nxd4, giữ ưu thế không gian trung tâm.',
    planEn: 'Recapture Nxd4 and press with active pieces.',
  },
  {
    eco: 'C42',
    name: 'Petrov Defense',
    moves: ['e4', 'e5', 'Nf3', 'Nf6'],
    summaryVi: 'Phòng thủ đối xứng vững chắc phản công ngay vào tốt e4.',
    summaryEn: 'Symmetrical counterattacking defense against e4.',
    planVi: 'Đơn giản hóa thế cờ và cân bằng trung tâm.',
    planEn: 'Simplify cleanly and equalize in the center.',
  },
  {
    eco: 'C25',
    name: 'Vienna Game',
    moves: ['e4', 'e5', 'Nc3'],
    summaryVi: 'Chuẩn bị f4 hoặc phát triển linh hoạt kiểu Gambit Vua an toàn hơn.',
    summaryEn: 'Flexible setup preparing f4 without premature exposure.',
    planVi: 'Tấn công cánh vua khi Đen phát triển thiếu chính xác.',
    planEn: 'Launch a kingside initiative with f4 when appropriate.',
  },
  {
    eco: 'C30',
    name: "King's Gambit",
    moves: ['e4', 'e5', 'f4'],
    summaryVi: 'Gambit táo bạo hy sinh tốt để mở cột f và tăng tốc phát triển.',
    summaryEn: 'Aggressive gambit sacrificing a pawn for open lines.',
    planVi: 'Mở cột f cho xe và dồn quân tấn công f7.',
    planEn: 'Open the f-file and target the f7 weakness.',
  },
  {
    eco: 'B20',
    name: 'Sicilian Defense',
    moves: ['e4', 'c5'],
    summaryVi: 'Câu trả lời chiến đấu nhất trước 1.e4, tạo thế bất đối xứng.',
    summaryEn: 'The most fighting reply to 1.e4, creating imbalance.',
    planVi: 'Trắng tấn công cánh vua, Đen phản công ở cột c và cánh hậu.',
    planEn: 'White attacks on the kingside; Black counterplays on the c-file.',
  },
  {
    eco: 'B90',
    name: 'Sicilian Najdorf',
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'],
    summaryVi: 'Biến sắc bén bậc nhất của Sicilian, ngăn Nb5 và chuẩn bị e5/b5.',
    summaryEn: 'Razor-sharp Sicilian controlling b5 and preparing e5 or b5.',
    planVi: 'Đen linh hoạt chuyển e5 hoặc e6 tùy theo cách bố trí của Trắng.',
    planEn: 'Black chooses flexibly between e5 and e6 setups.',
  },
  {
    eco: 'B22',
    name: 'Sicilian Alapin',
    moves: ['e4', 'c5', 'c3'],
    summaryVi: 'Cách chống Sicilian chắc chắn bằng ý đồ xây dựng cặp tốt e4-d4.',
    summaryEn: 'Solid anti-Sicilian aiming for a strong e4-d4 center.',
    planVi: 'Chiếm lĩnh trung tâm mà không đi vào lý thuyết dài dòng.',
    planEn: 'Claim central space while sidestepping main-line theory.',
  },
  {
    eco: 'C00',
    name: 'French Defense',
    moves: ['e4', 'e6'],
    summaryVi: 'Chuẩn bị d5 để phản công trung tâm và giữ cấu trúc chắc chắn.',
    summaryEn: 'Prepares d5 with a resilient pawn chain.',
    planVi: 'Đen tấn công gốc tốt d4 bằng c5 và f6.',
    planEn: 'Black undermines d4 using c5 and f6.',
  },
  {
    eco: 'C02',
    name: 'French Advance',
    moves: ['e4', 'e6', 'd4', 'd5', 'e5'],
    summaryVi: 'Trắng khóa trung tâm giành không gian; Đen đánh vào chân d4.',
    summaryEn: 'Closed center granting White space while Black hits d4.',
    planVi: 'Đen đi c5, Nc6, Qb6 gây áp lực tối đa lên d4.',
    planEn: 'Black plays c5, Nc6, Qb6 to pile up on d4.',
  },
  {
    eco: 'B10',
    name: 'Caro-Kann Defense',
    moves: ['e4', 'c6'],
    summaryVi: 'Vững chắc như French nhưng giữ đường thoáng cho tượng ô sáng c8.',
    summaryEn: 'Solid defense keeping the light-squared bishop active.',
    planVi: 'Đen đi d5, phát triển tượng ra f5 hoặc g4 trước khi đóng e6.',
    planEn: 'Develop the c8 bishop outside the pawn chain before playing e6.',
  },
  {
    eco: 'B01',
    name: 'Scandinavian Defense',
    moves: ['e4', 'd5'],
    summaryVi: 'Thách thức ngay lập tức tốt e4 của Trắng ở nước đầu tiên.',
    summaryEn: 'Immediate central challenge on move one.',
    planVi: 'Sau exd5 Qxd5, đưa hậu về a5 hoặc d6 và phát triển nhanh.',
    planEn: 'Recapture safely and develop solidly around c6-e6.',
  },
  {
    eco: 'B07',
    name: 'Pirc Defense',
    moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6'],
    summaryVi: 'Khai cuộc siêu hiện đại để Trắng chiếm trung tâm rồi phản công sau.',
    summaryEn: 'Hypermodern defense letting White build a center to target later.',
    planVi: 'Fianchetto tượng g7 và phá trung tâm bằng c5 hoặc e5.',
    planEn: 'Fianchetto the bishop and strike back with c5 or e5.',
  },
  {
    eco: 'D06',
    name: "Queen's Gambit",
    moves: ['d4', 'd5', 'c4'],
    summaryVi: 'Tấn công vào tốt d5 để giành quyền kiểm soát trung tâm.',
    summaryEn: 'Fundamental opening contesting the d5 square.',
    planVi: 'Tạo áp lực chiến lược ở trung tâm và cánh hậu.',
    planEn: 'Fight for central control and queenside initiative.',
  },
  {
    eco: 'D30',
    name: "Queen's Gambit Declined",
    moves: ['d4', 'd5', 'c4', 'e6'],
    summaryVi: 'Lựa chọn cổ điển cực kỳ chắc chắn trước Gambit Hậu.',
    summaryEn: 'Classical, rock-solid reply declining the pawn.',
    planVi: 'Giữ vững điểm d5 và chờ thời điểm phá c5 hoặc e5.',
    planEn: 'Hold d5 firmly and prepare c5 or e5 breaks.',
  },
  {
    eco: 'D20',
    name: "Queen's Gambit Accepted",
    moves: ['d4', 'd5', 'c4', 'dxc4'],
    summaryVi: 'Đen nhận tốt tạm thời để giải phóng thế cờ và phản công c5.',
    summaryEn: 'Accepts the pawn temporarily for active counterplay.',
    planVi: 'Không cố giữ c4; tập trung phát triển và đánh c5.',
    planEn: 'Avoid clinging to c4; aim for rapid development and c5.',
  },
  {
    eco: 'D10',
    name: 'Slav Defense',
    moves: ['d4', 'd5', 'c4', 'c6'],
    summaryVi: 'Bảo vệ d5 mà không khóa tượng ô sáng c8.',
    summaryEn: 'Supports d5 while keeping the c8 bishop free.',
    planVi: 'Rất bền vững, thường đi Bf5 rồi e6.',
    planEn: 'Develop Bf5 before closing with e6.',
  },
  {
    eco: 'D02',
    name: 'London System',
    moves: ['d4', 'd5', 'Bf4'],
    summaryVi: 'Hệ thống khai cuộc dễ học, vững chắc trước hầu hết câu trả lời.',
    summaryEn: 'Reliable setup adaptable against almost any Black reply.',
    planVi: 'Xếp tam giác tốt c3-d4-e3, đưa mã lên e5 khi phù hợp.',
    planEn: 'Build the c3-d4-e3 triangle and outpost a knight on e5.',
  },
  {
    eco: 'E60',
    name: "King's Indian Defense",
    moves: ['d4', 'Nf6', 'c4', 'g6'],
    summaryVi: 'Khai cuộc phản công mạnh mẽ cánh vua của Đen.',
    summaryEn: 'Dynamic counterattacking setup targeting the kingside.',
    planVi: 'Đen thường đẩy e5 rồi f5-f4 phát động tấn công.',
    planEn: 'Strike with e5 followed by kingside expansion f5-f4.',
  },
  {
    eco: 'E20',
    name: 'Nimzo-Indian Defense',
    moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'],
    summaryVi: 'Ghim mã c3 để kiểm soát ô e4 và phá cấu trúc tốt Trắng.',
    summaryEn: 'Pins the c3 knight to fight for e4 control.',
    planVi: 'Gây áp lực chiến lược lâu dài lên tốt chồng c3-c4.',
    planEn: 'Target doubled c-pawns or blockade the center.',
  },
  {
    eco: 'D80',
    name: 'Grünfeld Defense',
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5'],
    summaryVi: 'Phá trung tâm Trắng sớm bằng sức mạnh của tượng g7.',
    summaryEn: 'Hypermodern defense attacking White’s center immediately.',
    planVi: 'Tấn công d4 bằng c5, Bg7 và Nc6.',
    planEn: 'Pressure d4 along the long diagonal.',
  },
  {
    eco: 'E00',
    name: 'Catalan Opening',
    moves: ['d4', 'Nf6', 'c4', 'e6', 'g3'],
    summaryVi: 'Kết hợp ưu thế trung tâm của Gambit Hậu và đường chéo dài g2.',
    summaryEn: 'Combines Queen’s Gambit pressure with a fianchettoed bishop.',
    planVi: 'Đặt áp lực dai dẳng lên cánh hậu Đen qua đường chéo h1-a8.',
    planEn: 'Exert long-term pressure down the h1-a8 diagonal.',
  },
  {
    eco: 'A10',
    name: 'English Opening',
    moves: ['c4'],
    summaryVi: 'Kiểm soát ô d5 từ bên cánh, dễ chuyển hóa sang nhiều hệ thống.',
    summaryEn: 'Flexible flank opening fighting for d5.',
    planVi: 'Thường kết hợp g3-Bg2 tạo sức ép ở cánh hậu.',
    planEn: 'Often pairs with a kingside fianchetto.',
  },
  {
    eco: 'A04',
    name: 'Réti Opening',
    moves: ['Nf3', 'd5', 'c4'],
    summaryVi: 'Khai cuộc linh hoạt kiểm soát trung tâm từ xa.',
    summaryEn: 'Hypermodern flank system delaying central pawn advances.',
    planVi: 'Tránh lý thuyết nặng và chuyển sang thế cờ phù hợp phong cách.',
    planEn: 'Transpose favorably while pressuring d5 from afar.',
  },
  {
    eco: 'A80',
    name: 'Dutch Defense',
    moves: ['d4', 'f5'],
    summaryVi: 'Đen chủ động kiểm soát e4 ngay từ nước đầu tiên.',
    summaryEn: 'Combative response fighting immediately for e4.',
    planVi: 'Xây dựng tấn công cánh vua nhưng lưu ý độ an toàn của vua.',
    planEn: 'Play for kingside activity while watching king safety.',
  },
  {
    eco: 'C40',
    name: "King's Pawn Opening",
    moves: ['e4'],
    summaryVi: 'Mở đường cho Hậu và Tượng, chiếm lĩnh trung tâm ngay lập tức.',
    summaryEn: 'Immediate central claim opening lines for queen and bishop.',
    planVi: 'Phát triển nhanh quân nhẹ và nhập thành sớm.',
    planEn: 'Develop minor pieces rapidly and castle early.',
  },
  {
    eco: 'D00',
    name: "Queen's Pawn Opening",
    moves: ['d4'],
    summaryVi: 'Khai cuộc chắc chắn với tốt trung tâm được hậu bảo vệ.',
    summaryEn: 'Solid central opening with a defended d-pawn.',
    planVi: 'Chuyển sang Gambit Hậu, London hoặc hệ thống Indian.',
    planEn: 'Transition into Queen’s Gambit, London, or Indian setups.',
  },
]

let activeBook: OpeningEntry[] = [...openingBook]
let fullBookPromise: Promise<OpeningEntry[]> | null = null
let openingBookVersion = 0
let fullBookLoaded = false
const bookListeners = new Set<() => void>()

export function getOpeningBook(): readonly OpeningEntry[] {
  return activeBook
}

export function getOpeningBookVersion(): number {
  return openingBookVersion
}

export function isFullOpeningBookLoaded(): boolean {
  return fullBookLoaded
}

export function subscribeOpeningBook(listener: () => void): () => void {
  bookListeners.add(listener)
  return () => {
    bookListeners.delete(listener)
  }
}

export async function loadFullOpeningBook(): Promise<OpeningEntry[]> {
  if (fullBookPromise) return fullBookPromise
  fullBookPromise = fetch('/data/eco-openings.json')
    .then((res) => (res.ok ? (res.json() as Promise<Array<[string, string, string]>>) : []))
    .then((rows) => {
      if (!Array.isArray(rows) || rows.length === 0) return activeBook
      const curatedByKey = new Map(openingBook.map((e) => [e.moves.join(' '), e]))
      const expanded: OpeningEntry[] = rows.map(([eco, name, movesStr]) => {
        const curated = curatedByKey.get(movesStr)
        if (curated) return curated
        return {
          eco,
          name,
          moves: movesStr.split(' ').filter(Boolean),
          summaryVi: `Biến thể khai cuộc ${eco}: ${name}.`,
          summaryEn: `Opening variation ${eco}: ${name}.`,
          planVi: 'Phát triển nhanh quân nhẹ, kiểm soát trung tâm và nhập thành sớm.',
          planEn: 'Develop minor pieces rapidly, fight for the center, and castle safely.',
        }
      })
      activeBook = expanded
      fullBookLoaded = true
      openingBookVersion += 1
      for (const listener of bookListeners) listener()
      return activeBook
    })
    .catch(() => activeBook)
  return fullBookPromise
}

export function detectOpening(sanHistory: readonly string[]): OpeningEntry | null {
  let best: OpeningEntry | null = null
  for (const entry of activeBook) {
    if (entry.moves.length > sanHistory.length) continue
    const matches = entry.moves.every((move, idx) => sanHistory[idx] === move)
    if (matches && (!best || entry.moves.length > best.moves.length)) {
      best = entry
    }
  }
  return best
}

export interface OpeningContinuation {
  san: string
  entries: OpeningEntry[]
}

export function getOpeningContinuations(sanHistory: readonly string[]): OpeningContinuation[] {
  const map = new Map<string, OpeningEntry[]>()
  for (const entry of activeBook) {
    if (entry.moves.length <= sanHistory.length) continue
    const matchesPrefix = sanHistory.every((move, idx) => entry.moves[idx] === move)
    if (!matchesPrefix) continue
    const nextMove = entry.moves[sanHistory.length]
    const bucket = map.get(nextMove) ?? []
    bucket.push(entry)
    map.set(nextMove, bucket)
  }
  return Array.from(map, ([san, entries]) => ({ san, entries })).sort(
    (a, b) => b.entries.length - a.entries.length,
  )
}

export interface OpeningStatRow {
  eco: string
  name: string
  games: number
  wins: number
  draws: number
  losses: number
}

export function computeOpeningStats(games: readonly GameRecord[]): OpeningStatRow[] {
  const map = new Map<string, OpeningStatRow>()
  for (const game of games) {
    if (game.moves.length === 0) continue
    const pos = buildPosition(game)
    const outcome = gameOutcome(game, pos)
    if (!outcome) continue
    const opening = detectOpening(pos.history())
    if (!opening) continue
    const row = map.get(opening.eco) ?? {
      eco: opening.eco,
      name: opening.name,
      games: 0,
      wins: 0,
      draws: 0,
      losses: 0,
    }
    row.games += 1
    if (outcome.winner === null) {
      row.draws += 1
    } else {
      const userColor = getPersonalPlayerColor(game)
      if (!userColor) continue
      if (outcome.winner === userColor) row.wins += 1
      else row.losses += 1
    }
    map.set(opening.eco, row)
  }
  return Array.from(map.values()).sort((a, b) => b.games - a.games)
}

/**
 * Returns the canonical identity of a chess position (placement, side to move,
 * castling rights, en passant target) so transpositions merge cleanly while
 * positions differing in turn or castling rights remain distinct.
 */
export function canonicalPositionKey(fen: string): string {
  const parts = fen.trim().split(/\s+/)
  if (parts.length >= 6 && parts[3] !== '-') {
    try {
      // chess.js emits an en passant target only when a legal capture exists.
      return new Chess(fen).fen().split(' ').slice(0, 4).join(' ')
    } catch {
      // Preserve the original identity when the input is not a valid full FEN.
    }
  }
  return parts.length >= 4 ? parts.slice(0, 4).join(' ') : fen.trim()
}

export interface ExplorerMoveStat {
  san: string
  uci: string
  nextKey: string
  games: number
  wins: number
  draws: number
  losses: number
  winRate: number
  lowSample: boolean
}

export interface ExplorerPositionNode {
  key: string
  fen: string
  games: number
  wins: number
  draws: number
  losses: number
  winRate: number
  lowSample: boolean
  gameIds: string[]
  continuations: ExplorerMoveStat[]
}

export interface PersonalOpeningExplorerFilters {
  color?: 'all' | Color
  source?: 'all' | 'bot' | 'local' | 'imported'
  days?: 7 | 30 | 90 | 'all'
  now?: number
  maxPlies?: number
}

export interface PersonalOpeningTree {
  rootKey: string
  includedGames: number
  excludedGames: number
  nodes: Map<string, ExplorerPositionNode>
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

/**
 * Builds a transposition-aware personal opening tree from completed personal games.
 * Excludes unfinished, neutral, and isolated practice games by default.
 */
export function buildPersonalOpeningTree(
  games: readonly GameRecord[],
  filters: PersonalOpeningExplorerFilters = {},
): PersonalOpeningTree {
  const { color = 'all', source = 'all', days = 'all', now = Date.now(), maxPlies = 24 } = filters
  const cutoff = days === 'all' ? 0 : now - days * 86_400_000
  const nodes = new Map<
    string,
    {
      fen: string
      gameResults: Map<string, 'w' | 'd' | 'l'>
      moves: Map<string, { san: string; uci: string; nextKey: string; gameResults: Map<string, 'w' | 'd' | 'l'> }>
    }
  >()
  const rootKey = canonicalPositionKey(START_FEN)
  nodes.set(rootKey, { fen: START_FEN, gameResults: new Map(), moves: new Map() })

  let includedGames = 0
  let excludedGames = 0

  for (const game of games) {
    if (game.startingFen || game.moves.length === 0 || game.isPractice) {
      excludedGames += 1
      continue
    }
    const userColor = getPersonalPlayerColor(game)
    if (!userColor) {
      excludedGames += 1
      continue
    }
    if (color !== 'all' && userColor !== color) {
      excludedGames += 1
      continue
    }
    const isImported = Boolean(game.imported)
    if (source === 'imported' && !isImported) {
      excludedGames += 1
      continue
    }
    if (source === 'bot' && (isImported || game.mode !== 'bot')) {
      excludedGames += 1
      continue
    }
    if (source === 'local' && (isImported || game.mode === 'bot')) {
      excludedGames += 1
      continue
    }
    const ts = Date.parse(game.updatedAt)
    if (cutoff > 0 && Number.isFinite(ts) && ts < cutoff) {
      excludedGames += 1
      continue
    }

    const finalPos = buildPosition(game)
    const outcome = gameOutcome(game, finalPos)
    if (!outcome) {
      excludedGames += 1
      continue
    }
    const res: 'w' | 'd' | 'l' =
      outcome.winner === null ? 'd' : outcome.winner === userColor ? 'w' : 'l'

    includedGames += 1
    const replay = new Chess()
    const limit = Math.min(game.moves.length, maxPlies)
    for (let ply = 0; ply < limit; ply += 1) {
      const beforeFen = replay.fen()
      const key = canonicalPositionKey(beforeFen)
      let node = nodes.get(key)
      if (!node) {
        node = { fen: beforeFen, gameResults: new Map(), moves: new Map() }
        nodes.set(key, node)
      }
      node.gameResults.set(game.id, res)

      const applied = replay.move(game.moves[ply])
      if (!applied) break
      const afterFen = replay.fen()
      const nextKey = canonicalPositionKey(afterFen)
      const uci = toUci(game.moves[ply])
      let moveEntry = node.moves.get(uci)
      if (!moveEntry) {
        moveEntry = { san: applied.san, uci, nextKey, gameResults: new Map() }
        node.moves.set(uci, moveEntry)
      }
      moveEntry.gameResults.set(game.id, res)

      if (!nodes.has(nextKey)) {
        nodes.set(nextKey, { fen: afterFen, gameResults: new Map(), moves: new Map() })
      }
      nodes.get(nextKey)!.gameResults.set(game.id, res)
    }
  }

  const outNodes = new Map<string, ExplorerPositionNode>()
  for (const [key, raw] of nodes.entries()) {
    let wins = 0
    let draws = 0
    let losses = 0
    for (const r of raw.gameResults.values()) {
      if (r === 'w') wins += 1
      else if (r === 'd') draws += 1
      else losses += 1
    }
    const total = wins + draws + losses
    const continuations: ExplorerMoveStat[] = Array.from(raw.moves.values())
      .map((m) => {
        let mw = 0
        let md = 0
        let ml = 0
        for (const r of m.gameResults.values()) {
          if (r === 'w') mw += 1
          else if (r === 'd') md += 1
          else ml += 1
        }
        const mt = mw + md + ml
        return {
          san: m.san,
          uci: m.uci,
          nextKey: m.nextKey,
          games: mt,
          wins: mw,
          draws: md,
          losses: ml,
          winRate: mt > 0 ? Math.round(((mw + md * 0.5) / mt) * 100) : 0,
          lowSample: mt < 5,
        }
      })
      .sort((a, b) => b.games - a.games || b.winRate - a.winRate)

    outNodes.set(key, {
      key,
      fen: raw.fen,
      games: total,
      wins,
      draws,
      losses,
      winRate: total > 0 ? Math.round(((wins + draws * 0.5) / total) * 100) : 0,
      lowSample: total < 5,
      gameIds: Array.from(raw.gameResults.keys()),
      continuations,
    })
  }

  return { rootKey, includedGames, excludedGames, nodes: outNodes }
}
