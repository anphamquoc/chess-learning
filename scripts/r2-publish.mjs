import { createHash, createHmac } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyV5Release } from './puzzles-etl.mjs'

/**
 * Fast integrity check for large releases: verifies manifest SHA-256, schema/codec,
 * and every shard's compressed file size + SHA-256 without re-running chess.js replay.
 */
export function fastVerifyV5Release(outDir, releaseId) {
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
  const actualManifestSha = sha256Hex(manifestText)
  if (expectedManifestSha && actualManifestSha !== expectedManifestSha) {
    throw new Error(`Manifest checksum mismatch for ${manifestKey}`)
  }

  const manifest = JSON.parse(manifestText)
  if (manifest.schemaVersion !== 1 || manifest.codec !== 'gzip-jsonl' || !Array.isArray(manifest.shards)) {
    throw new Error(`Unsupported manifest schema or codec in ${manifestKey}`)
  }

  let verifiedCount = 0
  let totalCompressedBytes = 0
  for (const shard of manifest.shards) {
    if (
      !shard.id ||
      typeof shard.objectKey !== 'string' ||
      !/^[a-f0-9]{64}$/.test(String(shard.sha256)) ||
      !Number.isSafeInteger(shard.compressedBytes) ||
      shard.compressedBytes <= 0
    ) {
      throw new Error(`Invalid shard metadata for ${shard?.id ?? 'unknown'}`)
    }
    const shardPath = join(root, shard.objectKey)
    if (!existsSync(shardPath)) throw new Error(`Missing shard file: ${shard.objectKey}`)
    const compressed = readFileSync(shardPath)
    if (compressed.byteLength !== shard.compressedBytes) {
      throw new Error(`Compressed size mismatch for ${shard.id}: expected ${shard.compressedBytes}, got ${compressed.byteLength}`)
    }
    if (sha256Hex(compressed) !== shard.sha256) {
      throw new Error(`SHA-256 mismatch for ${shard.id}`)
    }
    verifiedCount += shard.count ?? 0
    totalCompressedBytes += compressed.byteLength
  }

  return {
    ok: true,
    releaseId: manifest.releaseId,
    manifestSha256: actualManifestSha,
    shards: manifest.shards.length,
    verifiedCount,
    totalCompressedBytes,
    totalDecodedBytes: manifest.totalDecodedBytes ?? 0,
    mode: 'fast',
  }
}

