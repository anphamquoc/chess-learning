import { expect, test } from '@playwright/test'

test('GJ14-01: Fool’s Mate full-game review classifies Qh4# as best (not blunder/SRS) and g4 as blunder', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: '2 người cùng máy' }).click()

  // Play 1. f3 e5 2. g4 Qh4#
  await page.getByRole('button', { name: /^Ô f2,/ }).click()
  await page.getByRole('button', { name: /^Ô f3,/ }).click()
  await page.getByRole('button', { name: /^Ô e7,/ }).click()
  await page.getByRole('button', { name: /^Ô e5,/ }).click()
  await page.getByRole('button', { name: /^Ô g2,/ }).click()
  await page.getByRole('button', { name: /^Ô g4,/ }).click()
  await page.getByRole('button', { name: /^Ô d8,/ }).click()
  await page.getByRole('button', { name: /^Ô h4,/ }).click()

  await expect(page.getByText(/Chiếu hết|Checkmate/i).first()).toBeVisible()

  await page.getByRole('button', { name: /Phân tích ván đấu|Phân tích/ }).first().click()
  await page.getByRole('button', { name: /Phân tích cả ván/ }).click()
  await expect(page.getByText(/Đã phân tích 4\/4 nước đi/)).toBeVisible({ timeout: 30_000 })

  // Move g4 (ply 2) must be blunder, while Qh4# (ply 3) must NOT be blunder/book
  await page.getByRole('tab', { name: 'Tất cả' }).click()
  await page.getByRole('button', { name: /^g4/ }).first().click()
  await expect(page.locator('.coach-card')).toContainText(/Lỗi nặng/)

  await page.getByRole('button', { name: /^Qh4#/ }).first().click()
  await expect(page.locator('.coach-card')).toContainText(/Tốt nhất/)
  await expect(page.locator('.coach-card')).not.toContainText(/Lỗi nặng|Khai cuộc sách/)

  // Verify SRS has g4 and does NOT have Qh4#
  await page.goto('/#/study')
  await expect(page.getByText(/g4 \(blunder\)/).first()).toBeVisible()
  await expect(page.getByText(/Qh4#/)).toHaveCount(0)
})

test('GJ14-02: Training hides stale solved puzzle board during delayed hydration and renders valid unseen puzzle', async ({
  page,
}) => {
  const nowIso = new Date().toISOString()

  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: 'u-v14-filter', email: 'v14@example.com', displayName: 'V14 Tester' },
      }),
    }),
  )

  await page.route('**/api/progress', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 650))
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        attempts: [
          {
            attemptId: 'att-v14-1',
            profileId: 'local',
            puzzleId: 'open-file-white',
            contentVersion: 'v1',
            sessionId: 'sess-v14',
            mode: 'rated',
            state: 'FINALIZED',
            outcome: 'SOLVED',
            startedAt: nowIso,
            finishedAt: nowIso,
            movesUci: ['a1a8'],
            wrongMoveCount: 0,
            hintCount: 0,
            solutionRevealed: false,
            independentFirstCorrect: true,
            ratingPolicyVersion: 'v2-independent-first',
            ratedEligible: true,
          },
        ],
        progress: {
          'open-file-white': {
            profileId: 'local',
            puzzleId: 'open-file-white',
            latestOutcome: 'SOLVED',
            everSolvedIndependently: true,
            attempts: 1,
            independentSolves: 1,
            assistedSolves: 0,
            failedAttempts: 0,
            masteryState: 'LEARNING',
            isFavorite: false,
            revision: 1,
          },
        },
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
          'gambit-active-puzzle:v1': 'open-file-white',
        },
        syncedAt: nowIso,
      }),
    })
  })

  await page.goto('/#/training')

  // During hydration, loading skeleton must replace the board completely
  await expect(page.getByText('Đang tải kho câu đố và tiến độ…')).toBeVisible()
  await expect(page.getByRole('button', { name: /Ô a1/ })).toHaveCount(0)
  await expect(page.getByText('Cột mở')).toHaveCount(0)
  await expect(page.getByText(/Ôn lại · Đã gặp trước đó/)).toHaveCount(0)

  // After hydration completes, a valid unseen curated puzzle renders without clicking Apply
  await expect(page.locator('.sidebar-sync-label')).toContainText('PostgreSQL đã đồng bộ', { timeout: 10_000 })
  await expect(page.getByText(/\d+ phù hợp/)).toBeVisible()
  await expect(page.getByText('Cột mở')).toHaveCount(0)
  await expect(page.getByText(/Ôn lại · Đã gặp trước đó/)).toHaveCount(0)
})

test('GJ14-03 & GJ14-04: Neutral PGN is excluded from personal win rate and Dashboard clarifies local vs manual backup', async ({
  page,
}) => {
  const neutralPgn = '[Event "Neutral"]\n[Result "1-0"]\n\n1. e4 e5 1-0'
  const personalPgn = '[Event "Mine"]\n[Result "1-0"]\n\n1. d4 d5 1-0'

  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Nhập PGN' }).click()
  await page.getByPlaceholder('Dán nội dung PGN tại đây…').fill(neutralPgn)
  await page.getByRole('button', { name: 'Nhập ván đấu' }).click()

  await page.goto('/#/dashboard')
  await expect(page.getByText(/1 hoàn thành · 0 đang chơi/)).toBeVisible()
  await expect(page.getByText(/0T · 0H · 0B \(1 trung lập\)/)).toBeVisible()
  await expect(page.getByText(/Lịch sử ván lưu cục bộ \(IndexedDB\)/)).toBeVisible()

  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Nhập PGN' }).click()
  await page.getByPlaceholder('Dán nội dung PGN tại đây…').fill(personalPgn)
  await page.getByLabel('Màu của bạn (tùy chọn)').selectOption('w')
  await page.getByRole('button', { name: 'Nhập ván đấu' }).click()

  await page.goto('/#/dashboard')
  await expect(page.getByText(/100%/)).toBeVisible()
  await expect(page.getByText(/1T · 0H · 0B \(1 trung lập\)/)).toBeVisible()
})
