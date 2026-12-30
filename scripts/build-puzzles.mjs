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
  ['nf-11', '4k2r/8/8/5N2/8/8/8/4K3 w - - 0 1', 'f5g7', 1180],
  ['nf-12', '4k3/8/8/8/5n2/8/8/R3K3 b - - 0 1', 'f4d3', 1200],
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
  ['sm-6', '6rk/5Rpp/8/6N1/8/8/8/6K1 w - - 0 1', 'g5f7', 1340],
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
  ['mm-3', 'Promote to mate', 'Mate in 2', '7k/4P3/5K2/8/8/8/8/8 w - - 0 1', ['e7e8q', 'h8h7', 'e8g6'], 1250],
  ['mm-4', 'Double rook march', 'Mate in 2', '5k2/8/8/8/8/2R5/3R4/6K1 w - - 0 1', ['d2d7', 'f8e8', 'c3c8'], 1280],
  ['mm-5', 'Rook corridor', 'Mate in 2', '4k3/8/8/8/8/R7/1R6/6K1 w - - 0 1', ['b2b7', 'e8d8', 'a3a8'], 1310],
  ['mm-6', 'Black two-rook ladder', 'Mate in 2', '6k1/1r6/r7/8/8/8/8/6K1 b - - 0 1', ['b7b2', 'g1f1', 'a6a1'], 1340],
  ['mm-7', 'Queenside squeeze', 'Mate in 2', '1k6/8/2K5/8/8/8/8/2Q5 w - - 0 1', ['c1b2', 'b8a8', 'b2b7'], 1290],
  ['mm-8', 'Back rank race', 'Mate in 2', '3k4/8/8/8/8/2R5/3R4/6K1 w - - 0 1', ['d2d7', 'd8e8', 'c3c8'], 1360],
  ['mm-9', 'King & pawn promote', 'Endgame tactics', '8/5P2/4K3/8/8/8/8/7k w - - 0 1', ['f7f8q', 'h1g2', 'f8f4'], 1420],
  ['mm-10', 'Rook seventh rank', 'Mate in 2', '6k1/R7/8/8/8/8/6R1/6K1 w - - 0 1', ['g2b2', 'g8f8', 'b2b8'], 1450],
  ['mm-11', 'Opposite rook squeeze', 'Mate in 2', '6k1/8/8/8/8/7R/6R1/6K1 w - - 0 1', ['g2g7', 'g8f8', 'h3h8'], 1480],
  ['mm-12', 'Promotion flank', 'Endgame tactics', 'k7/6P1/5K2/8/8/8/8/8 w - - 0 1', ['g7g8q', 'a8a7', 'g8b3'], 1500],
  ['mm-13', 'Fork then capture', 'Knight fork', '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1', ['e4f6', 'e8d8', 'f6d7'], 1520],
  ['mm-14', 'Black fork capture', 'Knight fork', '6k1/8/8/4n3/8/8/3Q4/4K3 b - - 0 1', ['e5f3', 'e1d1', 'f3d2'], 1540],
  ['mm-15', 'Queenside fork win', 'Knight fork', '2k5/1q6/8/8/2N5/8/8/6K1 w - - 0 1', ['c4d6', 'c8d7', 'd6b7'], 1560],
]
for (const [id, title, theme, fen, line, rating] of multiMove) {
  add(id, title, theme, fen, line, rating, 'move', 'Find the winning multi-move sequence.')
}

// Validate strictly with chess.js
const validated = []
const seen = new Set()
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
    if (p.goal === 'mate' && !chess.isCheckmate()) continue
    const sig = `${p.fen}|${p.line.join(',')}`
    if (seen.has(sig)) continue
    seen.add(sig)
    validated.push(p)
  } catch {
    // Skip any invalid generated variant.
  }
}

mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, JSON.stringify(validated))
console.log(`Wrote ${validated.length} verified puzzles to ${outPath}`)