function xmlDecode(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

/**
 * Paginated S3 ListObjectsV2 against Cloudflare R2, returning Map<objectKey, sizeBytes>.
 */
export async function listExistingObjectsR2({
  accountId,
  bucket,
  accessKeyId,
  secretAccessKey,
  prefix = '',
  fetchImpl = globalThis.fetch,
}) {
  const region = 'auto'
  const service = 's3'
  const host = `${accountId}.r2.cloudflarestorage.com`
  const payloadHash = sha256Hex('')
  const objects = new Map()
  let continuationToken = null

  while (true) {
    const { amzDate, dateStamp } = amzTimestamps()
    const query = {
      'list-type': '2',
      'max-keys': '1000',
      ...(prefix ? { prefix } : {}),
      ...(continuationToken ? { 'continuation-token': continuationToken } : {}),
    }
    const canonicalUri = `/${encodeRfc3986(bucket)}`
    const canonicalQuery = Object.entries(query)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join('&')
    const headers = {
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    }
    const sortedNames = Object.keys(headers).sort()
    const canonicalHeaders = sortedNames.map((k) => `${k}:${headers[k]}\n`).join('')
    const signedHeaders = sortedNames.join(';')
    const canonicalRequest = ['GET', canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n')
    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n')

    const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp)
    const kRegion = hmac(kDate, region)
    const kService = hmac(kRegion, service)
    const kSigning = hmac(kService, 'aws4_request')
    const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')
    const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

    const res = await fetchImpl(`https://${host}${canonicalUri}?${canonicalQuery}`, {
      method: 'GET',
      headers: {
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        authorization,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) {
      throw new Error(`R2 ListObjectsV2 failed (${res.status})`)
    }
    const xml = await res.text()
    for (const block of xml.match(/<Contents>[\s\S]*?<\/Contents>/g) ?? []) {
      const keyMatch = /<Key>([\s\S]*?)<\/Key>/.exec(block)
      const sizeMatch = /<Size>(\d+)<\/Size>/.exec(block)
      if (keyMatch && sizeMatch) {
        objects.set(xmlDecode(keyMatch[1]), Number(sizeMatch[1]))
      }
    }
    const isTruncated = /<IsTruncated>true<\/IsTruncated>/.test(xml)
    const nextMatch = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)
    if (isTruncated && nextMatch) {
      continuationToken = xmlDecode(nextMatch[1])
    } else {
      break
    }
  }

  return objects
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

function hmac(key, data) {
  return createHmac('sha256', key).update(data).digest()
}

function encodeRfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

function encodeS3Path(key) {
  return key.split('/').map(encodeRfc3986).join('/')
}

function amzTimestamps(now = new Date()) {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  return { amzDate: iso, dateStamp: iso.slice(0, 8) }
}

/**
 * Generates an AWS SigV4 presigned GET URL for Cloudflare R2 (path-style, region=auto).
 * Server/publisher only — never call in browser code.
 */
export function createPresignedGetUrl({
  accountId,
  bucket,
  accessKeyId,
  secretAccessKey,
  objectKey,
  expiresSeconds = 120,
  now = new Date(),
}) {
  const ttl = Math.max(30, Math.min(300, Math.floor(expiresSeconds)))
  const region = 'auto'
  const service = 's3'
  const host = `${accountId}.r2.cloudflarestorage.com`
  const { amzDate, dateStamp } = amzTimestamps(now)
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`
  const canonicalUri = `/${encodeRfc3986(bucket)}/${encodeS3Path(objectKey)}`

  const queryParams = new Map([
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(ttl)],
    ['X-Amz-SignedHeaders', 'host'],
  ])
  const canonicalQuery = Array.from(queryParams.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&')

  const canonicalHeaders = `host:${host}\n`
  const canonicalRequest = ['GET', canonicalUri, canonicalQuery, canonicalHeaders, 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n')

  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, service)
  const kSigning = hmac(kService, 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')

  return {
    url: `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    expiresAt: new Date(now.getTime() + ttl * 1000).toISOString(),
    expiresSeconds: ttl,
  }
}

async function putObjectR2({
  accountId,
  bucket,
  accessKeyId,
  secretAccessKey,
  objectKey,
  body,
  contentType,
  cacheControl,
  fetchImpl = globalThis.fetch,
}) {
  const region = 'auto'
  const service = 's3'
  const host = `${accountId}.r2.cloudflarestorage.com`
  const { amzDate, dateStamp } = amzTimestamps()
  const payloadHash = sha256Hex(body)
  const canonicalUri = `/${encodeRfc3986(bucket)}/${encodeS3Path(objectKey)}`

  const headers = {
    'cache-control': cacheControl,
    'content-type': contentType,
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }
  const sortedNames = Object.keys(headers).sort()
  const canonicalHeaders = sortedNames.map((k) => `${k}:${headers[k]}\n`).join('')
  const signedHeaders = sortedNames.join(';')
  const canonicalRequest = ['PUT', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n')

  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, service)
  const kSigning = hmac(kService, 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  const res = await fetchImpl(`https://${host}${canonicalUri}`, {
    method: 'PUT',
    headers: {
      'cache-control': cacheControl,
      'content-type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      authorization,
    },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) {
    throw new Error(`R2 PUT failed (${res.status}) for ${objectKey}`)
  }
}

async function runWithRetry(fn, maxRetries = 3) {
  let attempt = 0
  while (true) {
    try {
      return await fn()
    } catch (err) {
      attempt += 1
      if (attempt > maxRetries) throw err
      const delayMs = 200 * 2 ** (attempt - 1)
      await new Promise((r) => setTimeout(r, delayMs))
    }
  }
}

async function runBoundedPool(items, concurrency, worker) {
  const limit = Math.max(1, Math.min(12, concurrency))
  let index = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index]
      index += 1
      await worker(current)
    }
  })
  await Promise.all(runners)
}

function contentTypeFor(key) {
  if (key.endsWith('.jsonl.gz') || key.endsWith('.gz')) return 'application/gzip'
  if (key.endsWith('.json')) return 'application/json; charset=utf-8'
  return 'application/octet-stream'
}

/**
 * Publishes a verified v5 release with strict ordering:
 * 1) verify local release strictly
 * 2) upload immutable shards + indexes
 * 3) upload immutable release manifest
 * 4) LAST: replace manifests/latest.json pointer
 * NEVER deletes existing objects.
 */
