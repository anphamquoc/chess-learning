import { Chess } from 'chess.js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outPath = resolve(__dirname, '../public/data/puzzles.json')

const raw = []
function add(id, title, theme, fen, line, rating, goal = 'move', prompt = '') {
  raw.push({ id, title, theme, fen, line, rating, goal, prompt })
}

function makeRank(pieces) {
  const row = Array(8).fill(null)
  for (const [col, ch] of pieces) row[col] = ch
  let out = ''
  let empty = 0
  for (const cell of row) {
    if (!cell) empty += 1
    else {
      if (empty) {
        out += empty
        empty = 0
      }
      out += cell
    }
  }
  if (empty) out += empty
  return out
}

const files = 'abcdefgh'

// 1) Back rank Rook & Queen mates (White & Black) across files a-e
for (let c = 0; c <= 4; c += 1) {
  const f = files[c]
  // White rook back rank
  add(`br-rw-${c}`, `Back rank rook mate (${f}8)`, 'Back rank', `6k1/5ppp/8/8/8/8/8/${makeRank([[c, 'R'], [6, 'K']])} w - - 0 1`, [`${f}1${f}8`], 650 + c * 35, 'mate', 'White to move. Deliver checkmate on the back rank.')
  add(`br-rb-${c}`, `First rank rook mate (${f}1)`, 'Back rank', `${makeRank([[c, 'r'], [6, 'k']])}/8/8/8/8/8/5PPP/6K1 b - - 0 1`, [`${f}8${f}1`], 670 + c * 35, 'mate', 'Black to move. Deliver checkmate on the first rank.')
  // White queen back rank
  add(`br-qw-${c}`, `Back rank queen mate (${f}8)`, 'Back rank', `6k1/5ppp/8/8/8/8/8/${makeRank([[c, 'Q'], [6, 'K']])} w - - 0 1`, [`${f}1${f}8`], 620 + c * 30, 'mate', 'White to move. Find checkmate in one with the queen.')
  add(`br-qb-${c}`, `First rank queen mate (${f}1)`, 'Back rank', `${makeRank([[c, 'q'], [6, 'k']])}/8/8/8/8/8/5PPP/6K1 b - - 0 1`, [`${f}8${f}1`], 640 + c * 30, 'mate', 'Black to move. Find checkmate in one with the queen.')
  // Back rank with white king on h1 / black king on h8
  add(`brh-rw-${c}`, `Corner back rank (${f}8)`, 'Back rank', `7k/6pp/8/8/8/8/8/${makeRank([[c, 'R'], [6, 'K']])} w - - 0 1`, [`${f}1${f}8`], 710 + c * 30, 'mate', 'White to move. Mate the cornered king.')
  add(`brh-rb-${c}`, `Corner first rank (${f}1)`, 'Back rank', `${makeRank([[c, 'r'], [6, 'k']])}/8/8/8/8/8/6PP/7K b - - 0 1`, [`${f}8${f}1`], 730 + c * 30, 'mate', 'Black to move. Mate the cornered king.')
}

// 2) Rook ladder mates across files
for (let c = 0; c <= 4; c += 1) {
  const f = files[c]
  const guardCol = c === 0 ? 1 : c - 1
  for (const kingCol of [5, 6, 7]) {
    if (kingCol <= guardCol + 1) continue
    add(
      `lad-w-${c}-${kingCol}`,
      `Ladder mate (${f}8)`,
      'Mate in 1',
      `${makeRank([[kingCol, 'k']])}/${makeRank([[guardCol, 'R']])}/8/8/8/8/8/${makeRank([[c, 'R'], [4, 'K']])} w - - 0 1`,
      [`${f}1${f}8`],
      680 + c * 25 + kingCol * 15,
      'mate',
      'White to move. Finish the ladder checkmate.',
    )
    add(
      `lad-b-${c}-${kingCol}`,
      `Reverse ladder (${f}1)`,
      'Mate in 1',
      `${makeRank([[c, 'r'], [4, 'k']])}/8/8/8/8/8/${makeRank([[guardCol, 'r']])}/${makeRank([[kingCol, 'K']])} b - - 0 1`,
      [`${f}8${f}1`],
      700 + c * 25 + kingCol * 15,
      'mate',
      'Black to move. Finish the ladder checkmate.',
    )
  }
}

// 3) Supported Queen mates along rank 8 / rank 1
for (let c = 1; c <= 6; c += 1) {
  const qFile = files[c]
  add(
    `sq-w-${c}`,
    `Supported queen mate (${qFile}7)`,
    'Queen and king',
    `${makeRank([[c, 'k']])}/8/${makeRank([[c, 'K']])}/8/8/8/8/${makeRank([[c === 1 ? 0 : c - 1, 'Q']])} w - - 0 1`,
    [`${files[c === 1 ? 0 : c - 1]}1${files[c === 1 ? 0 : c - 1]}7`],
    780 + c * 20,
    'mate',
    'White to move. Checkmate with queen and king.',
  )
  add(
    `sqm-w-${c}`,
    `Direct queen mate (${qFile}7)`,
    'Queen and king',
    `${makeRank([[c, 'k']])}/8/${makeRank([[c, 'K']])}/8/8/8/8/${makeRank([[c, 'Q']])} w - - 0 1`,
    [`${qFile}1${qFile}7`],
    760 + c * 22,
    'mate',
    'White to move. Deliver mate with the protected queen.',
  )
  add(
    `sqm-b-${c}`,
    `Direct queen mate (${qFile}2)`,
    'Queen and king',
    `${makeRank([[c, 'q']])}/8/8/8/8/${makeRank([[c, 'k']])}/8/${makeRank([[c, 'K']])} b - - 0 1`,
    [`${qFile}8${qFile}2`],
    770 + c * 22,
    'mate',
    'Black to move. Deliver mate with the protected queen.',
  )
}

// 4) Promotions (all files a..h for White & Black)
for (let c = 0; c <= 7; c += 1) {
  const f = files[c]
  const kingCol = c < 4 ? 7 : 0
  add(`pr-w-${c}`, `Pawn promotion (${f}8=Q)`, 'Promotion', `8/${makeRank([[c, 'P'], [kingCol, 'k']])}/8/8/8/8/8/4K3 w - - 0 1`, [`${f}7${f}8q`], 660 + c * 25, 'move', 'White to move. Promote the pawn to a queen.')
  add(`pr-b-${c}`, `Pawn promotion (${f}1=Q)`, 'Promotion', `4k3/8/8/8/8/8/${makeRank([[c, 'p'], [kingCol, 'K']])}/8 b - - 0 1`, [`${f}2${f}1q`], 680 + c * 25, 'move', 'Black to move. Promote the pawn to a queen.')
}

