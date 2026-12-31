import { createHash } from 'node:crypto'
import { createPresignedGetUrl } from '../scripts/r2-publish.mjs'
import { authenticateRequest, isAuthConfigured } from './_auth.js'

const MAX_BODY_BYTES = 16_384
const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX_REQUESTS = 180
const SAFE_ID_RE = /^[a-zA-Z0-9._-]{1,80}$/

function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } })
}

function readR2Config(env) {
  const accountId = env.R2_ACCOUNT_ID
  const bucket = env.R2_BUCKET
  const accessKeyId = env.R2_ACCESS_KEY_ID
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY
  if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
    return null
  }
  return { accountId, bucket, accessKeyId, secretAccessKey }
}

async function readJsonBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return { error: 'json_required', status: 415 }
  }
  const raw = await request.text()
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
    return { error: 'body_too_large', status: 413 }
  }
  try {
    return { data: JSON.parse(raw) }
  } catch {
    return { error: 'invalid_json', status: 400 }
  }
}

const LATEST_CACHE_TTL_MS = 60_000
const IMMUTABLE_MANIFEST_CACHE_TTL_MS = 10 * 60_000

export function createDatasetsHandler({
  env = process.env,
  fetchImpl = globalThis.fetch,
  manifestLoader,
  authStore,
  nowFn = () => Date.now(),
} = {}) {
  const requests = []
  const manifestCache = new Map()

  function checkRateLimit() {
    const now = nowFn()
    while (requests.length > 0 && now - requests[0] > RATE_LIMIT_WINDOW_MS) {
      requests.shift()
    }
    if (requests.length >= RATE_LIMIT_MAX_REQUESTS) return false
    requests.push(now)
    return true
  }

  async function loadVerifiedManifest(config, releaseId) {
    const now = nowFn()
    const cacheKey = releaseId ?? '__latest__'
    const cached = manifestCache.get(cacheKey)
    if (cached && now < cached.expiresAt) {
      return cached.manifest
    }

    let manifest
    if (manifestLoader) {
      manifest = await manifestLoader(releaseId)
    } else {
      let targetReleaseId = releaseId
      let expectedSha = null
      if (!targetReleaseId) {
        const latestSigned = createPresignedGetUrl({
          ...config,
          objectKey: 'manifests/latest.json',
          expiresSeconds: 60,
        })
        const latestRes = await fetchImpl(latestSigned.url, { signal: AbortSignal.timeout(15_000) })
        if (!latestRes.ok) throw new Error('manifest_unavailable')
        const latest = await latestRes.json()
        if (!SAFE_ID_RE.test(latest?.releaseId ?? '')) throw new Error('manifest_invalid')
        targetReleaseId = latest.releaseId
        expectedSha = latest.manifestSha256 ?? null
      }

      const manifestKey = `puzzles/${targetReleaseId}/manifest.json`
      const signed = createPresignedGetUrl({
        ...config,
        objectKey: manifestKey,
        expiresSeconds: 60,
      })
      const res = await fetchImpl(signed.url, { signal: AbortSignal.timeout(15_000) })
      if (!res.ok) throw new Error('manifest_unavailable')
      const text = await res.text()
      if (expectedSha) {
        const actualSha = createHash('sha256').update(text, 'utf8').digest('hex')
        if (actualSha !== expectedSha) throw new Error('manifest_checksum_mismatch')
      }
      manifest = JSON.parse(text)
    }

    const ttl = releaseId ? IMMUTABLE_MANIFEST_CACHE_TTL_MS : LATEST_CACHE_TTL_MS
    manifestCache.set(cacheKey, { manifest, expiresAt: now + ttl })
    if (manifest?.releaseId) {
      manifestCache.set(manifest.releaseId, { manifest, expiresAt: now + IMMUTABLE_MANIFEST_CACHE_TTL_MS })
    }
    return manifest
  }

  return async function datasets(request) {
    if (!['GET', 'POST'].includes(request.method)) {
      return json({ error: 'method_not_allowed' }, 405, { allow: 'GET, POST' })
    }
    const config = readR2Config(env)
    if (!config || !isAuthConfigured({ env, store: authStore })) {
      return json({ error: 'datasets_not_configured' }, 503)
    }

    const auth = await authenticateRequest(request, { env, store: authStore })
    if (!auth.ok) {
      return json({ error: 'unauthorized' }, 401, { 'www-authenticate': 'Bearer' })
    }
    if (!checkRateLimit()) {
      return json({ error: 'rate_limited' }, 429)
    }

    try {
      if (request.method === 'GET') {
        const url = new URL(request.url)
        const action = url.searchParams.get('action') ?? 'manifest'
        if (action === 'manifest') {
          const releaseId = url.searchParams.get('releaseId') ?? undefined
          if (releaseId !== undefined && !SAFE_ID_RE.test(releaseId)) {
            return json({ error: 'invalid_release_id' }, 400)
          }
          const manifest = await loadVerifiedManifest(config, releaseId)
          return json({ manifest })
        }
        if (action === 'shard') {
          const releaseId = url.searchParams.get('releaseId') ?? ''
          const shardId = url.searchParams.get('shardId') ?? ''
          if (!SAFE_ID_RE.test(releaseId) || !SAFE_ID_RE.test(shardId)) {
            return json({ error: 'invalid_shard_request' }, 400)
          }
          if (releaseId.includes('..') || shardId.includes('..')) {
            return json({ error: 'invalid_shard_request' }, 400)
          }
          const manifest = await loadVerifiedManifest(config, releaseId)
          const shard = Array.isArray(manifest?.shards)
            ? manifest.shards.find((s) => s.id === shardId)
            : null
          if (!shard || typeof shard.objectKey !== 'string') {
            return json({ error: 'shard_not_found' }, 404)
          }
          if (!shard.objectKey.startsWith(`puzzles/${manifest.releaseId}/`) || shard.objectKey.includes('..')) {
            return json({ error: 'invalid_manifest_key' }, 502)
          }
          const signed = createPresignedGetUrl({
            accountId: config.accountId,
            bucket: config.bucket,
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
            objectKey: shard.objectKey,
            expiresSeconds: 120,
          })
          const upstream = await fetchImpl(signed.url, { signal: AbortSignal.timeout(25_000) })
          if (!upstream.ok) {
            return json({ error: 'shard_upstream_unavailable' }, 502)
          }
          const buf = Buffer.from(await upstream.arrayBuffer())
          if (Number.isSafeInteger(shard.compressedBytes) && buf.byteLength !== shard.compressedBytes) {
            return json({ error: 'shard_size_mismatch' }, 502)
          }
          return new Response(buf, {
            status: 200,
            headers: {
              'content-type': 'application/gzip',
              'content-length': String(buf.byteLength),
              'cache-control': 'private, max-age=3600',
              'x-content-type-options': 'nosniff',
              'x-gambit-shard-sha256': shard.sha256 ?? '',
            },
          })
        }
        return json({ error: 'unsupported_action' }, 400)
      }

      const parsed = await readJsonBody(request)
      if (parsed.error) return json({ error: parsed.error }, parsed.status)
      const { releaseId, shardId } = parsed.data ?? {}
      if (!SAFE_ID_RE.test(releaseId ?? '') || !SAFE_ID_RE.test(shardId ?? '')) {
        return json({ error: 'invalid_shard_request' }, 400)
      }
      if (String(releaseId).includes('..') || String(shardId).includes('..')) {
        return json({ error: 'invalid_shard_request' }, 400)
      }

      const manifest = await loadVerifiedManifest(config, releaseId)
      const shard = Array.isArray(manifest?.shards)
        ? manifest.shards.find((s) => s.id === shardId)
        : null
      if (!shard || typeof shard.objectKey !== 'string') {
        return json({ error: 'shard_not_found' }, 404)
      }
      if (!shard.objectKey.startsWith(`puzzles/${manifest.releaseId}/`) || shard.objectKey.includes('..')) {
        return json({ error: 'invalid_manifest_key' }, 502)
      }

      const signed = createPresignedGetUrl({
        accountId: config.accountId,
        bucket: config.bucket,
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
        objectKey: shard.objectKey,
        expiresSeconds: 120,
      })

      return json({
        releaseId: manifest.releaseId,
        shardId: shard.id,
        objectKey: shard.objectKey,
        url: signed.url,
        expiresAt: signed.expiresAt,
        sha256: shard.sha256,
        compressedBytes: shard.compressedBytes,
        decodedBytes: shard.decodedBytes,
        codec: manifest.codec ?? 'gzip-jsonl',
      })
    } catch {
      return json({ error: 'dataset_storage_unavailable' }, 502)
    }
  }
}

export default { fetch: createDatasetsHandler() }
