import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createDatasetsHandler } from '../api/datasets.js'
import { buildV5Release, processLichessRow } from '../scripts/puzzles-etl.mjs'
import { configureBucketCors, fastVerifyV5Release, publishV5Release, rollbackLatestPointer } from '../scripts/r2-publish.mjs'

const ACCESS_TOKEN = 'test-access-token-1234567890-abcdef'
const ENV = {
  GAMBIT_ACCESS_TOKEN: ACCESS_TOKEN,
  R2_ACCOUNT_ID: '0123456789abcdef',
  R2_BUCKET: 'gambit-journal-data',
  R2_ACCESS_KEY_ID: 'test-r2-key-id',
  R2_SECRET_ACCESS_KEY: 'test-r2-secret-value-never-leak',
}

const SAMPLE_MANIFEST = {
  schemaVersion: 1,
  releaseId: '2026-12-30-r1',
  codec: 'gzip-jsonl',
  shards: [
    {
      id: '0800-1000-000001',
      objectKey: 'puzzles/2026-12-30-r1/rating-0800-1000/chunk-000001.jsonl.gz',
      count: 1,
      compressedBytes: 120,
      decodedBytes: 240,
      sha256: 'a'.repeat(64),
    },
  ],
}

test('datasets API returns 503 when R2/auth env vars are absent', async () => {
  const handler = createDatasetsHandler({ env: {} })
  const res = await handler(new Request('https://example.test/api/datasets?action=manifest'))
  assert.equal(res.status, 503)
  assert.deepEqual(await res.json(), { error: 'datasets_not_configured' })
})

test('datasets API requires valid Bearer token', async () => {
  const handler = createDatasetsHandler({ env: ENV, manifestLoader: async () => SAMPLE_MANIFEST })
  const res = await handler(new Request('https://example.test/api/datasets?action=manifest'))
  assert.equal(res.status, 401)
  const bad = await handler(
    new Request('https://example.test/api/datasets?action=manifest', {
      headers: { authorization: 'Bearer wrong-token' },
    }),
  )
  assert.equal(bad.status, 401)
})

test('datasets API rejects path traversal and unknown shards', async () => {
  const handler = createDatasetsHandler({ env: ENV, manifestLoader: async () => SAMPLE_MANIFEST })
  const trav = await handler(
    new Request('https://example.test/api/datasets', {
      method: 'POST',
      headers: { authorization: `Bearer ${ACCESS_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ releaseId: '../secret', shardId: 'x' }),
    }),
  )
  assert.equal(trav.status, 400)

  const unknown = await handler(
    new Request('https://example.test/api/datasets', {
      method: 'POST',
      headers: { authorization: `Bearer ${ACCESS_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ releaseId: '2026-12-30-r1', shardId: 'not-in-manifest' }),
    }),
  )
  assert.equal(unknown.status, 404)
})

