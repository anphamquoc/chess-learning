import { Chess } from 'chess.js'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const TARGET_LIMITS = {
  starter: 10_000,
  standard: 100_000,
  full: Infinity,
}

/** Standards-compliant CSV row parser (handles quoted fields, escaped quotes, CRLF, BOM). */
export function parseCsvRow(rawLine) {
  const line = rawLine.replace(/^\uFEFF/, '').replace(/\r$/, '')
  const out = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"'
        i += 1
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      out.push(field)
      field = ''
    } else {
      field += ch
    }
  }
  out.push(field)
  return out
}

function parseUci(uci) {
  const trimmed = (uci ?? '').trim()
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(trimmed)) return null
  return {
    from: trimmed.slice(0, 2),
    to: trimmed.slice(2, 4),
    ...(trimmed[4] && { promotion: trimmed[4] }),
  }
}

/**
 * Validates and normalizes a single Lichess CSV row.
 * CRITICAL Lichess convention: moves[0] is the opponent's setup move leading into the puzzle.
 */
export function processLichessRow(cols, snapshotVersion = 'local-csv') {
  if (!Array.isArray(cols) || cols.length < 4) return { ok: false, reason: 'missing_columns' }
  const puzzleId = (cols[0] ?? '').trim()
  const originalFen = (cols[1] ?? '').trim()
  const movesStr = (cols[2] ?? '').trim()
  const ratingRaw = Number(cols[3])
  const rdRaw = Number(cols[4])
  const popRaw = Number(cols[5])
  const playsRaw = Number(cols[6])
  const themesRaw = (cols[7] ?? '').trim()
  const gameUrl = (cols[8] ?? '').trim()
  const openingRaw = (cols[9] ?? '').trim()
  const dailyDate = (cols[10] ?? '').trim()

  if (!puzzleId || !originalFen || !movesStr) return { ok: false, reason: 'empty_required_field' }
  const allMoves = movesStr.split(/\s+/).filter(Boolean)
  if (allMoves.length < 2) return { ok: false, reason: 'insufficient_moves' }

  const setupMv = parseUci(allMoves[0])
  if (!setupMv) return { ok: false, reason: 'invalid_setup_uci' }

  let chess
  try {
    chess = new Chess(originalFen)
  } catch {
    return { ok: false, reason: 'invalid_fen' }
  }

  try {
    const appliedSetup = chess.move(setupMv)
    if (!appliedSetup) return { ok: false, reason: 'illegal_setup_move' }
  } catch {
    return { ok: false, reason: 'illegal_setup_move' }
  }

  const startFen = chess.fen()
  const solverColor = chess.turn()
  const solutionUci = allMoves.slice(1)
  const themes = themesRaw ? themesRaw.split(/\s+/).filter(Boolean) : ['tactics']
  const openingTags = openingRaw ? openingRaw.split(/\s+/).filter(Boolean) : []

  for (const uci of solutionUci) {
    const mv = parseUci(uci)
    if (!mv) return { ok: false, reason: 'invalid_solution_uci' }
    try {
      const applied = chess.move(mv)
      if (!applied) return { ok: false, reason: 'illegal_solution_move' }
    } catch {
      return { ok: false, reason: 'illegal_solution_move' }
    }
  }

  if (themes.includes('mateIn1') && !chess.isCheckmate()) {
    return { ok: false, reason: 'mate_in_1_not_checkmate' }
  }

  const rating = Number.isFinite(ratingRaw) && ratingRaw >= 400 && ratingRaw <= 3500 ? Math.round(ratingRaw) : 1200
  const sig = `${startFen}|${solutionUci.join(',')}`
  return {
    ok: true,
    sig,
    puzzle: {
      id: `lichess:${puzzleId}`,
      source: 'lichess',
      sourceId: puzzleId,
      snapshotVersion,
      fen: startFen,
      setupMove: allMoves[0],
      solverColor,
      line: solutionUci,
      rating,
      ...(Number.isFinite(rdRaw) && { ratingDeviation: Math.round(rdRaw) }),
      ...(Number.isFinite(popRaw) && { popularity: Math.round(popRaw) }),
      ...(Number.isFinite(playsRaw) && { nbPlays: Math.round(playsRaw) }),
      theme: themes[0] || 'Tactics',
      themes,
      ...(openingTags.length > 0 && { openingTags }),
      ...(gameUrl && { sourceGameUrl: gameUrl }),
      ...(dailyDate && { dailyDate }),
      goal: themes.includes('mateIn1') || themes.includes('mate') ? 'mate' : 'move',
      title: `Lichess #${puzzleId}`,
    },
  }
}

