import { expect, test } from '@playwright/test'

test('GJ16-01: PositionEditor clears castling rights when clearing board and rejects missing-rook castling FENs', async ({
  page,
}) => {
  await page.goto('/#/editor')

  // Clear board -> place two kings -> castling field must be '-' (never KQkq)
  await page.getByRole('button', { name: 'Xóa trống' }).click()
  await page.getByRole('button', { name: 'Chọn vua trắng' }).click()
  await page.getByRole('button', { name: 'Ô e1, trống' }).click()
  await page.getByRole('button', { name: 'Chọn vua đen' }).click()
  await page.getByRole('button', { name: 'Ô e8, trống' }).click()

  await expect(page.getByText('4k3/8/8/8/8/8/8/4K3 w - - 0 1')).toBeVisible()
  await expect(page.getByRole('button', { name: 'K', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Q', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'k', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'q', exact: true })).toBeDisabled()

  // Reject impossible missing-rook castling FEN and preserve previous valid state
  const fenInput = page.getByRole('textbox', { name: 'FEN' })
  await fenInput.fill('4k3/8/8/8/8/8/4P3/4K3 w KQkq - 0 1')
  await page.getByRole('button', { name: 'Tải FEN' }).click()
  await expect(page.getByText(/quyền nhập thành.*K, Q, k, q/i)).toBeVisible()
  await expect(page.getByText('4k3/8/8/8/8/8/8/4K3 w - - 0 1')).toBeVisible()

  // Accept valid castling FEN with White rook on h1 and verify e1->g1 in Free Analysis
  await fenInput.fill('4k3/8/8/8/8/8/4P3/4K2R w K - 0 1')
  await page.getByRole('button', { name: 'Tải FEN' }).click()
  await page.getByRole('button', { name: 'Phân tích thế cờ' }).click()

  await page.getByRole('button', { name: /^Ô e1,/ }).click()
  await page.getByRole('button', { name: /^Ô g1,/ }).click()
  await expect(page.getByTestId('sandbox-current-fen')).toHaveText('4k3/8/8/8/8/8/4P3/5RK1 b - - 1 1')
})

test('GJ16-01: Free Analysis rejects missing-rook castling FEN and preserves prior position', async ({
  page,
}) => {
  await page.goto('/#/review')
  await page.getByRole('tab', { name: 'Phân tích tự do' }).click()

  const fenInput = page.getByPlaceholder('FEN…')
  await fenInput.fill('4k3/8/8/8/8/8/4P3/4K3 w KQkq - 0 1')
  await page.getByRole('button', { name: 'Tải FEN' }).click()

  await expect(page.getByRole('alert')).toContainText(/quyền nhập thành/i)
  await expect(page.getByTestId('sandbox-current-fen')).not.toHaveText('4k3/8/8/8/8/8/4P3/4K3 w KQkq - 0 1')
})

test('GJ16-02 & build marker: Filter changes flush progress sync immediately and Settings displays build ID', async ({
  page,
}) => {
  let postedFilter = false

  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: 'u-v16', email: 'v16@example.com', displayName: 'V16 Tester' },
      }),
    }),
  )

  await page.route('**/api/progress', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as { setKv?: Record<string, string> }
      if (body?.setKv?.['gambit-training-filters:v2']?.includes('"unseen"')) {
        postedFilter = true
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      })
      return
    }
    await route.fulfill({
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
  })

  await page.goto('/#/training')
  await expect(page.locator('.sidebar-sync-label')).toContainText('PostgreSQL đã đồng bộ', { timeout: 10_000 })

  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click()
  await page.getByRole('combobox').filter({ hasText: /Chưa từng gặp/ }).selectOption('unseen')
  await page.getByRole('button', { name: /Áp dụng/ }).click()

  // Must POST immediately without waiting for debounce
  await expect.poll(() => postedFilter, { timeout: 250 }).toBe(true)

  // Settings displays safe build identifier
  await page.goto('/#/settings')
  await expect(page.getByTestId('app-build-id')).toContainText(/Phiên bản build: [0-9a-f]{7}|Phiên bản build: dev/i)
})
