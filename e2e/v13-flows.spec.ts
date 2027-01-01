import { expect, test } from '@playwright/test'

test('History PGN import preserves Result, players, Event, and marks finished games as completed', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const samplePgn = [
    '[Event "QA v13"]',
    '[White "QA White"]',
    '[Black "QA Black"]',
    '[Result "1-0"]',
    '',
    '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 1-0',
  ].join('\n')

  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Nhập PGN' }).click()
  await page.getByPlaceholder('Dán nội dung PGN tại đây…').fill(samplePgn)
  await page.getByRole('button', { name: 'Nhập ván đấu' }).click()

  // Navigate back to history and verify metadata + completed status
  await page.goto('/#/history')
  await expect(page.getByText('QA White vs QA Black')).toBeVisible()
  await expect(page.getByText('#QA v13')).toBeVisible()
  await expect(page.getByText('Trắng thắng')).toBeVisible()
  await expect(page.getByText('theo kết quả PGN')).toBeVisible()

  await page.getByRole('button', { name: 'Trung lập' }).click()
  await expect(page.getByText('1/1')).toBeVisible()
  await page.getByRole('button', { name: 'Thắng' }).click()
  await expect(page.getByText('0/1')).toBeVisible()
  await page.getByRole('button', { name: 'Đang chơi' }).click()
  await expect(page.getByText('0/1')).toBeVisible()

  // Switch back to all and verify Copy PGN round-trips headers and 1-0
  await page.getByRole('button', { name: 'Tất cả' }).click()
  await page.getByRole('button', { name: 'Copy PGN' }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('[Event "QA v13"]')
  expect(copied).toContain('[White "QA White"]')
  expect(copied).toContain('[Black "QA Black"]')
  expect(copied).toContain('[Result "1-0"]')
  expect(copied.trim().endsWith('1-0')).toBe(true)

  // Dashboard must count the imported game as completed, not ongoing
  await page.goto('/#/dashboard')
  await expect(page.getByText(/1 hoàn thành · 0 đang chơi/)).toBeVisible()
})

test('History PGN import shows localized Vietnamese error for invalid move without creating a record', async ({
  page,
}) => {
  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Nhập PGN' }).click()
  await page.getByPlaceholder('Dán nội dung PGN tại đây…').fill('1. e4 e5 2. Qh9')
  await page.getByRole('button', { name: 'Nhập ván đấu' }).click()

  await expect(page.getByText(/Cú pháp PGN không hợp lệ|Nước đi PGN không hợp lệ/)).toBeVisible()
  await expect(page.getByText(/Expected .* but/)).toHaveCount(0)
  await expect(page.getByText('0/0')).toBeVisible()
})

test('Notebook uses note-specific search placeholder and distinguishes no search matches from empty list', async ({
  page,
}) => {
  await page.goto('/#/notebook')
  await page.getByPlaceholder('Tiêu đề ghi chú…').fill('Ghi chú thử v13')
  await page.getByPlaceholder('Viết phân tích, ý tưởng, bài học…').fill('Nội dung mẫu')
  await page.getByRole('button', { name: 'Lưu ghi chú' }).click()
  await expect(page.getByRole('button', { name: /Ghi chú thử v13/ })).toBeVisible()

  const search = page.getByPlaceholder('Tìm theo tiêu đề, nội dung, thẻ…')
  await expect(search).toBeVisible()
  await search.fill('không có ghi chú này')
  await expect(page.getByText(/Không tìm thấy ghi chú phù hợp/)).toBeVisible()
  await expect(page.getByText('Chưa có ghi chú nào.')).toHaveCount(0)

  await page.getByRole('button', { name: 'Xóa tìm kiếm' }).click()
  await expect(page.getByRole('button', { name: /Ghi chú thử v13/ })).toBeVisible()
})

test('StatsView shows loading state instead of premature 12 installed puzzles, and StudyHub Practice localizes labels', async ({
  page,
}) => {
  await page.route('**/data/puzzles.json', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 450))
    await route.continue()
  })

  await page.goto('/#/stats')
  await expect(page.getByText('Đang tải kho…')).toBeVisible()
  await expect(page.getByText(/310 đã cài|30\d đã cài|20,\d+ đã cài|20\.\d+ đã cài/)).toBeVisible({ timeout: 10_000 })

  await page.goto('/#/study')
  await page.getByRole('tab', { name: /Thực hành/ }).click()
  await expect(page.getByText(/basic · win|intermediate · draw/)).toHaveCount(0)
  await expect(page.getByText(/Cơ bản · Thắng|Trung cấp · /).first()).toBeVisible()
})

test('Settings clarifies optional manual cloud backup snapshot scope', async ({ page }) => {
  await page.goto('/#/settings')
  await expect(page.getByText(/tách biệt với đồng bộ tiến độ PostgreSQL tự động/)).toBeVisible()
})