// 5) Knight forks (check + queen/rook capture)
const forks = [
  ['nf-1', '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1', 'e4f6', 960],
  ['nf-2', '6k1/8/8/4n3/8/8/3Q4/4K3 b - - 0 1', 'e5f3', 980],
  ['nf-3', '4k3/5q2/8/8/4N3/8/8/6K1 w - - 0 1', 'e4d6', 1000],
  ['nf-4', '4k3/5r2/8/8/4N3/8/8/6K1 w - - 0 1', 'e4d6', 1020],
  ['nf-5', '4k3/3r4/8/8/4N3/8/8/6K1 w - - 0 1', 'e4f6', 1040],
  ['nf-6', '6k1/8/8/4n3/8/8/5Q2/4K3 b - - 0 1', 'e5d3', 1060],
  ['nf-7', '6k1/8/8/4n3/8/8/3R4/4K3 b - - 0 1', 'e5f3', 1080],
  ['nf-8', '2k5/1q6/8/8/2N5/8/8/6K1 w - - 0 1', 'c4d6', 1100],
  ['nf-9', '6k1/8/8/2n5/8/8/1Q6/2K5 b - - 0 1', 'c5d3', 1120],
  ['nf-10', 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7', 1150],
  ['nf-11', '3k3r/8/8/4N3/8/8/8/4K3 w - - 0 1', 'e5f7', 1180],
  ['nf-12', '4k3/8/8/8/3n4/8/8/R3K3 b - - 0 1', 'd4c2', 1200],
  ['nf-13', '3k4/2q5/8/8/3N4/8/8/6K1 w - - 0 1', 'd4e6', 1220],
  ['nf-14', '6k1/8/8/3n4/8/8/2Q5/3K4 b - - 0 1', 'd5e3', 1240],
  ['nf-15', '5k2/4q3/8/8/5N2/8/8/6K1 w - - 0 1', 'f4g6', 1260],
]
for (const [id, fen, move, rating] of forks) {
  add(id, 'Knight fork', 'Knight fork', fen, [move], rating, 'move', 'Fork the king and the valuable piece.')
}

// 6) Smothered mates
const smothered = [
  ['sm-1', '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', 'g5f7', 1250],
  ['sm-2', 'kr6/pp6/8/1N6/8/8/8/6K1 w - - 0 1', 'b5c7', 1280],
  ['sm-3', '6k1/8/8/8/6n1/8/6PP/6RK b - - 0 1', 'g4f2', 1300],
  ['sm-4', '6k1/8/8/8/1n6/8/PP6/KR6 b - - 0 1', 'b4c2', 1320],
  ['sm-5', '5rkn/5ppp/8/6N1/8/8/8/6K1 w - - 0 1', 'g5f7', 1380],
  ['sm-6', '6rk/6pp/5p2/6N1/8/8/8/6K1 w - - 0 1', 'g5f7', 1340],
]
for (const [id, fen, move, rating] of smothered) {
  add(id, 'Smothered mate', 'Smothered mate', fen, [move], rating, 'mate', 'Deliver smothered checkmate in one.')
}

// 7) Pins & Tactical Captures across files/diagonals
for (let c = 0; c <= 6; c += 1) {
  const f = files[c]
  add(
    `pin-fw-${c}`,
    `File pin (${f}7)`,
    'Pin',
    `${makeRank([[c, 'k']])}/${makeRank([[c, 'q']])}/8/8/8/8/${makeRank([[c, 'R']])}/${makeRank([[c === 6 ? 5 : 6, 'K']])} w - - 0 1`,
    [`${f}2${f}7`],
    880 + c * 30,
    'move',
    'Capture the pinned queen along the open file.',
  )
  add(
    `pin-fb-${c}`,
    `File pin (${f}2)`,
    'Pin',
    `${makeRank([[c === 6 ? 5 : 6, 'k']])}/${makeRank([[c, 'r']])}/8/8/8/8/${makeRank([[c, 'Q']])}/${makeRank([[c, 'K']])} b - - 0 1`,
    [`${f}7${f}2`],
    900 + c * 30,
    'move',
    'Capture the pinned queen along the open file.',
  )
}

// 8) Multi-move Mate in 2 sequences
const multiMove = [
  ['mm-1', 'Two-rook ladder', 'Mate in 2', '6k1/8/8/8/8/R7/1R6/6K1 w - - 0 1', ['b2b7', 'g8f8', 'a3a8'], 1150],
  ['mm-2', 'Queen squeeze', 'Mate in 2', '6k1/8/5K2/8/8/8/8/5Q2 w - - 0 1', ['f1g2', 'g8h8', 'g2g7'], 1200],
  ['mm-3', 'Promote to mate', 'Mate in 2', '5r1k/5P2/6K1/8/8/8/8/4R3 w - - 0 1', ['e1e8', 'f8e8', 'f7e8q'], 1250],
  ['mm-4', 'Double rook march', 'Mate in 2', '5k2/8/8/8/8/1R6/2R5/6K1 w - - 0 1', ['c2c7', 'f8e8', 'b3b8'], 1280],
  ['mm-5', 'Rook corridor', 'Mate in 2', '4k3/8/8/8/8/R7/1R6/6K1 w - - 0 1', ['b2b7', 'e8d8', 'a3a8'], 1310],
  ['mm-6', 'Black two-rook ladder', 'Mate in 2', '6k1/1r6/r7/8/8/8/8/6K1 b - - 0 1', ['b7b2', 'g1f1', 'a6a1'], 1340],
  ['mm-7', 'Queenside squeeze', 'Mate in 2', '1k6/8/2K5/8/8/8/8/2Q5 w - - 0 1', ['c1b2', 'b8a8', 'b2b7'], 1290],
  ['mm-8', 'Back rank race', 'Mate in 2', '3k4/8/8/8/8/7R/6R1/6K1 w - - 0 1', ['g2g7', 'd8e8', 'h3h8'], 1360],
  ['mm-9', 'King & pawn promote', 'Endgame tactics', '8/5P2/4K3/8/8/8/8/7k w - - 0 1', ['f7f8q', 'h1g2', 'f8f4'], 1420],
  ['mm-10', 'Rook seventh rank', 'Mate in 2', '6k1/R7/8/8/8/8/6R1/6K1 w - - 0 1', ['g2b2', 'g8f8', 'b2b8'], 1450],
  ['mm-11', 'Opposite rook squeeze', 'Mate in 2', '6k1/8/8/8/8/2R5/3R4/6K1 w - - 0 1', ['d2d7', 'g8f8', 'c3c8'], 1480],
  ['mm-12', 'Promotion flank', 'Endgame tactics', 'k7/6P1/5K2/8/8/8/8/8 w - - 0 1', ['g7g8q', 'a8a7', 'g8b3'], 1500],
  ['mm-13', 'Fork then capture', 'Knight fork', '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1', ['e4f6', 'e8d8', 'f6d7'], 1520],
  ['mm-14', 'Black fork capture', 'Knight fork', '6k1/8/8/4n3/8/8/3Q4/4K3 b - - 0 1', ['e5f3', 'e1d1', 'f3d2'], 1540],
  ['mm-15', 'Queenside fork win', 'Knight fork', '2k5/1q6/8/8/2N5/8/8/6K1 w - - 0 1', ['c4d6', 'c8d7', 'd6b7'], 1560],
]
for (const [id, title, theme, fen, line, rating] of multiMove) {
  add(id, title, theme, fen, line, rating, theme === 'Mate in 2' ? 'mate' : 'move', 'Find the winning multi-move sequence.')
}

// ---------- Phase Expansion: Parametric Verified Tactical Families ----------
function sqName(fileIdx, rankNum) {
  return `${files[fileIdx]}${rankNum}`
}

function makeBoardFen(pieces, turn = 'w') {
  const board = Array.from({ length: 8 }, () => Array(8).fill(null))
  for (const [sq, ch] of pieces) {
    const f = files.indexOf(sq[0])
    const r = 8 - Number(sq[1])
    if (f < 0 || f > 7 || r < 0 || r > 7) return null
    if (board[r][f]) return null
    board[r][f] = ch
  }
  const ranks = board.map((row) => {
    let s = ''
    let empty = 0
    for (const cell of row) {
      if (!cell) empty += 1
      else {
        if (empty) { s += empty; empty = 0 }
        s += cell
      }
    }
    if (empty) s += empty
    return s
  })
  return `${ranks.join('/')} ${turn} - - 0 1`
}

// 9) Expanded Knight forks (King+Queen, King+Rook, Queen+Rook, White & Black)
const nfOffsets = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]
let nfGen = 0
for (let tf = 1; tf <= 6; tf += 1) {
  for (let tr = 3; tr <= 6; tr += 1) {
    const landing = sqName(tf, tr)
    const attacks = nfOffsets
      .map(([df, dr]) => [tf + df, tr + dr])
      .filter(([f, r]) => f >= 0 && f < 8 && r >= 1 && r <= 8)
    if (attacks.length < 3) continue
    const [kF, kR] = attacks[0]
    const [qF, qR] = attacks[1]
    const [sF, sR] = attacks[attacks.length - 1]
    // White knight fork checking Black king + attacking Black queen/rook
    const wTarget = nfGen % 2 === 0 ? 'q' : 'r'
    const wSafeKing = kR <= 4 ? 'h8' : 'a1'
    const wFen = makeBoardFen([
      [sqName(kF, kR), 'k'],
      [sqName(qF, qR), wTarget],
      [sqName(sF, sR), 'N'],
      [wSafeKing, 'K'],
    ], 'w')
    if (wFen) {
      add(
        `nfx-w-${nfGen}`,
        wTarget === 'q' ? 'Knight fork (King & Queen)' : 'Knight fork (King & Rook)',
        'Knight fork',
        wFen,
        [`${sqName(sF, sR)}${landing}`],
        980 + ((nfGen * 37) % 720),
        'move',
        'White to move. Fork the king and the valuable piece.',
      )
    }
    // Black knight fork checking White king + attacking White queen/rook
    const bTarget = nfGen % 2 === 0 ? 'Q' : 'R'
    const bSafeKing = kR >= 5 ? 'h1' : 'a8'
    const bFen = makeBoardFen([
      [sqName(kF, kR), 'K'],
      [sqName(qF, qR), bTarget],
      [sqName(sF, sR), 'n'],
      [bSafeKing, 'k'],
    ], 'b')
    if (bFen) {
      add(
        `nfx-b-${nfGen}`,
        bTarget === 'Q' ? 'Knight fork (King & Queen)' : 'Knight fork (King & Rook)',
        'Knight fork',
        bFen,
        [`${sqName(sF, sR)}${landing}`],
        1040 + ((nfGen * 41) % 760),
        'move',
        'Black to move. Fork the king and the valuable piece.',
      )
    }
    nfGen += 1
  }
}