test('datasets API returns short-lived presigned GET URL only for allowlisted shard without leaking secrets', async () => {
  const handler = createDatasetsHandler({ env: ENV, manifestLoader: async () => SAMPLE_MANIFEST })
  const res = await handler(
    new Request('https://example.test/api/datasets', {
      method: 'POST',
      headers: { authorization: `Bearer ${ACCESS_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ releaseId: '2026-12-30-r1', shardId: '0800-1000-000001' }),
    }),
  )
  assert.equal(res.status, 200)
  const payload = await res.json()
  assert.equal(payload.objectKey, SAMPLE_MANIFEST.shards[0].objectKey)
  assert.match(payload.url, /X-Amz-Signature=[a-f0-9]{64}/)
  assert.match(payload.url, /X-Amz-Expires=120/)
  assert.ok(!JSON.stringify(payload).includes(ENV.R2_SECRET_ACCESS_KEY))
})

test('datasets API enforces per-instance rate limit', async () => {
  let now = 1_000_000
  const handler = createDatasetsHandler({
    env: ENV,
    manifestLoader: async () => SAMPLE_MANIFEST,
    nowFn: () => now,
  })
  let lastStatus = 200
  for (let i = 0; i < 181; i += 1) {
    const res = await handler(
      new Request('https://example.test/api/datasets?action=manifest', {
        headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
      }),
    )
    lastStatus = res.status
  }
  assert.equal(lastStatus, 429)
})

test('r2-publish verifies release before publishing, supports mock-dir publish, blocks corrupt shards, and rolls back latest pointer', async () => {
  const releaseDir = mkdtempSync(join(tmpdir(), 'gambit-r2-src-'))
  const mockBucket = mkdtempSync(join(tmpdir(), 'gambit-r2-mock-'))
  try {
    const p1 = processLichessRow(['p1', '6k1/5ppp/8/8/8/8/R5PP/6K1 b - - 0 1', 'g8h8 a2a8', '900', '70', '90', '100', 'backRankMate mateIn1'])
    assert.equal(p1.ok, true)
    buildV5Release([p1.puzzle], releaseDir, { releaseId: 'r1', sourceSnapshot: '2026-12-29' })
    buildV5Release([p1.puzzle], releaseDir, { releaseId: 'r2', sourceSnapshot: '2026-12-30' })

    const pub1 = await publishV5Release({ releaseDir, releaseId: 'r1', mockDir: mockBucket })
    assert.equal(pub1.ok, true)
    const pub2 = await publishV5Release({ releaseDir, releaseId: 'r2', mockDir: mockBucket })
    assert.equal(pub2.ok, true)

    const latestBefore = JSON.parse(readFileSync(join(mockBucket, 'manifests/latest.json'), 'utf8'))
    assert.equal(latestBefore.releaseId, 'r2')

    const rb = await rollbackLatestPointer({ releaseId: 'r1', mockDir: mockBucket })
    assert.equal(rb.ok, true)
    const latestAfter = JSON.parse(readFileSync(join(mockBucket, 'manifests/latest.json'), 'utf8'))
    assert.equal(latestAfter.releaseId, 'r1')
    assert.equal(latestAfter.rolledBack, true)

    // Corrupt r2 shard and verify publish refuses to upload
    const r2Manifest = JSON.parse(readFileSync(join(releaseDir, 'puzzles/r2/manifest.json'), 'utf8'))
    const shardPath = join(releaseDir, r2Manifest.shards[0].objectKey)
    const buf = readFileSync(shardPath)
    buf[0] ^= 0xff
    writeFileSync(shardPath, buf)
    await assert.rejects(() => publishV5Release({ releaseDir, releaseId: 'r2', mockDir: mockBucket }))
    assert.throws(() => fastVerifyV5Release(releaseDir, 'r2'))
    assert.equal(fastVerifyV5Release(releaseDir, 'r1').ok, true)
  } finally {
    rmSync(releaseDir, { recursive: true, force: true })
    rmSync(mockBucket, { recursive: true, force: true })
  }
})

test('datasets API caches manifest in memory across repeated shard presign requests', async () => {
  let loadCalls = 0
  const handler = createDatasetsHandler({
    env: ENV,
    manifestLoader: async () => {
      loadCalls += 1
      return SAMPLE_MANIFEST
    },
  })
  const req = () =>
    handler(
      new Request('https://example.test/api/datasets', {
        method: 'POST',
        headers: { authorization: `Bearer ${ACCESS_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ releaseId: '2026-12-30-r1', shardId: '0800-1000-000001' }),
      }),
    )
  const r1 = await req()
  const r2 = await req()
  assert.equal(r1.status, 200)
  assert.equal(r2.status, 200)
  assert.equal(loadCalls, 1)
})

test('datasets API proxies allowlisted shard bytes via GET action=shard with auth & secret safety', async () => {
  const payloadBytes = Buffer.alloc(SAMPLE_MANIFEST.shards[0].compressedBytes, 0x1f)
  const handler = createDatasetsHandler({
    env: ENV,
    manifestLoader: async () => SAMPLE_MANIFEST,
    fetchImpl: async () =>
      new Response(payloadBytes, {
        status: 200,
        headers: { 'content-type': 'application/gzip' },
      }),
  })
  const unauth = await handler(
    new Request('https://example.test/api/datasets?action=shard&releaseId=2026-12-30-r1&shardId=0800-1000-000001'),
  )
  assert.equal(unauth.status, 401)

  const badShard = await handler(
    new Request('https://example.test/api/datasets?action=shard&releaseId=2026-12-30-r1&shardId=unknown', {
      headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
    }),
  )
  assert.equal(badShard.status, 404)

  const ok = await handler(
    new Request('https://example.test/api/datasets?action=shard&releaseId=2026-12-30-r1&shardId=0800-1000-000001', {
      headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
    }),
  )
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('content-type'), 'application/gzip')
  assert.equal(ok.headers.get('x-gambit-shard-sha256'), SAMPLE_MANIFEST.shards[0].sha256)
  const body = Buffer.from(await ok.arrayBuffer())
  assert.equal(body.byteLength, payloadBytes.byteLength)
})

test('configureBucketCors sends signed S3 PutBucketCors XML with allowed origins and GET/HEAD', async () => {
  let capturedUrl = ''
  let capturedInit = null
  const res = await configureBucketCors({
    accountId: ENV.R2_ACCOUNT_ID,
    bucket: ENV.R2_BUCKET,
    accessKeyId: ENV.R2_ACCESS_KEY_ID,
    secretAccessKey: ENV.R2_SECRET_ACCESS_KEY,
    fetchImpl: async (url, init) => {
      capturedUrl = String(url)
      capturedInit = init
      return new Response('', { status: 200 })
    },
  })
  assert.equal(res.ok, true)
  assert.equal(capturedUrl, `https://${ENV.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${ENV.R2_BUCKET}?cors`)
  assert.equal(capturedInit.method, 'PUT')
  assert.ok(capturedInit.headers['content-md5'])
  assert.match(capturedInit.headers.authorization, /^AWS4-HMAC-SHA256 /)
  const xml = Buffer.from(capturedInit.body).toString('utf8')
  assert.ok(xml.includes('<AllowedOrigin>https://chess-learning-azure.vercel.app</AllowedOrigin>'))
  assert.ok(xml.includes('<AllowedMethod>GET</AllowedMethod>'))
  assert.ok(xml.includes('<AllowedMethod>HEAD</AllowedMethod>'))
})
