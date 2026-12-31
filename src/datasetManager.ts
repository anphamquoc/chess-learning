import { Chess } from 'chess.js'
import { fromUci } from './chess'
import type { MoveInput } from './chess'
import type { PackPuzzle } from './puzzlePack'
import {
  countCatalogUnique,
  getStorageEstimate,
  loadInstalledPacks,
  removePackMembershipAndGc,
  saveDownloadJob,
  saveInstalledPack,
  upsertCatalogShard,
} from './puzzleStore'
import type { DownloadJobRecord, InstalledPackRecord } from './puzzleStore'
import { appStorage } from './remoteStorage'

export interface V5ShardMeta {
  id: string
  objectKey: string
  ratingMinInclusive: number | null
  ratingMaxExclusive: number | null
  count: number
  compressedBytes: number
  decodedBytes: number
  sha256: string
  themeIds: string[]
}

export interface V5PackMeta {
  id: string
  label: string
  shardIds: string[]
  uniqueCount: number
  compressedBytes: number
  decodedBytes: number
}

export interface V5ReleaseManifest {
  schemaVersion: number
  releaseId: string
  sourceSnapshot: string
  source: string
  license: string
  codec: 'gzip-jsonl'
  validatorVersion?: string
  builtAt?: string
  totalUnique: number
  totalCompressedBytes: number
  totalDecodedBytes: number
  shardCount: number
  shards: V5ShardMeta[]
  packs: V5PackMeta[]
}

export interface RawShardPuzzle {
  id: string
  title?: string
  theme?: string
  themes?: string[]
  openingTags?: string[]
  source?: PackPuzzle['source']
  sourceId?: string
  contentVersion?: string
  schemaVersion?: number
  setupFen?: string
  setupMoveUci?: string
  canonicalHash?: string
  validatorVersion?: string
  validationStatus?: 'verified' | 'candidate' | 'quarantined'
  fen: string
  line: string[]
  rating: number
  goal?: 'mate' | 'move'
  prompt?: string
}

export interface InstallPackOptions {
  fetchShard: (shard: V5ShardMeta, signal?: AbortSignal) => Promise<Uint8Array>
  concurrency?: number
  maxRetries?: number
  signal?: AbortSignal
  maxDecodedBytes?: number
  maxRecordsPerShard?: number
  onProgress?: (progress: {
    packId: string
    state: InstalledPackRecord['state']
    completedShards: number
    totalShards: number
    bytesDownloaded: number
  }) => void
  onExpiredUrl?: (shard: V5ShardMeta) => Promise<void>
}

export const DEFAULT_MAX_DECODED_BYTES = 16_000_000
export const DEFAULT_MAX_RECORDS_PER_SHARD = 20_000
export const AUTO_STREAM_PACK_ID = 'auto-stream'
const MANIFEST_CACHE_KEY = 'gambit-dataset-manifest-cache:v5'

let sessionManifestCache: V5ReleaseManifest | null = null

export function resetSessionManifestCacheForTests(): void {
  sessionManifestCache = null
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Safely decompresses a gzip-compressed JSONL shard in browser or Node 20+ using DecompressionStream,
 * enforcing strict decoded byte limits to guard against zip bombs.
 */
export async function decompressGzipJsonl(
  compressedBytes: Uint8Array,
  limits: { maxDecodedBytes?: number; maxRecords?: number } = {},
): Promise<RawShardPuzzle[]> {
  const maxDecodedBytes = limits.maxDecodedBytes ?? DEFAULT_MAX_DECODED_BYTES
  const maxRecords = limits.maxRecords ?? DEFAULT_MAX_RECORDS_PER_SHARD

  const stream = new DecompressionStream('gzip')
  const writer = stream.writable.getWriter()
  const copy = new Uint8Array(compressedBytes.byteLength)
  copy.set(compressedBytes)
  const writePromise = writer.write(copy).then(() => writer.close())

  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    totalBytes += value.byteLength
    if (totalBytes > maxDecodedBytes) {
      await reader.cancel().catch(() => {})
      throw new Error(`Shard exceeds max decoded byte limit (${maxDecodedBytes})`)
    }
    chunks.push(value)
  }
  await writePromise

  const combined = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }

  const text = new TextDecoder('utf-8', { fatal: true }).decode(combined)
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length > maxRecords) {
    throw new Error(`Shard exceeds max record count limit (${maxRecords})`)
  }
  return lines.map((line) => JSON.parse(line) as RawShardPuzzle)
}

