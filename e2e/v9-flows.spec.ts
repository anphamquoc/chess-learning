import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

function square(page: Page, name: string) {
  return page.getByRole('button', { name: new RegExp(`^Ô ${name},`) })
}

test('Survival run saves history and Stats displays 4 distinct labeled high-score cards', async ({ page }) => {
  await page.goto('/#/training')
  await page.getByRole('tab', { name: 'Survival' }).click()
  await page.getByRole('button', { name: 'Bắt đầu' }).click()

  // Verify leave-mid-run warning and Stop button are visible
  await expect(page.getByText(/hủy lượt đang chạy/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Dừng lượt' })).toBeVisible()
  await page.getByRole('button', { name: 'Dừng lượt' }).click()

  await expect(page.getByText('Lịch sử lượt gần đây')).toBeVisible()
  await expect(page.getByText(/Survival/).first()).toBeVisible()

  await page.getByRole('button', { name: 'Thống kê' }).click()
  await expect(page.locator('[data-high-score-mode="rush3"]')).toContainText('Rush 3 phút')
  await expect(page.locator('[data-high-score-mode="rush5"]')).toContainText('Rush 5 phút')
  await expect(page.locator('[data-high-score-mode="survival"]')).toContainText('Survival')
  await expect(page.locator('[data-high-score-mode="streak"]')).toContainText('Chuỗi thắng')
  await expect(page.getByText(/không gồm Rush\/Survival\/Streak|Chiến thuật \(Câu đố thường\)/)).toBeVisible()
})

test('SRS clarifies self-rating vs move verification, supports Reveal Answer, and reports scheduled interval', async ({
  page,
}) => {
  await page.goto('/#/study')
  await page.getByRole('button', { name: 'Nạp 10 thế cờ kinh điển' }).click()

  await expect(page.getByText('Chưa giải')).toBeVisible()
  await expect(page.getByText(/Tự đánh giá lịch ôn/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Xem đáp án' })).toBeVisible()

  await page.getByRole('button', { name: 'Xem đáp án' }).click()
  await expect(page.getByText('Đã xem đáp án')).toBeVisible()

  await page.getByRole('button', { name: 'Tốt', exact: true }).click()
  await expect(page.getByText(/Đã hẹn ôn lại sau 1 ngày \(tự đánh giá\)/)).toBeVisible()
})

test('Bot play clarifies Undo tooltip, shows SAN in Hint, and clarifies IndexedDB save scope', async ({ page }) => {
  test.setTimeout(45_000)
  await page.goto('/')
  await page.getByRole('button', { name: 'Đấu Bot ~1400' }).first().click()
  await square(page, 'e2').click()
  await square(page, 'e4').click()

  await expect(page.getByText('Trắng đi', { exact: true })).toBeVisible({ timeout: 25_000 })
  await expect(page.getByRole('button', { name: 'Đi lại' })).toHaveAttribute('title', /rút cả nước bạn và phản hồi của bot/)
  await expect(page.getByText(/ván đấu lưu ở IndexedDB/)).toBeVisible()

  await page.getByRole('button', { name: 'Gợi ý' }).click()
  await expect(page.getByText(/[A-Za-z][a-h1-8x+=#-]* \([a-h][1-8] → [a-h][1-8]/)).toBeVisible({ timeout: 25_000 })
})
