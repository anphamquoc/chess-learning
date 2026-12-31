import { expect, test } from '@playwright/test'

test('Notebook shows loading state during delayed auth/progress hydration without empty flash', async ({ page }) => {
  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: 'u-v11-notes', email: 'v11@example.com', displayName: 'V11 Tester' },
      }),
    }),
  )

  await page.route('**/api/progress', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700))
    const now = Date.now()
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
          'gambit-notes:v1:note-1': JSON.stringify({
            id: 'note-1',
            title: 'QA v11 - test đồng bộ',
            body: 'Nội dung ghi chú số 1',
            tags: ['qa'],
            favorite: false,
            updatedAt: now,
          }),
          'gambit-notes:v1:note-2': JSON.stringify({
            id: 'note-2',
            title: 'QA v11 - lần hai',
            body: 'Nội dung ghi chú số 2',
            tags: ['qa'],
            favorite: false,
            updatedAt: now - 1000,
          }),
        },
        syncedAt: new Date(now).toISOString(),
      }),
    })
  })

  await page.goto('/#/notebook')

  // During hydration, loading state must show instead of false empty state
  await expect(page.getByText('Đang tải ghi chú…').first()).toBeVisible()
  await expect(page.getByText('Chưa có ghi chú nào.')).toHaveCount(0)

  // Notes must appear automatically once hydration completes without navigating away
  await expect(page.getByText('QA v11 - test đồng bộ')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('QA v11 - lần hai')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('Chưa có ghi chú nào.')).toHaveCount(0)
})

test('Training honors restored Unseen + Curated filters immediately after reload', async ({ page }) => {
  const nowIso = new Date().toISOString()

  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: 'u-v11-filter', email: 'v11-filter@example.com', displayName: 'V11 Filter' },
      }),
    }),
  )

  await page.route('**/api/progress', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400))
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        attempts: [
          {
            attemptId: 'att-open-1',
            profileId: 'local',
            puzzleId: 'open-file-white',
            contentVersion: 'v1',
            sessionId: 'sess-1',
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
          {
            attemptId: 'att-open-2',
            profileId: 'local',
            puzzleId: 'open-file-white',
            contentVersion: 'v1',
            sessionId: 'sess-2',
            mode: 'rated',
            state: 'FINALIZED',
            outcome: 'FAILED',
            startedAt: nowIso,
            finishedAt: nowIso,
            movesUci: ['a1a2'],
            wrongMoveCount: 1,
            hintCount: 0,
            solutionRevealed: false,
            independentFirstCorrect: false,
            ratingPolicyVersion: 'v2-independent-first',
            ratedEligible: true,
          },
        ],
        progress: {
          'open-file-white': {
            profileId: 'local',
            puzzleId: 'open-file-white',
            latestOutcome: 'FAILED',
            everSolvedIndependently: true,
            attempts: 2,
            independentSolves: 1,
            assistedSolves: 0,
            failedAttempts: 1,
            masteryState: 'LEARNING',
            isFavorite: false,
            revision: 2,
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

  // While hydrating, toolbar must show loading instead of a transient match count
  await expect(page.getByText('Đang tải…').first()).toBeVisible()

  // Once hydrated, previously attempted puzzle (open-file-white / "The open file") must NOT be displayed
  await expect(page.locator('.sidebar-sync-label')).toContainText('PostgreSQL đã đồng bộ', { timeout: 10_000 })
  await expect(page.getByText(/Ôn lại · Đã gặp trước đó/)).toHaveCount(0)
  await expect(page.getByText('The open file')).toHaveCount(0)
  await expect(page.getByText('Cột mở')).toHaveCount(0)

  // Verify the saved filter really is active without pressing Apply
  await expect(page.getByText(/\d+ phù hợp/)).toBeVisible()
})

test('StudyHub SRS Hint and Reveal expose accessible status text with coordinates', async ({ page }) => {
  await page.goto('/#/study')
  await page.getByRole('button', { name: 'Nạp 10 thế cờ kinh điển' }).click()

  await page.getByRole('button', { name: 'Gợi ý' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: /Gợi ý: chú ý quân cờ tại ô [a-h][1-8]\./ }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Xem đáp án' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: /Đáp án: [a-h][1-8] → [a-h][1-8]/ }),
  ).toBeVisible()
})