export async function publishV5Release({
  releaseDir,
  releaseId,
  dryRun = false,
  mockDir,
  skipExisting = false,
  fastVerify = false,
  env = process.env,
  concurrency = 4,
  fetchImpl = globalThis.fetch,
}) {
  const verified = fastVerify ? fastVerifyV5Release(releaseDir, releaseId) : verifyV5Release(releaseDir, releaseId)
  const root = resolve(releaseDir)
  const manifestKey = `puzzles/${verified.releaseId}/manifest.json`
  const manifestText = readFileSync(join(root, manifestKey), 'utf8')
  const manifest = JSON.parse(manifestText)

  const immutableKeys = [
    ...manifest.shards.map((s) => s.objectKey),
    ...(manifest.themeIndexKey && existsSync(join(root, manifest.themeIndexKey)) ? [manifest.themeIndexKey] : []),
    ...(manifest.packIndexKey && existsSync(join(root, manifest.packIndexKey)) ? [manifest.packIndexKey] : []),
  ]
  const latestKey = 'manifests/latest.json'
  const latestBody = JSON.stringify(
    {
      schemaVersion: 1,
      releaseId: verified.releaseId,
      manifestKey,
      manifestSha256: verified.manifestSha256,
      publishedAt: new Date().toISOString(),
    },
    null,
    2,
  )

  let keysToUpload = immutableKeys
  let skippedExistingCount = 0
  const accountId = env.R2_ACCOUNT_ID
  const bucket = env.R2_BUCKET
  const accessKeyId = env.R2_ACCESS_KEY_ID
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY
  const hasR2Creds = Boolean(accountId && bucket && accessKeyId && secretAccessKey)

  if (skipExisting && !mockDir) {
    if (!hasR2Creds) {
      throw new Error('Missing R2 credentials for --skip-existing.')
    }
    const existingPuzzles = await listExistingObjectsR2({
      accountId,
      bucket,
      accessKeyId,
      secretAccessKey,
      prefix: `puzzles/${verified.releaseId}/`,
      fetchImpl,
    })
    const existingIndexes = await listExistingObjectsR2({
      accountId,
      bucket,
      accessKeyId,
      secretAccessKey,
      prefix: `indexes/${verified.releaseId}/`,
      fetchImpl,
    })
    const existingAll = new Map([...existingPuzzles, ...existingIndexes])
    keysToUpload = immutableKeys.filter((key) => {
      const remoteSize = existingAll.get(key)
      if (remoteSize === undefined) return true
      const localSize = statSync(join(root, key)).size
      if (remoteSize === localSize) {
        skippedExistingCount += 1
        return false
      }
      return true
    })
  }

  const toUploadBytes = keysToUpload.reduce((sum, key) => sum + statSync(join(root, key)).size, 0)

  const plan = {
    releaseId: verified.releaseId,
    manifestSha256: verified.manifestSha256,
    verifyMode: fastVerify ? 'fast' : 'full',
    immutableObjectCount: immutableKeys.length + 1,
    skippedExistingCount,
    toUploadCount: keysToUpload.length,
    toUploadBytes,
    totalCompressedBytes: verified.totalCompressedBytes,
    dryRun,
    transport: mockDir ? 'mock-dir' : dryRun ? 'dry-run' : 'r2-s3',
    uploadOrder: dryRun && keysToUpload.length > 30
      ? [...keysToUpload.slice(0, 5), `... (${keysToUpload.length - 5} more immutable objects) ...`, manifestKey, latestKey]
      : [...keysToUpload, manifestKey, latestKey],
  }

  if (dryRun) return { ok: true, plan }

  if (mockDir) {
    const destRoot = resolve(mockDir)
    for (const key of immutableKeys) {
      const dest = join(destRoot, key)
      mkdirSync(dirname(dest), { recursive: true })
      copyFileSync(join(root, key), dest)
    }
    const manifestDest = join(destRoot, manifestKey)
    mkdirSync(dirname(manifestDest), { recursive: true })
    writeFileSync(manifestDest, manifestText, 'utf8')

    // Publish latest.json LAST
    const latestDest = join(destRoot, latestKey)
    mkdirSync(dirname(latestDest), { recursive: true })
    writeFileSync(latestDest, latestBody, 'utf8')
    return { ok: true, plan }
  }

  if (!hasR2Creds) {
    throw new Error('Missing R2 credentials (R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY). Use --dry-run or --mock-dir.')
  }

  let completed = 0
  await runBoundedPool(keysToUpload, concurrency, async (key) => {
    const body = readFileSync(join(root, key))
    await runWithRetry(() =>
      putObjectR2({
        accountId,
        bucket,
        accessKeyId,
        secretAccessKey,
        objectKey: key,
        body,
        contentType: contentTypeFor(key),
        // Serve raw application/gzip without Content-Encoding so client verifies compressed SHA-256 before gunzip.
        cacheControl: 'public, max-age=31536000, immutable',
        fetchImpl,
      }),
    )
    completed += 1
    if (completed % 50 === 0 || completed === keysToUpload.length) {
      console.error(`[r2-publish] Uploaded ${completed}/${keysToUpload.length} immutable objects`)
    }
  })

  await runWithRetry(() =>
    putObjectR2({
      accountId,
      bucket,
      accessKeyId,
      secretAccessKey,
      objectKey: manifestKey,
      body: Buffer.from(manifestText, 'utf8'),
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'public, max-age=31536000, immutable',
      fetchImpl,
    }),
  )

  await runWithRetry(() =>
    putObjectR2({
      accountId,
      bucket,
      accessKeyId,
      secretAccessKey,
      objectKey: latestKey,
      body: Buffer.from(latestBody, 'utf8'),
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'no-cache, max-age=60',
      fetchImpl,
    }),
  )

  return { ok: true, plan }
}

