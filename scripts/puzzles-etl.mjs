import { Chess } from 'chess.js'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createGunzip, gunzipSync, gzipSync } from 'node:zlib'

const TARGET_LIMITS = {
  seed: 1_000,
  starter: 10_000,
  standard: 100_000,
  advanced: 500_000,
  full: Infinity,
}

export const VALIDATOR_VERSION = 'v5.0'
export const MAX_SHARD_DECODED_BYTES = 16_000_000

export const RATING_BANDS = [
  { id: '0000-0800', min: 0, max: 800 },
  { id: '0800-1000', min: 800, max: 1000 },
  { id: '1000-1200', min: 1000, max: 1200 },
  { id: '1200-1400', min: 1200, max: 1400 },
  { id: '1400-1600', min: 1400, max: 1600 },
  { id: '1600-1800', min: 1600, max: 1800 },
  { id: '1800-2000', min: 1800, max: 2000 },
  { id: '2000-2200', min: 2000, max: 2200 },
  { id: '2200-plus', min: 2200, max: null },
]

function ratingBandFor(rating) {
  if (!Number.isFinite(rating)) return { id: 'unknown', min: null, max: null }
  for (const band of RATING_BANDS) {
    if (rating >= band.min && (band.max === null || rating < band.max)) return band
  }
  return RATING_BANDS[RATING_BANDS.length - 1]
}

/** Deterministic PRNG (mulberry32) for reproducible stratified sampling. */
export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Objective-aware canonical hash using board, turn, castling, en passant, objective and solution. */
export function canonicalPuzzleHash(solverFen, solutionUci, objective = 'move') {
  const parts = String(solverFen).trim().split(/\s+/)
  const positionKey = parts.slice(0, 4).join(' ')
  const lineKey = Array.isArray(solutionUci) ? solutionUci.join(',') : String(solutionUci)
  return createHash('sha256')
    .update(`${objective}|${positionKey}|${lineKey}`)
    .digest('hex')
    .slice(0, 24)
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

function openInputStream(filePath) {
  const resolved = resolve(filePath)
  if (!existsSync(resolved)) throw new Error(`Input file not found: ${resolved}`)
  if (resolved.endsWith('.gz')) {
    return createReadStream(resolved).pipe(createGunzip())
  }
  if (resolved.endsWith('.zst')) {
    const child = spawn('zstd', ['-dc', resolved], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.on('error', () => {
      // Handled by caller when stream emits error/closes without data.
    })
    child.on('close', (code) => {
      if (code !== 0) {
        child.stdout.destroy(new Error(`zstd decompression failed (code ${code}). ${stderr.trim() || 'Install zstd CLI or decompress to .csv / .csv.gz first.'}`))
      }
    })
    return child.stdout
  }
  return createReadStream(resolved, 'utf8')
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
  const goal = themes.includes('mateIn1') || themes.includes('mate') ? 'mate' : 'move'
  const canonicalHash = canonicalPuzzleHash(startFen, solutionUci, goal)
  const sig = `${startFen}|${solutionUci.join(',')}`
  return {
    ok: true,
    sig,
    puzzle: {
      id: `lichess:${puzzleId}`,
      source: 'lichess',
      sourceId: puzzleId,
      snapshotVersion,
      contentVersion: snapshotVersion,
      schemaVersion: 1,
      setupFen: originalFen,
      setupMove: allMoves[0],
      setupMoveUci: allMoves[0],
      fen: startFen,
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
      goal,
      canonicalHash,
      validatorVersion: VALIDATOR_VERSION,
      validationStatus: 'verified',
      provenance: {
        sourceUrl: gameUrl || 'https://database.lichess.org/#puzzles',
        license: 'CC0-1.0',
      },
      title: `Lichess #${puzzleId}`,
    },
  }
}

export async function runEtlFromStream(readable, options = {}) {
  const { limit = Infinity, snapshotVersion = 'local-csv', onValid, invalidSamplesLimit = 20 } = options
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
    invalidSamples: [],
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
      if (report.invalidSamples.length < invalidSamplesLimit) {
        report.invalidSamples.push({ row: report.totalRows, id: cols[0] ?? '', reason: result.reason })
      }
      continue
    }
    report.validCount += 1
    const dedupKey = result.puzzle.canonicalHash ?? result.sig
    if (seen.has(dedupKey)) {
      report.duplicateCount += 1
      continue
    }
    seen.add(dedupKey)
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

/**
 * Deterministic stratified sampling across rating bands and primary themes
 * to avoid first-N bias and rare-theme starvation.
 */
export function stratifiedSamplePuzzles(puzzles, targetCount, seed = 42) {
  if (puzzles.length <= targetCount) return [...puzzles]
  const rng = mulberry32(seed)
  const buckets = new Map()
  for (const p of puzzles) {
    const band = ratingBandFor(p.rating).id
    const key = `${band}::${p.theme ?? 'tactics'}`
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(p)
  }
  const bucketKeys = Array.from(buckets.keys()).sort()
  for (const key of bucketKeys) {
    const arr = buckets.get(key)
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1))
      const tmp = arr[i]
      arr[i] = arr[j]
      arr[j] = tmp
    }
  }
  const selected = []
  let round = 0
  let added = true
  while (selected.length < targetCount && added) {
    added = false
    for (const key of bucketKeys) {
      if (selected.length >= targetCount) break
      const arr = buckets.get(key)
      if (round < arr.length) {
        selected.push(arr[round])
        added = true
      }
    }
    round += 1
  }
  return selected
}

