import type { MoveInput } from './chess'

export type LessonLevel = 'beginner' | 'intermediate' | 'advanced'

export interface LessonExercise {
  fen: string
  promptVi: string
  promptEn: string
  solution: MoveInput
  goal: 'mate' | 'move'
}

export interface ChessLesson {
  id: string
  level: LessonLevel
  titleVi: string
  titleEn: string
  summaryVi: string
  summaryEn: string
  bodyVi: string
  bodyEn: string
  exercises: LessonExercise[]
}

export const chessLessons: readonly ChessLesson[] = [
  // ---------- Beginner (6) ----------
  {
    id: 'opening-center',
    level: 'beginner',
    titleVi: 'Kiểm soát trung tâm',
    titleEn: 'Control the Center',
    summaryVi: 'Mở đường cho quân nhẹ và chiếm ô e4/d4.',
    summaryEn: 'Open lines for pieces and claim e4/d4.',
    bodyVi: 'Trong khai cuộc, các ô trung tâm (e4, d4, e5, d5) giúp quân cờ có tầm hoạt động rộng nhất. Hãy ưu tiên đẩy tốt trung tâm và phát triển mã/tượng sớm.',
    bodyEn: 'Central squares (e4, d4, e5, d5) give your pieces maximum mobility. Push a central pawn and develop minor pieces early.',
    exercises: [
      {
        fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        promptVi: 'Đẩy tốt trung tâm để mở đường cho Hậu và Tượng.',
        promptEn: 'Push the king pawn to occupy the center.',
        solution: { from: 'e2', to: 'e4' },
        goal: 'move',
      },
      {
        fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
        promptVi: 'Phát triển mã tấn công tốt e5.',
        promptEn: 'Develop the kingside knight attacking e5.',
        solution: { from: 'g1', to: 'f3' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'king-safety',
    level: 'beginner',
    titleVi: 'An toàn của Vua & Nhập thành',
    titleEn: 'King Safety & Castling',
    summaryVi: 'Đưa Vua vào góc an toàn và nối kết 2 Xe.',
    summaryEn: 'Tuck your king away and connect your rooks.',
    bodyVi: 'Để Vua ở trung tâm quá lâu rất nguy hiểm khi các cột mở ra. Nhập thành ngắn (O-O) vừa bảo vệ Vua vừa đưa Xe vào trận.',
    bodyEn: 'Leaving the king in the center invites attacks. Castling kingside protects the king and activates the rook.',
    exercises: [
      {
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
        promptVi: 'Trắng nhập thành ngắn để bảo vệ Vua.',
        promptEn: 'Castle kingside as White.',
        solution: { from: 'e1', to: 'g1' },
        goal: 'move',
      },
      {
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 5 4',
        promptVi: 'Đen nhập thành ngắn để cân bằng an toàn.',
        promptEn: 'Castle kingside as Black.',
        solution: { from: 'e8', to: 'g8' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'tactic-fork',
    level: 'beginner',
    titleVi: 'Đòn bắt đôi (Fork)',
    titleEn: 'The Knight Fork',
    summaryVi: 'Một quân tấn công đồng thời 2 mục tiêu có giá trị.',
    summaryEn: 'Attack two valuable targets with one piece.',
    bodyVi: 'Mã là quân cực kỳ nguy hiểm với đòn bắt đôi vì đối thủ không thể chặn đường đi của Mã. Hãy luôn tìm nước Mã chiếu Vua kèm tấn công Hậu hoặc Xe.',
    bodyEn: 'Knights excel at forks because their jumps cannot be blocked. Look for checking jumps that hit the queen or rook.',
    exercises: [
      {
        fen: '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1',
        promptVi: 'Dùng Mã chiếu Vua và bắt Hậu Đen.',
        promptEn: 'Jump the knight to fork the king and queen.',
        solution: { from: 'e4', to: 'f6' },
        goal: 'move',
      },
      {
        fen: '6k1/8/8/4n3/8/8/3Q4/4K3 b - - 0 1',
        promptVi: 'Đen đi: bắt đôi Vua và Hậu Trắng.',
        promptEn: 'Black to move: fork the king and queen.',
        solution: { from: 'e5', to: 'f3' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'tactic-back-rank',
    level: 'beginner',
    titleVi: 'Chiếu hết hàng cuối',
    titleEn: 'Back Rank Mate',
    summaryVi: 'Tận dụng hàng rào tốt nhốt Vua ở hàng 8 hoặc hàng 1.',
    summaryEn: 'Exploit a pawn wall trapping the king on the back rank.',
    bodyVi: 'Nếu Vua chưa có ô thoát (luft), một nước Xe hoặc Hậu lao xuống hàng cuối có thể kết thúc ván đấu ngay lập tức.',
    bodyEn: 'When pawns lock the king on the back rank without luft, a rook or queen can deliver instant mate.',
    exercises: [
      {
        fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
        promptVi: 'Trắng đi: chiếu hết trong 1 nước trên hàng 8.',
        promptEn: 'White to move: deliver back rank mate in one.',
        solution: { from: 'a1', to: 'a8' },
        goal: 'mate',
      },
      {
        fen: 'r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1',
        promptVi: 'Đen đi: chiếu hết trong 1 nước trên hàng 1.',
        promptEn: 'Black to move: deliver first rank mate in one.',
        solution: { from: 'a8', to: 'a1' },
        goal: 'mate',
      },
    ],
  },
  {
    id: 'hanging-pieces',
    level: 'beginner',
    titleVi: 'Ăn quân treo (Hanging Pieces)',
    titleEn: 'Capture Hanging Pieces',
    summaryVi: 'Quan sát kỹ những quân không có ai bảo vệ.',
    summaryEn: 'Spot and punish undefended enemy pieces.',
    bodyVi: 'Trước mỗi nước đi, hãy kiểm tra xem đối phương có để rơi quân nào không được bảo vệ hay không.',
    bodyEn: 'Always scan the board for undefended enemy pieces before finalizing your own move.',
    exercises: [
      {
        fen: '6k1/8/8/3q4/8/8/3R4/6K1 w - - 0 1',
        promptVi: 'Ăn Hậu Đen đang không được bảo vệ.',
        promptEn: 'Capture the undefended black queen.',
        solution: { from: 'd2', to: 'd5' },
        goal: 'move',
      },
      {
        fen: '6k1/8/8/8/5r2/8/8/5BK1 b - - 0 1',
        promptVi: 'Đen đi: ăn Tượng Trắng? Thử đưa Xe xuống f1.',
        promptEn: 'Black to move: capture the undefended bishop on f1.',
        solution: { from: 'f4', to: 'f1' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'basic-kq-mate',
    level: 'beginner',
    titleVi: 'Chiếu hết Vua + Hậu',
    titleEn: 'Queen & King Mate',
    summaryVi: 'Phối hợp Hậu có Vua bảo vệ để chiếu hết.',
    summaryEn: 'Coordinate the queen and king to finish the game.',
    bodyVi: 'Hậu không thể tự chiếu hết nếu đứng xa Vua. Hãy đưa Hậu lại sát Vua địch khi đã có Vua mình hỗ trợ phía sau.',
    bodyEn: 'Always support the queen with your king before delivering the final mating check.',
    exercises: [
      {
        fen: '7k/8/5KQ1/8/8/8/8/8 w - - 0 1',
        promptVi: 'Chiếu hết với Hậu được Vua bảo vệ.',
        promptEn: 'Deliver checkmate with the supported queen.',
        solution: { from: 'g6', to: 'g7' },
        goal: 'mate',
      },
      {
        fen: 'k7/8/1QK5/8/8/8/8/8 w - - 0 1',
        promptVi: 'Chiếu hết Vua Đen ở góc a8.',
        promptEn: 'Checkmate the black king on a8.',
        solution: { from: 'b6', to: 'b7' },
        goal: 'mate',
      },
    ],
  },

  // ---------- Intermediate (6) ----------
  {
    id: 'tactic-pin',
    level: 'intermediate',
    titleVi: 'Đòn ghim quân (Pin)',
    titleEn: 'The Absolute Pin',
    summaryVi: 'Khóa quân đối phương trước Vua hoặc quân giá trị hơn.',
    summaryEn: 'Restrict an enemy piece shielding a higher-value target.',
    bodyVi: 'Khi Xe, Tượng hoặc Hậu ngắm xuyên qua 1 quân yếu hơn tới Vua (ghim tuyệt đối), quân bị ghim không được phép rời đi.',
    bodyEn: 'An absolute pin traps an enemy piece directly in front of their king along a file, rank, or diagonal.',
    exercises: [
      {
        fen: '4k3/4q3/8/8/8/8/4R3/6K1 w - - 0 1',
        promptVi: 'Ăn quân Hậu đang bị ghim trên cột e.',
        promptEn: 'Capture the pinned queen on the e-file.',
        solution: { from: 'e2', to: 'e7' },
        goal: 'move',
      },
      {
        fen: '4k3/4r3/8/8/8/8/4Q3/6K1 w - - 0 1',
        promptVi: 'Ăn quân Xe đang bị ghim trên cột e.',
        promptEn: 'Capture the pinned rook on the e-file.',
        solution: { from: 'e2', to: 'e7' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'tactic-skewer',
    level: 'intermediate',
    titleVi: 'Đòn xiên (Skewer)',
    titleEn: 'The Skewer',
    summaryVi: 'Ép quân mạnh chạy đi để ăn quân đứng phía sau.',
    summaryEn: 'Attack a valuable piece to win the one behind it.',
    bodyVi: 'Đòn xiên ngược với đòn ghim: quân giá trị cao đứng trước, quân giá trị thấp đứng sau. Khi quân trước buộc phải tránh, bạn ăn quân sau.',
    bodyEn: 'A skewer targets a high-value piece in front; once it moves, the piece behind falls.',
    exercises: [
      {
        fen: '6k1/8/8/8/3q4/8/1B6/6K1 w - - 0 1',
        promptVi: 'Dùng Tượng ăn Hậu trên đường chéo dài.',
        promptEn: 'Capture the queen on the long diagonal.',
        solution: { from: 'b2', to: 'd4' },
        goal: 'move',
      },
      {
        fen: '6k1/8/8/3r4/8/8/6B1/6K1 w - - 0 1',
        promptVi: 'Dùng Tượng bắt Xe trên đường chéo a8-h1.',
        promptEn: 'Capture the rook on the diagonal.',
        solution: { from: 'g2', to: 'd5' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'smothered-mate',
    level: 'intermediate',
    titleVi: 'Chiếu hết ngạt thở (Smothered Mate)',
    titleEn: 'Smothered Mate',
    summaryVi: 'Vua địch bị chính quân nhà vây kín và dính đòn Mã.',
    summaryEn: 'The king is trapped by its own pieces and mated by a knight.',
    bodyVi: 'Chỉ có Mã mới nhảy qua đầu các quân khác để chiếu hết một vị Vua bị bao vây kín trong góc.',
    bodyEn: 'Only a knight can leap over defenders to deliver mate to a completely boxed-in king.',
    exercises: [
      {
        fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1',
        promptVi: 'Nhảy Mã chiếu hết ngạt thở tại f7.',
        promptEn: 'Deliver smothered checkmate on f7.',
        solution: { from: 'g5', to: 'f7' },
        goal: 'mate',
      },
      {
        fen: 'kr6/pp6/8/1N6/8/8/8/6K1 w - - 0 1',
        promptVi: 'Nhảy Mã chiếu hết ngạt thở tại c7.',
        promptEn: 'Deliver smothered checkmate on c7.',
        solution: { from: 'b5', to: 'c7' },
        goal: 'mate',
      },
    ],
  },
  {
    id: 'ladder-mate',
    level: 'intermediate',
    titleVi: 'Chiếu hết thang (Ladder Mate)',
    titleEn: 'Two-Rook Ladder Mate',
    summaryVi: 'Hai Xe luân phiên đẩy Vua địch ra biên.',
    summaryEn: 'Two rooks cut off ranks to drive the king to the edge.',
    bodyVi: 'Một Xe giữ hàng 7 để cắt đường chạy, Xe còn lại tiến lên hàng 8 kết thúc ván đấu.',
    bodyEn: 'One rook seals the seventh rank while the other delivers the mating check on the back rank.',
    exercises: [
      {
        fen: '6k1/1R6/8/8/8/8/8/R5K1 w - - 0 1',
        promptVi: 'Trắng đi: hoàn tất đòn chiếu hết thang.',
        promptEn: 'White to move: finish the ladder mate.',
        solution: { from: 'a1', to: 'a8' },
        goal: 'mate',
      },
      {
        fen: 'r5k1/8/8/8/8/8/1r6/6K1 b - - 0 1',
        promptVi: 'Đen đi: hoàn tất đòn chiếu hết thang.',
        promptEn: 'Black to move: finish the ladder mate.',
        solution: { from: 'a8', to: 'a1' },
        goal: 'mate',
      },
    ],
  },
  {
    id: 'promotion-tactics',
    level: 'intermediate',
    titleVi: 'Chiến thuật phong cấp',
    titleEn: 'Pawn Promotion Tactics',
    summaryVi: 'Đẩy tốt thông lên hàng cuối để đổi lấy Hậu.',
    summaryEn: 'Advance passed pawns to promote into a queen.',
    bodyVi: 'Một tốt thông ở hàng 7 có sức mạnh tương đương quân nặng vì đối phương phải đánh đổi lớn để ngăn phong cấp.',
    bodyEn: 'A passed pawn on the seventh rank ties down enemy defenders and creates winning tactical threats.',
    exercises: [
      {
        fen: '8/k3P3/5K2/8/8/8/8/8 w - - 0 1',
        promptVi: 'Phong tốt e7 thành Hậu.',
        promptEn: 'Promote the e7 pawn to a queen.',
        solution: { from: 'e7', to: 'e8', promotion: 'q' },
        goal: 'move',
      },
      {
        fen: '4k3/8/8/8/8/8/4p3/K7 b - - 0 1',
        promptVi: 'Đen đi: phong tốt e2 thành Hậu.',
        promptEn: 'Black to move: promote the e2 pawn to a queen.',
        solution: { from: 'e2', to: 'e1', promotion: 'q' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'opening-traps-f7',
    level: 'intermediate',
    titleVi: 'Điểm yếu f7 trong khai cuộc',
    titleEn: 'Targeting the f7 Weakness',
    summaryVi: 'Đầu trận chỉ có Vua bảo vệ ô f7.',
    summaryEn: 'Early in the game only the king guards f7.',
    bodyVi: 'Trong khai cuộc mở, f7 (hoặc f2 với Trắng) là mục tiêu dễ bị công kích nhất bởi Tượng và Hậu.',
    bodyEn: 'In open games, f7 (and f2) are initially defended only by the king — watch for bishop and queen strikes.',
    exercises: [
      {
        fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 2 3',
        promptVi: 'Thực hiện nước chiếu hết Scholar Mate!',
        promptEn: 'Deliver Scholar’s Mate on f7!',
        solution: { from: 'h5', to: 'f7' },
        goal: 'mate',
      },
      {
        fen: 'rnbqkbnr/ppp2ppp/8/3pp3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 0 3',
        promptVi: 'Ăn tốt d5 để mở trung tâm.',
        promptEn: 'Capture the pawn on d5 to open lines.',
        solution: { from: 'e4', to: 'd5' },
        goal: 'move',
      },
    ],
  },

  // ---------- Advanced (6) ----------
  {
    id: 'adv-opposition',
    level: 'advanced',
    titleVi: 'Đối lập Vua và Tốt',
    titleEn: 'King & Pawn Opposition',
    summaryVi: 'Chiếm ô then chốt phía trước tốt thông.',
    summaryEn: 'Seize key squares ahead of your passed pawn.',
    bodyVi: 'Trong tàn cuộc Vua + Tốt, việc giữ Vua đứng trước tốt và giành thế đối lập quyết định thắng hay hòa.',
    bodyEn: 'Keeping your king in front of the pawn and winning the opposition turns equal material into a win.',
    exercises: [
      {
        fen: '4k3/8/4P3/4K3/8/8/8/8 w - - 0 1',
        promptVi: 'Tiến Vua lên d6 hoặc f6 giữ thế thắng.',
        promptEn: 'Step the king forward to d6.',
        solution: { from: 'e5', to: 'd6' },
        goal: 'move',
      },
      {
        fen: '4k3/8/8/4PK2/8/8/8/8 w - - 0 1',
        promptVi: 'Đưa Vua lên f6 giữ thế thắng đối lập.',
        promptEn: 'Advance the king to f6.',
        solution: { from: 'f5', to: 'f6' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'adv-square-rule',
    level: 'advanced',
    titleVi: 'Quy tắc hình vuông',
    titleEn: 'Rule of the Square',
    summaryVi: 'Tính nhanh xem Vua địch có kịp bắt tốt không.',
    summaryEn: 'Calculate instantly whether a king can catch a pawn.',
    bodyVi: 'Từ vị trí tốt đến ô phong cấp tạo thành 1 hình vuông. Nếu Vua đối phương không thể bước vào hình vuông đó trong lượt của mình, tốt sẽ phong cấp.',
    bodyEn: 'If the defending king cannot enter the pawn’s promotion square on its turn, the pawn promotes unaided.',
    exercises: [
      {
        fen: '8/8/8/P7/8/8/7k/4K3 w - - 0 1',
        promptVi: 'Đẩy tốt a5 lên a6 để thoát tầm đuổi của Vua Đen.',
        promptEn: 'Push the a-pawn to outrun the black king.',
        solution: { from: 'a5', to: 'a6' },
        goal: 'move',
      },
      {
        fen: '8/8/8/7P/8/8/k7/4K3 w - - 0 1',
        promptVi: 'Đẩy tốt h5 lên h6 để đảm bảo phong cấp.',
        promptEn: 'Push the h-pawn to outrun the black king.',
        solution: { from: 'h5', to: 'h6' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'adv-lucena',
    level: 'advanced',
    titleVi: 'Ý tưởng Lucena (Xây cầu)',
    titleEn: 'The Lucena Bridge',
    summaryVi: 'Kỹ thuật tàn cuộc Xe kinh điển để thắng.',
    summaryEn: 'The essential winning technique in rook endgames.',
    bodyVi: 'Đưa Xe lên hàng 4 để sẵn sàng chặn các nước chiếu từ phía sau, giúp Vua thoát ra và mở đường cho tốt phong cấp.',
    bodyEn: 'Lift the rook to the 4th rank so it can shield your king from vertical checks.',
    exercises: [
      {
        fen: '1K1k4/1P6/8/8/8/8/r7/4R3 w - - 0 1',
        promptVi: 'Đưa Xe lên hàng 4 chuẩn bị xây cầu.',
        promptEn: 'Lift the rook to the 4th rank (Re4).',
        solution: { from: 'e1', to: 'e4' },
        goal: 'move',
      },
      {
        fen: '1K6/1P2k3/8/8/4R3/8/r7/8 w - - 0 1',
        promptVi: 'Tiến Vua lên c7 chuẩn bị phong tốt.',
        promptEn: 'Bring the king to c7.',
        solution: { from: 'b8', to: 'c7' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'adv-philidor',
    level: 'advanced',
    titleVi: 'Phòng thủ Philidor',
    titleEn: 'The Philidor Defense',
    summaryVi: 'Kỹ thuật giữ hòa quan trọng nhất trong tàn cuộc Xe.',
    summaryEn: 'The classic drawing setup in rook-and-pawn endgames.',
    bodyVi: 'Bên yếu giữ Xe trên hàng 6 (hoặc hàng 3 của mình) để ngăn Vua địch tiến lên, chờ tốt đẩy lên thì chuyển ra sau chiếu liên tục.',
    bodyEn: 'Hold the passive king back with your rook on the 6th rank, then switch to checks from behind.',
    exercises: [
      {
        fen: '4k3/8/8/4p3/4K3/4R3/8/4r3 b - - 0 1',
        promptVi: 'Đen đi: lùi Xe về hàng 6 giữ phòng tuyến (Re6)? Thử ăn Xe e3.',
        promptEn: 'Black to move: trade rooks on e3 to simplify.',
        solution: { from: 'e1', to: 'e3' },
        goal: 'move',
      },
      {
        fen: '4k3/8/8/4p3/8/4K3/8/3R4 w - - 0 1',
        promptVi: 'Trắng đi: đưa Xe lên hàng 6 (Rd6) khóa Vua Đen.',
        promptEn: 'White to move: activate the rook to d6.',
        solution: { from: 'd1', to: 'd6' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'adv-rook-seventh',
    level: 'advanced',
    titleVi: 'Xe tung hoành hàng 7',
    titleEn: 'Rook on the Seventh Rank',
    summaryVi: 'Xe ở hàng 7 trói Vua địch và tấn công dàn tốt.',
    summaryEn: 'A rook on the seventh rank dominates the position.',
    bodyVi: 'Một Xe xâm nhập hàng 7 thường có giá trị tương đương 1 tốt vì vừa trói Vua địch ở hàng cuối vừa ăn tốt ngang.',
    bodyEn: 'Infiltrating the seventh rank cuts off the enemy king and sweeps up horizontal pawns.',
    exercises: [
      {
        fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
        promptVi: 'Chiếm hàng 7 hoặc chiếu hết hàng 8!',
        promptEn: 'Deliver back rank mate with Ra8#.',
        solution: { from: 'a1', to: 'a8' },
        goal: 'mate',
      },
      {
        fen: '6k1/5pp1/8/8/8/8/8/3R2K1 w - - 0 1',
        promptVi: 'Đưa Xe xuống d7 chiếm lĩnh hàng 7.',
        promptEn: 'Invade the seventh rank with Rd7.',
        solution: { from: 'd1', to: 'd7' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'adv-passed-conversion',
    level: 'advanced',
    titleVi: 'Chuyển hóa ưu thế tốt thông',
    titleEn: 'Converting Passed Pawns',
    summaryVi: 'Phong cấp chính xác ở giai đoạn cuối ván.',
    summaryEn: 'Convert passed pawns cleanly in the final phase.',
    bodyVi: 'Khi đã tạo được tốt thông sát hàng cuối, hãy tính kỹ đường phong cấp để tránh bế tắc (stalemate) hoặc bị chiếu vĩnh viễn.',
    bodyEn: 'Finish passed-pawn races precisely while avoiding stalemate tricks.',
    exercises: [
      {
        fen: '8/5P2/4K1k1/8/8/8/8/8 w - - 0 1',
        promptVi: 'Phong tốt f7 thành Hậu.',
        promptEn: 'Promote the f7 pawn to a queen.',
        solution: { from: 'f7', to: 'f8', promotion: 'q' },
        goal: 'move',
      },
      {
        fen: '8/6P1/5K1k/8/8/8/8/8 w - - 0 1',
        promptVi: 'Phong tốt g7 thành Hậu.',
        promptEn: 'Promote the g7 pawn to a queen.',
        solution: { from: 'g7', to: 'g8', promotion: 'q' },
        goal: 'move',
      },
    ],
  },
]

const DONE_KEY = 'gambit-lessons:v1:done'

export function loadCompletedLessons(storage: Storage = localStorage): Set<string> {
  try {
    const raw = storage.getItem(DONE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((id) => typeof id === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

export function markLessonCompleted(id: string, storage: Storage = localStorage): Set<string> {
  const next = loadCompletedLessons(storage)
  next.add(id)
  try {
    storage.setItem(DONE_KEY, JSON.stringify([...next]))
  } catch {
    // Ignore.
  }
  return next
}
