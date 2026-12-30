import type { MoveInput } from './chess'
import { appStorage } from './remoteStorage'

export type LessonLevel = 'beginner' | 'intermediate' | 'advanced'
export type LessonTopic = 'opening' | 'tactics' | 'checkmate' | 'strategy' | 'endgame'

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
  topic?: LessonTopic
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

  // ---------- Expanded Curriculum (+12 lessons = 30 total) ----------
  {
    id: 'beg-scholars-defense',
    level: 'beginner',
    topic: 'opening',
    titleVi: 'Phòng thủ chiếu 4 nước',
    titleEn: "Defending Scholar's Mate",
    summaryVi: 'Chặn đòn Hậu + Tượng đánh vào f7.',
    summaryEn: 'Stop the early Queen + Bishop attack on f7.',
    bodyVi: 'Khi Trắng chơi Qh5 và Bc4 đe dọa Qxf7#, Đen chỉ cần bình tĩnh chặn đường chéo bằng g6 hoặc bảo vệ f7 bằng Qe7/Qf6.',
    bodyEn: 'When White threatens Qxf7# with Qh5 and Bc4, calmly block the diagonal with g6 or defend f7 while developing.',
    exercises: [
      {
        fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
        promptVi: 'Đen đi: đẩy tốt g6 chặn đường Hậu Trắng tấn công f7.',
        promptEn: 'Black to move: play g6 to defend against Qxf7#.',
        solution: { from: 'g7', to: 'g6' },
        goal: 'move',
      },
      {
        fen: 'r1bqkbnr/pppp1p1p/2n3p1/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 0 4',
        promptVi: 'Đen đi: phát triển Mã f6 chặn hoàn toàn đường chiếu f7.',
        promptEn: 'Black to move: develop the knight to f6 blocking the f-file.',
        solution: { from: 'g8', to: 'f6' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'beg-knight-dev',
    level: 'beginner',
    topic: 'opening',
    titleVi: 'Mã trước Tượng sau',
    titleEn: 'Knights Before Bishops',
    summaryVi: 'Phát triển quân nhẹ hợp lý vào trung tâm.',
    summaryEn: 'Develop minor pieces to active central squares.',
    bodyVi: 'Mã thường có ô tốt nhất rất rõ ràng (f3/c3 cho Trắng, f6/c6 cho Đen), trong khi Tượng nên chờ xem tình hình tốt trung tâm.',
    bodyEn: 'Knights almost always belong on f3/c3 (f6/c6). Bishops can wait briefly for the pawn structure to clarify.',
    exercises: [
      {
        fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
        promptVi: 'Đen đi: phát triển Mã bảo vệ tốt e5.',
        promptEn: 'Black to move: develop the knight to defend e5.',
        solution: { from: 'b8', to: 'c6' },
        goal: 'move',
      },
      {
        fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
        promptVi: 'Đen đi: phát triển Mã cánh vua tấn công e4.',
        promptEn: 'Black to move: develop the kingside knight to f6.',
        solution: { from: 'g8', to: 'f6' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'beg-capture-checks',
    level: 'beginner',
    topic: 'tactics',
    titleVi: 'Kiểm tra nước chiếu & ăn quân',
    titleEn: 'Checks, Captures & Threats',
    summaryVi: 'Thói quen tư duy 3 bước trước mỗi nước đi.',
    summaryEn: 'A simple 3-step scan before every move.',
    bodyVi: 'Trước khi đi, luôn rà soát: có nước chiếu hết không? Có quân địch đứng không bảo vệ để ăn không? Có đe dọa nào không?',
    bodyEn: 'Always scan in order: checks first, then captures, then forcing threats.',
    exercises: [
      {
        fen: '6k1/5ppp/8/8/3q4/8/3R4/6K1 w - - 0 1',
        promptVi: 'Ăn Hậu Đen đang đứng không bảo vệ trên d4.',
        promptEn: 'Capture the undefended black queen on d4.',
        solution: { from: 'd2', to: 'd4' },
        goal: 'move',
      },
      {
        fen: '4k3/1r6/8/8/4B3/8/8/4K3 w - - 0 1',
        promptVi: 'Ăn Xe Đen không được bảo vệ trên b7.',
        promptEn: 'Capture the hanging rook on b7.',
        solution: { from: 'e4', to: 'b7' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'beg-corner-mate',
    level: 'beginner',
    topic: 'checkmate',
    titleVi: 'Chiếu hết góc bàn cờ',
    titleEn: 'Corner Checkmate Patterns',
    summaryVi: 'Khóa Vua địch ở góc bàn cờ để kết thúc nhanh.',
    summaryEn: 'Trap the enemy king in the corner to finish cleanly.',
    bodyVi: 'Vua ở góc bàn cờ chỉ có tối đa 3 ô thoát. Khi kết hợp Vua hỗ trợ hoặc Tượng/Mã, chỉ một nước Hậu hoặc Xe là đủ chiếu hết.',
    bodyEn: 'A cornered king has very few escape squares. With one supporting piece, a queen or rook easily mates.',
    exercises: [
      {
        fen: '7k/5R2/5N2/8/8/8/8/6K1 w - - 0 1',
        promptVi: 'Chiếu hết Ả Rập (Arabian Mate) với Xe và Mã.',
        promptEn: 'Deliver Arabian mate with Rh7#.',
        solution: { from: 'f7', to: 'h7' },
        goal: 'mate',
      },
      {
        fen: 'k7/2R5/2N5/8/8/8/8/6K1 w - - 0 1',
        promptVi: 'Chiếu hết Ả Rập góc a8 với Ra7#.',
        promptEn: 'Deliver Arabian mate with Ra7#.',
        solution: { from: 'c7', to: 'a7' },
        goal: 'mate',
      },
    ],
  },
  {
    id: 'int-discovered-check',
    level: 'intermediate',
    topic: 'tactics',
    titleVi: 'Chiếu mở (Discovered Check)',
    titleEn: 'Discovered Check',
    summaryVi: 'Dời một quân để mở đường chiếu từ quân phía sau.',
    summaryEn: 'Move one piece to unleash check from a piece behind it.',
    bodyVi: 'Chiếu mở đặc biệt mạnh vì quân dời đi có thể tự do tấn công Hậu hoặc Xe đối thủ trong khi Vua địch buộc phải đỡ chiếu.',
    bodyEn: 'Discovered checks are devastating because the moving piece gets a free tempo to attack high-value targets.',
    exercises: [
      {
        fen: '4k3/8/8/4N3/2q5/8/4R3/6K1 w - - 0 1',
        promptVi: 'Dời Mã ăn Hậu và mở đường chiếu từ Xe e2!',
        promptEn: 'Move the knight to win the queen with discovered check.',
        solution: { from: 'e5', to: 'c4' },
        goal: 'move',
      },
      {
        fen: '4k3/8/8/4N3/6q1/8/4R3/6K1 w - - 0 1',
        promptVi: 'Dời Mã ăn Hậu g4 kèm chiếu mở từ Xe e2.',
        promptEn: 'Capture the queen on g4 with discovered check.',
        solution: { from: 'e5', to: 'g4' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'int-double-attack',
    level: 'intermediate',
    topic: 'tactics',
    titleVi: 'Tấn công đôi bằng Hậu',
    titleEn: 'Queen Double Attack',
    summaryVi: 'Dùng Hậu chiếu Vua và đồng thời nhắm quân lỏng.',
    summaryEn: 'Use the queen to check and attack an undefended piece.',
    bodyVi: 'Hậu di chuyển theo cả hàng, cột và đường chéo nên rất dễ tạo ra hai mối đe dọa cùng lúc khi Vua địch hở.',
    bodyEn: 'Because the queen moves along all lines, an exposed king often allows a winning fork.',
    exercises: [
      {
        fen: 'r6k/8/8/8/4Q3/8/8/6K1 w - - 0 1',
        promptVi: 'Trắng đi: chiếu Vua và tấn công Xe a8 cùng lúc.',
        promptEn: 'White to move: check the king and attack the rook on a8.',
        solution: { from: 'e4', to: 'e8' },
        goal: 'move',
      },
      {
        fen: 'k6r/8/8/8/3Q4/8/8/6K1 w - - 0 1',
        promptVi: 'Trắng đi: chiếu Vua và tấn công Xe h8.',
        promptEn: 'White to move: check the king and attack the rook on h8.',
        solution: { from: 'd4', to: 'd8' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'int-central-outpost',
    level: 'intermediate',
    topic: 'strategy',
    titleVi: 'Ô tiền đồn cho Mã (Outpost)',
    titleEn: 'Knight Outposts',
    summaryVi: 'Đặt Mã ở ô trung tâm không thể bị tốt địch đuổi.',
    summaryEn: 'Plant a knight on a permanent central square.',
    bodyVi: 'Một ô tiền đồn ở hàng 4–6 không bị tốt đối phương kiểm soát biến Mã thành quân cờ cực mạnh ngang Xe.',
    bodyEn: 'An outpost on the 4th–6th rank immune to pawn attacks transforms a knight into a monster.',
    exercises: [
      {
        fen: 'r1bq1rk1/pp1nbppp/2p1p3/3p4/3PP3/2N2N2/PPPB1PPP/R2Q1RK1 w - - 0 8',
        promptVi: 'Trắng đẩy tốt e5 khóa trung tâm và mở không gian.',
        promptEn: 'Push e5 to gain space and fix the pawn structure.',
        solution: { from: 'e4', to: 'e5' },
        goal: 'move',
      },
      {
        fen: 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2NBPN2/PPP2PPP/R1BQ1RK1 w - - 0 7',
        promptVi: 'Trắng phát triển Tượng b2 hoặc đẩy c3 củng cố trung tâm d4.',
        promptEn: 'Play dxc5 to open the center for the bishops.',
        solution: { from: 'd4', to: 'c5' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'int-open-file-rook',
    level: 'intermediate',
    topic: 'strategy',
    titleVi: 'Chiếm cột mở bằng Xe',
    titleEn: 'Controlling Open Files',
    summaryVi: 'Đặt Xe trên cột không còn tốt để xâm nhập.',
    summaryEn: 'Place rooks on open files to infiltrate the camp.',
    bodyVi: 'Xe chỉ phát huy hết sức mạnh khi có cột mở. Hãy ưu tiên đưa Xe ra cột mở và chồng 2 Xe nếu cần.',
    bodyEn: 'Rooks belong on open files where they can pressure the opponent camp and invade the 7th rank.',
    exercises: [
      {
        fen: '3r2k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
        promptVi: 'Đưa Xe sang cột d để tranh chấp cột mở với Đen.',
        promptEn: 'Contest the open d-file with Rd1.',
        solution: { from: 'a1', to: 'd1' },
        goal: 'move',
      },
      {
        fen: '6k1/5ppp/8/8/8/8/5PPP/2R3K1 w - - 0 1',
        promptVi: 'Đưa Xe lên hàng 7 chiếm c7.',
        promptEn: 'Infiltrate the seventh rank with Rc7.',
        solution: { from: 'c1', to: 'c7' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'adv-deflection',
    level: 'advanced',
    topic: 'tactics',
    titleVi: 'Đánh lạc hướng (Deflection)',
    titleEn: 'Deflection Tactics',
    summaryVi: 'Ép quân phòng thủ rời vị trí bảo vệ then chốt.',
    summaryEn: 'Lure a key defender away from its critical duty.',
    bodyVi: 'Khi đối thủ chỉ có một quân giữ hàng cuối hoặc giữ Hậu, một nước thí quân chuẩn xác sẽ đánh lạc hướng và sụp đổ toàn bộ hệ thống phòng thủ.',
    bodyEn: 'When a single piece defends the back rank or another piece, a forcing sacrifice overloads or deflects it.',
    exercises: [
      {
        fen: '5rk1/5ppp/8/8/8/8/5Q2/4R1K1 w - - 0 1',
        promptVi: 'Trắng đi: tấn công hàng cuối bằng Re8!',
        promptEn: 'White to move: challenge the back rank with Re8.',
        solution: { from: 'e1', to: 'e8' },
        goal: 'move',
      },
      {
        fen: 'r5k1/5ppp/8/8/8/8/1R6/R5K1 w - - 0 1',
        promptVi: 'Trắng đi: ép Xe Đen đổi ở b8.',
        promptEn: 'White to move: force the deflection with Rb8.',
        solution: { from: 'b2', to: 'b8' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'adv-underpromotion',
    level: 'advanced',
    topic: 'tactics',
    titleVi: 'Phong cấp dưới (Underpromotion)',
    titleEn: 'Knight Underpromotion',
    summaryVi: 'Đôi khi phong Mã mạnh hơn phong Hậu.',
    summaryEn: 'Sometimes promoting to a knight is the winning move.',
    bodyVi: 'Phong cấp thành Mã có thể tạo ra nước chiếu bắt đôi tức thì hoặc tránh bế tắc (stalemate) trong các thế tàn cuộc hẹp.',
    bodyEn: 'Underpromoting to a knight can deliver an immediate checking fork or avoid stalemate traps.',
    exercises: [
      {
        fen: '4k3/3P4/3q4/8/8/8/8/6K1 w - - 0 1',
        promptVi: 'Phong tốt d7 thành Mã!',
        promptEn: 'Underpromote the d7 pawn to a knight.',
        solution: { from: 'd7', to: 'd8', promotion: 'n' },
        goal: 'move',
      },
      {
        fen: '4k3/5P2/5q2/8/8/8/8/6K1 w - - 0 1',
        promptVi: 'Phong tốt f7 thành Mã!',
        promptEn: 'Underpromote the f7 pawn to a knight.',
        solution: { from: 'f7', to: 'f8', promotion: 'n' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'adv-king-activity',
    level: 'advanced',
    topic: 'endgame',
    titleVi: 'Kích hoạt Vua trong tàn cuộc',
    titleEn: 'Active King in the Endgame',
    summaryVi: 'Vua trở thành quân tấn công chủ lực cuối ván.',
    summaryEn: 'Your king becomes a fighting piece in the endgame.',
    bodyVi: 'Khi Hậu đã đổi, hãy đưa Vua nhanh chóng tiến lên trung tâm hỗ trợ tốt thông và hạn chế Vua địch.',
    bodyEn: 'Once queens are off the board, centralize your king aggressively to escort pawns and blockade threats.',
    exercises: [
      {
        fen: '4k3/8/8/4P3/4K3/8/8/8 w - - 0 1',
        promptVi: 'Trắng đi: tiến Vua lên d5 hoặc f5 giành không gian.',
        promptEn: 'Advance your king to d5 to lead the pawn.',
        solution: { from: 'e4', to: 'd5' },
        goal: 'move',
      },
      {
        fen: '8/4k3/8/8/4KP2/8/8/8 w - - 0 1',
        promptVi: 'Trắng đi: tiến Vua lên f5 hỗ trợ tốt thông.',
        promptEn: 'Centralize the king to f5 supporting the f-pawn.',
        solution: { from: 'e4', to: 'f5' },
        goal: 'move',
      },
    ],
  },
  {
    id: 'adv-rook-cutoff',
    level: 'advanced',
    topic: 'endgame',
    titleVi: 'Xe cắt đường Vua địch',
    titleEn: 'Cutting Off the Enemy King',
    summaryVi: 'Dùng Xe chặn Vua địch tiếp cận tốt thông.',
    summaryEn: 'Use your rook to shoulder away the defending king.',
    bodyVi: 'Trong tàn cuộc Xe + Tốt, cắt Vua địch xa tốt thông 1–2 cột bằng Xe thường quyết định trực tiếp thắng/thua.',
    bodyEn: 'Cutting off the defending king along a file often makes a passed pawn unstoppable.',
    exercises: [
      {
        fen: '8/8/8/4P3/k7/8/8/1R4K1 w - - 0 1',
        promptVi: 'Trắng đi: đặt Xe ở b4 hoặc d1 giữ khoảng cách.',
        promptEn: 'White to move: place the rook on d1 keeping control.',
        solution: { from: 'b1', to: 'd1' },
        goal: 'move',
      },
      {
        fen: '8/8/8/5P2/8/7k/8/R5K1 w - - 0 1',
        promptVi: 'Trắng đi: đưa Xe lên f1 chặn đường Vua Đen.',
        promptEn: 'White to move: activate the rook to f1 supporting the pawn.',
        solution: { from: 'a1', to: 'f1' },
        goal: 'move',
      },
    ],
  },
]

const DONE_KEY = 'gambit-lessons:v1:done'

export function loadCompletedLessons(storage: Storage = appStorage): Set<string> {
  try {
    const raw = storage.getItem(DONE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((id) => typeof id === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

export function markLessonCompleted(id: string, storage: Storage = appStorage): Set<string> {
  const next = loadCompletedLessons(storage)
  next.add(id)
  try {
    storage.setItem(DONE_KEY, JSON.stringify([...next]))
  } catch {
    // Ignore.
  }
  return next
}
