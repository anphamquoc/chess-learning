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
]

const COMPLETED_KEY = 'gambit-endgames:v1:completed'

export function loadCompletedEndgames(storage: Storage = localStorage): Set<string> {
  try {
    const raw = storage.getItem(COMPLETED_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((id) => typeof id === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

export function markEndgameCompleted(id: string, storage: Storage = localStorage): Set<string> {
  const next = loadCompletedEndgames(storage)
  next.add(id)
  try {
    storage.setItem(COMPLETED_KEY, JSON.stringify([...next]))
  } catch {
    // Ignore.
  }
  return next
}