/**
 * Rolls back manifests/latest.json to a previously published immutable release manifest.
 */
export async function rollbackLatestPointer({
  releaseId,
  mockDir,
  env = process.env,
  fetchImpl = globalThis.fetch,
}) {
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(releaseId ?? '')) {
    throw new Error('Invalid rollback releaseId')
  }
  const manifestKey = `puzzles/${releaseId}/manifest.json`
  const latestKey = 'manifests/latest.json'

  if (mockDir) {
    const destRoot = resolve(mockDir)
    const manifestPath = join(destRoot, manifestKey)
    if (!existsSync(manifestPath)) throw new Error(`Rollback target manifest not found: ${manifestKey}`)
    const manifestText = readFileSync(manifestPath, 'utf8')
    const manifestSha256 = sha256Hex(manifestText)
    const latest = {
      schemaVersion: 1,
      releaseId,
      manifestKey,
      manifestSha256,
      publishedAt: new Date().toISOString(),
      rolledBack: true,
    }
    writeFileSync(join(destRoot, latestKey), JSON.stringify(latest, null, 2), 'utf8')
    return { ok: true, latest }
  }

  const accountId = env.R2_ACCOUNT_ID
  const bucket = env.R2_BUCKET
  const accessKeyId = env.R2_ACCESS_KEY_ID
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY
  if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error('Missing R2 credentials for rollback.')
  }

  const presigned = createPresignedGetUrl({
    accountId,
    bucket,
    accessKeyId,
    secretAccessKey,
    objectKey: manifestKey,
    expiresSeconds: 60,
  })
  const res = await fetchImpl(presigned.url)
  if (!res.ok) throw new Error(`Rollback target manifest unavailable (${res.status})`)
  const manifestText = await res.text()
  const manifestSha256 = sha256Hex(manifestText)
  const latest = {
    schemaVersion: 1,
    releaseId,
    manifestKey,
    manifestSha256,
    publishedAt: new Date().toISOString(),
    rolledBack: true,
  }
  await putObjectR2({
    accountId,
    bucket,
    accessKeyId,
    secretAccessKey,
    objectKey: latestKey,
    body: Buffer.from(JSON.stringify(latest, null, 2), 'utf8'),
    contentType: 'application/json; charset=utf-8',
    cacheControl: 'no-cache, max-age=60',
    fetchImpl,
  })
  return { ok: true, latest }
}