export function validateShardPuzzle(raw: RawShardPuzzle, packId: string): PackPuzzle | null {
  try {
    if (!raw || typeof raw.id !== 'string' || typeof raw.fen !== 'string' || !Array.isArray(raw.line)) {
      return null
    }
    const chess = new Chess(raw.fen)
    const line: MoveInput[] = []
    for (const uci of raw.line) {
      const mv = fromUci(String(uci).trim())
      if (!mv || !chess.move(mv)) return null
      line.push(mv)
    }
    if (!line.length) return null
    const themes = Array.isArray(raw.themes) && raw.themes.length ? raw.themes : [raw.theme ?? 'Tactics']
    if (themes.includes('mateIn1') && !chess.isCheckmate()) return null
    const goal = raw.goal === 'mate' || themes.includes('mateIn1') ? 'mate' : 'move'
    return {
      id: raw.id,
      title: raw.title ?? raw.id,
      theme: raw.theme ?? themes[0] ?? 'Tactics',
      themes,
      openingTags: raw.openingTags,
      source: raw.source ?? 'lichess',
      sourceId: raw.sourceId,
      contentVersion: raw.contentVersion,
      schemaVersion: raw.schemaVersion ?? 1,
      setupFen: raw.setupFen,
      setupMoveUci: raw.setupMoveUci,
      canonicalHash: raw.canonicalHash,
      validatorVersion: raw.validatorVersion,
      validationStatus: raw.validationStatus ?? 'verified',
      packIds: [packId],
      fen: raw.fen,
      line,
      rating: Number.isFinite(raw.rating) ? Math.max(400, Math.min(3500, Math.round(raw.rating))) : 1200,
      goal,
      prompt: raw.prompt,
    }
  } catch {
    return null
  }
}

export function validateManifest(raw: unknown): V5ReleaseManifest {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid manifest object')
  const m = raw as Partial<V5ReleaseManifest>
  if (m.schemaVersion !== 1 || m.codec !== 'gzip-jsonl' || !m.releaseId || !Array.isArray(m.shards)) {
    throw new Error('Unsupported manifest schema or codec')
  }
  for (const s of m.shards) {
    if (
      !s.id ||
      typeof s.objectKey !== 'string' ||
      !/^[a-f0-9]{64}$/.test(String(s.sha256)) ||
      !Number.isSafeInteger(s.compressedBytes) ||
      s.compressedBytes <= 0 ||
      !Number.isSafeInteger(s.decodedBytes) ||
      s.decodedBytes <= 0
    ) {
      throw new Error(`Invalid shard metadata in manifest: ${s?.id ?? 'unknown'}`)
    }
  }
  return m as V5ReleaseManifest
}

export function loadCachedManifest(): V5ReleaseManifest | null {
  if (sessionManifestCache) return sessionManifestCache
  try {
    const raw = appStorage.getItem(MANIFEST_CACHE_KEY)
    if (!raw) return null
    return validateManifest(JSON.parse(raw))
  } catch {
    return null
  }
}

export function cacheManifest(manifest: V5ReleaseManifest): void {
  sessionManifestCache = manifest
  try {
    const full = JSON.stringify(manifest)
    if (full.length <= 400_000) {
      appStorage.setItem(MANIFEST_CACHE_KEY, full)
      return
    }
    const compact: V5ReleaseManifest = {
      ...manifest,
      shards: manifest.shards.map((s) => ({ ...s, themeIds: [] })),
    }
    appStorage.setItem(MANIFEST_CACHE_KEY, JSON.stringify(compact))
  } catch {
    // Ignore quota errors.
  }
}

export type OnDemandRatingFilter =
  | { kind: 'adaptive' }
  | { kind: 'relative'; offset: number }
  | { kind: 'range'; min?: number; max?: number }

export function resolveTargetRatingBand(
  userRating: number,
  ratingFilter?: OnDemandRatingFilter,
): { target: number; min: number; max: number } {
  const safeUser = Number.isFinite(userRating) ? Math.max(400, Math.min(3500, Math.round(userRating))) : 1200
  if (!ratingFilter || ratingFilter.kind === 'adaptive') {
    return {
      target: safeUser,
      min: Math.max(400, safeUser - 175),
      max: Math.min(3500, safeUser + 175),
    }
  }
  if (ratingFilter.kind === 'relative') {
    const target = Math.max(400, Math.min(3500, safeUser + ratingFilter.offset))
    return {
      target,
      min: Math.max(400, target - 175),
      max: Math.min(3500, target + 175),
    }
  }
  const min = ratingFilter.min ?? 400
  const max = ratingFilter.max ?? 3500
  const target =
    ratingFilter.min !== undefined && ratingFilter.max !== undefined
      ? Math.round((ratingFilter.min + ratingFilter.max) / 2)
      : ratingFilter.min !== undefined
        ? Math.min(3500, ratingFilter.min + 150)
        : Math.max(400, (ratingFilter.max ?? 1000) - 150)
  return { target, min, max }
}