// 10) Rook Skewers (along files & ranks, White & Black)
let skIdx = 0
for (let f = 0; f <= 7; f += 1) {
  const sf = f === 0 ? 1 : f - 1
  // White rook skewers Black king & queen on the same file
  const wFileFen = makeBoardFen([
    [sqName(f, 8), 'q'],
    [sqName(f, 5), 'k'],
    [sqName(sf, 2), 'R'],
    ['h1', 'K'],
  ], 'w')
  if (wFileFen && f !== 7) {
    add(`sk-rw-f-${skIdx}`, 'Rook file skewer', 'Skewer', wFileFen, [`${sqName(sf, 2)}${sqName(f, 2)}`], 1120 + skIdx * 35, 'move', 'White to move. Check the king to skewer the queen behind it.')
  }
  const bFileFen = makeBoardFen([
    [sqName(f, 1), 'Q'],
    [sqName(f, 4), 'K'],
    [sqName(sf, 7), 'r'],
    ['h8', 'k'],
  ], 'b')
  if (bFileFen && f !== 7) {
    add(`sk-rb-f-${skIdx}`, 'Rook file skewer', 'Skewer', bFileFen, [`${sqName(sf, 7)}${sqName(f, 7)}`], 1160 + skIdx * 35, 'move', 'Black to move. Check the king to skewer the queen behind it.')
  }
  skIdx += 1
}

