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

  test('GJ26-01/03/04/05: Black missed-mate debrief counts Hint 3 as reveal, uses typed mate label, dedups honestly, and hides d8h4 in SRS list', async ({ page }) => {
    await page.goto('/#/play')
    await page.getByRole('button', { name: /Ván mới/ }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Học từng nước (Coach)' }).click()
    await dialog.getByLabel('Cầm quân').selectOption('b')
    await dialog.getByLabel(/Bắt đầu từ FEN/i).fill('rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2')
    await dialog.getByRole('button', { name: /Tạo ván/ }).click()

    const guidedPanel = page.getByRole('region', { name: 'Phản hồi học từng nước' })
    await expect(guidedPanel).toBeVisible()

    // Play a7 -> a6 (missed mate)
    await page.getByRole('button', { name: /Ô a7/ }).click()
    await page.getByRole('button', { name: /Ô a6/ }).click()
    await expect(guidedPanel.getByText(/Sai lầm nghiêm trọng|Bỏ lỡ/)).toBeVisible({ timeout: 15_000 })

    // Hint 1 -> Hint 2 -> Hint 3 (counts as reveal)
    await guidedPanel.getByRole('button', { name: /Gợi ý \(1\/3\)/ }).click()
    await guidedPanel.getByRole('button', { name: /Gợi ý \(2\/3\)/ }).click()
    await guidedPanel.getByRole('button', { name: /Gợi ý \(3\/3\)/ }).click()
    await expect(guidedPanel.getByText(/Qh4#/)).toBeVisible()

    // Retry and play Qh4#
    await guidedPanel.getByRole('button', { name: 'Thử lại' }).click()
    await page.getByRole('button', { name: /Ô d8/ }).click()
    await page.getByRole('button', { name: /Ô h4/ }).click()
    await expect(guidedPanel.getByText(/chiếu hết/i)).toBeVisible({ timeout: 10_000 })
    await guidedPanel.getByRole('button', { name: 'Tiếp tục ván' }).click()

    // Debrief checks: revealsUsed >= 1, typed mate label (no -807 cp)
    const debrief = page.getByRole('region', { name: 'Tổng kết học từng nước' })
    await expect(debrief).toBeVisible()
    await expect(debrief.getByText(/Bỏ lỡ mate-in-1/)).toBeVisible()
    await expect(debrief).not.toContainText('-807 cp')
    await expect(debrief.getByText('1 / 1 / 0')).toBeVisible()

    // Click Add to SRS twice — second click must report 0 new, 1 already existing
    await debrief.getByRole('button', { name: 'Thêm vào Ván của tôi (SRS)' }).click()
    await expect(debrief.getByText(/Đã thêm 1 thế cờ mới/)).toBeVisible()
    await debrief.getByRole('button', { name: 'Thêm vào Ván của tôi (SRS)' }).click()
    await expect(debrief.getByText(/0 mới, 1 đã có/)).toBeVisible()

    // Navigate to StudyHub SRS and verify card title does NOT expose d8h4 / Qh4# before reveal
    await page.goto('/#/study')
    await page.getByRole('tab', { name: /Ôn sai lầm|SRS/i }).click()
    const list = page.locator('.list-stack')
    await expect(list).toBeVisible()
    await expect(list).not.toContainText('d8h4')
    await expect(list).not.toContainText('Qh4#')
    await expect(list).toContainText('Bỏ lỡ chiếu hết')
  })

  test('GJ26-02: Reload midgame preserves committed Guided metrics and restores pending move preview', async ({ page }) => {
    await page.goto('/#/play')
    await page.getByRole('button', { name: /Ván mới/ }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Học từng nước (Coach)' }).click()
    await dialog.getByRole('button', { name: /Tạo ván/ }).click()

    const guidedPanel = page.getByRole('region', { name: 'Phản hồi học từng nước' })
    // Turn 1: g2 -> g4 (mistake), then Retry -> e2 -> e4 -> Continue -> wait for bot reply
    await page.getByRole('button', { name: /Ô g2/ }).click()
    await page.getByRole('button', { name: /Ô g4/ }).click()
    await expect(guidedPanel.getByText(/Tốt nhất|Rất tốt|Tốt|Chưa chính xác|Sai lầm/)).toBeVisible({ timeout: 15_000 })
    await guidedPanel.getByRole('button', { name: 'Thử lại' }).click()
    await page.getByRole('button', { name: /Ô e2/ }).click()
    await page.getByRole('button', { name: /Ô e4/ }).click()
    await expect(guidedPanel.getByText(/Tốt nhất|Rất tốt|Tốt|Chưa chính xác|Sai lầm/)).toBeVisible({ timeout: 15_000 })
    await guidedPanel.getByRole('button', { name: /Tiếp tục ván|Chấp nhận nước này/ }).click()

    // Wait for bot reply (ply 2 exists in move table)
    await expect(page.locator('.moves-table button')).toHaveCount(2, { timeout: 15_000 })

    // Turn 2: play g1 -> f3 (pending) and reload BEFORE Continue
    await page.getByRole('button', { name: /Ô g1/ }).click()
    await page.getByRole('button', { name: /Ô f3/ }).click()
    await expect(guidedPanel.getByText(/Tốt nhất|Rất tốt|Tốt|Chưa chính xác|Sai lầm/)).toBeVisible({ timeout: 15_000 })

    await page.reload()
    await expect(guidedPanel).toBeVisible()
    // Pending Nf3 feedback MUST be restored after reload
    await expect(guidedPanel.getByText(/Đang đánh giá nước đi|Tốt nhất|Rất tốt|Tốt|Chưa chính xác|Sai lầm/)).toBeVisible({ timeout: 15_000 })
    // Wait for feedback so we can resign and verify turn 1 metrics were NOT wiped
    await expect(guidedPanel.getByRole('button', { name: 'Thử lại' })).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: /Đầu hàng/ }).click()
    const debrief = page.getByRole('region', { name: 'Tổng kết học từng nước' })
    await expect(debrief).toBeVisible()
    await expect(debrief).not.toContainText('—')
  })
})