function normalizeThemeToken(theme: string): string {
  return theme.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function pickNextOnDemandShard(
  manifest: V5ReleaseManifest,
  installedShardIds: ReadonlySet<string>,
  query: {
    targetRating: number
    ratingFilter?: OnDemandRatingFilter
    themeIds?: readonly string[]
  },
): V5ShardMeta | null {
  const { target, min, max } = resolveTargetRatingBand(query.targetRating, query.ratingFilter)
  const wantedThemes = (query.themeIds ?? []).map(normalizeThemeToken).filter(Boolean)

  const candidates = manifest.shards
    .filter((s) => !installedShardIds.has(s.id))
    .map((s) => {
      const sMin = s.ratingMinInclusive ?? 0
      const sMax = s.ratingMaxExclusive ?? 4000
      const containsTarget = sMin <= target && target < sMax
      const overlapsBand = sMin <= max && sMax > min
      const distance = containsTarget ? 0 : target < sMin ? sMin - target : Math.max(0, target - (sMax - 1))
      const shardThemes = new Set((s.themeIds ?? []).map(normalizeThemeToken))
      let themeMatches = 0
      for (const wanted of wantedThemes) {
        if (shardThemes.has(wanted)) themeMatches += 1
      }
      return { shard: s, containsTarget, overlapsBand, distance, themeMatches }
    })

  if (candidates.length === 0) return null

  const pool =
    query.ratingFilter?.kind === 'range'
      ? candidates.filter((c) => c.overlapsBand)
      : candidates
  if (pool.length === 0) return null

  pool.sort((a, b) => {
    if (wantedThemes.length > 0) {
      const aHit = a.overlapsBand && a.themeMatches > 0 ? 1 : 0
      const bHit = b.overlapsBand && b.themeMatches > 0 ? 1 : 0
      if (aHit !== bHit) return bHit - aHit
      if (aHit && bHit && a.themeMatches !== b.themeMatches) return b.themeMatches - a.themeMatches
    }
    if (a.containsTarget !== b.containsTarget) return a.containsTarget ? -1 : 1
    if (a.overlapsBand !== b.overlapsBand) return a.overlapsBand ? -1 : 1
    if (a.distance !== b.distance) return a.distance - b.distance
    if (a.shard.compressedBytes !== b.shard.compressedBytes) return a.shard.compressedBytes - b.shard.compressedBytes
    return a.shard.id.localeCompare(b.shard.id)
  })

  return pool[0]?.shard ?? null
}

export type ShardErrorCategory =
  | 'cors_or_network'
  | 'timeout'
  | 'http_4xx'
  | 'http_5xx'
  | 'checksum_mismatch'
  | 'quota_exceeded'
  | 'aborted'
  | 'invalid_data'
  | 'unknown'

export interface ShardTransferDiagnostic {
  at: string
  releaseId: string
  shardId: string
  transport: 'direct-r2' | 'api-proxy' | 'public-r2'
  httpStatus: number | null
  durationMs: number
  bytes: number
  checksumOk: boolean | null
  errorCategory: ShardErrorCategory | null
  errorMessage: string | null
}

const MAX_DIAGNOSTICS = 30
const shardDiagnostics: ShardTransferDiagnostic[] = []

function recordShardDiagnostic(entry: ShardTransferDiagnostic): void {
  shardDiagnostics.unshift(entry)
  if (shardDiagnostics.length > MAX_DIAGNOSTICS) {
    shardDiagnostics.length = MAX_DIAGNOSTICS
  }
}

export function getRecentShardDiagnostics(): ShardTransferDiagnostic[] {
  return [...shardDiagnostics]
}

export function resetShardDiagnosticsForTests(): void {
  shardDiagnostics.length = 0
}

export function classifyShardError(err: unknown): { category: ShardErrorCategory; message: string } {
  const message = err instanceof Error ? err.message : String(err)
  const name = err instanceof Error ? err.name : ''
  if (name === 'AbortError' || /\baborted\b/i.test(message)) {
    return { category: 'aborted', message }
  }
  if (name === 'TimeoutError' || /timeout|timed out/i.test(message)) {
    return { category: 'timeout', message }
  }
  if (/quota/i.test(message)) {
    return { category: 'quota_exceeded', message }
  }
  if (/checksum|sha-256|size mismatch/i.test(message)) {
    return { category: 'checksum_mismatch', message }
  }
  if (/invalid puzzles|record count mismatch|invalid shard/i.test(message)) {
    return { category: 'invalid_data', message }
  }
  const httpMatch = /\((\d{3})\)/.exec(message)
  if (httpMatch) {
    const code = Number(httpMatch[1])
    if (code >= 400 && code < 500) return { category: 'http_4xx', message }
    if (code >= 500 && code < 600) return { category: 'http_5xx', message }
  }
  if (err instanceof TypeError || /failed to fetch|networkerror|load failed|cors/i.test(message)) {
    return { category: 'cors_or_network', message }
  }
  return { category: 'unknown', message }
}

function combineSignals(callerSignal?: AbortSignal, timeoutMs = 25_000): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController()
  const onAbort = () => controller.abort(callerSignal?.reason)
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason)
    } else {
      callerSignal.addEventListener('abort', onAbort, { once: true })
    }
  }
  const timer = setTimeout(() => {
    const timeoutErr = new Error(`Request timed out after ${timeoutMs}ms`)
    timeoutErr.name = 'TimeoutError'
    controller.abort(timeoutErr)
  }, timeoutMs)
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer)
      if (callerSignal) callerSignal.removeEventListener('abort', onAbort)
    },
  }
}

