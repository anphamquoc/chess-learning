import { expect, test } from '@playwright/test'

test('GJ19-01: Black-start custom FEN attributes Qh4# to Black on move 2 in Play, Analysis, and accuracy', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const fenPgn = [
    '[Event "QA v19 Black Start"]',
    '[White "Player"]',
    '[Black "Stockfish (1400)"]',
    '[Result "0-1"]',
    '[SetUp "1"]',
    '[FEN "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2"]',
    '',
    '2... Qh4# 0-1',
  ].join('\n')

  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Nhập PGN' }).click()
  await page.getByPlaceholder('Dán nội dung PGN tại đây…').fill(fenPgn)
  await page.getByRole('button', { name: 'Nhập ván đấu' }).click()

  // Navigate back to History and verify Copy PGN stays intact
  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Copy PGN' }).first().click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('[SetUp "1"]')
  expect(copied).toContain('[FEN "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2"]')
  expect(copied).toContain('Qh4#')
  expect(copied.trim().endsWith('0-1')).toBe(true)

  // Play view move table: row header 2., White cell empty, Black cell Qh4#
  await page.getByRole('button', { name: 'Mở', exact: true }).first().click()
  const playRow = page.locator('.moves-table tbody tr').first()
  await expect(playRow.locator('th')).toHaveText('2.')
  await expect(playRow.locator('td').nth(0)).toHaveText('')
  await expect(playRow.locator('td').nth(1)).toContainText('Qh4#')

  // Analysis view move table & per-color accuracy
  await page.getByRole('button', { name: /Phân tích ván đấu|Phân tích/ }).first().click()
  await page.getByRole('tab', { name: 'Tất cả' }).click()
  const reviewRow = page.locator('.moves-table tbody tr').first()
  await expect(reviewRow.locator('th')).toHaveText('2.')
  await expect(reviewRow.locator('td').nth(0)).toHaveText('')
  await expect(reviewRow.locator('td').nth(1)).toContainText('Qh4#')

  await page.getByRole('button', { name: /Phân tích cả ván/ }).click()
  await expect(page.getByText(/Đã phân tích 1\/1 nước đi/)).toBeVisible({ timeout: 25_000 })

  const accBoxes = page.locator('.accuracy-pair .accuracy-box')
  await expect(accBoxes.nth(0).locator('strong')).toHaveText('—')
  await expect(accBoxes.nth(0)).toHaveAttribute('title', /hiện có 0/)
  await expect(accBoxes.nth(1).locator('strong')).toHaveText('100%')
  await expect(accBoxes.nth(1)).toHaveAttribute('title', /hiện có 1/)
  await expect(page.locator('.coach-card')).toContainText(/Tốt nhất/)
})

test('GJ16-02: Durable pending KV preserves newly applied filter across rapid reload even when server GET is stale', async ({
  page,
}) => {
  let postSucceeded = false
  let postCount = 0
  let failPost = true
  let activeUser = 'u-v19-a'
  let allowPostAfterReload = false

  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: activeUser, email: `${activeUser}@example.com`, displayName: activeUser },
      }),
    }),
  )

  await page.route('**/api/progress', async (route) => {
    if (route.request().method() === 'POST') {
      postCount += 1
      if (failPost || (allowPostAfterReload && postCount <= 1)) {
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'busy' }) })
        return
      }
      postSucceeded = true
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) })
      return
    }
    // Always return stale Curated + Unseen snapshot from server
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        attempts: [],
        progress: {},
        ratingLedger: {},
        mistakes: [],
        personalPuzzles: [],
        kv: {
          'gambit-training-filters:v2': JSON.stringify({
            rating: { kind: 'adaptive' },
            themeIds: [],
            themeMatch: 'any',
            status: 'unseen',
            lengthFilter: 'all',
            sourceFilter: 'curated',
          }),
        },
        syncedAt: new Date().toISOString(),
      }),
    })
  })

  await page.goto('/#/training')
  await expect(page.getByRole('button', { name: 'Bộ lọc (2)' })).toBeVisible({ timeout: 10_000 })

  // Change source from Curated -> All sources while POST fails (simulating reload before server commits)
  await page.getByRole('button', { name: 'Bộ lọc (2)' }).click()
  await page.getByRole('combobox').filter({ hasText: /Tất cả nguồn/ }).selectOption('all')
  await page.getByRole('button', { name: /Áp dụng/ }).click()
  await expect(page.getByRole('button', { name: 'Bộ lọc (1)' })).toBeVisible()

  // Allow IndexedDB outbox write to settle (~80ms), then reload with server STILL returning stale Curated
  await page.waitForTimeout(80)
  await page.reload()

  // Pending durable change must win over stale server GET
  await expect(page.getByRole('button', { name: 'Bộ lọc (1)' })).toBeVisible({ timeout: 10_000 })

  // Once backend recovers, the reconciled durable filter auto-flushes to server
  failPost = false
  allowPostAfterReload = true
  await page.reload()
  await expect(page.getByRole('button', { name: 'Bộ lọc (1)' })).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => postSucceeded, { timeout: 10_000 }).toBe(true)

  // Account isolation check: different user must NOT inherit user A's pending filter
  failPost = true
  await page.getByRole('button', { name: 'Bộ lọc (1)' }).click()
  await page.getByRole('combobox').filter({ hasText: /Tất cả nguồn/ }).selectOption('lichess')
  await page.getByRole('button', { name: /Áp dụng/ }).click()
  await page.waitForTimeout(80)

  activeUser = 'u-v19-b'
  await page.reload()
  await expect(page.getByRole('button', { name: 'Bộ lọc (2)' })).toBeVisible({ timeout: 10_000 })
})