/** Legacy v1 uncompressed shard builder kept for backwards compatibility. */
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

/**
 * Builds an immutable Spec v5 release layout with gzip-compressed JSONL shards,
 * theme-shard index, non-duplicating shared-shard pack manifests, and latest pointer.
 */
export function buildV5Release(puzzles, outDir, options = {}) {
  const {
    releaseId = `local-${new Date().toISOString().slice(0, 10)}-r1`,
    sourceSnapshot = new Date().toISOString().slice(0, 10),
    source = 'lichess',
    license = 'CC0-1.0',
    shardSize = 5000,
    maxShardDecodedBytes = 4_000_000,
    seed = 42,
    writeLatest = true,
  } = options

  const root = resolve(outDir)
  const uniqueMap = new Map()
  for (const p of puzzles) {
    const hash = p.canonicalHash ?? canonicalPuzzleHash(p.fen, p.line, p.goal ?? 'move')
    if (!uniqueMap.has(hash)) {
      uniqueMap.set(hash, { ...p, canonicalHash: hash })
    }
  }
  const unique = Array.from(uniqueMap.values()).sort(
    (a, b) => a.rating - b.rating || String(a.id).localeCompare(String(b.id)),
  )

  const byBand = new Map()
  for (const p of unique) {
    const band = ratingBandFor(p.rating)
    if (!byBand.has(band.id)) byBand.set(band.id, { band, items: [] })
    byBand.get(band.id).items.push(p)
  }

  const shards = []
  const themeShards = {}
  let totalCompressedBytes = 0
  let totalDecodedBytes = 0

  for (const bandId of Array.from(byBand.keys()).sort()) {
    const { band, items } = byBand.get(bandId)
    const bandDir = join(root, 'puzzles', releaseId, `rating-${bandId}`)
    mkdirSync(bandDir, { recursive: true })

    let chunkItems = []
    let chunkBytes = 0
    let chunkNum = 1

    const flushChunk = () => {
      if (!chunkItems.length) return
      const shardId = `${bandId}-${String(chunkNum).padStart(6, '0')}`
      const fileName = `chunk-${String(chunkNum).padStart(6, '0')}.jsonl.gz`
      const objectKey = `puzzles/${releaseId}/rating-${bandId}/${fileName}`
      const jsonl = `${chunkItems.map((row) => JSON.stringify(row)).join('\n')}\n`
      const decodedBuf = Buffer.from(jsonl, 'utf8')
      const compressedBuf = gzipSync(decodedBuf, { level: 6 })
      const sha256 = createHash('sha256').update(compressedBuf).digest('hex')

      writeFileSync(join(bandDir, fileName), compressedBuf)

      const themeCounts = {}
      for (const row of chunkItems) {
        const list = Array.isArray(row.themes) && row.themes.length ? row.themes : [row.theme ?? 'tactics']
        for (const th of new Set(list)) {
          themeCounts[th] = (themeCounts[th] ?? 0) + 1
        }
      }
      const themeIds = Object.keys(themeCounts).sort()
      for (const th of themeIds) {
        if (!themeShards[th]) themeShards[th] = []
        themeShards[th].push({ shardId, approxCount: themeCounts[th] })
      }

      totalCompressedBytes += compressedBuf.byteLength
      totalDecodedBytes += decodedBuf.byteLength

      shards.push({
        id: shardId,
        objectKey,
        ratingMinInclusive: band.min,
        ratingMaxExclusive: band.max,
        count: chunkItems.length,
        compressedBytes: compressedBuf.byteLength,
        decodedBytes: decodedBuf.byteLength,
        sha256,
        themeIds,
      })

      chunkItems = []
      chunkBytes = 0
      chunkNum += 1
    }

    for (const item of items) {
      const lineBytes = Buffer.byteLength(JSON.stringify(item), 'utf8') + 1
      if (chunkItems.length >= shardSize || (chunkItems.length > 0 && chunkBytes + lineBytes > maxShardDecodedBytes)) {
        flushChunk()
      }
      chunkItems.push(item)
      chunkBytes += lineBytes
    }
    flushChunk()
  }

  const allShardIds = shards.map((s) => s.id)
  const shardById = new Map(shards.map((s) => [s.id, s]))

  const pickShardsForTarget = (targetCount) => {
    if (shards.length === 0) return []
    const rng = mulberry32(seed)
    const bandBuckets = new Map()
    for (const s of shards) {
      const key = String(s.ratingMinInclusive ?? 'unknown')
      if (!bandBuckets.has(key)) bandBuckets.set(key, [])
      bandBuckets.get(key).push(s)
    }
    for (const list of bandBuckets.values()) {
      for (let i = list.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1))
        const tmp = list[i]
        list[i] = list[j]
        list[j] = tmp
      }
    }
    const keys = Array.from(bandBuckets.keys()).sort()
    const picked = []
    let count = 0
    let idx = 0
    let progressed = true
    while (count < targetCount && progressed) {
      progressed = false
      for (const k of keys) {
        const list = bandBuckets.get(k)
        if (idx < list.length) {
          picked.push(list[idx].id)
          count += list[idx].count
          progressed = true
          if (count >= targetCount) break
        }
      }
      idx += 1
    }
    return picked.sort()
  }

  const packs = [
    { id: 'starter', label: 'Starter Pack', targetCount: 10_000, shardIds: pickShardsForTarget(10_000) },
    { id: 'standard', label: 'Standard Pack', targetCount: 100_000, shardIds: pickShardsForTarget(100_000) },
    { id: 'full', label: 'Full Release', targetCount: unique.length, shardIds: allShardIds },
  ].map((p) => {
    let uniqueCount = 0
    let compressedBytes = 0
    let decodedBytes = 0
    for (const sid of p.shardIds) {
      const meta = shardById.get(sid)
      if (!meta) continue
      uniqueCount += meta.count
      compressedBytes += meta.compressedBytes
      decodedBytes += meta.decodedBytes
    }
    return {
      id: p.id,
      label: p.label,
      shardIds: p.shardIds,
      uniqueCount,
      compressedBytes,
      decodedBytes,
    }
  })

  const indexDir = join(root, 'indexes', releaseId)
  mkdirSync(indexDir, { recursive: true })
  const themeIndexKey = `indexes/${releaseId}/theme-shards.json`
  const packIndexKey = `indexes/${releaseId}/pack-membership.json`
  const themeIndexObj = {
    schemaVersion: 1,
    releaseId,
    note: 'Shard membership hints only; exact multi-theme intersections are computed locally after installation.',
    themes: themeShards,
  }
  const packIndexObj = {
    schemaVersion: 1,
    releaseId,
    packs,
  }
  writeFileSync(join(root, themeIndexKey), JSON.stringify(themeIndexObj, null, 2), 'utf8')
  writeFileSync(join(root, packIndexKey), JSON.stringify(packIndexObj, null, 2), 'utf8')

  const manifest = {
    schemaVersion: 1,
    releaseId,
    sourceSnapshot,
    source,
    license,
    codec: 'gzip-jsonl',
    validatorVersion: VALIDATOR_VERSION,
    builtAt: new Date().toISOString(),
    totalUnique: unique.length,
    totalCompressedBytes,
    totalDecodedBytes,
    shardCount: shards.length,
    themeIndexKey,
    packIndexKey,
    shards,
    packs,
  }

  const manifestKey = `puzzles/${releaseId}/manifest.json`
  const manifestText = JSON.stringify(manifest, null, 2)
  writeFileSync(join(root, manifestKey), manifestText, 'utf8')
  const manifestSha256 = createHash('sha256').update(manifestText, 'utf8').digest('hex')

  if (writeLatest) {
    const manifestsDir = join(root, 'manifests')
    mkdirSync(manifestsDir, { recursive: true })
    const latest = {
      schemaVersion: 1,
      releaseId,
      manifestKey,
      manifestSha256,
      publishedAt: manifest.builtAt,
    }
    writeFileSync(join(manifestsDir, 'latest.json'), JSON.stringify(latest, null, 2), 'utf8')
  }

  return { manifest, manifestKey, manifestSha256 }
}