export async function fetchRemoteShardBytes(
  manifest: V5ReleaseManifest,
  shard: V5ShardMeta,
  options: {
    apiBaseUrl?: string
    publicBaseUrl?: string
    useSessionAuth?: boolean
    signal?: AbortSignal
    timeoutMs?: number
    fetchImpl?: typeof globalThis.fetch
  },
): Promise<Uint8Array> {
  const { apiBaseUrl, publicBaseUrl, useSessionAuth, signal, timeoutMs = 25_000 } = options
  const fetchFn = options.fetchImpl ?? globalThis.fetch
  const base = apiBaseUrl ? apiBaseUrl.replace(/\/$/, '') : ''

  if (useSessionAuth) {
    const startDirect = Date.now()
    let directStatus: number | null = null
    const directAttempt = combineSignals(signal, timeoutMs)
    try {
      const urlRes = await fetchFn(`${base}/api/datasets`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ releaseId: manifest.releaseId, shardId: shard.id }),
        signal: directAttempt.signal,
      })
      if (!urlRes.ok) {
        directStatus = urlRes.status
        throw new Error(`Download URL failed (${urlRes.status})`)
      }
      const { url } = (await urlRes.json()) as { url: string }
      const dataRes = await fetchFn(url, { signal: directAttempt.signal })
      directStatus = dataRes.status
      if (!dataRes.ok) throw new Error(`Shard download failed (${dataRes.status})`)
      const bytes = new Uint8Array(await dataRes.arrayBuffer())
      recordShardDiagnostic({
        at: new Date().toISOString(),
        releaseId: manifest.releaseId,
        shardId: shard.id,
        transport: 'direct-r2',
        httpStatus: directStatus,
        durationMs: Date.now() - startDirect,
        bytes: bytes.byteLength,
        checksumOk: null,
        errorCategory: null,
        errorMessage: null,
      })
      return bytes
    } catch (directErr) {
      const classified = classifyShardError(directErr)
      recordShardDiagnostic({
        at: new Date().toISOString(),
        releaseId: manifest.releaseId,
        shardId: shard.id,
        transport: 'direct-r2',
        httpStatus: directStatus,
        durationMs: Date.now() - startDirect,
        bytes: 0,
        checksumOk: null,
        errorCategory: classified.category,
        errorMessage: classified.message,
      })
      // Fallback to same-origin API proxy when direct R2 fetch hits CORS/network failure
      if (signal?.aborted || classified.category !== 'cors_or_network') {
        throw directErr
      }
      const startProxy = Date.now()
      let proxyStatus: number | null = null
      const proxyAttempt = combineSignals(signal, timeoutMs)
      try {
        const proxyUrl = `${base}/api/datasets?action=shard&releaseId=${encodeURIComponent(manifest.releaseId)}&shardId=${encodeURIComponent(shard.id)}`
        const proxyRes = await fetchFn(proxyUrl, {
          credentials: 'same-origin',
          signal: proxyAttempt.signal,
        })
        proxyStatus = proxyRes.status
        if (!proxyRes.ok) throw new Error(`Shard proxy failed (${proxyRes.status})`, { cause: directErr })
        const bytes = new Uint8Array(await proxyRes.arrayBuffer())
        recordShardDiagnostic({
          at: new Date().toISOString(),
          releaseId: manifest.releaseId,
          shardId: shard.id,
          transport: 'api-proxy',
          httpStatus: proxyStatus,
          durationMs: Date.now() - startProxy,
          bytes: bytes.byteLength,
          checksumOk: null,
          errorCategory: null,
          errorMessage: null,
        })
        return bytes
      } catch (proxyErr) {
        const proxyClassified = classifyShardError(proxyErr)
        recordShardDiagnostic({
          at: new Date().toISOString(),
          releaseId: manifest.releaseId,
          shardId: shard.id,
          transport: 'api-proxy',
          httpStatus: proxyStatus,
          durationMs: Date.now() - startProxy,
          bytes: 0,
          checksumOk: null,
          errorCategory: proxyClassified.category,
          errorMessage: proxyClassified.message,
        })
        throw proxyErr
      } finally {
        proxyAttempt.cleanup()
      }
    } finally {
      directAttempt.cleanup()
    }
  }

  if (publicBaseUrl) {
    const startPub = Date.now()
    let pubStatus: number | null = null
    const pubAttempt = combineSignals(signal, timeoutMs)
    try {
      const dataRes = await fetchFn(`${publicBaseUrl.replace(/\/$/, '')}/${shard.objectKey}`, {
        signal: pubAttempt.signal,
      })
      pubStatus = dataRes.status
      if (!dataRes.ok) throw new Error(`Shard download failed (${dataRes.status})`)
      const bytes = new Uint8Array(await dataRes.arrayBuffer())
      recordShardDiagnostic({
        at: new Date().toISOString(),
        releaseId: manifest.releaseId,
        shardId: shard.id,
        transport: 'public-r2',
        httpStatus: pubStatus,
        durationMs: Date.now() - startPub,
        bytes: bytes.byteLength,
        checksumOk: null,
        errorCategory: null,
        errorMessage: null,
      })
      return bytes
    } catch (err) {
      const classified = classifyShardError(err)
      recordShardDiagnostic({
        at: new Date().toISOString(),
        releaseId: manifest.releaseId,
        shardId: shard.id,
        transport: 'public-r2',
        httpStatus: pubStatus,
        durationMs: Date.now() - startPub,
        bytes: 0,
        checksumOk: null,
        errorCategory: classified.category,
        errorMessage: classified.message,
      })
      throw err
    } finally {
      pubAttempt.cleanup()
    }
  }

  throw new Error('No dataset endpoint configured')
}

