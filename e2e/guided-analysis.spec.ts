import { expect, test } from '@playwright/test'

test.describe('Guided Analysis / Live Learning Mode', () => {
  test('starts Guided mode with zero spoiler before move, pauses bot during eval, supports Retry, and keeps Test mode pure', async ({ page }) => {
    await page.goto('/#/play')

    // Open New Game setup modal
    await page.getByRole('button', { name: /Ván mới/ }).first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    // Select Guided mode chip
    await dialog.getByRole('button', { name: 'Học từng nước (Coach)' }).click()
    await expect(dialog.getByText('Tần suất phản hồi')).toBeVisible()
    await expect(dialog.getByText('Mức giải thích')).toBeVisible()

    // Start the Guided game as White
    await dialog.getByRole('button', { name: /Tạo ván/ }).click()

    // Think-first state: Guided panel visible, zero spoiler / best-move arrow
    const guidedPanel = page.getByRole('region', { name: 'Phản hồi học từng nước' })
    await expect(guidedPanel).toBeVisible()
    await expect(guidedPanel.getByText('Lượt của bạn')).toBeVisible()
    await expect(guidedPanel.getByText('Không lộ đáp án trước khi bạn đi.')).toBeVisible()

    // Play a candidate move (e2 -> e4)
    await page.getByRole('button', { name: /Ô e2/ }).click()
    await page.getByRole('button', { name: /Ô e4/ }).click()

    // Move enters Evaluating or Feedback state; bot MUST NOT reply yet (move list stays empty)
    await expect(
      guidedPanel.getByText(/Đang đánh giá nước đi|Tốt nhất|Rất tốt|Tốt|Chưa chính xác|Sai lầm|Chưa đánh giá/),
    ).toBeVisible({ timeout: 12_000 })

    // Move table should still be empty while awaiting user decision
    await expect(page.getByText('Chọn hoặc kéo một quân cờ để đi nước đầu tiên.')).toBeVisible()

    // Click Retry — must restore position without adding a History entry
    await guidedPanel.getByRole('button', { name: 'Thử lại' }).click()
    await expect(guidedPanel.getByText('Lượt của bạn')).toBeVisible()
    await expect(page.getByText('Chọn hoặc kéo một quân cờ để đi nước đầu tiên.')).toBeVisible()

    // Start a Test mode game and verify Guided panel is absent (Test purity)
    await page.getByRole('button', { name: /Ván mới/ }).first().click()
    const dialog2 = page.getByRole('dialog')
    await dialog2.getByRole('button', { name: 'Thi đấu (không hỗ trợ)' }).click()
    await dialog2.getByRole('button', { name: /Tạo ván/ }).click()
    await expect(page.getByRole('region', { name: 'Phản hồi học từng nước' })).toHaveCount(0)
  })

  test('History exposes Guided filter option cleanly', async ({ page }) => {
    await page.goto('/#/history')
    const modeSelect = page.getByRole('combobox', { name: 'Mode filter' })
    await expect(modeSelect).toBeVisible()
    await expect(modeSelect.locator('option[value="guided"]')).toHaveText('Học từng nước')
  })
})
