export interface MasterGame {
  id: string
  white: string
  black: string
  year: number
  event: string
  eco: string
  result: '1-0' | '0-1' | '1/2-1/2'
  titleVi: string
  titleEn: string
  summaryVi: string
  summaryEn: string
  movesSan: string[]
  keyNotes: Record<number, { vi: string; en: string }>
}

/**
 * Public-domain classic games with original bilingual commentary.
 * Every move sequence is verified by chess.js in src/masterGames.test.ts.
 */
export const masterGames: readonly MasterGame[] = [
  {
    id: 'morphy-opera-1858',
    white: 'Paul Morphy',
    black: 'Duke Karl & Count Isouard',
    year: 1858,
    event: 'Paris Opera',
    eco: 'C41',
    result: '1-0',
    titleVi: 'Ván cờ Nhà hát Opera',
    titleEn: 'The Opera Game',
    summaryVi: 'Bài học kinh điển về phát triển quân nhanh, mở cột và thí quân chiếu hết.',
    summaryEn: 'A textbook masterpiece of rapid development, open files, and mating tactics.',
    movesSan: [
      'e4', 'e5', 'Nf3', 'd6', 'd4', 'Bg4', 'dxe5', 'Bxf3', 'Qxf3', 'dxe5',
      'Bc4', 'Nf6', 'Qb3', 'Qe7', 'Nc3', 'c6', 'Bg5', 'b5', 'Nxb5', 'cxb5',
      'Bxb5+', 'Nbd7', 'O-O-O', 'Rd8', 'Rxd7', 'Rxd7', 'Rd1', 'Qe6', 'Bxd7+', 'Nxd7',
      'Qb8+', 'Nxb8', 'Rd8#',
    ],
    keyNotes: {
      18: { vi: 'Thí Mã b5 mở toang cánh vua và giữ Vua Đen kẹt ở trung tâm.', en: 'Sacrificing the knight tears open the center against the uncastled king.' },
      24: { vi: 'Đổi Xe d7 tiếp tục gia tăng áp lực ghim lên Mã d7.', en: 'Rxd7 piles overwhelming pressure onto the pinned knight.' },
      30: { vi: 'Thí Hậu Qb8+ tuyệt đẹp dẫn đến chiếu hết hàng cuối Rd8#.', en: 'The immortal queen sacrifice Qb8+ forces Rd8#.' },
    },
  },
  {
    id: 'anderssen-immortal-1851',
    white: 'Adolf Anderssen',
    black: 'Lionel Kieseritzky',
    year: 1851,
    event: 'London (Casual)',
    eco: 'C33',
    result: '1-0',
    titleVi: 'Ván cờ Bất tử',
    titleEn: 'The Immortal Game',
    summaryVi: 'Thí cả 2 Xe, Tượng và Hậu để chiếu hết bằng 3 quân nhẹ.',
    summaryEn: 'Both rooks, a bishop, and the queen sacrificed for a pure minor-piece mate.',
    movesSan: [
      'e4', 'e5', 'f4', 'exf4', 'Bc4', 'Qh4+', 'Kf1', 'b5', 'Bxb5', 'Nf6',
      'Nf3', 'Qh6', 'd3', 'Nh5', 'Nh4', 'Qg5', 'Nf5', 'c6', 'g4', 'Nf6',
      'Rg1', 'cxb5', 'h4', 'Qg6', 'h5', 'Qg5', 'Qf3', 'Ng8', 'Bxf4', 'Qf6',
      'Nc3', 'Bc5', 'Nd5', 'Qxb2', 'Bd6', 'Bxg1', 'e5', 'Qxa1+', 'Ke2', 'Na6',
      'Nxg7+', 'Kd8', 'Qf6+', 'Nxf6', 'Be7#',
    ],
    keyNotes: {
      20: { vi: 'Rg1 thí Tượng b5 để giữ nhịp tấn công cánh vua.', en: 'Rg1 ignores the hanging bishop to keep the attack roaring.' },
      34: { vi: 'Bd6 thí nốt cả hai Xe — quân nhẹ Trắng khóa chặt Vua Đen.', en: 'Bd6 offers both rooks; White’s minor pieces weave a mating net.' },
      42: { vi: 'Qf6+ thí Hậu tuyệt diệu để Be7# kết thúc ván cờ.', en: 'Qf6+ deflects the knight to allow Be7#.' },
    },
  },
  {
    id: 'anderssen-evergreen-1852',
    white: 'Adolf Anderssen',
    black: 'Jean Dufresne',
    year: 1852,
    event: 'Berlin (Casual)',
    eco: 'C52',
    result: '1-0',
    titleVi: 'Ván cờ Thường xanh',
    titleEn: 'The Evergreen Game',
    summaryVi: 'Gambit Evans rực lửa với đòn thí Hậu Qxd7+ và chiếu hết đôi.',
    summaryEn: 'A fiery Evans Gambit featuring Qxd7+ and a double-check mating finish.',
    movesSan: [
      'e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4', 'Bxb4', 'c3', 'Ba5',
      'd4', 'exd4', 'O-O', 'd3', 'Qb3', 'Qf6', 'e5', 'Qg6', 'Re1', 'Nge7',
      'Ba3', 'b5', 'Qxb5', 'Rb8', 'Qa4', 'Bb6', 'Nbd2', 'Bb7', 'Ne4', 'Qf5',
      'Bxd3', 'Qh5', 'Nf6+', 'gxf6', 'exf6', 'Rg8', 'Rad1', 'Qxf3', 'Rxe7+', 'Nxe7',
      'Qxd7+', 'Kxd7', 'Bf5+', 'Ke8', 'Bd7+', 'Kf8', 'Bxe7#',
    ],
    keyNotes: {
      36: { vi: 'Rad1 bình tĩnh đặt bẫy trong thế hỗn loạn.', en: 'Rad1 quietly prepares the deadly tactical finale.' },
      40: { vi: 'Qxd7+ thí Hậu mở đường cho chiếu đôi Bf5+.', en: 'Qxd7+ forces the king into a lethal double check.' },
    },
  },
  {
    id: 'lasker-bauer-1889',
    white: 'Emanuel Lasker',
    black: 'Johann Hermann Bauer',
    year: 1889,
    event: 'Amsterdam',
    eco: 'A03',
    result: '1-0',
    titleVi: 'Đòn thí đôi 2 Tượng kinh điển',
    titleEn: 'The Double Bishop Sacrifice',
    summaryVi: 'Lasker khởi xướng mẫu hình thí 2 Tượng vào h7 và g7 nổi tiếng nhất lịch sử.',
    summaryEn: 'The archetype of the classical double bishop sacrifice on h7 and g7.',
    movesSan: [
      'f4', 'd5', 'e3', 'Nf6', 'b3', 'e6', 'Bb2', 'Be7', 'Bd3', 'b6',
      'Nf3', 'Bb7', 'Nc3', 'Nbd7', 'O-O', 'O-O', 'Ne2', 'c5', 'Ng3', 'Qc7',
      'Ne5', 'Nxe5', 'Bxe5', 'Qc6', 'Qe2', 'a6', 'Nh5', 'Nxh5', 'Bxh7+', 'Kxh7',
      'Qxh5+', 'Kg8', 'Bxg7', 'Kxg7', 'Qg4+', 'Kh7', 'Rf3', 'e5', 'Rh3+', 'Qh6',
      'Rxh6+', 'Kxh6', 'Qd7',
    ],
    keyNotes: {
      28: { vi: 'Bxh7+ mở toang lá chắn Vua Đen!', en: 'Bxh7+ launches the historic double bishop sacrifice.' },
      32: { vi: 'Bxg7 tiếp tục phá tan thành trì Đen trước khi đưa Xe lên hàng 3.', en: 'Bxg7 clears the way for Rf3-h3+.' },
    },
  },
  {
    id: 'reti-tartakower-1910',
    white: 'Richard Reti',
    black: 'Savielly Tartakower',
    year: 1910,
    event: 'Vienna',
    eco: 'B15',
    result: '1-0',
    titleVi: 'Chiếu đôi bất ngờ (Reti - Tartakower)',
    titleEn: 'Reti’s Brilliant Miniature',
    summaryVi: 'Một trong những ván cờ ngắn nổi tiếng nhất Caro-Kann với Qd8+.',
    summaryEn: 'One of the shortest Caro-Kann masterpieces ending in Qd8+.',
    movesSan: [
      'e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Nf6', 'Qd3', 'e5',
      'dxe5', 'Qa5+', 'Bd2', 'Qxe5', 'O-O-O', 'Nxe4', 'Qd8+', 'Kxd8', 'Bg5+', 'Kc7',
      'Bd8#',
    ],
    keyNotes: {
      16: { vi: 'Qd8+! Thí Hậu dẫn tới chiếu đôi Bg5+ không thể đỡ.', en: 'Qd8+! Forces Kxd8 and a crushing double check.' },
      18: { vi: 'Bg5+ chiếu đôi từ cả Tượng lẫn Xe d1!', en: 'Bg5+ delivers double check from bishop and rook.' },
    },
  },
  {
    id: 'legall-mate-1750',
    white: 'Legall de Kermeur',
    black: 'Saint Brie',
    year: 1750,
    event: 'Paris',
    eco: 'C41',
    result: '1-0',
    titleVi: 'Cạm bẫy Légal (Chiếu hết 3 quân nhẹ)',
    titleEn: 'Légal’s Mate',
    summaryVi: 'Nước thí Hậu kinh điển khi đối thủ ham ăn Hậu bị ghim.',
    summaryEn: 'The timeless queen sacrifice punishing premature pins.',
    movesSan: [
      'e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'g6', 'Nxe5', 'Bxd1',
      'Bxf7+', 'Ke7', 'Nd5#',
    ],
    keyNotes: {
      8: { vi: 'Nxe5! Chấp nhận mất Hậu để mở đường chiếu hết bằng 3 quân nhẹ.', en: 'Nxe5! Ignores the pin for a forced checkmate.' },
      12: { vi: 'Nd5# kết thúc hoàn mỹ bằng Mã và Tượng.', en: 'Nd5# completes the famous minor-piece mate.' },
    },
  },
  {
    id: 'greco-mate-1620',
    white: 'Gioachino Greco',
    black: 'NN',
    year: 1620,
    event: 'Italy',
    eco: 'C53',
    result: '1-0',
    titleVi: 'Đòn tấn công cổ điển của Greco',
    titleEn: 'Greco’s Classic Miniature',
    summaryVi: 'Ván cờ ngắn trừng phạt nước đẩy h6/f5 cẩu thả.',
    summaryEn: 'A swift punishing attack against weak pawn moves.',
    movesSan: [
      'e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4',
      'cxd4', 'Bb4+', 'Nc3', 'Nxe4', 'O-O', 'Nxc3', 'bxc3', 'Bxc3', 'Qb3', 'Bxa1',
      'Bxf7+', 'Kf8', 'Bg5', 'Ne7', 'Ne5', 'Bxd4', 'Bg6', 'd5', 'Qf3+',
    ],
    keyNotes: {
      14: { vi: 'O-O bẫy thẳng vào cột e mở.', en: 'Castling lures Black into a deadly central pin.' },
      20: { vi: 'Bxf7+ bóc trần Vua Đen trước khi các quân nhẹ tràn vào.', en: 'Bxf7+ rips open the king position.' },
    },
  },
  {
    id: 'fools-to-scholars-1850',
    white: 'Classic Example',
    black: 'NN',
    year: 1850,
    event: 'Instructional',
    eco: 'C20',
    result: '1-0',
    titleVi: 'Cạm bẫy Chiếu 4 nước (Scholar’s Mate)',
    titleEn: 'Scholar’s Mate Warning',
    summaryVi: 'Mẫu hình tấn công vào f7 mà mọi người mới cần nhận diện để phòng thủ.',
    summaryEn: 'The classic f7 checkmate pattern every beginner learns to recognize and refute.',
    movesSan: ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'],
    keyNotes: {
      4: { vi: 'Qh5 nhắm vào ô f7 yếu nhất của Đen.', en: 'Qh5 targets the vulnerable f7 pawn.' },
      6: { vi: 'Qxf7# chiếu hết ngay khi Đen bỏ quên phòng thủ f7.', en: 'Qxf7# delivers instant checkmate.' },
    },
  },
]