for (let r = 2; r <= 7; r += 1) {
  const sr = r === 2 ? 1 : r - 1
  const wRankFen = makeBoardFen([
    [sqName(7, r), 'q'],
    [sqName(4, r), 'k'],
    [sqName(0, sr), 'R'],
    ['h1', 'K'],
  ], 'w')
  if (wRankFen) {
    add(`sk-rw-r-${r}`, 'Rook rank skewer', 'Skewer', wRankFen, [`${sqName(0, sr)}${sqName(0, r)}`], 1240 + r * 40, 'move', 'White to move. Skewer the king and queen along the rank.')
  }
  const bRankFen = makeBoardFen([
    [sqName(0, r), 'Q'],
    [sqName(3, r), 'K'],
    [sqName(7, sr), 'r'],
    ['a8', 'k'],
  ], 'b')
  if (bRankFen && r !== 8) {
    add(`sk-rb-r-${r}`, 'Rook rank skewer', 'Skewer', bRankFen, [`${sqName(7, sr)}${sqName(7, r)}`], 1280 + r * 40, 'move', 'Black to move. Skewer the king and queen along the rank.')
  }
}

// Bishop diagonal skewers
const bishopSkewers = [
  ['sk-bw-1', '8/6q1/8/4k3/8/B7/8/7K w - - 0 1', 'a3b2', 1180],
  ['sk-bw-2', '7q/8/5k2/8/8/2B5/8/K7 w - - 0 1', 'c3d4', 1260],
  ['sk-bw-3', 'q7/8/2k5/8/8/5B2/8/6K1 w - - 0 1', 'f3e4', 1320],
  ['sk-bw-4', '8/1r6/8/3k4/8/7B/8/6K1 w - - 0 1', 'h3g2', 1390],
  ['sk-bb-1', 'k7/8/b7/8/4K3/8/6Q1/8 b - - 0 1', 'a6b7', 1220],
  ['sk-bb-2', '7k/8/8/5b2/8/2K5/8/Q7 b - - 0 1', 'f5e4', 1310],
  ['sk-bb-3', '6k1/8/8/2b5/8/5K2/8/7R b - - 0 1', 'c5d4', 1410],
  ['sk-bw-5', '8/5r2/8/3k4/8/8/B7/6K1 w - - 0 1', 'a2b1', 1460],
  ['sk-bb-4', '6k1/b7/8/8/3K4/8/5R2/8 b - - 0 1', 'a7b6', 1490],
]
for (const [id, fen, move, rating] of bishopSkewers) {
  const turn = fen.split(' ')[1]
  add(id, 'Bishop diagonal skewer', 'Skewer', fen, [move], rating, 'move', `${turn === 'w' ? 'White' : 'Black'} to move. Skewer the king and valuable piece along the diagonal.`)
}

// 11) Expanded Pins (Rank & Diagonal pins)
for (let r = 2; r <= 7; r += 1) {
  const wPinFen = makeBoardFen([
    [sqName(0, r), 'k'],
    [sqName(3, r), 'q'],
    [sqName(6, r), 'R'],
    ['h1', 'K'],
  ], 'w')
  if (wPinFen) {
    add(`pin-rw-${r}`, `Rank pin (d${r})`, 'Pin', wPinFen, [`${sqName(6, r)}${sqName(3, r)}`], 940 + r * 35, 'move', 'White to move. Capture the pinned queen along the rank.')
  }
  const bPinFen = makeBoardFen([
    [sqName(7, r), 'K'],
    [sqName(4, r), 'Q'],
    [sqName(1, r), 'r'],
    ['a8', 'k'],
  ], 'b')
  if (bPinFen) {
    add(`pin-rb-${r}`, `Rank pin (e${r})`, 'Pin', bPinFen, [`${sqName(1, r)}${sqName(4, r)}`], 980 + r * 35, 'move', 'Black to move. Capture the pinned queen along the rank.')
  }
}

const diagPins = [
  ['pin-dw-1', '6k1/5q2/8/8/8/1B6/8/6K1 w - - 0 1', 'b3f7', 1100],
  ['pin-dw-2', '7k/6q1/8/8/8/2B5/8/6K1 w - - 0 1', 'c3g7', 1150],
  ['pin-dw-3', 'k7/1q6/8/8/8/5B2/8/6K1 w - - 0 1', 'f3b7', 1200],
  ['pin-db-1', '6k1/8/1b6/8/8/8/5Q2/6K1 b - - 0 1', 'b6f2', 1140],
  ['pin-db-2', '6k1/8/2b5/8/8/8/6Q1/7K b - - 0 1', 'c6g2', 1190],
  ['pin-db-3', '6k1/8/5b2/8/8/8/1Q6/K7 b - - 0 1', 'f6b2', 1240],
]
for (const [id, fen, move, rating] of diagPins) {
  const turn = fen.split(' ')[1]
  add(id, 'Diagonal pin', 'Pin', fen, [move], rating, 'move', `${turn === 'w' ? 'White' : 'Black'} to move. Capture the pinned queen on the diagonal.`)
}

// 12) Discovered Check tactics
const discoveredChecks = [
  ['dc-1', '4k3/8/8/4N3/8/8/1q2R3/6K1 w - - 0 1', 'e5c6', 1420],
  ['dc-2', '4k3/8/8/4N3/8/8/6q1/4R1K1 w - - 0 1', 'e5g6', 1480],
  ['dc-3', '4k3/8/8/4B3/8/1q6/8/4R1K1 w - - 0 1', 'e5c7', 1520],
  ['dc-4', '4k3/8/8/4B3/8/8/q3R3/6K1 w - - 0 1', 'e5g7', 1560],
  ['dc-5', '6k1/4r3/8/8/4n3/8/8/4K2Q b - - 0 1', 'e4f2', 1490],
  ['dc-6', '6k1/4r3/8/8/4b3/8/6Q1/4K3 b - - 0 1', 'e4g2', 1540],
  ['dc-7', '4k3/8/8/8/3r4/3N4/8/3RK3 w - - 0 1', 'd3c5', 1460],
  ['dc-8', '4k3/8/8/8/3N4/8/1r6/3RK3 w - - 0 1', 'd4f5', 1510],
  ['dc-9', '3k4/8/8/3N4/8/8/6r1/3RK3 w - - 0 1', 'd5f6', 1590],
  ['dc-10', '3k4/8/8/3B4/8/6q1/8/3RK3 w - - 0 1', 'd5f7', 1620],
  ['dc-11', '3k4/3b4/8/8/8/8/3Q4/3RK3 b - - 0 1', 'd7a4', 1530],
  ['dc-12', '4k3/8/8/3B4/8/1r6/4R3/6K1 w - - 0 1', 'd5c6', 1610],
  ['dc-13', '6k1/8/4q3/8/4B3/8/4R3/6K1 w - - 0 1', 'e4h7', 1650],
  ['dc-14', '4k3/8/8/4N3/2q5/8/4R3/6K1 w - - 0 1', 'e5c4', 1580],
  ['dc-15', '4k3/8/8/4N3/6q1/8/4R3/6K1 w - - 0 1', 'e5g4', 1600],
  ['dc-16', '6k1/4r3/8/8/4n3/2Q5/8/4K3 b - - 0 1', 'e4c5', 1640],
]
for (const [id, fen, move, rating] of discoveredChecks) {
  const turn = fen.split(' ')[1]
  add(id, 'Discovered check', 'Discovered check', fen, [move], rating, 'move', `${turn === 'w' ? 'White' : 'Black'} to move. Unleash a discovered check with a strong threat.`)
}