/**
 * Strictly validates an immutable v5 release directory:
 * rejects missing/placeholder checksums, size mismatches, corrupt gzip, cap violations, and illegal moves.
 */
export function verifyV5Release(outDir, releaseId) {
  const root = resolve(outDir)
  let targetReleaseId = releaseId
  let expectedManifestSha = null

  if (!targetReleaseId) {
    const latestPath = join(root, 'manifests', 'latest.json')
    if (!existsSync(latestPath)) throw new Error(`Missing manifests/latest.json in ${root}`)
    const latest = JSON.parse(readFileSync(latestPath, 'utf8'))
    targetReleaseId = latest.releaseId
    expectedManifestSha = latest.manifestSha256
  }

  const manifestKey = `puzzles/${targetReleaseId}/manifest.json`
  const manifestPath = join(root, manifestKey)
  if (!existsSync(manifestPath)) throw new Error(`Missing release manifest: ${manifestKey}`)
  const manifestText = readFileSync(manifestPath, 'utf8')
  const actualManifestSha = createHash('sha256').update(manifestText, 'utf8').digest('hex')
  if (expectedManifestSha && actualManifestSha !== expectedManifestSha) {
    throw new Error(`Manifest checksum mismatch for ${manifestKey}`)
  }

  const manifest = JSON.parse(manifestText)
  if (manifest.schemaVersion !== 1 || manifest.codec !== 'gzip-jsonl') {
    throw new Error(`Unsupported manifest schema or codec in ${manifestKey}`)
  }
  if (!Array.isArray(manifest.shards)) {
    throw new Error('Manifest shards must be an array')
  }

  let verifiedCount = 0
  const seenIds = new Set()
  const shardIdSet = new Set()

  for (const shard of manifest.shards) {
    if (
      !shard.id ||
      typeof shard.objectKey !== 'string' ||
      !/^[a-f0-9]{64}$/.test(String(shard.sha256)) ||
      !Number.isSafeInteger(shard.compressedBytes) ||
      shard.compressedBytes <= 0 ||
      !Number.isSafeInteger(shard.decodedBytes) ||
      shard.decodedBytes <= 0
    ) {
      throw new Error(`Invalid shard metadata (null size or invalid sha256) for ${shard?.id ?? 'unknown'}`)
    }
    if (shard.decodedBytes > MAX_SHARD_DECODED_BYTES) {
      throw new Error(`Shard ${shard.id} exceeds max decoded byte cap (${MAX_SHARD_DECODED_BYTES})`)
    }
    const shardPath = join(root, shard.objectKey)
    if (!existsSync(shardPath)) throw new Error(`Missing shard file: ${shard.objectKey}`)

    const compressed = readFileSync(shardPath)
    if (compressed.byteLength !== shard.compressedBytes) {
      throw new Error(`Compressed size mismatch for ${shard.id}: expected ${shard.compressedBytes}, got ${compressed.byteLength}`)
    }
    const actualSha = createHash('sha256').update(compressed).digest('hex')
    if (actualSha !== shard.sha256) {
      throw new Error(`SHA-256 mismatch for ${shard.id}`)
    }

    const decoded = gunzipSync(compressed, { maxOutputLength: MAX_SHARD_DECODED_BYTES })
    if (decoded.byteLength !== shard.decodedBytes) {
      throw new Error(`Decoded size mismatch for ${shard.id}`)
    }
    const lines = decoded.toString('utf8').split(/\r?\n/).filter(Boolean)
    if (lines.length !== shard.count) {
      throw new Error(`Count mismatch for ${shard.id}: expected ${shard.count}, got ${lines.length}`)
    }

    for (const line of lines) {
      const p = JSON.parse(line)
      if (seenIds.has(p.id)) throw new Error(`Duplicate puzzle id across shards: ${p.id}`)
      seenIds.add(p.id)
      const chess = new Chess(p.fen)
      for (const uci of p.line) {
        const mv = parseUci(uci)
        if (!mv || !chess.move(mv)) {
          throw new Error(`Illegal move ${uci} in ${p.id}`)
        }
      }
      if (Array.isArray(p.themes) && p.themes.includes('mateIn1') && !chess.isCheckmate()) {
        throw new Error(`mateIn1 puzzle does not end in checkmate: ${p.id}`)
      }
      verifiedCount += 1
    }
    shardIdSet.add(shard.id)
  }

  if (verifiedCount !== manifest.totalUnique) {
    throw new Error(`Manifest totalUnique mismatch: expected ${manifest.totalUnique}, got ${verifiedCount}`)
  }
  for (const pack of manifest.packs ?? []) {
    for (const sid of pack.shardIds ?? []) {
      if (!shardIdSet.has(sid)) throw new Error(`Pack ${pack.id} references unknown shard ${sid}`)
    }
  }

  return {
    ok: true,
    releaseId: manifest.releaseId,
    manifestSha256: actualManifestSha,
    shards: manifest.shards.length,
    verifiedCount,
    totalCompressedBytes: manifest.totalCompressedBytes,
    totalDecodedBytes: manifest.totalDecodedBytes,
  }
}

