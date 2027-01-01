import { expect, test } from '@playwright/test'

test('GJ15-01: StatsView unseen count matches Training Unseen filter across regular and Survival/SRS puzzles', async ({
  page,
}) => {
  const now = Date.now()
  const nowIso = new Date(now).toISOString()

  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: 'u-v15', email: 'v15@example.com', displayName: 'V15 Tester' },
      }),
    }),
  )

  await page.route('**/api/progress', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        attempts: [
          {
            attemptId: 'att-v15-1',
            profileId: 'local',
            puzzleId: 'open-file-white',
            contentVersion: 'v1',
            sessionId: 'sess-v15',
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
        mistakes: [
          {
            id: 'm-v15-surv',
            fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
            bestMove: 'a1a8',
            source: 'puzzle',
            puzzleId: 'br-rw-0',
            intervalDays: 0,
            ease: 2.5,
            repetitions: 0,
            dueAt: now - 60_000,
            mastered: false,
            createdAt: now - 60_000,
            label: 'Back rank mate',
          },
        ],
        personalPuzzles: [],
        kv: {
          'gambit-challenge-history:v1': JSON.stringify([
            {
              id: 'run-v15',
              mode: 'survival',
              score: 0,
              strikes: 1,
              failedPuzzleIds: ['br-rw-0'],
              at: now,
            },
          ]),
        },
        syncedAt: nowIso,
      }),
    }),
  )

  await page.goto('/#/stats')
  await expect(page.locator('.sidebar-sync-label')).toContainText('PostgreSQL đã đồng bộ', { timeout: 10_000 })
  await expect(page.getByText(/Đã gặp: 2/)).toBeVisible({ timeout: 10_000 })

  const statText = await page.locator('.stat-card').filter({ hasText: 'Giải độc lập / Chưa gặp' }).locator('strong').textContent()
  const match = /(\d+)\s*\/\s*([\d.,]+)/.exec(statText ?? '')
  expect(match).not.toBeNull()
  const statsUnseen = Number((match?.[2] ?? '0').replace(/[.,]/g, ''))
  expect(Number(match?.[1])).toBe(1)

  await page.goto('/#/training')
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click()
  await page.getByRole('combobox').filter({ hasText: /Chưa từng gặp/ }).selectOption('unseen')
  await page.getByRole('button', { name: /Áp dụng/ }).click()

  await expect(page.getByText(`${statsUnseen} phù hợp`)).toBeVisible({ timeout: 10_000 })

  // Switching status filter directly must update active puzzle without lingering on wrong status
  await page.getByRole('button', { name: /^Bộ lọc( \(\d+\))?$/ }).click()
  await page.getByRole('combobox').filter({ hasText: /Đã làm sai/ }).selectOption('incorrect')
  await page.getByRole('button', { name: /Áp dụng/ }).click()
  await expect(page.getByText('1 phù hợp')).toBeVisible()
})

test('GJ15-02: Settings Data Ownership matrix declares IndexedDB as primary for games and /api/sync as manual backup', async ({
  page,
}) => {
  await page.goto('/#/settings')
  const gamesRow = page.locator('.ownership-table tbody tr').filter({ hasText: 'Ván đấu' })
  await expect(gamesRow).toContainText('IndexedDB (cục bộ, chính)')
  await expect(gamesRow).toContainText('/api/sync (sao lưu thủ công tùy chọn)')
  await expect(gamesRow).not.toContainText('PostgreSQL (/api/sync) + RAM phiên')
})