// 13) Double Attacks (Queen checks king & hits undefended rook/queen)
for (let r = 2; r <= 7; r += 1) {
  const daW = makeBoardFen([
    ['e8', 'k'],
    ['a4', 'r'],
    ['e4', 'Q'],
    ['g1', 'K'],
  ], 'w')
  if (daW && r === 2) {
    add('da-qw-base', 'Queen double attack', 'Double attack', daW, ['e4e8'], 1180, 'move', 'White to move. Attack king and undefended piece.')
  }
  const wFen = makeBoardFen([
    [sqName(0, 8), 'r'],
    [sqName(7, 8), 'k'],
    [sqName(4, r), 'Q'],
    ['g1', 'K'],
  ], 'w')
  if (wFen && r !== 7) {
    add(`da-qw-${r}`, 'Queen double attack', 'Double attack', wFen, [`${sqName(4, r)}${sqName(4, 8)}`], 1220 + r * 55, 'move', 'White to move. Check the king and attack the undefended rook.')
  }
  const bFen = makeBoardFen([
    [sqName(0, 1), 'R'],
    [sqName(7, 1), 'K'],
    [sqName(4, r), 'q'],
    ['g8', 'k'],
  ], 'b')
  if (bFen && r !== 2) {
    add(`da-qb-${r}`, 'Queen double attack', 'Double attack', bFen, [`${sqName(4, r)}${sqName(4, 1)}`], 1260 + r * 55, 'move', 'Black to move. Check the king and attack the undefended rook.')
  }
  const wFen2 = makeBoardFen([
    [sqName(7, 8), 'r'],
    [sqName(0, 8), 'k'],
    [sqName(3, r), 'Q'],
    ['g1', 'K'],
  ], 'w')
  if (wFen2 && r !== 7) {
    add(`da-qw2-${r}`, 'Queen double attack', 'Double attack', wFen2, [`${sqName(3, r)}${sqName(3, 8)}`], 1300 + r * 50, 'move', 'White to move. Check the king and attack the undefended rook.')
  }
  const bFen2 = makeBoardFen([
    [sqName(7, 1), 'R'],
    [sqName(0, 1), 'K'],
    [sqName(3, r), 'q'],
    ['g8', 'k'],
  ], 'b')
  if (bFen2 && r !== 2) {
    add(`da-qb2-${r}`, 'Queen double attack', 'Double attack', bFen2, [`${sqName(3, r)}${sqName(3, 1)}`], 1340 + r * 50, 'move', 'Black to move. Check the king and attack the undefended rook.')
  }
}

// 14) Underpromotions (Knight promotion check/fork) & Promotion Races
const underpromotions = [
  ['up-1', '4k3/3P4/3q4/8/8/8/8/6K1 w - - 0 1', 'd7d8n', 1650, 'Promote to a knight!'],
  ['up-2', '4k3/5P2/5q2/8/8/8/8/6K1 w - - 0 1', 'f7f8n', 1690, 'Promote to a knight!'],
  ['up-3', '4k2r/5P2/8/8/8/8/8/6K1 w - - 0 1', 'f7f8n', 1740, 'Promote to a knight to keep control.'],
  ['up-4', '3k4/2P5/8/8/8/8/8/6K1 w - - 0 1', 'c7c8q', 1020, 'Promote to a queen with check.'],
  ['up-5', '6k1/8/8/8/8/8/3p4/4K3 b - - 0 1', 'd2d1q', 1060, 'Promote to a queen with check.'],
  ['up-6', '6k1/8/8/8/8/5Q2/4p3/3K4 b - - 0 1', 'e2e1n', 1780, 'Underpromote to a knight!'],
  ['up-7', 'k7/1P6/8/8/8/8/8/6K1 w - - 0 1', 'b7b8q', 990, 'Promote to a queen.'],
  ['up-8', '6k1/8/8/8/8/8/6p1/K7 b - - 0 1', 'g2g1q', 1040, 'Promote to a queen.'],
  ['up-9', '5k2/4P3/4K3/8/8/8/8/8 w - - 0 1', 'e7e8q', 1120, 'Promote with check.'],
  ['up-10', '8/8/8/8/8/4k3/4p3/5K2 b - - 0 1', 'e2e1q', 1160, 'Promote with check.'],
  ['up-11', '7k/6P1/6K1/8/8/8/8/8 w - - 0 1', 'g7g8q', 1080, 'Promote to a queen.'],
  ['up-12', '8/8/8/8/8/6k1/6p1/7K b - - 0 1', 'g2g1q', 1140, 'Promote to a queen.'],
  ['up-13', '6k1/4P3/6K1/8/8/8/8/8 w - - 0 1', 'e7e8q', 1210, 'Promote to a queen.'],
  ['up-14', '8/8/8/8/8/6k1/4p3/6K1 b - - 0 1', 'e2e1q', 1250, 'Promote to a queen.'],
  ['up-15', '1k6/2P5/1K6/8/8/8/8/8 w - - 0 1', 'c7c8q', 1190, 'Promote with check.'],
  ['up-16', '8/8/8/8/8/1k6/2p5/1K6 b - - 0 1', 'c2c1q', 1230, 'Promote with check.'],
]
for (const [id, fen, move, rating, prompt] of underpromotions) {
  add(id, move.endsWith('n') ? 'Knight underpromotion' : 'Promotion tactic', 'Promotion', fen, [move], rating, 'move', prompt)
}

