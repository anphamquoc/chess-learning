import { expect, test } from '@playwright/test'

test('Unseen filter excludes puzzles missed in Survival and due in SRS', async ({ page }) => {
  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: 'u-v10', email: 'v10@example.com', displayName: 'V10 Tester' },
      }),
    }),
  )
  await page.route('**/api/progress', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        attempts: [],
        progress: {},
        ratingLedger: {},
        mistakes: [
          {
            id: 'm-survival-1',
            fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
            bestMove: 'a1a8',
            source: 'puzzle',
            puzzleId: 'open-file-white',
            intervalDays: 0,
            ease: 2.5,
            repetitions: 0,
            dueAt: Date.now() - 60_000,
            mastered: false,
            createdAt: Date.now() - 60_000,
            label: 'The open file',
          },
        ],
        personalPuzzles: [],
        kv: {},
        syncedAt: new Date().toISOString(),
      }),
    }),
  )

  await page.goto('/#/training')
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click()
  await expect(page.getByRole('option', { name: /Đã làm sai \(1\)/ })).toBeAttached()
  await page.getByRole('combobox').filter({ hasText: /Chưa từng gặp/ }).selectOption('unseen')
  await page.getByRole('button', { name: /Áp dụng/ }).click()

  // The missed Survival/SRS puzzle must NOT be selected under Unseen
  await expect(page.getByText('Ôn lại · Đến hạn SRS')).toHaveCount(0)
})

test('PositionEditor exposes full piece/empty accessible names, Flip/Copy FEN labels, and clears FEN errors on edit', async ({
  page,
}) => {
  await page.goto('/#/editor')
  await expect(page.getByRole('button', { name: 'Ô a1, xe trắng' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ô a5, trống' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Chọn hậu trắng' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Xóa quân' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Lật bàn' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sao chép FEN' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy PGN' })).toHaveCount(0)

  const fenInput = page.getByRole('textbox', { name: 'FEN' })
  await fenInput.fill('invalid fen')
  await page.getByRole('button', { name: 'Tải FEN' }).click()
  await expect(page.getByText(/FEN không hợp lệ/)).toBeVisible()

  await fenInput.fill('7k/P7/8/8/8/8/8/7K w - - 0 1')
  await expect(page.getByText(/FEN không hợp lệ/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Tải FEN' }).click()
  await expect(page.getByRole('button', { name: 'Ô a7, tốt trắng' })).toBeVisible()
})

test('Repertoire shows accurate PostgreSQL sync message and accessible Flip button', async ({ page }) => {
  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: 'u-rep', email: 'rep@example.com', displayName: 'Rep Tester' },
      }),
    }),
  )
  await page.route('**/api/progress', (route) =>
    route.fulfill({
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
    }),
  )

  await page.goto('/#/repertoire')
  await expect(page.locator('.sidebar-sync-label')).toContainText('PostgreSQL đã đồng bộ', { timeout: 10_000 })
  await page.getByRole('searchbox').first().fill('Sicilian')
  await page.getByRole('button', { name: /B20 · Sicilian Defense/ }).first().click()
  await expect(page.getByRole('button', { name: 'Lật bàn' })).toBeVisible()
  await page.getByRole('button', { name: /Lưu vào Sổ tay|Lưu biến/ }).first().click()
  await expect(page.getByText(/Đã lưu biến khai cuộc & đồng bộ PostgreSQL/)).toBeVisible()
})