export async function runEtlFromStream(readable, options = {}) {
  const { limit = Infinity, snapshotVersion = 'local-csv', onValid } = options
  const linesSource =
    readable && typeof readable.pipe === 'function'
      ? createInterface({ input: readable, crlfDelay: Infinity })
      : readable
  const seen = new Set()
  const report = {
    totalRows: 0,
    validCount: 0,
    uniqueCount: 0,
    duplicateCount: 0,
    quarantinedCount: 0,
    rejectionReasons: {},
    byRatingBand: { lt1000: 0, '1000-1400': 0, '1400-1800': 0, '1800-2200': 0, gt2200: 0 },
    topThemes: {},
  }

  for await (const rawLine of linesSource) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const cols = parseCsvRow(trimmed)
    if (cols[0] === 'PuzzleId') continue
    report.totalRows += 1
    const result = processLichessRow(cols, snapshotVersion)
    if (!result.ok) {
      report.quarantinedCount += 1
      report.rejectionReasons[result.reason] = (report.rejectionReasons[result.reason] ?? 0) + 1
      continue
    }
    report.validCount += 1
    if (seen.has(result.sig)) {
      report.duplicateCount += 1
      continue
    }
    seen.add(result.sig)
    if (report.uniqueCount >= limit) continue
    report.uniqueCount += 1
    const r = result.puzzle.rating
    if (r < 1000) report.byRatingBand.lt1000 += 1
    else if (r < 1400) report.byRatingBand['1000-1400'] += 1
    else if (r < 1800) report.byRatingBand['1400-1800'] += 1
    else if (r < 2200) report.byRatingBand['1800-2200'] += 1
    else report.byRatingBand.gt2200 += 1
    for (const th of result.puzzle.themes) {
      report.topThemes[th] = (report.topThemes[th] ?? 0) + 1
    }
    if (onValid) onValid(result.puzzle)
  }
  return report
}

export function buildShardsFromPuzzles(puzzles, outDir, shardSize = 5000, snapshotVersion = 'local-csv') {
  mkdirSync(outDir, { recursive: true })
  const sorted = [...puzzles].sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id))
  const shards = []
  for (let i = 0; i < sorted.length; i += shardSize) {
    const slice = sorted.slice(i, i + shardSize)
    const shardIndex = Math.floor(i / shardSize)
    const fileName = `shard-${String(shardIndex).padStart(3, '0')}.jsonl`
    const body = `${slice.map((p) => JSON.stringify(p)).join('\n')}\n`
    const filePath = join(outDir, fileName)
    writeFileSync(filePath, body, 'utf8')
    const sha256 = createHash('sha256').update(body, 'utf8').digest('hex')
    const themeSet = {}
    for (const p of slice) {
      for (const th of p.themes ?? [p.theme]) {
        themeSet[th] = (themeSet[th] ?? 0) + 1
      }
    }
    shards.push({
      id: `shard-${String(shardIndex).padStart(3, '0')}`,
      file: fileName,
      count: slice.length,
      bytes: Buffer.byteLength(body, 'utf8'),
      sha256,
      minRating: slice[0].rating,
      maxRating: slice[slice.length - 1].rating,
      themes: themeSet,
    })
  }
  const manifest = {
    version: 1,
    source: 'lichess-open-database',
    license: 'CC0-1.0',
    snapshotVersion,
    builtAt: new Date().toISOString(),
    totalUnique: sorted.length,
    shardSize,
    shards,
  }
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
  return manifest
}

export function verifyShardManifest(dir) {
  const manifestPath = join(dir, 'manifest.json')
  if (!existsSync(manifestPath)) throw new Error(`Missing manifest.json in ${dir}`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  let verifiedCount = 0
  for (const shard of manifest.shards) {
    const body = readFileSync(join(dir, shard.file), 'utf8')
    const actualSha = createHash('sha256').update(body, 'utf8').digest('hex')
    if (actualSha !== shard.sha256) {
      throw new Error(`Checksum mismatch for ${shard.file}`)
    }
    const lines = body.split(/\r?\n/).filter(Boolean)
    if (lines.length !== shard.count) {
      throw new Error(`Count mismatch for ${shard.file}: expected ${shard.count}, got ${lines.length}`)
    }
    for (const line of lines) {
      const p = JSON.parse(line)
      const chess = new Chess(p.fen)
      for (const uci of p.line) {
        const mv = parseUci(uci)
        if (!mv || !chess.move(mv)) {
          throw new Error(`Illegal move ${uci} in ${p.id}`)
        }
      }
      verifiedCount += 1
    }
  }
  return { ok: true, shards: manifest.shards.length, verifiedCount }
}

function getArg(args, name) {
  const idx = args.indexOf(name)
  return idx >= 0 ? args[idx + 1] : undefined
}

async function main() {
  const [, , cmd, ...args] = process.argv
  if (cmd === 'validate') {
    const input = getArg(args, '--input')
    if (!input) throw new Error('Usage: puzzles:validate --input <file.csv>')
    const report = await runEtlFromStream(createReadStream(resolve(input), 'utf8'))
    console.log(JSON.stringify(report, null, 2))
  } else if (cmd === 'build') {
    const input = getArg(args, '--input')
    const out = getArg(args, '--out') ?? 'dist-puzzles'
    const target = getArg(args, '--target') ?? 'starter'
    const shardSize = Math.max(100, Number(getArg(args, '--shard-size')) || 5000)
    if (!input) throw new Error('Usage: puzzles:build --input <file.csv> --target <starter|standard|full> --out <dir>')
    const limit = TARGET_LIMITS[target] ?? TARGET_LIMITS.starter
    const items = []
    const report = await runEtlFromStream(createReadStream(resolve(input), 'utf8'), {
      limit,
      onValid: (puzzle) => items.push(puzzle),
    })
    const manifest = buildShardsFromPuzzles(items, resolve(out), shardSize)
    console.log(JSON.stringify({ report, manifestSummary: { totalUnique: manifest.totalUnique, shards: manifest.shards.length } }, null, 2))
  } else if (cmd === 'verify') {
    const dir = getArg(args, '--dir')
    if (!dir) throw new Error('Usage: puzzles:verify --dir <shard-dir>')
    const result = verifyShardManifest(resolve(dir))
    console.log(JSON.stringify(result, null, 2))
  } else {
    console.log('Usage: node scripts/puzzles-etl.mjs <validate|build|verify> [options]')
    process.exitCode = 1
  }
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
}
