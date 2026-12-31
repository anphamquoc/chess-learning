import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

function square(page: Page, name: string) {
  return page.getByRole('button', { name: new RegExp(`^Ô ${name},`) })
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

async function makeGzipShard(rows: unknown[]) {
  const jsonl = `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`
  const encoded = new TextEncoder().encode(jsonl)
  const stream = new CompressionStream('gzip')
  const writer = stream.writable.getWriter()
  const writePromise = writer.write(encoded).then(() => writer.close())
  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.byteLength
  }
  await writePromise
  const compressed = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    compressed.set(chunk, offset)
    offset += chunk.byteLength
  }
  const sha256 = await sha256Hex(compressed)
  return { compressed, decodedBytes: encoded.byteLength, sha256 }
}

test('R2 auto-stream falls back to same-origin proxy on CORS error, retries failed Starter pack, persists after reload, and works offline', async ({
  context,
  page,
}) => {
  const autoRows = Array.from({ length: 20 }, (_, i) => ({
    id: `lichess:e2e-auto-${i + 1}`,
    title: `Lichess #auto${i + 1}`,
    theme: 'backRankMate',
    themes: ['backRankMate', 'mateIn1'],
    fen: '6k1/5ppp/8/8/8/8/R5PP/6K1 w - - 0 1',
    line: ['a2a8'],
    rating: 1180 + i,
    goal: 'mate',
  }))
  const starterRow = {
    id: 'lichess:e2e-starter-1',
    title: 'Lichess #starter1',
    theme: 'fork',
    themes: ['fork'],
    fen: '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1',
    line: ['e4f6'],
    rating: 1650,
    goal: 'move',
  }
  const autoShard = await makeGzipShard(autoRows)
  const starterShard = await makeGzipShard([starterRow])

  const manifest = {
    schemaVersion: 1,
    releaseId: 'e2e-r1',
    sourceSnapshot: '2026-12-31',
    source: 'lichess',
    license: 'CC0-1.0',
    codec: 'gzip-jsonl',
    totalUnique: autoRows.length + 1,
    totalCompressedBytes: autoShard.compressed.byteLength + starterShard.compressed.byteLength,
    totalDecodedBytes: autoShard.decodedBytes + starterShard.decodedBytes,
    shardCount: 2,
    shards: [
      {
        id: 'auto-shard-1',
        objectKey: 'puzzles/e2e-r1/rating-1000-1400/auto.jsonl.gz',
        ratingMinInclusive: 1000,
        ratingMaxExclusive: 1400,
        count: autoRows.length,
        compressedBytes: autoShard.compressed.byteLength,
        decodedBytes: autoShard.decodedBytes,
        sha256: autoShard.sha256,
        themeIds: ['backRankMate', 'mateIn1'],
      },
      {
        id: 'starter-shard-1',
        objectKey: 'puzzles/e2e-r1/rating-1600-1800/starter.jsonl.gz',
        ratingMinInclusive: 1600,
        ratingMaxExclusive: 1800,
        count: 1,
        compressedBytes: starterShard.compressed.byteLength,
        decodedBytes: starterShard.decodedBytes,
        sha256: starterShard.sha256,
        themeIds: ['fork'],
      },
    ],
    packs: [
      {
        id: 'starter',
        label: 'Starter Pack',
        shardIds: ['starter-shard-1'],
        uniqueCount: 1,
        compressedBytes: starterShard.compressed.byteLength,
        decodedBytes: starterShard.decodedBytes,
      },
    ],
  }

  let failStarterRemaining = 3
  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: 'u-e2e', email: 'e2e@example.com', displayName: 'E2E Tester' },
      }),
    }),
  )
  await page.route('**/api/progress', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          attempts: [],
          progress: {},
          ratingLedger: {},
          mistakes: [],
          personalPuzzles: [],
          kv: {},
          syncedAt: new Date().toISOString(),
        }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true }),
    })
  })
  await page.route('**/api/datasets?action=manifest', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ manifest }),
    }),
  )
  await page.route('**/api/datasets', (route) => {
    if (route.request().method() === 'POST') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ url: 'https://blocked-r2.invalid/shard.jsonl.gz' }),
      })
    }
    return route.continue()
  })
  await page.route('https://blocked-r2.invalid/**', (route) => route.abort('failed'))
  await page.route('**/api/datasets?action=shard**', (route) => {
    const reqUrl = new URL(route.request().url())
    const shardId = reqUrl.searchParams.get('shardId')
    if (shardId === 'auto-shard-1') {
      return route.fulfill({
        status: 200,
        contentType: 'application/gzip',
        body: Buffer.from(autoShard.compressed),
      })
    }
    if (shardId === 'starter-shard-1') {
      if (failStarterRemaining > 0) {
        failStarterRemaining -= 1
        return route.fulfill({ status: 502, body: 'temporary error' })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/gzip',
        body: Buffer.from(starterShard.compressed),
      })
    }
    return route.fulfill({ status: 404, body: 'not found' })
  })

  await page.goto('/#/training')
  await expect(page.getByText(/R2 đã cache/)).toBeVisible({ timeout: 15_000 })

  await page.getByRole('button', { name: 'Kho câu đố' }).click()
  await page.getByRole('tab', { name: 'Gói dữ liệu' }).click()
  await page.getByRole('button', { name: 'Kiểm tra manifest' }).click()
  await expect(page.getByText('Starter Pack')).toBeVisible()

  await page.getByRole('button', { name: 'Tải gói' }).click()
  await expect(page.getByText(/Lỗi tải/).first()).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Thử lại shard lỗi' }).click()
  await expect(page.getByText(/Starter Pack.*Sẵn sàng|Sẵn sàng/).first()).toBeVisible({ timeout: 10_000 })

  await page.reload()
  await page.getByRole('button', { name: 'Kho câu đố' }).click()
  await expect(page.getByText(/Starter Pack/).first()).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText(/Sẵn sàng/).first()).toBeVisible()

  // Switch offline and confirm cached R2 puzzles remain available
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Đóng', exact: true }).click()
  await expect(page.getByText(/R2 đã cache/)).toBeVisible()
  await context.setOffline(false)
})

test('daily puzzle counter stays consistent across Training and Dashboard', async ({ page }) => {
  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ authenticated: false, user: null }),
    }),
  )

  await page.goto('/#/training')
  await expect(page.getByText('0/3 câu duy nhất hôm nay (0 lượt)').first()).toBeVisible()

  // Try standard back-rank / curated mate moves until solved cleanly on the initial puzzle
  await page.getByRole('button', { name: 'Chủ đề:' }).click()
  await page.getByRole('checkbox', { name: /Hàng cuối|Back rank/i }).first().check()
  await page.getByRole('button', { name: /Áp dụng/i }).click()

  await square(page, 'a1').click()
  await square(page, 'a8').click()
  await expect(page.getByText('Hoàn thành · Chính xác!')).toBeVisible({ timeout: 8_000 })
  await expect(page.getByText('1/3 câu duy nhất hôm nay (1 lượt)').first()).toBeVisible()

  await page.getByRole('button', { name: 'Tổng quan' }).click()
  await expect(page.getByText('1/3 câu duy nhất hôm nay (1 lượt)').first()).toBeVisible()
})