// 15) Extended Mate in 2 (Two-rook ladder, Queen+Rook, Back rank deflection)
const extendedMate2 = [
  ['m2x-1', '4k3/8/8/8/8/2R5/3R4/6K1 w - - 0 1', ['d2d7', 'e8f8', 'c3c8'], 1350],
  ['m2x-2', '3k4/8/8/8/8/1R6/2R5/6K1 w - - 0 1', ['c2c7', 'd8e8', 'b3b8'], 1400],
  ['m2x-3', '2k5/8/8/8/8/3R4/4R3/6K1 w - - 0 1', ['e2e7', 'c8b8', 'd3d8'], 1460],
  ['m2x-4', '1k6/8/8/8/8/4R3/5R2/6K1 w - - 0 1', ['f2f7', 'b8c8', 'e3e8'], 1510],
  ['m2x-5', '5k2/8/8/8/8/6R1/7R/6K1 w - - 0 1', ['g3g7', 'f8e8', 'h2h8'], 1560],
  ['m2x-6', '6k1/8/8/8/8/8/2r5/1r4K1 b - - 0 1', ['c2c1', 'g1f2', 'b1b2'], 1620],
  ['m2x-7', '6k1/8/5K2/8/8/8/4Q3/8 w - - 0 1', ['e2g2', 'g8h8', 'g2g7'], 1380],
  ['m2x-8', '5k2/8/4K3/8/8/8/3Q4/8 w - - 0 1', ['d2h2', 'f8e8', 'h2h8'], 1440],
  ['m2x-9', '6k1/8/6K1/8/8/8/1Q6/8 w - - 0 1', ['b2g7', 'g8f8', 'g7f7'], 1490],
  ['m2x-10', '7k/8/5K2/8/8/8/8/Q7 w - - 0 1', ['a1a7', 'h8g8', 'a7g7'], 1530],
  ['m2x-11', '6k1/r4ppp/8/8/8/8/8/R3R1K1 w - - 0 1', ['a1a7', 'a7a1', 'e1a1'], 1820],
  ['m2x-12', '5rk1/5ppp/8/8/8/8/8/R3R1K1 w - - 0 1', ['a1a8', 'f8a8', 'e1e8'], 1860],
  ['m2x-13', '6k1/5ppp/8/8/8/8/5Q2/4R1K1 w - - 0 1', ['e1e8', 'g8h7', 'f2f7'], 1720],
  ['m2x-14', '3r2k1/5ppp/8/8/8/8/8/3RR1K1 w - - 0 1', ['d1d8', 'd8d8', 'e1e8'], 1890],
  ['m2x-15', '2k5/R7/1R6/8/8/8/8/6K1 w - - 0 1', ['b6c6', 'c8d8', 'a7a8'], 1650],
  ['m2x-16', '7k/8/8/8/8/8/1r6/r5K1 b - - 0 1', ['b2b1', 'g1f2', 'a1a2'], 1680],
  ['m2x-17', '6k1/4Q3/6K1/8/8/8/8/8 w - - 0 1', ['e7e8', 'g8h7', 'e8h8'], 1420],
  ['m2x-18', 'k7/8/2K5/8/8/8/3Q4/8 w - - 0 1', ['d2d8', 'a8a7', 'd8b6'], 1580],
  ['m2x-19', '6k1/8/5K2/8/8/8/8/5R2 w - - 0 1', ['f1g1', 'g8h8', 'g1h1'], 1610],
  ['m2x-20', '4k3/8/4K3/8/8/8/8/3R4 w - - 0 1', ['d1a1', 'e8f8', 'a1a8'], 1480],
  ['m2x-21', 'k7/8/1K6/8/8/8/8/R7 w - - 0 1', ['a1a2', 'a8b8', 'a2a8'], 1550],
  ['m2x-22', '5k2/8/5K2/8/8/8/8/2R5 w - - 0 1', ['c1c8', 'f8e7', 'c8e8'], 1690],
  ['m2x-23', '6k1/5ppp/8/8/4Q3/8/8/4R1K1 w - - 0 1', ['e4e8', 'g8h7', 'e8h8'], 1760],
  ['m2x-24', '6k1/8/8/8/8/8/r7/1r4K1 b - - 0 1', ['b1b2', 'g1f1', 'a2a1'], 1520],
]
for (const [id, fen, line, rating] of extendedMate2) {
  add(id, 'Forced Mate in 2', 'Mate in 2', fen, line, rating, 'mate', 'Deliver checkmate in two moves.')
}

// 16) Deflection (Winning material or forcing mate via lure)
const deflections = [
  ['def-1', '5rk1/5ppp/8/8/8/8/5Q2/4R1K1 w - - 0 1', ['e1e8', 'f8e8', 'f2f7'], 1640],
  ['def-2', '3r2k1/5ppp/8/8/8/8/4Q3/3R2K1 w - - 0 1', ['d1d8', 'd8d8', 'e2e8'], 1690],
  ['def-3', 'r5k1/5ppp/8/8/8/8/4Q3/R5K1 w - - 0 1', ['a1a8', 'a8a8', 'e2e8'], 1720],
  ['def-4', '4r1k1/5ppp/8/8/8/8/3Q4/4R1K1 w - - 0 1', ['e1e8', 'e8e8', 'd2d8'], 1760],
  ['def-5', '2r3k1/5ppp/8/8/8/8/5Q2/2R3K1 w - - 0 1', ['c1c8', 'c8c8', 'f2f7'], 1810],
  ['def-6', '6k1/4r3/8/8/8/8/5PPP/3r2K1 b - - 0 1', ['e7e1', 'g1h2', 'd1h1'], 1840],
  ['def-7', '5rk1/5ppp/8/8/8/8/3R4/4R1K1 w - - 0 1', ['d2d8', 'f8d8', 'e1e8'], 1880],
  ['def-8', 'r5k1/5ppp/8/8/8/8/1R6/R5K1 w - - 0 1', ['b2b8', 'a8b8', 'a1a8'], 1920],
  ['def-9', '6k1/5ppp/8/8/8/8/3Q4/3R2K1 w - - 0 1', ['d2d8', 'g8h7', 'd8d3'], 1580],
  ['def-10', '4r1k1/5ppp/8/8/8/8/4Q3/6K1 w - - 0 1', ['e2e8', 'g8h7', 'e8f7'], 1540],
  ['def-11', '6k1/5ppp/8/8/8/4q3/5PPP/4r1K1 b - - 0 1', ['e3f2', 'g1f2', 'e1f1'], 1960],
  ['def-12', '6k1/5ppp/8/8/8/8/6PP/r3q1K1 b - - 0 1', ['e1f1', 'g1h2', 'a1h1'], 1990],
  ['def-13', '6k1/5ppp/8/8/8/8/2R5/3R2K1 w - - 0 1', ['c2c8', 'g8h7', 'd1d7'], 1610],
  ['def-14', '6k1/5ppp/8/8/8/8/1R6/4R1K1 w - - 0 1', ['b2b8', 'g8h7', 'e1e7'], 1670],
  ['def-15', '6k1/5ppp/8/8/8/8/3R4/5R1K w - - 0 1', ['d2d8', 'g8h7', 'f1f7'], 1710],
  ['def-16', '6k1/5ppp/8/8/8/8/4R3/6RK w - - 0 1', ['e2e8', 'g8h7', 'g1g7'], 1750],
]
for (const [id, fen, line, rating] of deflections) {
  add(id, 'Deflection tactic', 'Deflection', fen, line, rating, 'move', 'Lure or force the defender away to win.')
}