/**
 * Generates a deterministic local synthetic fixture for benchmarking
 * without downloading the 250MB+ remote Lichess archive.
 */
function buildBenchmarkPuzzles(count) {
  const files = 'abcdefgh'
  const out = []
  for (let i = 0; i < count; i += 1) {
    const rookCol = i % 5
    const f = files[rookCol]
    const rating = 600 + ((i * 37) % 1800)
    const whiteTurn = i % 2 === 0
    const board = Array.from({ length: 8 }, () => Array(8).fill(null))
    const pCol1 = (rookCol + 1 + (i % 3)) % 5
    const pCol2 = (rookCol + 2 + (Math.floor(i / 50) % 3)) % 5
    const pCol3 = (rookCol + 3 + (Math.floor(i / 600) % 2)) % 5
    const pRank1 = 2 + (Math.floor(i / 10) % 4)
    const pRank2 = 2 + (Math.floor(i / 150) % 4)
    const pRank3 = 3 + (Math.floor(i / 1200) % 3)

    if (whiteTurn) {
      board[0][6] = 'k'
      board[1][5] = 'p'
      board[1][6] = 'p'
      board[1][7] = 'p'
      board[7][rookCol] = 'R'
      board[7][6] = 'K'
      if (!board[8 - pRank1][pCol1]) board[8 - pRank1][pCol1] = 'P'
      if (!board[8 - pRank2][pCol2]) board[8 - pRank2][pCol2] = 'P'
      if (!board[8 - pRank3][pCol3]) board[8 - pRank3][pCol3] = 'P'
    } else {
      board[7][6] = 'K'
      board[6][5] = 'P'
      board[6][6] = 'P'
      board[6][7] = 'P'
      board[0][rookCol] = 'r'
      board[0][6] = 'k'
      if (!board[8 - pRank1 - 1][pCol1]) board[8 - pRank1 - 1][pCol1] = 'p'
      if (!board[8 - pRank2 - 1][pCol2]) board[8 - pRank2 - 1][pCol2] = 'p'
      if (!board[8 - pRank3][pCol3]) board[8 - pRank3][pCol3] = 'p'
    }
    const fenRanks = board.map((row) => {
      let s = ''
      let e = 0
      for (const c of row) {
        if (!c) e += 1
        else {
          if (e) {
            s += e
            e = 0
          }
          s += c
        }
      }
      if (e) s += e
      return s
    }).join('/')
    const turn = whiteTurn ? 'w' : 'b'
    const fen = `${fenRanks} ${turn} - - ${i % 49} 1`
    const move = whiteTurn ? `${f}1${f}8` : `${f}8${f}1`
    const theme = i % 3 === 0 ? 'backRankMate' : i % 3 === 1 ? 'mateIn1' : 'endgame'
    out.push({
      id: `bench:${i}`,
      source: 'lichess',
      sourceId: `bench-${i}`,
      snapshotVersion: 'bench-10k',
      contentVersion: 'bench-10k',
      schemaVersion: 1,
      fen,
      solverColor: turn,
      line: [move],
      rating,
      theme,
      themes: [theme, 'mateIn1'],
      goal: 'mate',
      canonicalHash: `benchhash-${String(i).padStart(6, '0')}`,
      validatorVersion: VALIDATOR_VERSION,
      validationStatus: 'verified',
      title: `Benchmark #${i}`,
    })
  }
  return out
}

