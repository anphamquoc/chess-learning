import type { MoveInput } from './chess'
import { appStorage } from './remoteStorage'

export type MiddlegameConcept =
  | 'activity'
  | 'pawn-break'
  | 'outpost'
  | 'prophylaxis'
  | 'open-file'
  | 'king-safety'
  | 'exchange'
  | 'structure'

export interface MiddlegamePlanChoice {
  id: string
  labelVi: string
  labelEn: string
  correct: boolean
}

export interface MiddlegameScenario {
  id: string
  concept: MiddlegameConcept
  titleVi: string
  titleEn: string
  fen: string
  plans: MiddlegamePlanChoice[]
  acceptableMoves: MoveInput[]
  explanationVi: string
  explanationEn: string
}

export const middlegameConceptMeta: Record<MiddlegameConcept, { vi: string; en: string }> = {
  activity: { vi: 'Hoạt động quân', en: 'Piece Activity' },
  'pawn-break': { vi: 'Phá vỡ cấu trúc tốt', en: 'Pawn Break' },
  outpost: { vi: 'Ô tiền đồn', en: 'Outpost' },
  prophylaxis: { vi: 'Phòng ngừa', en: 'Prophylaxis' },
  'open-file': { vi: 'Cột mở', en: 'Open File' },
  'king-safety': { vi: 'An toàn Vua', en: 'King Safety' },
  exchange: { vi: 'Quyết định đổi quân', en: 'Exchange Decision' },
  structure: { vi: 'Cấu trúc tốt', en: 'Pawn Structure' },
}