// 17) Extended Endgame Tactics (Passed pawns, rook cutoffs, opposition)
for (let c = 0; c <= 7; c += 1) {
  const f = files[c]
  const wEnd = makeBoardFen([
    [sqName(c, 6), 'P'],
    [sqName(Math.min(7, c + 1), 6), 'K'],
    ['h8', 'k'],
  ], 'w')
  if (wEnd && c <= 5) {
    add(`eg-pw-${c}`, `Passed pawn advance (${f}7)`, 'Endgame tactics', wEnd, [`${sqName(c, 6)}${sqName(c, 7)}`], 1320 + c * 70, 'move', 'White to move. Advance the passed pawn toward promotion.')
  }
  const bEnd = makeBoardFen([
    [sqName(c, 3), 'p'],
    [sqName(Math.min(7, c + 1), 3), 'k'],
    ['h1', 'K'],
  ], 'b')
  if (bEnd && c <= 5) {
    add(`eg-pb-${c}`, `Passed pawn advance (${f}2)`, 'Endgame tactics', bEnd, [`${sqName(c, 3)}${sqName(c, 2)}`], 1380 + c * 70, 'move', 'Black to move. Advance the passed pawn toward promotion.')
  }
  const wCutoff = makeBoardFen([
    [sqName(c, 5), 'P'],
    ['a1', 'R'],
    ['h8', 'k'],
    ['g5', 'K'],
  ], 'w')
  if (wCutoff && c >= 1 && c <= 6) {
    add(`eg-rc-${c}`, 'Rook seventh rank cutoff', 'Endgame tactics', wCutoff, ['a1a7'], 1540 + c * 65, 'move', 'White to move. Cut off the king along the seventh rank.')
  }
  const wPromo = makeBoardFen([
    [sqName(c, 7), 'P'],
    [sqName(c, 5), 'K'],
    ['h8', 'k'],
  ], 'w')
  if (wPromo && c <= 5) {
    add(`eg-pr-${c}`, `Queening race (${f}8=Q)`, 'Endgame tactics', wPromo, [`${sqName(c, 7)}${sqName(c, 8)}q`], 1820 + c * 35, 'move', 'White to move. Promote the pawn cleanly.')
  }
}

// 18) Arabian & Corner Mates (Mate in 1, high rating variety)
const arabianMates = [
  ['am-1', '7k/5R2/5N2/8/8/8/8/6K1 w - - 0 1', 'f7h7', 1410],
  ['am-2', 'k7/2R5/2N5/8/8/8/8/6K1 w - - 0 1', 'c7a7', 1450],
  ['am-3', '6k1/8/8/8/8/5n2/5r2/7K b - - 0 1', 'f2h2', 1490],
  ['am-4', '6k1/8/8/8/8/2n5/2r5/K7 b - - 0 1', 'c2a2', 1530],
  ['am-5', '6rk/5R2/6N1/8/8/8/8/6K1 w - - 0 1', 'f7h7', 1840],
  ['am-6', 'kr6/2R5/1N6/8/8/8/8/6K1 w - - 0 1', 'c7a7', 1880],
  ['am-7', '6k1/8/8/8/8/6n1/5r2/6RK b - - 0 1', 'f2h2', 1910],
  ['am-8', '6k1/8/8/8/8/1n6/2r5/KR6 b - - 0 1', 'c2a2', 1940],
]
for (const [id, fen, move, rating] of arabianMates) {
  add(id, 'Arabian mate', 'Mate in 1', fen, [move], rating, 'mate', 'Deliver Arabian checkmate with rook and knight.')
}

// 19) High-rating (1800+) Two-rook Mate in 2 & Back-rank Deflection Ladder across files
for (let c = 0; c <= 4; c += 1) {
  const f = files[c]
  const f2 = files[c + 1]
  // White Mate in 2: R on f1 & f2, black king on f8/g8
  const wM2 = makeBoardFen([
    ['f8', 'k'],
    [sqName(c, 6), 'R'],
    [sqName(c + 1, 7), 'R'],
    ['h1', 'K'],
  ], 'w')
  if (wM2) {
    add(`m2h-w-${c}`, 'Master ladder mate in 2', 'Mate in 2', wM2, [`${sqName(c, 6)}${sqName(c, 8)}`], 1810 + c * 25, 'move', 'Find the forcing mate attack on the eighth rank.')
  }
  // Black back-rank deflection / mate in 1 with blocked pawns
  const bBr = makeBoardFen([
    [sqName(c, 8), 'r'],
    ['f8', 'r'],
    ['g8', 'k'],
    ['f7', 'p'],
    ['g7', 'p'],
    ['h7', 'p'],
    ['e1', 'R'],
    ['g1', 'K'],
    ['f2', 'P'],
    ['g2', 'P'],
    ['h2', 'P'],
  ], 'b')
  if (bBr) {
    add(`def-bh-${c}`, 'Back-rank exchange deflection', 'Deflection', bBr, [`${sqName(c, 8)}${sqName(c, 1)}`, 'e1' + sqName(c, 1), 'f8' + sqName(c, 1)], 1850 + c * 30, 'move', 'Black to move. Trade rooks to deflect and win.')
  }
  const wBr = makeBoardFen([
    [sqName(c, 1), 'R'],
    ['e1', 'R'],
    ['g1', 'K'],
    ['f2', 'P'],
    ['g2', 'P'],
    ['h2', 'P'],
    ['f8', 'r'],
    ['g8', 'k'],
    ['f7', 'p'],
    ['g7', 'p'],
    ['h7', 'p'],
  ], 'w')
  if (wBr && f !== 'e' && f2 !== 'e') {
    add(`def-wh-${c}`, 'Back-rank exchange deflection', 'Deflection', wBr, [`${sqName(c, 1)}${sqName(c, 8)}`, 'f8' + sqName(c, 8), 'e1' + sqName(c, 8)], 1880 + c * 35, 'move', 'White to move. Force a back-rank rook deflection.')
  }
}

