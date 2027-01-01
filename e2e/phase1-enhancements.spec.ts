import { expect, test } from '@playwright/test'

test('Phase 1 (GJ-ENH-01..04): Critical Moments, progressive Retry hints, Personal SRS deck with delete-detach, and isolated Practice mode', async ({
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

  await page.getByRole('button', { name: /Phân tích ván đấu|Phân tích/ }).first().click()
  await page.getByRole('button', { name: /Phân tích cả ván/ }).click()
  await expect(page.getByText(/Đã phân tích 4\/4 nước đi/)).toBeVisible({ timeout: 30_000 })

  // GJ-ENH-01: Highlights tab shows 2.g4 blunder card (never Qh4#) with engine depth metadata
  await expect(page.getByRole('tab', { name: /Điểm nhấn \(\d+\)/ })).toHaveAttribute('aria-selected', 'true')
  const g4Card = page.locator('.coach-card').filter({ hasText: '2.g4' }).first()
  await expect(g4Card).toContainText(/Lỗi nặng/)
  await expect(g4Card).toContainText(/D\d+/)
  await expect(page.locator('.coach-card').filter({ hasText: 'Qh4#' })).toHaveCount(0)

  // GJ-ENH-02: Retry progressive hint ladder (1/3 -> 2/3 -> 3/3) and clean exit
  await g4Card.getByRole('button', { name: 'Thử lại' }).click()
  await expect(page.getByRole('region', { name: 'Engine analysis' })).toHaveCount(0)
  await expect(page.locator('.coach-card')).toHaveCount(0)
  await expect(page.getByRole('tablist', { name: 'Chế độ xem nước đi' })).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('region', { name: 'Engine analysis' })).toHaveCount(0)
  await expect(page.locator('.coach-card')).toHaveCount(0)
  await page.getByRole('button', { name: /Gợi ý \(0\/3\)/ }).click()
  await expect(page.getByRole('status').filter({ hasText: /Gợi ý 1\/3/ })).toBeVisible()
  await page.getByRole('button', { name: /Gợi ý \(1\/3\)/ }).click()
  await expect(page.getByRole('status').filter({ hasText: /Gợi ý 2\/3/ })).toBeVisible()
  await page.getByRole('button', { name: /Gợi ý \(2\/3\)/ }).click()
  await expect(page.getByRole('status').filter({ hasText: /Gợi ý 3\/3/ })).toBeVisible()
  await page.getByRole('button', { name: 'Thoát thử lại' }).click()

  // GJ-ENH-04: Practice from critical moment launches isolated Practice mode
  await g4Card.getByRole('button', { name: 'Luyện thế' }).click()
  await expect(page.getByText('Chế độ luyện tập')).toBeVisible()
  await expect(page.getByText(/không tính W\/D\/L chính thức/)).toBeVisible()

  // GJ-ENH-03: Dashboard shows personal mistakes due count; StudyHub filters "Ván của tôi"
  await page.goto('/#/dashboard')
  await expect(page.getByText(/Lỗi từ ván của mình: 1 đến hạn/)).toBeVisible()
  await expect(page.getByText(/0T · 0H · 0B/)).toBeVisible()

  await page.goto('/#/study')
  await page.getByRole('button', { name: /Ván của tôi \(1\)/ }).click()
  await expect(page.locator('h2').filter({ hasText: /g4 \(blunder\)/ })).toBeVisible()
  await expect(page.locator('.badge').filter({ hasText: 'Ván của tôi' })).toBeVisible()

  // Deleting source game preserves SRS drill snapshot when choosing "Xóa (giữ 1 SRS)"
  await page.goto('/#/history')
  await expect(page.locator('.game-row').filter({ hasText: 'Luyện tập' })).toBeVisible()
  const sourceRow = page.locator('.game-row').filter({ hasText: '2 người' }).first()
  await sourceRow.getByRole('button', { name: 'Xóa', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Xóa (giữ 1 SRS)' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Xóa cả SRS' })).toBeVisible()
  await page.getByRole('button', { name: 'Xóa (giữ 1 SRS)' }).click()

  await page.goto('/#/study')
  await page.getByRole('button', { name: /Ván của tôi \(1\)/ }).click()
  await expect(page.getByText(/bản chụp độc lập/)).toBeVisible()
})
