import { expect, test } from '@playwright/test'

test('Free analysis separates Input FEN from live Current FEN, handles promotion/cancel/undo/flip, and clears FEN errors', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/#/review')
  await page.getByRole('tab', { name: 'Phân tích tự do' }).click()

  const fenInput = page.getByLabel('Nhập FEN')
  const currentFen = page.getByTestId('sandbox-current-fen')

  // Bad FEN shows specific reason WITHOUT engine Retry button, and clears on edit
  await fenInput.fill('bad fen')
  await page.getByRole('button', { name: 'Tải FEN' }).click()
  await expect(page.getByRole('alert').filter({ hasText: /FEN không hợp lệ:.*6 trường/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Thử lại' })).toHaveCount(0)

  await fenInput.fill('7k/P7/8/8/8/8/8/7K w - - 0 1')
  await expect(page.getByRole('alert').filter({ hasText: /FEN không hợp lệ/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Tải FEN' }).click()
  await expect(currentFen).toHaveText('7k/P7/8/8/8/8/8/7K w - - 0 1')

  // Move a7-a8 and cancel promotion dialog -> pawn stays on a7 and FEN unchanged
  await page.getByRole('button', { name: /Ô a7, tốt trắng/ }).click()
  await page.getByRole('button', { name: /Ô a8, trống/ }).click()
  await expect(page.getByRole('dialog', { name: 'Phong cấp tốt' })).toBeVisible()
  await page.getByRole('dialog', { name: 'Phong cấp tốt' }).getByRole('button', { name: 'Hủy' }).click()
  await expect(currentFen).toHaveText('7k/P7/8/8/8/8/8/7K w - - 0 1')
  await expect(page.getByRole('button', { name: /Ô a7, tốt trắng/ })).toBeVisible()

  // Move a7-a8 and promote to Knight -> Current FEN updates, Input FEN keeps loaded base FEN
  await page.getByRole('button', { name: /Ô a7, tốt trắng/ }).click()
  await page.getByRole('button', { name: /Ô a8, trống/ }).click()
  await page.getByRole('dialog', { name: 'Phong cấp tốt' }).getByRole('button', { name: /mã/i }).click()

  await expect(page.getByRole('button', { name: /Ô a8, mã trắng/ })).toBeVisible()
  await expect(currentFen).toHaveText('N6k/8/8/8/8/8/8/7K b - - 0 1')
  await expect(fenInput).toHaveValue('7k/P7/8/8/8/8/8/7K w - - 0 1')
  await expect(page.getByText('Hòa cờ (không đủ lực lượng).')).toBeVisible()

  // Flipping the board must NOT change FEN
  await page.getByRole('button', { name: 'Lật bàn' }).click()
  await expect(currentFen).toHaveText('N6k/8/8/8/8/8/8/7K b - - 0 1')

  // Copy current FEN copies the post-promotion position
  await page.getByRole('button', { name: 'Copy FEN hiện tại' }).click()
  await expect(page.getByRole('button', { name: 'Copy FEN hiện tại' })).toContainText('Đã sao chép')
  const clipboardText = await page.evaluate(() => navigator.clipboard.readText())
  expect(clipboardText).toBe('N6k/8/8/8/8/8/8/7K b - - 0 1')

  // Undo restores pawn on a7 and initial FEN
  await page.getByRole('button', { name: 'Đi lại' }).click()
  await expect(page.getByRole('button', { name: /Ô a7, tốt trắng/ })).toBeVisible()
  await expect(currentFen).toHaveText('7k/P7/8/8/8/8/8/7K w - - 0 1')
})

test('Review clarifies engine selector scope, cached result depth/PV mismatch, and formats negative mate scores', async ({
  page,
}) => {
  const now = Date.now()
  const gameId = 'game-v12-review'
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  const sig = `${startFen} e2e4`

  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: 'u-v12', email: 'v12@example.com', displayName: 'V12 Tester' },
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
        kv: {
          [`gambit-review:v1:${gameId}:0`]: JSON.stringify({
            signature: sig,
            recordedAt: now,
            loss: 0,
            review: {
              before: {
                bestMove: 'e2e4',
                depth: 9,
                score: { kind: 'mate', value: -3 },
                pv: ['e2e4', 'e7e5'],
                engine: 'Stockfish.js 19.0.2 lite single-thread',
              },
              after: null,
            },
          }),
        },
        syncedAt: new Date(now).toISOString(),
      }),
    }),
  )

  await page.goto('/#/history')
  await expect(page.locator('.sidebar-sync-label')).toContainText('PostgreSQL đã đồng bộ', { timeout: 10_000 })

  // Seed a game with matching id into IndexedDB so the cached D9/PV1 review loads immediately
  await page.evaluate(
    async ({ id, ts }) => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('personal-chess', 1)
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains('games')) {
            req.result.createObjectStore('games', { keyPath: 'id' })
          }
        }
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('games', 'readwrite')
          tx.objectStore('games').put({
            id,
            mode: 'local',
            moves: [
              { from: 'e2', to: 'e4' },
              { from: 'e7', to: 'e6' },
            ],
            createdAt: ts,
            updatedAt: ts,
          })
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      })
    },
    { id: gameId, ts: now },
  )

  await page.reload()
  await expect(page.locator('.sidebar-sync-label')).toContainText('PostgreSQL đã đồng bộ', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Phân tích', exact: true }).first().click()

  // Ensure selector scope hint and cached result vs selector mismatch are both visible
  await expect(page.getByText(/Áp dụng cho "Phân tích thế cờ".*PV1/)).toBeVisible()
  await expect(
    page.getByText(/Kết quả đang xem: Stockfish\.js 19\.0\.2 · D9 · PV1 \(đang chọn: D8 · PV3\)/),
  ).toBeVisible()

  // Negative mate score must render as -M3, never M-3
  await expect(page.locator('.eval-bar')).toContainText('-M3')
  await expect(page.locator('.eval-bar')).not.toContainText('M-3')
})

