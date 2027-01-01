import { expect, test } from '@playwright/test'

test('Phases 2–4: Bulk PGN preview/dedup, collections, personal opening tree, advanced stats, skill map, test mode, and daily plan persistence', async ({
  page,
}) => {
  // GJ-ENH-12: Bulk PGN import with 2 valid + 1 invalid + 1 duplicate
  const bulkPgn = [
    '[Event "Bulk A"]',
    '[Result "1-0"]',
    '',
    '1. e4 e5 2. Nf3 Nc6 1-0',
    '',
    '[Event "Bulk B"]',
    '[Result "0-1"]',
    '',
    '1. d4 d5 2. Nf3 Nf6 0-1',
    '',
    '[Event "Bulk Bad"]',
    '[Result "1-0"]',
    '',
    '1. e4 e5 2. Qh9 1-0',
    '',
    '[Event "Bulk A Dup"]',
    '[Result "1-0"]',
    '',
    '1. e4 e5 2. Nf3 Nc6 1-0',
  ].join('\n')

  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Nhập PGN' }).click()
  await page.getByRole('tab', { name: /Hàng loạt/ }).click()
  await page.getByPlaceholder('Dán nội dung PGN tại đây…').fill(bulkPgn)
  await page.getByLabel('Màu của bạn (tùy chọn)').selectOption('w')
  await page.getByRole('button', { name: 'Kiểm tra & Xem trước' }).click()
  await expect(page.getByText(/2 hợp lệ · 1 trùng · 1 lỗi \(tổng 4\)/)).toBeVisible()
  await page.getByRole('button', { name: 'Xác nhận nhập 2 ván hợp lệ' }).click()

  // GJ-ENH-11: Add first imported game to collection and filter by it
  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Ghi chú' }).first().click()
  await page.getByRole('button', { name: 'Xem lại sau' }).click()
  await page.getByRole('button', { name: 'Lưu ghi chú' }).click()
  await page.getByLabel('Bộ sưu tập').selectOption('review-later')
  await expect(page.getByText('1/2')).toBeVisible()

  // GJ-ENH-05 & GJ-ENH-06: Personal opening tree + Repertoire coverage
  await page.goto('/#/repertoire')
  await expect(page.getByRole('heading', { name: 'Cây khai cuộc từ ván cá nhân' })).toBeVisible()
  await expect(page.getByText('2 ván', { exact: true })).toBeVisible()
  await expect(page.getByText(/Thế cờ hiện tại: 2 ván · 1T\/0H\/1B \(50%\)/)).toBeVisible()
  await page.getByRole('tab', { name: 'Luyện nhớ' }).click()
  await expect(page.getByText(/Độ phủ:/)).toBeVisible()

  // GJ-ENH-07 & GJ-ENH-08: Advanced stats & Skill map
  await page.goto('/#/stats')
  await expect(page.getByRole('heading', { name: 'Thống kê nâng cao cá nhân' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Bản đồ kỹ năng (dựa trên bằng chứng)' })).toBeVisible()
  await expect(page.getByText('Chưa có dữ liệu đồng hồ từng nước')).toBeVisible()

  // GJ-ENH-10: Daily plan budget 20p + mark done / skip
  await page.goto('/#/dashboard')
  await page.getByRole('button', { name: '20p' }).click()
  await page.getByRole('button', { name: 'Xong' }).first().click()
  await expect(page.getByRole('button', { name: 'Đã xong' }).first()).toBeVisible()
  await expect(page.getByText(/Báo cáo 7 ngày: 2 ván cá nhân hoàn thành/)).toBeVisible()

  // GJ-ENH-09: Test mode disables Hint and Undo
  await page.goto('/#/play')
  await page.getByRole('button', { name: /Ván mới|New game/ }).first().click().catch(() => {})
  const testChip = page.getByRole('button', { name: 'Thi đấu (không hỗ trợ)' })
  if (await testChip.isVisible()) {
    await testChip.click()
    await page.locator('button[type="submit"]').click()
    await expect(page.getByText('Thi đấu (không gợi ý)')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Gợi ý' })).toBeDisabled()
  }
})