export interface InstallSingleShardResult {
  installed: boolean
  shardId: string
  addedCount: number
  packRecord: InstalledPackRecord
}

const inFlightShardInstalls = new Map<string, Promise<InstallSingleShardResult>>()

export function installSingleShard(
  shard: V5ShardMeta,
  manifest: V5ReleaseManifest,
  options: {
    fetchShard: (shard: V5ShardMeta, signal?: AbortSignal) => Promise<Uint8Array>
    packId?: string
    packLabel?: string
    maxRetries?: number
    signal?: AbortSignal
    maxDecodedBytes?: number
    maxRecordsPerShard?: number
  },
): Promise<InstallSingleShardResult> {
  const key = `${manifest.releaseId}:${shard.id}`
  const existing = inFlightShardInstalls.get(key)
  if (existing) return existing

  const packId = options.packId ?? AUTO_STREAM_PACK_ID
  const packLabel = options.packLabel ?? 'Auto-stream (R2 Elo cache)'
  const maxRetries = Math.max(0, Math.min(3, options.maxRetries ?? 1))

  const task = (async (): Promise<InstallSingleShardResult> => {
    const quota = await getStorageEstimate()
    if (quota.quotaBytes !== null && quota.usageBytes !== null) {
      const free = quota.quotaBytes - quota.usageBytes
      if (shard.decodedBytes > free * 0.85) {
        throw new Error('Insufficient browser storage quota')
      }
    }

    let bytes: Uint8Array | null = null
    let attempts = 0
    while (bytes === null) {
      try {
        bytes = await options.fetchShard(shard, options.signal)
      } catch (err) {
        if (options.signal?.aborted) throw err
        attempts += 1
        if (attempts > maxRetries) throw err
        await new Promise((r) => setTimeout(r, 150 * 2 ** (attempts - 1)))
      }
    }

    if (bytes.byteLength !== shard.compressedBytes) {
      throw new Error(`Compressed size mismatch for ${shard.id}`)
    }
    const actualSha = await sha256Hex(bytes)
    if (actualSha !== shard.sha256) {
      throw new Error(`SHA-256 checksum mismatch for ${shard.id}`)
    }

    const rawRows = await decompressGzipJsonl(bytes, {
      maxDecodedBytes: options.maxDecodedBytes ?? DEFAULT_MAX_DECODED_BYTES,
      maxRecords: options.maxRecordsPerShard ?? DEFAULT_MAX_RECORDS_PER_SHARD,
    })
    if (rawRows.length !== shard.count) {
      throw new Error(`Shard record count mismatch for ${shard.id}`)
    }
    const validated: PackPuzzle[] = []
    for (const row of rawRows) {
      const p = validateShardPuzzle(row, packId)
      if (p) validated.push(p)
    }
    if (validated.length !== shard.count) {
      throw new Error(`Shard ${shard.id} contains invalid puzzles (${validated.length}/${shard.count} valid)`)
    }

    await upsertCatalogShard(validated, packId)

    const prevPacks = await loadInstalledPacks()
    const prev = prevPacks.find((p) => p.id === packId && p.releaseId === manifest.releaseId)
    const prevSet = new Set(prev?.installedShardIds ?? [])
    const wasAlreadyPresent = prevSet.has(shard.id)
    prevSet.add(shard.id)
    const nextShardIds = Array.from(prevSet).sort()
    const nowIso = new Date().toISOString()

    const packRecord: InstalledPackRecord = {
      id: packId,
      releaseId: manifest.releaseId,
      name: packLabel,
      state: 'READY',
      installedShardIds: nextShardIds,
      expectedShardIds: nextShardIds,
      uniqueCount: (prev?.uniqueCount ?? 0) + (wasAlreadyPresent ? 0 : shard.count),
      compressedBytes: (prev?.compressedBytes ?? 0) + (wasAlreadyPresent ? 0 : shard.compressedBytes),
      decodedBytes: (prev?.decodedBytes ?? 0) + (wasAlreadyPresent ? 0 : shard.decodedBytes),
      updatedAt: nowIso,
      lastUsedAt: nowIso,
    }
    await saveInstalledPack(packRecord)
    return {
      installed: true,
      shardId: shard.id,
      addedCount: wasAlreadyPresent ? 0 : shard.count,
      packRecord,
    }
  })()

  inFlightShardInstalls.set(key, task)
  void task.finally(() => {
    if (inFlightShardInstalls.get(key) === task) inFlightShardInstalls.delete(key)
  })
  return task
}