test('Endgame self-mark stays separate from verified completions and Black responds to Qe5+', async ({ page }) => {
  await page.goto('/#/study')
  await page.getByRole('tab', { name: /Tàn cuộc/ }).click()
  await page.getByRole('button', { name: /Chiếu hết Vua \+ Hậu/ }).click()

  await page.getByRole('button', { name: 'Tự đánh dấu đã ôn' }).click()
  await expect(page.getByText('0 xác thực · 1 tự đánh dấu')).toBeVisible()
  await expect(page.getByText(/Mới tự đánh dấu đã ôn — không tính vào điểm kỹ năng/)).toBeVisible()

  // Move Qe2-e5+ and confirm Black king responds automatically
  await page.getByRole('button', { name: /Ô e2, hậu trắng/ }).click()
  await page.getByRole('button', { name: /Ô e5, trống/ }).click()
  await expect(page.getByRole('button', { name: /Ô e8, trống/ })).toBeVisible({ timeout: 5_000 })
})

test('History PGN import and status filters work for ongoing and finished games', async ({ page }) => {
  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Nhập PGN' }).click()
  await page
    .getByPlaceholder('Dán nội dung PGN tại đây…')
    .fill('[Event "Fools Mate"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1')
  await page.getByRole('button', { name: 'Nhập ván đấu' }).click()

  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Nhập PGN' }).click()
  await page.getByPlaceholder('Dán nội dung PGN tại đây…').fill('[Event "Active Game"]\n\n1. e4 e6 *')
  await page.getByRole('button', { name: 'Nhập ván đấu' }).click()

  await page.goto('/#/history')
  await expect(page.getByText('2/2')).toBeVisible()
  await page.getByRole('button', { name: 'Đang chơi' }).click()
  await expect(page.getByText('1/2')).toBeVisible()
  await page.getByRole('button', { name: 'Thắng' }).click()
  await expect(page.getByText('0/2')).toBeVisible()
})