export async function configureBucketCors({
  accountId,
  bucket,
  accessKeyId,
  secretAccessKey,
  allowedOrigins = [
    'https://chess-learning-azure.vercel.app',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
  ],
  fetchImpl = globalThis.fetch,
}) {
  if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error('Missing R2 credentials for CORS configuration.')
  }
  const originsXml = allowedOrigins
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => `    <AllowedOrigin>${origin.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</AllowedOrigin>`)
    .join('\n')
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<CORSConfiguration>',
    '  <CORSRule>',
    originsXml,
    '    <AllowedMethod>GET</AllowedMethod>',
    '    <AllowedMethod>HEAD</AllowedMethod>',
    '    <AllowedHeader>*</AllowedHeader>',
    '    <ExposeHeader>ETag</ExposeHeader>',
    '    <ExposeHeader>Content-Length</ExposeHeader>',
    '    <ExposeHeader>Content-Type</ExposeHeader>',
    '    <MaxAgeSeconds>3600</MaxAgeSeconds>',
    '  </CORSRule>',
    '</CORSConfiguration>',
  ].join('\n')

  const body = Buffer.from(xml, 'utf8')
  const contentMd5 = createHash('md5').update(body).digest('base64')
  const payloadHash = sha256Hex(body)
  const region = 'auto'
  const service = 's3'
  const host = `${accountId}.r2.cloudflarestorage.com`
  const { amzDate, dateStamp } = amzTimestamps()
  const canonicalUri = `/${encodeRfc3986(bucket)}`
  const canonicalQuery = 'cors='
  const headers = {
    'content-md5': contentMd5,
    'content-type': 'application/xml',
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }
  const sortedNames = Object.keys(headers).sort()
  const canonicalHeaders = sortedNames.map((k) => `${k}:${headers[k]}\n`).join('')
  const signedHeaders = sortedNames.join(';')
  const canonicalRequest = ['PUT', canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n')

  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, service)
  const kSigning = hmac(kService, 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  const res = await fetchImpl(`https://${host}${canonicalUri}?cors`, {
    method: 'PUT',
    headers: {
      'content-md5': contentMd5,
      'content-type': 'application/xml',
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      authorization,
    },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`R2 PutBucketCors failed (${res.status}): ${errText.slice(0, 240)}`)
  }
  return { ok: true, bucket, allowedOrigins }
}

function getArg(args, name) {
  const idx = args.indexOf(name)
  return idx >= 0 ? args[idx + 1] : undefined
}

function loadLocalEnvFile(paths = [join(process.cwd(), '.env.local'), join(process.cwd(), '.env')]) {
  for (const filePath of paths) {
    if (!existsSync(filePath)) continue
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/)
    for (const raw of lines) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const eq = line.indexOf('=')
      if (eq <= 0) continue
      const key = line.slice(0, eq).trim()
      if (!key || Object.hasOwn(process.env, key)) continue
      let val = line.slice(eq + 1).trim()
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1)
      }
      process.env[key] = val
    }
  }
}

async function main() {
  loadLocalEnvFile()
  const args = process.argv.slice(2)
  if (args.includes('--set-cors')) {
    const originsArg = getArg(args, '--origins')
    const allowedOrigins = originsArg
      ? originsArg.split(',').map((s) => s.trim()).filter(Boolean)
      : undefined
    const res = await configureBucketCors({
      accountId: process.env.R2_ACCOUNT_ID,
      bucket: process.env.R2_BUCKET,
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
      ...(allowedOrigins ? { allowedOrigins } : {}),
    })
    console.log(JSON.stringify(res, null, 2))
    return
  }
  const rollbackId = getArg(args, '--rollback')
  const mockDir = getArg(args, '--mock-dir')
  if (rollbackId) {
    const res = await rollbackLatestPointer({ releaseId: rollbackId, mockDir })
    console.log(JSON.stringify(res, null, 2))
    return
  }
  const dir = getArg(args, '--dir')
  if (!dir) {
    console.log('Usage: node scripts/r2-publish.mjs --dir <release-dir> [--release-id <id>] [--dry-run] [--skip-existing] [--fast-verify] [--mock-dir <dir>] [--concurrency 4] | --rollback <release-id> [--mock-dir <dir>] | --set-cors [--origins <csv>]')
    process.exitCode = 1
    return
  }
  const res = await publishV5Release({
    releaseDir: dir,
    releaseId: getArg(args, '--release-id'),
    dryRun: args.includes('--dry-run'),
    skipExisting: args.includes('--skip-existing'),
    fastVerify: args.includes('--fast-verify'),
    mockDir,
    concurrency: Number(getArg(args, '--concurrency')) || 4,
  })
  console.log(JSON.stringify(res, null, 2))
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
}