export async function ensureOnDemandShard(options: {
  targetRating: number
  ratingFilter?: OnDemandRatingFilter
  themeIds?: readonly string[]
  apiBaseUrl?: string
  publicBaseUrl?: string
  useSessionAuth?: boolean
  signal?: AbortSignal
  fetchManifest?: () => Promise<V5ReleaseManifest>
  fetchShard?: (manifest: V5ReleaseManifest, shard: V5ShardMeta, signal?: AbortSignal) => Promise<Uint8Array>
}): Promise<{ status: 'installed' | 'exhausted'; shardId?: string; addedCount: number; releaseId: string }> {
  const manifest = sessionManifestCache
    ? sessionManifestCache
    : options.fetchManifest
      ? await options.fetchManifest()
      : (
          await fetchRemoteManifest({
            apiBaseUrl: options.apiBaseUrl,
            publicBaseUrl: options.publicBaseUrl,
            useSessionAuth: options.useSessionAuth,
            signal: options.signal,
          })
        ).manifest
  if (!sessionManifestCache) {
    cacheManifest(manifest)
  }

  const packs = await loadInstalledPacks()
  const installedShardIds = new Set<string>()
  for (const p of packs) {
    if (p.releaseId !== manifest.releaseId) continue
    for (const id of p.installedShardIds) installedShardIds.add(id)
  }

  const shard = pickNextOnDemandShard(manifest, installedShardIds, {
    targetRating: options.targetRating,
    ratingFilter: options.ratingFilter,
    themeIds: options.themeIds,
  })
  if (!shard) {
    return { status: 'exhausted', addedCount: 0, releaseId: manifest.releaseId }
  }

  const res = await installSingleShard(shard, manifest, {
    fetchShard: (s, sig) =>
      options.fetchShard ? options.fetchShard(manifest, s, sig) : fetchRemoteShardBytes(manifest, s, options),
    signal: options.signal,
  })
  return {
    status: 'installed',
    shardId: shard.id,
    addedCount: res.addedCount,
    releaseId: manifest.releaseId,
  }
}

export async function fetchRemoteManifest(options: {
  apiBaseUrl?: string
  publicBaseUrl?: string
  bearerToken?: string
  useSessionAuth?: boolean
  signal?: AbortSignal
}): Promise<{ manifest: V5ReleaseManifest; source: 'remote-api' | 'remote-public' | 'cache' }> {
  const { apiBaseUrl, publicBaseUrl, bearerToken, useSessionAuth, signal } = options
  try {
    if (useSessionAuth || bearerToken) {
      const base = apiBaseUrl ? apiBaseUrl.replace(/\/$/, '') : ''
      const res = await fetch(`${base}/api/datasets?action=manifest`, {
        credentials: 'same-origin',
        ...(bearerToken ? { headers: { Authorization: `Bearer ${bearerToken.trim()}` } } : {}),
        signal,
      })
      if (!res.ok) throw new Error(`Manifest API returned ${res.status}`)
      const payload = (await res.json()) as { manifest: unknown }
      const manifest = validateManifest(payload.manifest)
      cacheManifest(manifest)
      return { manifest, source: 'remote-api' }
    }
    if (publicBaseUrl) {
      const base = publicBaseUrl.replace(/\/$/, '')
      const latestRes = await fetch(`${base}/manifests/latest.json`, { signal })
      if (!latestRes.ok) throw new Error(`Latest pointer returned ${latestRes.status}`)
      const latest = (await latestRes.json()) as { manifestKey: string; manifestSha256?: string }
      const manRes = await fetch(`${base}/${latest.manifestKey}`, { signal })
      if (!manRes.ok) throw new Error(`Release manifest returned ${manRes.status}`)
      const text = await manRes.text()
      if (latest.manifestSha256) {
        const sha = await sha256Hex(new TextEncoder().encode(text))
        if (sha !== latest.manifestSha256) throw new Error('Manifest checksum mismatch')
      }
      const manifest = validateManifest(JSON.parse(text))
      cacheManifest(manifest)
      return { manifest, source: 'remote-public' }
    }
  } catch (err) {
    const cached = loadCachedManifest()
    if (cached) return { manifest: cached, source: 'cache' }
    throw err
  }
  const cached = loadCachedManifest()
  if (cached) return { manifest: cached, source: 'cache' }
  throw new Error('No dataset endpoint configured')
}