export const middlegameScenarios: readonly MiddlegameScenario[] = [
  {
    id: 'mg-open-file-1',
    concept: 'open-file',
    titleVi: 'Tranh chấp cột d mở',
    titleEn: 'Contesting the Open d-File',
    fen: '3r2k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
    plans: [
      { id: 'a', labelVi: 'Đưa Xe ra cột d để tranh chấp', labelEn: 'Bring the rook to the open d-file', correct: true },
      { id: 'b', labelVi: 'Đẩy tốt biên h4 không mục đích', labelEn: 'Push the h-pawn aimlessly', correct: false },
      { id: 'c', labelVi: 'Đưa Vua lên g2 nằm yên', labelEn: 'Keep the king passive on g2', correct: false },
    ],
    acceptableMoves: [{ from: 'a1', to: 'd1' }],
    explanationVi: 'Không nên để đối thủ độc chiếm cột mở duy nhất trên bàn cờ. Rd1 (hoặc đấu Xe) giúp giữ cân bằng hoạt động.',
    explanationEn: 'Never surrender the only open file uncontested. Rd1 fights for control immediately.',
  },
  {
    id: 'mg-seventh-rank',
    concept: 'activity',
    titleVi: 'Xâm nhập hàng 7',
    titleEn: 'Invading the Seventh Rank',
    fen: '6k1/5ppp/8/8/8/8/5PPP/2R3K1 w - - 0 1',
    plans: [
      { id: 'a', labelVi: 'Xâm nhập Xe xuống hàng 7 (Rc7)', labelEn: 'Invade the 7th rank with Rc7', correct: true },
      { id: 'b', labelVi: 'Rút Vua về h1', labelEn: 'Retreat the king to h1', correct: false },
      { id: 'c', labelVi: 'Đẩy tốt a3 chậm rãi', labelEn: 'Play slowly on the edge', correct: false },
    ],
    acceptableMoves: [{ from: 'c1', to: 'c7' }],
    explanationVi: 'Xe ở hàng 7 trói chặt Vua địch ở hàng cuối và đe dọa trực tiếp toàn bộ dàn tốt ngang.',
    explanationEn: 'A rook on the 7th rank restricts the enemy king and targets horizontal pawns.',
  },
  {
    id: 'mg-pawn-break-e5',
    concept: 'pawn-break',
    titleVi: 'Phá trung tâm e5',
    titleEn: 'Central Space Expansion (e5)',
    fen: 'r1bq1rk1/pp1nbppp/2p1p3/3p4/3PP3/2N2N2/PPPB1PPP/R2Q1RK1 w - - 0 8',
    plans: [
      { id: 'a', labelVi: 'Đẩy e5 mở rộng không gian và khóa Mã', labelEn: 'Push e5 to gain space and cramp Black', correct: true },
      { id: 'b', labelVi: 'Đẩy h3 quá sớm', labelEn: 'Waste a tempo with h3', correct: false },
      { id: 'c', labelVi: 'Rút Mã về e1', labelEn: 'Retreat the knight passively', correct: false },
    ],
    acceptableMoves: [{ from: 'e4', to: 'e5' }, { from: 'e4', to: 'd5' }],
    explanationVi: 'Đẩy e5 hoặc đổi exd5 đều tạo áp lực thực sự lên cấu trúc trung tâm của Đen thay vì đi nước chờ.',
    explanationEn: 'Expanding with e5 or releasing tension with exd5 fights actively for central control.',
  },
  {
    id: 'mg-king-safety-castle',
    concept: 'king-safety',
    titleVi: 'Hoàn tất nhập thành',
    titleEn: 'Completing King Safety',
    fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
    plans: [
      { id: 'a', labelVi: 'Nhập thành ngắn đưa Vua vào an toàn', labelEn: 'Castle kingside to secure the king', correct: true },
      { id: 'b', labelVi: 'Đưa Hậu ra sớm tấn công', labelEn: 'Launch a premature queen raid', correct: false },
      { id: 'c', labelVi: 'Đẩy tốt g4 mở toang cánh vua', labelEn: 'Weaken the kingside with g4', correct: false },
    ],
    acceptableMoves: [{ from: 'e1', to: 'g1' }, { from: 'd2', to: 'd3' }],
    explanationVi: 'An toàn của Vua là ưu tiên số một trước khi phát động bất kỳ đợt tấn công nào ở trung tâm.',
    explanationEn: 'Securing the king and connecting the rooks prepares safe central play.',
  },
  {
    id: 'mg-exchange-tension',
    concept: 'structure',
    titleVi: 'Giải tỏa sức ép trung tâm',
    titleEn: 'Clarifying Central Tension',
    fen: 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2NBPN2/PPP2PPP/R1BQ1RK1 w - - 0 7',
    plans: [
      { id: 'a', labelVi: 'Ăn c5 để mở đường cho cặp Tượng', labelEn: 'Capture dxc5 to open lines for the bishops', correct: true },
      { id: 'b', labelVi: 'Đẩy a3 bị động', labelEn: 'Play passively without central plan', correct: false },
      { id: 'c', labelVi: 'Rút Tượng d3 về e2', labelEn: 'Retreat the active bishop', correct: false },
    ],
    acceptableMoves: [{ from: 'd4', to: 'c5' }, { from: 'b2', to: 'b3' }],
    explanationVi: 'dxc5 hoặc fianchetto b3 giữ thế trận cân đối và phát huy tối đa sức mạnh của Tượng.',
    explanationEn: 'dxc5 opens diagonals while b3 develops the remaining bishop cleanly.',
  },
  {
    id: 'mg-outpost-knight',
    concept: 'outpost',
    titleVi: 'Mã chiếm trung tâm d5',
    titleEn: 'Planting a Central Knight',
    fen: 'r1bqk2r/pppp1ppp/2n5/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 2 4',
    plans: [
      { id: 'a', labelVi: 'Phát triển Tượng c4 hoặc b5 kiểm soát trung tâm', labelEn: 'Develop a bishop actively (Bc4/Bb5)', correct: true },
      { id: 'b', labelVi: 'Đẩy tốt biên h4', labelEn: 'Push the h-pawn unnecessarily', correct: false },
      { id: 'c', labelVi: 'Lui Mã c3 về b1', labelEn: 'Undevelop the knight', correct: false },
    ],
    acceptableMoves: [{ from: 'f1', to: 'c4' }, { from: 'f1', to: 'b5' }, { from: 'd2', to: 'd4' }],
    explanationVi: 'Tạo sức ép lên trung tâm và ô f7/c6 ngay từ đầu giúp quân nhẹ kiểm soát các ô tiền đồn.',
    explanationEn: 'Active bishop development and central breaks build long-term piece dominance.',
  },
  {
    id: 'mg-prophylaxis-h3',
    concept: 'prophylaxis',
    titleVi: 'Ngăn chặn ghim Bg4',
    titleEn: 'Preventing the Bg4 Pin',
    fen: 'r1bq1rk1/ppp1bppp/2n2n2/3pp3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7',
    plans: [
      { id: 'a', labelVi: 'Đi h3 hoặc exd5 ngăn Đen ghim Mã f3', labelEn: 'Play h3 prophylactically or exd5', correct: true },
      { id: 'b', labelVi: 'Đi Vua sang h1 không cần thiết', labelEn: 'Move the king aimlessly', correct: false },
      { id: 'c', labelVi: 'Lui Tượng về b3 ngay', labelEn: 'Ignore central tension completely', correct: false },
    ],
    acceptableMoves: [{ from: 'h2', to: 'h3' }, { from: 'e4', to: 'd5' }],
    explanationVi: 'Phòng ngừa (prophylaxis) là dự đoán kế hoạch của đối thủ như Bg4 để hóa giải trước khi họ thực hiện.',
    explanationEn: 'Prophylaxis neutralizes the opponent plan before it becomes dangerous.',
  },
  {
    id: 'mg-exchange-queen',
    concept: 'exchange',
    titleVi: 'Đổi Hậu vào tàn cuộc tốt hơn',
    titleEn: 'Trading Queens Into a Better Endgame',
    fen: '3qk3/5ppp/8/8/8/8/5PPP/3QK1R1 w - - 0 1',
    plans: [
      { id: 'a', labelVi: 'Chủ động đổi Hậu hoặc giữ thế kiểm soát cột d', labelEn: 'Trade queens to convert the extra rook', correct: true },
      { id: 'b', labelVi: 'Đẩy tốt a3 không rõ mục tiêu', labelEn: 'Avoid exchanges while up material', correct: false },
      { id: 'c', labelVi: 'Chạy Vua về f1', labelEn: 'Play defensively despite extra rook', correct: false },
    ],
    acceptableMoves: [{ from: 'd1', to: 'd8' }, { from: 'd1', to: 'e2' }],
    explanationVi: 'Khi đang hơn lực lượng (Xe), đổi Hậu giúp triệt tiêu cơ hội phản công chiếu vĩnh viễn của đối thủ.',
    explanationEn: 'When ahead in material, simplifying queens removes opponent counterplay.',
  },
  {
    id: 'mg-activity-rook-d',
    concept: 'activity',
    titleVi: 'Tích cực hóa Xe',
    titleEn: 'Activating the Rook',
    fen: '6k1/5ppp/8/4p3/4P3/8/5PPP/R5K1 w - - 0 1',
    plans: [
      { id: 'a', labelVi: 'Đưa Xe vào trung tâm / hàng 7', labelEn: 'Centralize the rook or target the weak pawns', correct: true },
      { id: 'b', labelVi: 'Đẩy tốt h3 nằm chờ', labelEn: 'Wait passively with h3', correct: false },
      { id: 'c', labelVi: 'Giữ Xe nằm góc a1', labelEn: 'Leave the rook asleep on a1', correct: false },
    ],
    acceptableMoves: [{ from: 'a1', to: 'a5' }, { from: 'a1', to: 'a7' }, { from: 'a1', to: 'd1' }],
    explanationVi: 'Xe luôn cần hoạt động tích cực — Ra5 tấn công ngay tốt e5, Ra7 kiểm soát hàng 7.',
    explanationEn: 'Active rooks create immediate targets on e5 or dominate the 7th rank.',
  },
  {
    id: 'mg-pawn-break-c4',
    concept: 'pawn-break',
    titleVi: 'Đòn phá c4 trong cấu trúc đóng',
    titleEn: 'Challenging d5 With c4',
    fen: 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2',
    plans: [
      { id: 'a', labelVi: 'Đánh vào tốt trung tâm d5 bằng c4 (Gambit Hậu)', labelEn: 'Challenge d5 immediately with c4', correct: true },
      { id: 'b', labelVi: 'Đẩy tốt biên a4', labelEn: 'Push the flank pawn a4', correct: false },
      { id: 'c', labelVi: 'Di chuyển Vua sớm', labelEn: 'Move the king prematurely', correct: false },
    ],
    acceptableMoves: [{ from: 'c2', to: 'c4' }, { from: 'g1', to: 'f3' }, { from: 'c1', to: 'f4' }],
    explanationVi: 'Tấn công vào trung tâm d5 bằng c4 buộc Đen phải giải quyết cấu trúc tốt và nhường không gian.',
    explanationEn: 'c4 pressures d5 immediately, forming the classic Queen’s Gambit structure.',
  },
  {
    id: 'mg-structure-doubled',
    concept: 'structure',
    titleVi: 'Tấn công điểm yếu tốt cô lập',
    titleEn: 'Pressuring an Isolated Pawn',
    fen: '4k3/8/8/3p4/8/8/3R4/4K3 w - - 0 1',
    plans: [
      { id: 'a', labelVi: 'Phong tỏa và tập trung quân tấn công tốt d5', labelEn: 'Blockade and attack the isolated d5 pawn', correct: true },
      { id: 'b', labelVi: 'Chạy Vua ra cánh xa', labelEn: 'Send the king away from the center', correct: false },
      { id: 'c', labelVi: 'Lùi Xe về d1 thụ động', labelEn: 'Keep the rook far away', correct: false },
    ],
    acceptableMoves: [{ from: 'd2', to: 'd5' }, { from: 'e1', to: 'e2' }],
    explanationVi: 'Tốt cô lập (isolated pawn) không có tốt bên cạnh bảo vệ nên rất dễ bị quân nặng ăn trực tiếp.',
    explanationEn: 'An isolated pawn lacks neighboring pawn defenders and becomes a prime target.',
  },
  {
    id: 'mg-king-safety-shield',
    concept: 'king-safety',
    titleVi: 'Giữ vững lá chắn tốt trước Vua',
    titleEn: 'Preserving the King Pawn Shield',
    fen: 'r4rk1/5ppp/8/8/8/5N2/5PPP/R4RK1 w - - 0 1',
    plans: [
      { id: 'a', labelVi: 'Đưa Xe ra cột mở giữ an toàn lá chắn f2-g2-h2', labelEn: 'Contest open files while keeping the pawn shield intact', correct: true },
      { id: 'b', labelVi: 'Đẩy f4 và g4 mở toang Vua vô cớ', labelEn: 'Break open your own king shield needlessly', correct: false },
      { id: 'c', labelVi: 'Đưa Mã về g1', labelEn: 'Retreat active pieces', correct: false },
    ],
    acceptableMoves: [{ from: 'f1', to: 'd1' }, { from: 'a1', to: 'c1' }, { from: 'a1', to: 'a7' }],
    explanationVi: 'Lá chắn tốt f2-g2-h2 bảo vệ Vua rất vững chắc; hãy phát huy Xe trên các cột mở.',
    explanationEn: 'Keep the pawn shield intact and fight with rooks on open files.',
  },
]

const DONE_KEY = 'gambit-middlegame:v1:done'

export function loadCompletedMiddlegame(storage: Storage = appStorage): Set<string> {
  try {
    const raw = storage.getItem(DONE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

export function markMiddlegameCompleted(id: string, storage: Storage = appStorage): Set<string> {
  const next = loadCompletedMiddlegame(storage)
  next.add(id)
  try {
    storage.setItem(DONE_KEY, JSON.stringify([...next]))
  } catch {
    // Ignore.
  }
  return next
}