// High-rating (1800+) Knight + Rook double attacks (King + Queen)
for (let c = 2; c <= 5; c += 1) {
  const wRk = makeBoardFen([
    [sqName(c, 8), 'k'],
    [sqName(c, 2), 'R'],
    [sqName(c + 2, 7), 'p'],
    [sqName(0, 8), 'q'],
    ['h1', 'K'],
  ], 'w')
  if (wRk) {
    add(`da-h-w-${c}`, 'High-level rook attack', 'Double attack', wRk, [`${sqName(c, 2)}${sqName(c, 7)}`], 1820 + c * 40, 'move', 'White to move. Invade the seventh rank with lethal threats.')
  }
  const wBrk = makeBoardFen([
    ['g8', 'k'],
    ['f7', 'p'],
    ['g7', 'p'],
    ['h7', 'p'],
    [sqName(c, 1), 'R'],
    [sqName(c + 1, 2), 'R'],
    ['g1', 'K'],
  ], 'w')
  if (wBrk) {
    add(`br-h-w-${c}`, 'Doubled rooks back-rank', 'Back rank', wBrk, [`${sqName(c, 1)}${sqName(c, 8)}`], 1840 + c * 30, 'mate', 'White to move. Deliver back-rank checkmate with doubled rooks.')
  }
  const bBrk = makeBoardFen([
    ['g1', 'K'],
    ['f2', 'P'],
    ['g2', 'P'],
    ['h2', 'P'],
    [sqName(c, 8), 'r'],
    [sqName(c + 1, 7), 'r'],
    ['g8', 'k'],
  ], 'b')
  if (bBrk) {
    add(`br-h-b-${c}`, 'Doubled rooks first-rank', 'Back rank', bBrk, [`${sqName(c, 8)}${sqName(c, 1)}`], 1860 + c * 30, 'mate', 'Black to move. Deliver first-rank checkmate with doubled rooks.')
  }
}

// High-rating (1800+) Knight fork variations (Black & White)
const highForks = [
  ['nf-h-1', '4k3/8/8/8/2n5/8/5R2/4K3 b - - 0 1', 'c4d2', 1810],
  ['nf-h-2', '4k3/5r2/8/2N5/8/8/8/4K3 w - - 0 1', 'c5d7', 1830],
  ['nf-h-3', '1r2k3/8/8/8/3N4/8/8/4K3 w - - 0 1', 'd4c6', 1850],
  ['nf-h-4', '4k3/8/8/3n4/8/8/8/1R2K3 b - - 0 1', 'd5c3', 1870],
  ['nf-h-5', 'q3k3/8/8/8/3N4/8/8/4K3 w - - 0 1', 'd4c6', 1890],
  ['nf-h-6', '4k3/8/8/3n4/8/8/8/Q3K3 b - - 0 1', 'd5c3', 1910],
  ['nf-h-7', '3rk3/8/8/4N3/8/8/8/4K3 w - - 0 1', 'e5c6', 1930],
  ['nf-h-8', '4k3/8/8/4n3/8/8/8/3RK3 b - - 0 1', 'e5c4', 1950],
  ['nf-h-9', '5k2/3q4/8/8/5N2/8/8/4K3 w - - 0 1', 'f4e6', 1970],
  ['nf-h-10', '4k3/8/8/5n2/8/8/3Q4/5K2 b - - 0 1', 'f5e3', 1990],
  ['nf-h-11', '6k1/4r3/8/6N1/8/8/8/4K3 w - - 0 1', 'g5f7', 2010],
  ['nf-h-12', '4k3/8/8/6n1/8/8/4R3/6K1 b - - 0 1', 'g5f3', 2030],
]
for (const [id, fen, move, rating] of highForks) {
  add(id, 'Master knight fork', 'Knight fork', fen, [move], rating, 'move', 'Find the precise knight fork.')
}

// Validate strictly with chess.js including motif checks
function knightForkTargets(fen, moveUci) {
  const board = new Chess(fen)
  const startTurn = board.turn()
  const opp = startTurn === 'w' ? 'b' : 'w'
  const from = moveUci.slice(0, 2)
  const to = moveUci.slice(2, 4)
  const promotion = moveUci[4] || undefined
  const mv = board.move({ from, to, ...(promotion && { promotion }) })
  if (!mv || mv.piece !== 'n') return []
  const kf = files.indexOf(mv.to[0])
  const kr = Number(mv.to[1])
  const targets = []
  for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
    const nf = kf + df
    const nr = kr + dr
    if (nf < 0 || nf >= 8 || nr < 1 || nr > 8) continue
    const sq = files[nf] + nr
    const piece = board.get(sq)
    if (piece && piece.color === opp && (piece.type === 'k' || piece.type === 'q' || piece.type === 'r')) {
      targets.push(`${piece.type}@${sq}`)
    }
  }
  return targets
}

const validated = []
const seen = new Set()
const rejected = []
for (const p of raw) {
  try {
    const chess = new Chess(p.fen)
    for (const uci of p.line) {
      const from = uci.slice(0, 2)
      const to = uci.slice(2, 4)
      const promotion = uci[4] || undefined
      const mv = chess.move({ from, to, ...(promotion && { promotion }) })
      if (!mv) throw new Error(`Illegal move ${uci}`)
    }
    const requiresMate =
      p.goal === 'mate' ||
      p.theme === 'Mate in 1' ||
      p.theme === 'Mate in 2' ||
      p.theme === 'Smothered mate'
    if (requiresMate && !chess.isCheckmate()) {
      rejected.push({ id: p.id, reason: 'Expected checkmate' })
      continue
    }
    if (p.theme === 'Knight fork' && knightForkTargets(p.fen, p.line[0]).length < 2) {
      rejected.push({ id: p.id, reason: 'Knight fork attacks fewer than 2 high-value pieces' })
      continue
    }
    const sig = `${p.fen}|${p.line.join(',')}`
    if (seen.has(sig)) {
      rejected.push({ id: p.id, reason: 'Duplicate position/line' })
      continue
    }
    seen.add(sig)
    validated.push(p)
  } catch (err) {
    rejected.push({ id: p.id, reason: err instanceof Error ? err.message : 'Invalid puzzle' })
  }
}

mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, JSON.stringify(validated))
console.log(`Wrote ${validated.length} verified puzzles to ${outPath} (rejected: ${rejected.length})`)
if (rejected.length > 0) console.warn('Rejected puzzles:', JSON.stringify(rejected))
