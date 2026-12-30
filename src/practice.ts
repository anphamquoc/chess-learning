import { appStorage } from './remoteStorage'
export type PracticeCategory = 'conversion' | 'defense' | 'balanced' | 'attack'

export interface PracticeScenario {
  id: string
  category: PracticeCategory
  difficulty: 'basic' | 'intermediate' | 'advanced'
  titleVi: string
  titleEn: string
  fen: string
  goal: 'win' | 'draw' | 'mate' | 'hold'
  goalVi: string
  goalEn: string
  hintVi: string
  hintEn: string
  botDepth: number
}

export const practiceCategoryMeta: Record<PracticeCategory, { vi: string; en: string }> = {
  conversion: { vi: 'Chuyển hóa ưu thế', en: 'Conversion' },
  defense: { vi: 'Phòng thủ', en: 'Defense' },
  balanced: { vi: 'Thế cờ cân bằng', en: 'Balanced Play' },
  attack: { vi: 'Tấn công cánh vua', en: 'Attack' },
}

export const practiceScenarios: readonly PracticeScenario[] = [
  // Conversion (3)
  {
    id: 'prac-conv-q',
    category: 'conversion',
    difficulty: 'basic',
    titleVi: 'Thắng thế hơn Hậu',
    titleEn: 'Convert Extra Queen',
    fen: '4k3/5ppp/8/8/8/8/3Q1PPP/6K1 w - - 0 1',
    goal: 'win',
    goalVi: 'Đưa Vua và Hậu phối hợp dứt điểm.',
    goalEn: 'Coordinate queen and king to convert cleanly.',
    hintVi: 'Tạo đe dọa chiếu hết hàng cuối hoặc ăn dần tốt Đen.',
    hintEn: 'Press the back rank and sweep up loose pawns.',
    botDepth: 6,
  },
  {
    id: 'prac-conv-rook',
    category: 'conversion',
    difficulty: 'intermediate',
    titleVi: 'Chuyển hóa hơn Xe',
    titleEn: 'Convert Extra Rook',
    fen: '4k3/ppp2ppp/8/8/8/5N2/PPP2PPP/R3R1K1 w - - 0 1',
    goal: 'win',
    goalVi: 'Chồng Xe hoặc xâm nhập hàng 7 giành chiến thắng.',
    goalEn: 'Use your extra rook to dominate the open files.',
    hintVi: 'Đưa Xe xuống cột mở và hạn chế hoạt động của Vua Đen.',
    hintEn: 'Seize the open e/d-files and activate both rooks.',
    botDepth: 8,
  },
  {
    id: 'prac-conv-passed',
    category: 'conversion',
    difficulty: 'advanced',
    titleVi: 'Cặp tốt thông cánh hậu',
    titleEn: 'Two Passed Pawns Conversion',
    fen: '6k1/5ppp/8/PP6/8/5K2/5PPP/8 w - - 0 1',
    goal: 'win',
    goalVi: 'Đẩy cặp tốt a-b phong cấp trước khi Đen phản công.',
    goalEn: 'Push the queenside pawns safely to promotion.',
    hintVi: 'Luôn tiến tốt có Vua hỗ trợ để tránh bị chặn đứng.',
    hintEn: 'Advance connected passed pawns together without overextending.',
    botDepth: 8,
  },

  // Defense (3)
  {
    id: 'prac-def-philidor',
    category: 'defense',
    difficulty: 'intermediate',
    titleVi: 'Giữ hòa Philidor (Xe + Tốt)',
    titleEn: 'Hold the Philidor Draw',
    fen: '4k3/8/r7/4P3/4K3/8/8/4R3 b - - 0 1',
    goal: 'draw',
    goalVi: 'Giữ thế phòng thủ hàng 6 để hòa trước tốt thông e5.',
    goalEn: 'Maintain the 6th-rank barrier and hold the draw.',
    hintVi: 'Chờ Trắng đẩy tốt lên e6 rồi chuyển Xe xuống chiếu sau lưng.',
    hintEn: 'Hold the 6th rank; switch behind the king once the pawn pushes.',
    botDepth: 8,
  },
  {
    id: 'prac-def-backrank',
    category: 'defense',
    difficulty: 'basic',
    titleVi: 'Hóa giải nguy cơ hàng cuối',
    titleEn: 'Stop the Back-Rank Threat',
    fen: '3r2k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1',
    goal: 'hold',
    goalVi: 'Mở ô thoát cho Vua hoặc đổi Xe an toàn.',
    goalEn: 'Create luft or trade rooks to neutralize threats.',
    hintVi: 'Đừng vội bỏ mặc hàng 1; h3/g3 hoặc Re8+ đều giúp an toàn.',
    hintEn: 'Create escape luft or challenge the d/e-files.',
    botDepth: 6,
  },
  {
    id: 'prac-def-rook-pawn',
    category: 'defense',
    difficulty: 'advanced',
    titleVi: 'Tượng sai màu phòng thủ góc',
    titleEn: 'Fortress Draw With Wrong Bishop',
    fen: '7k/7P/8/6K1/8/5B2/8/8 b - - 0 1',
    goal: 'draw',
    goalVi: 'Giữ Vua Đen quanh ô h8 để ép hòa bế tắc.',
    goalEn: 'Keep the king anchored in the h8 corner to hold the draw.',
    hintVi: 'Đi Kg7/Kh8 giữ chặt góc không cùng màu với Tượng Trắng.',
    hintEn: 'Stay close to h8; White cannot force you out.',
    botDepth: 8,
  },

  // Balanced Play (3)
  {
    id: 'prac-bal-italian',
    category: 'balanced',
    difficulty: 'basic',
    titleVi: 'Thế cờ Ý cân bằng',
    titleEn: 'Balanced Italian Middlegame',
    fen: 'r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1 w - - 0 6',
    goal: 'hold',
    goalVi: 'Hoàn tất phát triển và kiểm soát ô trung tâm d4.',
    goalEn: 'Complete development and prepare central play with c3/d4.',
    hintVi: 'Chơi c3, Nbd2 hoặc Bg5 để giữ quân hoạt động hài hòa.',
    hintEn: 'Consider c3, Nbd2, or a slow central buildup.',
    botDepth: 8,
  },
  {
    id: 'prac-bal-qgd',
    category: 'balanced',
    difficulty: 'intermediate',
    titleVi: 'Cấu trúc Gambit Hậu',
    titleEn: 'Queen’s Gambit Structure',
    fen: 'r1bq1rk1/pp1nbppp/2p1pn2/3p4/2PP4/2N2N2/PP2BPPP/R1BQ1RK1 w - - 0 8',
    goal: 'hold',
    goalVi: 'Giữ sức ép trung tâm và phát triển Xe ra cột mở.',
    goalEn: 'Maintain central tension and coordinate rooks.',
    hintVi: 'Qc2, Bf4 hoặc cxd5 đều là kế hoạch lành mạnh.',
    hintEn: 'Plan Qc2, b3/Bb2, or central rook placement.',
    botDepth: 8,
  },
  {
    id: 'prac-bal-rook-end',
    category: 'balanced',
    difficulty: 'advanced',
    titleVi: 'Tàn cuộc Xe cân bằng',
    titleEn: 'Equal Rook Endgame',
    fen: '6k1/5ppp/8/4p3/4P3/5P2/6PP/3R2K1 w - - 0 1',
    goal: 'hold',
    goalVi: 'Kích hoạt Vua và Xe chiếm cột mở.',
    goalEn: 'Centralize the king and keep the rook active.',
    hintVi: 'Trong tàn cuộc Xe, tính tích cực quan trọng hơn số tốt.',
    hintEn: 'Activity matters most — activate Kf2 and Rd7/Rd5.',
    botDepth: 9,
  },

  // Attack (3)
  {
    id: 'prac-atk-f7',
    category: 'attack',
    difficulty: 'basic',
    titleVi: 'Tấn công điểm yếu f7',
    titleEn: 'Target the Weak f7 Square',
    fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 5 5',
    goal: 'win',
    goalVi: 'Tạo sức ép vào trung tâm và cánh vua Đen.',
    goalEn: 'Develop rapidly and build pressure on f7 and the center.',
    hintVi: 'Chuẩn bị d3/c3 hoặc Ng5 phối hợp với Tượng c4.',
    hintEn: 'Coordinate minor pieces against f7 and the uncastled center.',
    botDepth: 6,
  },
  {
    id: 'prac-atk-queen-rook',
    category: 'attack',
    difficulty: 'intermediate',
    titleVi: 'Phối hợp Hậu + Xe chiếu hết',
    titleEn: 'Queen & Rook Kingside Attack',
    fen: '5rk1/5ppp/8/8/8/5Q2/5PPP/4R1K1 w - - 0 1',
    goal: 'mate',
    goalVi: 'Áp đảo hàng cuối Đen bằng Hậu và Xe.',
    goalEn: 'Create unstoppable mating threats on the back rank.',
    hintVi: 'Kiểm soát cột e và f để mở đường cho đòn phối hợp.',
    hintEn: 'Use Re7/Re8 or Queen infiltration along the dark squares.',
    botDepth: 8,
  },
  {
    id: 'prac-atk-two-rooks',
    category: 'attack',
    difficulty: 'advanced',
    titleVi: 'Công phá bằng cặp Xe',
    titleEn: 'Doubled Rooks Siege',
    fen: '5rk1/5ppp/8/8/8/2R5/2R2PPP/6K1 w - - 0 1',
    goal: 'win',
    goalVi: 'Xâm nhập hàng 7 hoặc hàng 8 với hai Xe chồng.',
    goalEn: 'Use doubled rooks to shatter the black back rank.',
    hintVi: 'Rc7/Rc8 buộc Đen phải phòng thủ thụ động.',
    hintEn: 'Target c7/c8 and tie down Black’s rook.',
    botDepth: 9,
  },
]

const DONE_KEY = 'gambit-practice:v1:done'

export function loadCompletedPractice(storage: Storage = appStorage): Set<string> {
  try {
    const raw = storage.getItem(DONE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

export function markPracticeCompleted(id: string, storage: Storage = appStorage): Set<string> {
  const next = loadCompletedPractice(storage)
  next.add(id)
  try {
    storage.setItem(DONE_KEY, JSON.stringify([...next]))
  } catch {
    // Ignore.
  }
  return next
}