function getArg(args, name) {
  const idx = args.indexOf(name)
  return idx >= 0 ? args[idx + 1] : undefined
}

async function main() {
  const [, , cmd, ...args] = process.argv
  if (cmd === 'validate') {
    const input = getArg(args, '--input')
    if (!input) throw new Error('Usage: puzzles:validate --input <file.csv|.gz|.zst>')
    const report = await runEtlFromStream(openInputStream(input))
    console.log(JSON.stringify(report, null, 2))
  } else if (cmd === 'build') {
    const input = getArg(args, '--input')
    const out = getArg(args, '--out') ?? 'dataset-output/legacy'
    const target = getArg(args, '--target') ?? 'starter'
    const shardSize = Math.max(100, Number(getArg(args, '--shard-size')) || 5000)
    if (!input) throw new Error('Usage: puzzles:build --input <file.csv> --target <starter|standard|full> --out <dir>')
    const limit = TARGET_LIMITS[target] ?? TARGET_LIMITS.starter
    const items = []
    const report = await runEtlFromStream(openInputStream(input), {
      limit,
      onValid: (puzzle) => items.push(puzzle),
    })
    const manifest = buildShardsFromPuzzles(items, resolve(out), shardSize)
    console.log(JSON.stringify({ report, manifestSummary: { totalUnique: manifest.totalUnique, shards: manifest.shards.length } }, null, 2))
  } else if (cmd === 'build-v5') {
    const input = getArg(args, '--input')
    const out = getArg(args, '--out') ?? 'dataset-output/release'
    const target = getArg(args, '--target') ?? 'starter'
    const releaseId = getArg(args, '--release-id') ?? `lichess-${new Date().toISOString().slice(0, 10)}-r1`
    const snapshot = getArg(args, '--snapshot') ?? new Date().toISOString().slice(0, 10)
    const shardSize = Math.max(100, Number(getArg(args, '--shard-size')) || 5000)
    const seed = Number(getArg(args, '--seed')) || 42
    if (!input) throw new Error('Usage: build-v5 --input <file.csv|.gz|.zst> --out <dir> --release-id <id>')
    const limit = TARGET_LIMITS[target] ?? TARGET_LIMITS.starter
    const startedAt = Date.now()
    const items = []
    const report = await runEtlFromStream(openInputStream(input), {
      snapshotVersion: snapshot,
      onValid: (puzzle) => items.push(puzzle),
    })
    const sampled = Number.isFinite(limit) ? stratifiedSamplePuzzles(items, limit, seed) : items
    const { manifest, manifestKey, manifestSha256 } = buildV5Release(sampled, out, {
      releaseId,
      sourceSnapshot: snapshot,
      shardSize,
      seed,
    })
    console.log(JSON.stringify({
      elapsedMs: Date.now() - startedAt,
      report: {
        totalRows: report.totalRows,
        validCount: report.validCount,
        uniqueCount: report.uniqueCount,
        duplicateCount: report.duplicateCount,
        quarantinedCount: report.quarantinedCount,
        rejectionReasons: report.rejectionReasons,
      },
      manifestKey,
      manifestSha256,
      totalUnique: manifest.totalUnique,
      shardCount: manifest.shardCount,
      totalCompressedBytes: manifest.totalCompressedBytes,
      totalDecodedBytes: manifest.totalDecodedBytes,
    }, null, 2))
  } else if (cmd === 'verify') {
    const dir = getArg(args, '--dir')
    if (!dir) throw new Error('Usage: puzzles:verify --dir <shard-dir>')
    const result = verifyShardManifest(resolve(dir))
    console.log(JSON.stringify(result, null, 2))
  } else if (cmd === 'verify-v5') {
    const dir = getArg(args, '--dir')
    const releaseId = getArg(args, '--release-id')
    if (!dir) throw new Error('Usage: verify-v5 --dir <release-root> [--release-id <id>]')
    const result = verifyV5Release(dir, releaseId)
    console.log(JSON.stringify(result, null, 2))
  } else if (cmd === 'benchmark-local') {
    const count = Math.max(100, Number(getArg(args, '--count')) || 10_000)
    const out = getArg(args, '--out') ?? 'dataset-output/benchmark-10k'
    const shardSize = Math.max(100, Number(getArg(args, '--shard-size')) || 2_000)
    const t0 = Date.now()
    const items = buildBenchmarkPuzzles(count)
    const tBuild0 = Date.now()
    const { manifest, manifestSha256 } = buildV5Release(items, out, {
      releaseId: `bench-${count}-r1`,
      sourceSnapshot: '2026-12-30',
      source: 'fixture-benchmark',
      license: 'CC0-1.0',
      shardSize,
    })
    const buildMs = Date.now() - tBuild0
    const tVerify0 = Date.now()
    const verify = verifyV5Release(out)
    const verifyMs = Date.now() - tVerify0
    console.log(JSON.stringify({
      count,
      shardSize,
      shardCount: manifest.shardCount,
      totalCompressedBytes: manifest.totalCompressedBytes,
      totalDecodedBytes: manifest.totalDecodedBytes,
      avgCompressedBytesPerPuzzle: Number((manifest.totalCompressedBytes / count).toFixed(2)),
      avgDecodedBytesPerPuzzle: Number((manifest.totalDecodedBytes / count).toFixed(2)),
      compressionRatio: Number((manifest.totalDecodedBytes / Math.max(1, manifest.totalCompressedBytes)).toFixed(2)),
      buildMs,
      verifyMs,
      totalMs: Date.now() - t0,
      manifestSha256,
      verifiedCount: verify.verifiedCount,
    }, null, 2))
  } else {
    console.log('Usage: node scripts/puzzles-etl.mjs <validate|build|verify|build-v5|verify-v5|benchmark-local> [options]')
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
