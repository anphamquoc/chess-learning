import { appStorage } from './remoteStorage'
export type EndgameCategory = 'Checkmate' | 'Pawn' | 'Rook' | 'Minor' | 'Queen'

export interface EndgameExercise {
  id: string
  category: EndgameCategory
  difficulty: 'basic' | 'intermediate' | 'advanced'
  titleVi: string
  titleEn: string
  fen: string
  goal: 'win' | 'draw'
  hintVi: string
  hintEn: string
}

export const endgameExercises: readonly EndgameExercise[] = [
  // Checkmate (5)
  {
    id: 'kq-mate',
    category: 'Checkmate',
    difficulty: 'basic',
    titleVi: 'Chiếu hết Vua + Hậu',
    titleEn: 'King & Queen Checkmate',
    fen: '4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1',
    goal: 'win',
    hintVi: 'Dùng Hậu thu hẹp không gian và đưa Vua tiến lên hỗ trợ.',
    hintEn: 'Use the queen to restrict the enemy king and bring your king closer.',
  },
  {
    id: 'kr-mate',
    category: 'Checkmate',
    difficulty: 'basic',
    titleVi: 'Chiếu hết Vua + Xe',
    titleEn: 'King & Rook Checkmate',
    fen: '4k3/8/8/8/8/8/R7/4K3 w - - 0 1',
    goal: 'win',
    hintVi: 'Cắt hàng ngang bằng Xe, tạo đối lập Vua và đẩy dần Vua Đen ra biên.',
    hintEn: 'Cut off ranks with the rook and drive the black king toward the edge.',
  },
  {
    id: 'two-rooks-mate',
    category: 'Checkmate',
    difficulty: 'basic',
    titleVi: 'Chiếu hết 2 Xe (Thang)',
    titleEn: 'Two Rooks Ladder Mate',
    fen: '4k3/8/8/8/8/R7/1R6/4K3 w - - 0 1',
    goal: 'win',
    hintVi: 'Hai Xe luân phiên đẩy Vua địch lên hàng 8.',
    hintEn: 'Alternate the two rooks to push the enemy king to the edge.',
  },
  {
    id: 'two-bishops',
    category: 'Checkmate',
    difficulty: 'intermediate',
    titleVi: 'Chiếu hết 2 Tượng',
    titleEn: 'Two Bishops Checkmate',
    fen: '4k3/8/8/8/8/8/2BB4/4K3 w - - 0 1',
    goal: 'win',
    hintVi: 'Phối hợp cặp Tượng tạo bức tường chéo dồn Vua Đen vào góc.',
    hintEn: 'Pair the bishops side by side to herd the king toward a corner.',
  },
  {
    id: 'q-corner-mate',
    category: 'Checkmate',
    difficulty: 'basic',
    titleVi: 'Hậu khóa Vua góc',
    titleEn: 'Queen Corner Mate',
    fen: '7k/8/5KQ1/8/8/8/8/8 w - - 0 1',
    goal: 'win',
    hintVi: 'Đi Qg7# để kết thúc ngay.',
    hintEn: 'Play Qg7# for immediate checkmate.',
  },

  // Pawn (5)
  {
    id: 'kp-opposition',
    category: 'Pawn',
    difficulty: 'basic',
    titleVi: 'Đối lập Vua và Tốt (Opposition)',
    titleEn: 'King & Pawn Opposition',
    fen: '4k3/8/4P3/4K3/8/8/8/8 w - - 0 1',
    goal: 'win',
    hintVi: 'Đưa Vua đứng trước Tốt và giành thế đối lập.',
    hintEn: 'Keep your king in front of the pawn and seize the opposition.',
  },
  {
    id: 'rule-of-square',
    category: 'Pawn',
    difficulty: 'basic',
    titleVi: 'Quy tắc hình vuông',
    titleEn: 'Rule of the Square',
    fen: '8/8/8/P7/8/8/7k/4K3 w - - 0 1',
    goal: 'win',
    hintVi: 'Đẩy Tốt ngay để vua Đen không kịp bước vào hình vuông phong cấp.',
    hintEn: 'Push the pawn immediately so the black king cannot catch it.',
  },
  {
    id: 'protected-passed',
    category: 'Pawn',
    difficulty: 'intermediate',
    titleVi: 'Tốt thông được bảo vệ',
    titleEn: 'Protected Passed Pawn',
    fen: '8/8/2k5/3P4/2P5/4K3/8/8 w - - 0 1',
    goal: 'win',
    hintVi: 'Tốt c4 bảo vệ d5, giải phóng Vua Trắng thâm nhập.',
    hintEn: 'The c4 pawn frees your king to infiltrate.',
  },
  {
    id: 'outside-passed',
    category: 'Pawn',
    difficulty: 'intermediate',
    titleVi: 'Tốt thông xa (Outside Passed)',
    titleEn: 'Outside Passed Pawn',
    fen: '8/8/5pk1/P7/5P2/5K2/8/8 w - - 0 1',
    goal: 'win',
    hintVi: 'Đẩy tốt a để dụ Vua Đen ra xa rồi ăn tốt bên cánh vua.',
    hintEn: 'Decoy the black king with the a-pawn then sweep the kingside.',
  },
  {
    id: 'pawn-breakthrough',
    category: 'Pawn',
    difficulty: 'advanced',
    titleVi: 'Đột phá tốt 3 đấu 3',
    titleEn: 'Three-Pawn Breakthrough',
    fen: '8/5ppp/8/5PPP/8/4K3/8/6k1 w - - 0 1',
    goal: 'win',
    hintVi: 'Thử g6! để mở đường phong cấp.',
    hintEn: 'Look for a pawn sacrifice like g6! to break through.',
  },

  // Rook (5)
  {
    id: 'lucena',
    category: 'Rook',
    difficulty: 'advanced',
    titleVi: 'Thế cờ Lucena (Thắng)',
    titleEn: 'Lucena Position (Win)',
    fen: '1K1k4/1P6/8/8/8/8/r7/4R3 w - - 0 1',
    goal: 'win',
    hintVi: 'Chiếu đẩy Vua Đen sang bên, sau đó dùng Xe xây cầu ở hàng 4.',
    hintEn: 'Push the black king aside and build a bridge with the rook on the 4th rank.',
  },
  {
    id: 'philidor',
    category: 'Rook',
    difficulty: 'advanced',
    titleVi: 'Phòng thủ Philidor (Hòa)',
    titleEn: 'Philidor Defense (Draw)',
    fen: '4k3/8/8/4p3/4K3/4R3/8/4r3 b - - 0 1',
    goal: 'draw',
    hintVi: 'Giữ Xe ở hàng 6 chặn Vua, hoặc đổi Xe nếu giữ hòa được.',
    hintEn: 'Hold the 6th rank against the king and switch to checking from behind.',
  },
  {
    id: 'rook-7th',
    category: 'Rook',
    difficulty: 'intermediate',
    titleVi: 'Xe tích cực hàng 7',
    titleEn: 'Active Rook on 7th Rank',
    fen: '6k1/R4ppp/8/8/8/8/5PPP/6K1 w - - 0 1',
    goal: 'win',
    hintVi: 'Tận dụng Xe hàng 7 để áp đảo tốt Đen.',
    hintEn: 'Keep the rook dominating the seventh rank.',
  },
  {
    id: 'rook-cutoff',
    category: 'Rook',
    difficulty: 'intermediate',
    titleVi: 'Cắt Vua bằng Xe',
    titleEn: 'Cutting Off the King',
    fen: '8/8/3k4/4P3/8/3R4/4K3/r7 w - - 0 1',
    goal: 'win',
    hintVi: 'Giữ Vua Đen bị cắt khỏi tốt e5.',
    hintEn: 'Use your rook to prevent the enemy king from reaching e5.',
  },
  {
    id: 'rook-behind-pawn',
    category: 'Rook',
    difficulty: 'intermediate',
    titleVi: 'Xe đứng sau tốt thông',
    titleEn: 'Rook Behind Passed Pawn',
    fen: '6k1/8/8/P7/8/8/6K1/R3r3 w - - 0 1',
    goal: 'win',
    hintVi: 'Xe phía sau tốt thông càng đẩy càng tăng tầm hoạt động.',
    hintEn: 'Support the passed pawn from behind with the rook.',
  },

  // Minor (4)
  {
    id: 'bishop-wrong-free',
    category: 'Minor',
    difficulty: 'intermediate',
    titleVi: 'Tượng + Tốt cùng màu góc',
    titleEn: 'Bishop & Correct Corner Pawn',
    fen: '7k/7P/6K1/8/8/8/4B3/8 w - - 0 1',
    goal: 'win',
    hintVi: 'Tượng kiểm soát đúng ô phong cấp h8!',
    hintEn: 'Your bishop controls the promotion square h8.',
  },
  {
    id: 'knight-blockade',
    category: 'Minor',
    difficulty: 'intermediate',
    titleVi: 'Mã chặn tốt thông',
    titleEn: 'Knight vs Passed Pawn',
    fen: '8/8/8/8/4p3/8/2N2K2/4k3 w - - 0 1',
    goal: 'win',
    hintVi: 'Dùng Mã phong tỏa đường tiến của tốt e4.',
    hintEn: 'Blockade the pawn with the knight and bring the king.',
  },
  {
    id: 'opp-bishops',
    category: 'Minor',
    difficulty: 'advanced',
    titleVi: 'Tượng khác màu (Giữ hòa)',
    titleEn: 'Opposite-Colored Bishops',
    fen: '8/5k2/5p2/5B2/8/5K2/4b3/8 w - - 0 1',
    goal: 'draw',
    hintVi: 'Phong tỏa trên màu ô của Tượng bạn.',
    hintEn: 'Create a blockade on the color your bishop controls.',
  },
  {
    id: 'bishop-vs-knight',
    category: 'Minor',
    difficulty: 'advanced',
    titleVi: 'Tượng mạnh đấu Mã',
    titleEn: 'Active Bishop vs Knight',
    fen: '8/1p3pkp/p7/8/1B6/8/PP3PPP/6K1 w - - 0 1',
    goal: 'win',
    hintVi: 'Mở thế cờ cho Tượng làm chủ cả hai cánh.',
    hintEn: 'Keep the position open so the bishop dominates both flanks.',
  },

  // Queen (3)
  {
    id: 'q-vs-pawn',
    category: 'Queen',
    difficulty: 'intermediate',
    titleVi: 'Hậu đấu Tốt hàng 7',
    titleEn: 'Queen vs 7th-Rank Pawn',
    fen: '8/8/8/4Q3/8/8/3p4/3k2K1 w - - 0 1',
    goal: 'win',
    hintVi: 'Chiếu liên tục ép Vua Đen đứng trước tốt d2, sau đó kéo Vua Trắng lại gần.',
    hintEn: 'Force the king in front of the pawn so your king can approach.',
  },
  {
    id: 'q-vs-rook',
    category: 'Queen',
    difficulty: 'advanced',
    titleVi: 'Hậu đấu Xe',
    titleEn: 'Queen vs Rook',
    fen: '4k3/8/8/4r3/8/8/4Q3/4K3 w - - 0 1',
    goal: 'win',
    hintVi: 'Đẩy Vua Đen ra biên và tìm đòn bắt đôi Vua + Xe.',
    hintEn: 'Drive the king to the edge and look for a king-rook fork.',
  },
  {
    id: 'q-pawn-vs-q',
    category: 'Queen',
    difficulty: 'advanced',
    titleVi: 'Hậu + Tốt đấu Hậu',
    titleEn: 'Queen + Pawn vs Queen',
    fen: '6k1/5P2/5K2/8/8/8/4q3/4Q3 w - - 0 1',
    goal: 'win',
    hintVi: 'Che chắn các nước chiếu vĩnh viễn để phong cấp.',
    hintEn: 'Shield your king from perpetual checks while preparing to promote.',
  },

  // ---------- Expanded Endgame Pack (+18 positions = 40 total) ----------
  // Checkmate (+3)
  {
    id: 'bn-mate-corner',
    category: 'Checkmate',
    difficulty: 'advanced',
    titleVi: 'Chiếu hết Tượng + Mã (Góc cùng màu)',
    titleEn: 'Bishop & Knight Checkmate',
    fen: '7k/8/5K1B/5N2/8/8/8/8 w - - 0 1',
    goal: 'win',
    hintVi: 'Dồn Vua Đen vào góc cùng màu với Tượng (h1 hoặc a8).',
    hintEn: 'Drive the enemy king toward a corner matching your bishop color.',
  },
  {
    id: 'arabian-endgame',
    category: 'Checkmate',
    difficulty: 'intermediate',
    titleVi: 'Chiếu hết Ả Rập (Xe + Mã)',
    titleEn: 'Arabian Checkmate',
    fen: '7k/5R2/5N2/8/8/8/8/6K1 w - - 0 1',
    goal: 'win',
    hintVi: 'Xe và Mã phối hợp khóa chặt Vua Đen ở h8.',
    hintEn: 'Combine rook and knight to mate the king on h8 (Rh7#).',
  },
  {
    id: 'qb-mate-net',
    category: 'Checkmate',
    difficulty: 'basic',
    titleVi: 'Lưới chiếu hết Hậu + Tượng',
    titleEn: 'Queen & Bishop Mating Net',
    fen: '6k1/8/6B1/8/8/8/6Q1/6K1 w - - 0 1',
    goal: 'win',
    hintVi: 'Tượng kiểm soát ô thoát để Hậu chiếu hết sát Vua.',
    hintEn: 'Use the bishop to cover escape squares and bring the queen in.',
  },

  // Pawn (+4)
  {
    id: 'kp-sixth-rank-win',
    category: 'Pawn',
    difficulty: 'basic',
    titleVi: 'Vua hàng 6 luôn thắng',
    titleEn: 'King on the 6th Rank Win',
    fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1',
    goal: 'win',
    hintVi: 'Khi Vua đã ở hàng 6 trước Tốt, bạn luôn thắng bất kể ai đi trước.',
    hintEn: 'With your king on the 6th rank in front of the pawn, the win is forced.',
  },
  {
    id: 'kp-distant-opposition',
    category: 'Pawn',
    difficulty: 'intermediate',
    titleVi: 'Đối lập từ xa (Distant Opposition)',
    titleEn: 'Distant Opposition',
    fen: '4k3/8/8/8/4P3/4K3/8/8 w - - 0 1',
    goal: 'win',
    hintVi: 'Giữ khoảng cách số lẻ (1, 3, 5 ô) giữa hai Vua trên cùng cột.',
    hintEn: 'Keep an odd number of squares between the kings along the file.',
  },
  {
    id: 'kp-outside-passed',
    category: 'Pawn',
    difficulty: 'intermediate',
    titleVi: 'Tốt thông xa (Outside Passed Pawn)',
    titleEn: 'Outside Passed Pawn',
    fen: '8/5p2/4k3/P7/4K3/8/5P2/8 w - - 0 1',
    goal: 'win',
    hintVi: 'Đẩy tốt a5 làm mồi nhử Vua Đen rồi quay sang ăn tốt f7.',
    hintEn: 'Use the a-pawn to decoy the black king, then capture on the kingside.',
  },
  {
    id: 'kp-wrong-rook-pawn',
    category: 'Pawn',
    difficulty: 'advanced',
    titleVi: 'Tốt biên (Giữ hòa)',
    titleEn: 'Rook Pawn Fortress (Draw)',
    fen: '7k/8/8/8/8/8/P7/K7 b - - 0 1',
    goal: 'draw',
    hintVi: 'Chạy Vua về góc h8 hoặc a8 trước khi đối phương khóa đường.',
    hintEn: 'Sprint the king to the corner square to secure a draw.',
  },

  // Rook (+4)
  {
    id: 'rook-behind-pawn',
    category: 'Rook',
    difficulty: 'intermediate',
    titleVi: 'Xe đứng sau tốt thông',
    titleEn: 'Rook Behind the Passed Pawn',
    fen: '4k3/8/8/4P3/8/8/8/r3R1K1 w - - 0 1',
    goal: 'win',
    hintVi: 'Bảo vệ tốt thông và giữ Xe ở phía sau đẩy tốt tiến lên.',
    hintEn: 'Keep your rook active behind the passed pawn as it advances.',
  },
  {
    id: 'rook-vancura-draw',
    category: 'Rook',
    difficulty: 'advanced',
    titleVi: 'Thế phòng thủ Vancura (Giữ hòa)',
    titleEn: 'Vancura Defense (Draw)',
    fen: 'R7/8/P7/1k6/8/8/8/1r4K1 b - - 0 1',
    goal: 'draw',
    hintVi: 'Tấn công ngang vào tốt a6 từ xa để không cho Vua Trắng nấp.',
    hintEn: 'Check horizontally or pressure the a-pawn from the side to hold the draw.',
  },
  {
    id: 'rook-short-side',
    category: 'Rook',
    difficulty: 'advanced',
    titleVi: 'Phòng thủ phía ngắn (Short Side)',
    titleEn: 'Short-Side Defense',
    fen: '8/8/4k3/4P3/3K4/8/r7/4R3 b - - 0 1',
    goal: 'draw',
    hintVi: 'Đặt Xe ở phía dài để có đủ khoảng cách chiếu ngang.',
    hintEn: 'Put your rook on the long side and keep checking the advancing king.',
  },
  {
    id: 'rook-two-vs-one',
    category: 'Rook',
    difficulty: 'intermediate',
    titleVi: 'Xe + 2 tốt đấu Xe + 1 tốt',
    titleEn: 'Rook & 2 Pawns vs Rook & Pawn',
    fen: '8/5pk1/8/6PP/8/5K2/2r5/2R5 w - - 0 1',
    goal: 'win',
    hintVi: 'Kích hoạt Vua và đẩy đôi tốt liên hoàn tránh đổi tốt sớm.',
    hintEn: 'Activate your king and push connected passed pawns patiently.',
  },

  // Minor (+4)
  {
    id: 'wrong-bishop-draw',
    category: 'Minor',
    difficulty: 'intermediate',
    titleVi: 'Tượng sai màu tốt biên (Giữ hòa)',
    titleEn: 'Wrong-Color Bishop Draw',
    fen: '7k/7P/8/6K1/8/5B2/8/8 b - - 0 1',
    goal: 'draw',
    hintVi: 'Vua Đen chỉ cần đứng góc h8 — Tượng ô sáng không đuổi được.',
    hintEn: 'Keep the black king trapped near h8; the bishop does not control h8.',
  },
  {
    id: 'rook-vs-bishop',
    category: 'Minor',
    difficulty: 'advanced',
    titleVi: 'Xe đấu Tượng (Giữ hòa)',
    titleEn: 'Rook vs Bishop Defense',
    fen: '4k3/8/8/8/3b4/8/8/3RK3 b - - 0 1',
    goal: 'draw',
    hintVi: 'Đưa Vua về góc khác màu với Tượng để tránh bị dồn ép.',
    hintEn: 'Head toward the safe corner opposite to the bishop color.',
  },
  {
    id: 'rook-vs-knight',
    category: 'Minor',
    difficulty: 'advanced',
    titleVi: 'Xe đấu Mã',
    titleEn: 'Rook vs Knight',
    fen: '4k3/8/4n3/8/8/8/4R3/4K3 w - - 0 1',
    goal: 'win',
    hintVi: 'Tách Mã ra xa Vua Đen rồi dồn cả hai về cạnh bàn.',
    hintEn: 'Separate the knight from its king and trap the defender on the edge.',
  },
  {
    id: 'knight-vs-pawn',
    category: 'Minor',
    difficulty: 'intermediate',
    titleVi: 'Mã chặn Tốt thông',
    titleEn: 'Knight Stopping a Passed Pawn',
    fen: '8/8/8/8/3p4/8/5N2/3K2k1 w - - 0 1',
    goal: 'draw',
    hintVi: 'Đưa Mã phong tỏa ô trước mặt tốt (d3/d2).',
    hintEn: 'Maneuver the knight in front of the pawn to blockade it.',
  },

  // Queen (+3)
  {
    id: 'q-vs-knight-pawn',
    category: 'Queen',
    difficulty: 'advanced',
    titleVi: 'Hậu đấu Mã + Tốt hàng 6',
    titleEn: 'Queen vs Knight & Pawn',
    fen: '8/8/3n4/8/8/3p4/3k4/4Q1K1 w - - 0 1',
    goal: 'win',
    hintVi: 'Ghim Mã hoặc ép Vua Đen rời khỏi ô bảo vệ tốt.',
    hintEn: 'Use pins and checks to separate the knight from the pawn.',
  },
  {
    id: 'q-vs-bishop-pawn',
    category: 'Queen',
    difficulty: 'advanced',
    titleVi: 'Hậu đấu Tượng + Tốt',
    titleEn: 'Queen vs Bishop & Pawn',
    fen: '8/8/8/8/3b4/3p4/4k3/4Q1K1 w - - 0 1',
    goal: 'win',
    hintVi: 'Tạo nước chiếu bắt đôi Vua và Tượng hoặc chặn đường phong cấp.',
    hintEn: 'Look for forks attacking both the king and the bishop.',
  },
  {
    id: 'q-vs-two-pawns',
    category: 'Queen',
    difficulty: 'intermediate',
    titleVi: 'Hậu đấu 2 tốt liên hoàn',
    titleEn: 'Queen vs Two Connected Pawns',
    fen: '8/8/8/8/4pp2/4k3/8/Q5K1 w - - 0 1',
    goal: 'win',
    hintVi: 'Đặt Hậu ngay trước mặt cặp tốt để chặn tiến rồi đưa Vua lại gần.',
    hintEn: 'Blockade the pawns directly and bring your king into the fight.',
  },
]

const COMPLETED_KEY = 'gambit-endgames:v1:completed'
const SELF_REPORTED_KEY = 'gambit-endgames:v1:self'

export function loadCompletedEndgames(storage: Storage = appStorage): Set<string> {
  try {
    const raw = storage.getItem(COMPLETED_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((id) => typeof id === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

export function markEndgameCompleted(id: string, storage: Storage = appStorage): Set<string> {
  const next = loadCompletedEndgames(storage)
  next.add(id)
  try {
    storage.setItem(COMPLETED_KEY, JSON.stringify([...next]))
  } catch {
    // Ignore.
  }
  return next
}

export function loadSelfReportedEndgames(storage: Storage = appStorage): Set<string> {
  try {
    const raw = storage.getItem(SELF_REPORTED_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((id) => typeof id === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

export function markEndgameSelfReported(id: string, storage: Storage = appStorage): Set<string> {
  const next = loadSelfReportedEndgames(storage)
  next.add(id)
  try {
    storage.setItem(SELF_REPORTED_KEY, JSON.stringify([...next]))
  } catch {
    // Ignore.
  }
  return next
}
