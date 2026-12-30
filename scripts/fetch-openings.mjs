import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outPath = resolve(__dirname, '../public/data/eco-openings.json')

const sources = ['a', 'b', 'c', 'd', 'e'].map(
  (letter) => `https://raw.githubusercontent.com/lichess-org/chess-openings/master/${letter}.tsv`,
)

function parsePgnMoves(pgn) {
  return pgn
    .replace(/\d+\.+/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
}

async function fetchAll() {
  const entries = []
  for (const url of sources) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
    const text = await res.text()
    const lines = text.split(/\r?\n/)
    for (let i = 1; i < lines.length; i += 1) {
      const line = lines[i].trim()
      if (!line) continue
      const cols = line.split('\t')
      if (cols.length < 3) continue
      const [eco, name, pgn] = cols
      const moves = parsePgnMoves(pgn)
      if (eco && name && moves) entries.push([eco.trim(), name.trim(), moves])
    }
  }
  return entries
}

const fallback = [
  ['A00', 'Polish Opening', 'b4'],
  ['A04', 'Réti Opening', 'Nf3 d5 c4'],
  ['A10', 'English Opening', 'c4'],
  ['A80', 'Dutch Defense', 'd4 f5'],
  ['B01', 'Scandinavian Defense', 'e4 d5'],
  ['B07', 'Pirc Defense', 'e4 d6 d4 Nf6 Nc3 g6'],
  ['B10', 'Caro-Kann Defense', 'e4 c6'],
  ['B20', 'Sicilian Defense', 'e4 c5'],
  ['B22', 'Sicilian Defense: Alapin Variation', 'e4 c5 c3'],
  ['B90', 'Sicilian Defense: Najdorf Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'],
  ['C00', 'French Defense', 'e4 e6'],
  ['C02', 'French Defense: Advance Variation', 'e4 e6 d4 d5 e5'],
  ['C25', 'Vienna Game', 'e4 e5 Nc3'],
  ['C30', "King's Gambit", 'e4 e5 f4'],
  ['C42', 'Petrov Defense', 'e4 e5 Nf3 Nf6'],
  ['C45', 'Scotch Game', 'e4 e5 Nf3 Nc6 d4'],
  ['C50', 'Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
  ['C54', 'Giuoco Piano', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3'],
  ['C60', 'Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5'],
  ['C65', 'Ruy Lopez: Berlin Defense', 'e4 e5 Nf3 Nc6 Bb5 Nf6'],
  ['D02', 'London System', 'd4 d5 Bf4'],
  ['D06', "Queen's Gambit", 'd4 d5 c4'],
  ['D10', 'Slav Defense', 'd4 d5 c4 c6'],
  ['D20', "Queen's Gambit Accepted", 'd4 d5 c4 dxc4'],
  ['D30', "Queen's Gambit Declined", 'd4 d5 c4 e6'],
  ['D80', 'Grünfeld Defense', 'd4 Nf6 c4 g6 Nc3 d5'],
  ['E00', 'Catalan Opening', 'd4 Nf6 c4 e6 g3'],
  ['E20', 'Nimzo-Indian Defense', 'd4 Nf6 c4 e6 Nc3 Bb4'],
  ['E60', "King's Indian Defense", 'd4 Nf6 c4 g6'],
]

try {
  const entries = await fetchAll()
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, JSON.stringify(entries))
  console.log(`Wrote ${entries.length} ECO openings to ${outPath}`)
} catch (error) {
  console.warn(`Could not fetch Lichess openings (${error.message}); using fallback dataset.`)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, JSON.stringify(fallback))
  console.log(`Wrote ${fallback.length} fallback ECO openings to ${outPath}`)
}