const inFlightPackInstalls = new Map<string, Promise<InstalledPackRecord>>()

/**
 * Installs a pack with:
 * - Quota check
 * - Shard-boundary resume (skips already verified committed shards)
 * - Bounded concurrency & retry/backoff
 * - Strict compressed SHA-256 + byte length check BEFORE decompression
 * - Atomic shard visibility commit
 * - Deduplication of in-flight installs for the same packId
 */
export function installPack(
  packId: string,
  manifest: V5ReleaseManifest,
  options: InstallPackOptions,
): Promise<InstalledPackRecord> {
  const existing = inFlightPackInstalls.get(packId)
  if (existing) return existing

  const task = (async () => {
    const packMeta = manifest.packs.find((p) => p.id === packId)
    if (!packMeta) throw new Error(`Pack not found in manifest: ${packId}`)
    const shardMap = new Map(manifest.shards.map((s) => [s.id, s]))
    const expectedShards = packMeta.shardIds.map((id) => shardMap.get(id)).filter((s): s is V5ShardMeta => Boolean(s))
    const prevPacks = await loadInstalledPacks()
    const prev = prevPacks.find((p) => p.id === packId && p.releaseId === manifest.releaseId)

    const installedShardIds = new Set<string>(prev?.installedShardIds ?? [])
    const missingShards = expectedShards.filter((s) => !installedShardIds.has(s.id))
    const missingDecoded = missingShards.reduce((acc, s) => acc + s.decodedBytes, 0)

    // Check browser quota estimate before downloading
    const quota = await getStorageEstimate()
    if (quota.quotaBytes !== null && quota.usageBytes !== null) {
      const free = quota.quotaBytes - quota.usageBytes
      if (missingDecoded > free * 0.9) {
        const errRecord: InstalledPackRecord = {
          id: packId,
          releaseId: manifest.releaseId,
          name: packMeta.label,
          state: installedShardIds.size > 0 ? 'PARTIAL' : 'FAILED',
          installedShardIds: Array.from(installedShardIds),
          expectedShardIds: packMeta.shardIds,
          uniqueCount: prev?.uniqueCount ?? 0,
          compressedBytes: prev?.compressedBytes ?? 0,
          decodedBytes: prev?.decodedBytes ?? 0,
          updatedAt: new Date().toISOString(),
          error: 'Insufficient browser storage quota for this pack.',
        }
        await saveInstalledPack(errRecord)
        return errRecord
      }
    }

    const nowIso = new Date().toISOString()
    const job: DownloadJobRecord = {
      jobId: `${manifest.releaseId}:${packId}`,
      packId,
      releaseId: manifest.releaseId,
      state: 'DOWNLOADING',
      completedShardIds: Array.from(installedShardIds),
      failedShardIds: [],
      failedShardErrors: {},
      pendingShardIds: missingShards.map((s) => s.id),
      bytesDownloaded: 0,
      lastAttemptAt: nowIso,
      updatedAt: nowIso,
    }
    await saveDownloadJob(job)

    const concurrency = Math.max(1, Math.min(4, options.concurrency ?? 2))
    const maxRetries = Math.max(0, Math.min(3, options.maxRetries ?? 2))
    let bytesDownloaded = 0
    let compressedSum = prev?.compressedBytes ?? 0
    let decodedSum = prev?.decodedBytes ?? 0
    let lastError: string | undefined
    let cancelled = false

    let index = 0
    const worker = async () => {
      while (index < missingShards.length) {
        if (options.signal?.aborted) {
          cancelled = true
          return
        }
        const shard = missingShards[index]
        index += 1

        try {
          let bytes: Uint8Array | null = null
          let attempts = 0
          let refreshed = false
          while (bytes === null) {
            try {
              bytes = await options.fetchShard(shard, options.signal)
            } catch (err) {
              if (options.signal?.aborted) {
                cancelled = true
                return
              }
              const msg = err instanceof Error ? err.message : String(err)
              if (!refreshed && options.onExpiredUrl && /401|403|expir/i.test(msg)) {
                refreshed = true
                await options.onExpiredUrl(shard)
                continue
              }
              attempts += 1
              if (attempts > maxRetries) throw err
              await new Promise((r) => setTimeout(r, 100 * 2 ** (attempts - 1)))
            }
          }

          if (bytes.byteLength !== shard.compressedBytes) {
            throw new Error(`Compressed size mismatch for ${shard.id}`)
          }
          const actualSha = await sha256Hex(bytes)
          if (actualSha !== shard.sha256) {
            throw new Error(`SHA-256 checksum mismatch for ${shard.id}`)
          }
          bytesDownloaded += bytes.byteLength
          options.onProgress?.({
            packId,
            state: 'VERIFYING',
            completedShards: installedShardIds.size,
            totalShards: expectedShards.length,
            bytesDownloaded,
          })

          const rawRows = await decompressGzipJsonl(bytes, {
            maxDecodedBytes: options.maxDecodedBytes ?? DEFAULT_MAX_DECODED_BYTES,
            maxRecords: options.maxRecordsPerShard ?? DEFAULT_MAX_RECORDS_PER_SHARD,
          })
          if (rawRows.length !== shard.count) {
            throw new Error(`Shard record count mismatch for ${shard.id}`)
          }
          const validated: PackPuzzle[] = []
          for (const row of rawRows) {
            const p = validateShardPuzzle(row, packId)
            if (p) validated.push(p)
          }
          if (validated.length !== shard.count) {
            throw new Error(`Shard ${shard.id} contains invalid puzzles (${validated.length}/${shard.count} valid)`)
          }

          options.onProgress?.({
            packId,
            state: 'IMPORTING',
            completedShards: installedShardIds.size,
            totalShards: expectedShards.length,
            bytesDownloaded,
          })
          await upsertCatalogShard(validated, packId)
          installedShardIds.add(shard.id)
          compressedSum += shard.compressedBytes
          decodedSum += shard.decodedBytes

          job.completedShardIds = Array.from(installedShardIds)
          job.pendingShardIds = job.pendingShardIds.filter((id) => id !== shard.id)
          job.bytesDownloaded = bytesDownloaded
          job.updatedAt = new Date().toISOString()
          await saveDownloadJob(job)
        } catch (err) {
          const classified = classifyShardError(err)
          lastError = `[${classified.category}] ${classified.message}`
          if (!job.failedShardIds.includes(shard.id)) job.failedShardIds.push(shard.id)
          job.failedShardErrors = { ...(job.failedShardErrors ?? {}), [shard.id]: lastError }
          job.error = lastError
          job.lastAttemptAt = new Date().toISOString()
          job.updatedAt = new Date().toISOString()
          await saveDownloadJob(job)
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, missingShards.length)) }, worker))

    const allDone = installedShardIds.size === expectedShards.length
    const finalState: InstalledPackRecord['state'] = allDone
      ? 'READY'
      : cancelled
        ? installedShardIds.size > 0
          ? 'PARTIAL'
          : 'CANCELLED'
        : installedShardIds.size > 0
          ? 'PARTIAL'
          : 'FAILED'

    const uniqueCount = await countCatalogUnique()
    const record: InstalledPackRecord = {
      id: packId,
      releaseId: manifest.releaseId,
      name: packMeta.label,
      state: finalState,
      installedShardIds: Array.from(installedShardIds).sort(),
      expectedShardIds: packMeta.shardIds,
      uniqueCount: allDone ? packMeta.uniqueCount : Math.min(uniqueCount, packMeta.uniqueCount),
      compressedBytes: compressedSum,
      decodedBytes: decodedSum,
      updatedAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString(),
      ...(lastError && !allDone ? { error: lastError } : {}),
    }

    job.state = finalState
    await saveDownloadJob(job)
    await saveInstalledPack(record)
    options.onProgress?.({
      packId,
      state: finalState,
      completedShards: installedShardIds.size,
      totalShards: expectedShards.length,
      bytesDownloaded,
    })
    return record
  })()

  inFlightPackInstalls.set(packId, task)
  void task.finally(() => {
    if (inFlightPackInstalls.get(packId) === task) inFlightPackInstalls.delete(packId)
  })
  return task
}

/**
 * Evicts replaceable catalog packs in LRU order until at least `targetFreeBytes`
 * are reclaimed, NEVER touching personalPuzzles, favorites, due SRS, or active puzzle.
 */
export async function evictReplaceableCache(
  targetFreeBytes: number,
  protectedIds: Set<string>,
): Promise<{ evictedPackIds: string[]; freedBytes: number }> {
  const packs = await loadInstalledPacks()
  const sorted = [...packs].sort((a, b) =>
    (a.lastUsedAt ?? a.updatedAt).localeCompare(b.lastUsedAt ?? b.updatedAt),
  )
  const evictedPackIds: string[] = []
  let freedBytes = 0
  for (const pack of sorted) {
    if (freedBytes >= targetFreeBytes) break
    await removePackMembershipAndGc(pack.id, protectedIds)
    evictedPackIds.push(pack.id)
    freedBytes += pack.decodedBytes
  }
  return { evictedPackIds, freedBytes }
}
