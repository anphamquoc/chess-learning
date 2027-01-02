import { expect, test } from '@playwright/test'

test('GJ24-01: Annotated PGN warns before import and preserves comments, NAGs, and variations across reload and Copy PGN', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const annotatedPgn = [
    '[Event "QA v24 annotated"]',
    '[Site "QA"]',
    '[Date "2027.01.02"]',
    '[Round "1"]',
    '[White "QA v24 White"]',
    '[Black "QA v24 Black"]',
    '[Result "1-0"]',
    '',
    '1. e4 $1 {Center control} (1. d4 d5) e5 2. Nf3 Nc6 3. Bb5 a6 1-0',
  ].join('\n')

  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Nhập PGN' }).click()
  await page.getByPlaceholder('Dán nội dung PGN tại đây…').fill(annotatedPgn)
  await expect(page.getByText(/Phát hiện chú thích \/ NAG \/ biến phụ trong PGN/)).toBeVisible()
  await page.getByRole('button', { name: 'Nhập ván đấu' }).click()

  // Reload directly on History and verify annotation badge + verbatim Copy PGN
  await page.goto('/#/history')
  await page.reload()
  await expect(page.getByText('PGN có chú thích')).toBeVisible()
  await page.getByRole('button', { name: 'Copy PGN' }).first().click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('$1')
  expect(copied).toContain('{Center control}')
  expect(copied).toContain('(1. d4 d5)')
  expect(copied).toContain('[Result "1-0"]')
})

test('GJ24-02: History automatically hydrates full ECO opening label (C70 Morphy Defense) on reload without visiting Repertoire', async ({
  page,
}) => {
  await page.route('**/data/eco-openings.json', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400))
    await route.continue()
  })

  const ruyLopezPgn = [
    '[Event "QA v24 ECO"]',
    '[White "W"]',
    '[Black "B"]',
    '[Result "1-0"]',
    '',
    '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0',
  ].join('\n')

  await page.goto('/#/history')
  await page.getByRole('button', { name: 'Nhập PGN' }).click()
  await page.getByPlaceholder('Dán nội dung PGN tại đây…').fill(ruyLopezPgn)
  await page.getByRole('button', { name: 'Nhập ván đấu' }).click()

  // Reload directly on /#/history without ever opening /#/repertoire
  await page.goto('/#/history')
  await page.reload()
  // Never flash provisional C60 while full ECO book is still loading
  await expect(page.getByText('C60 Ruy Lopez')).toHaveCount(0)
  await expect(page.getByText('Đang xác định khai cuộc…')).toBeVisible()
  await expect(page.getByText('C70 Ruy Lopez: Morphy Defense')).toBeVisible({ timeout: 10_000 })

  // Visiting Repertoire and coming back keeps the exact same label
  await page.goto('/#/repertoire')
  await page.goto('/#/history')
  await expect(page.getByText('C70 Ruy Lopez: Morphy Defense')).toBeVisible({ timeout: 10_000 })
})

test('Repertoire P3 polish: Deleting drilled line clears stale scheduled status and labels early self-rating', async ({
  page,
}) => {
  await page.goto('/#/repertoire')
  await page.getByRole('tab', { name: 'Sổ tay' }).click()
  // Build 1. d4 d5 via board moves
  await page.getByRole('button', { name: /^Ô d2,/ }).click()
  await page.getByRole('button', { name: /^Ô d4,/ }).click()
  await page.getByRole('button', { name: /^Ô d7,/ }).click()
  await page.getByRole('button', { name: /^Ô d5,/ }).click()
  await page.getByPlaceholder(/Tên biến|Line name/).fill('QA v24 line')
  await page.getByRole('button', { name: /Lưu/ }).first().click()

  await page.getByRole('tab', { name: 'Luyện nhớ' }).click()
  await page.getByRole('button', { name: /QA v24 line/ }).click()
  await expect(page.getByText('Tự đánh giá lịch ôn (chưa hoàn thành biến):')).toBeVisible()
  await page.getByRole('button', { name: 'Tốt', exact: true }).click()
  await expect(page.getByText('Đã hẹn ôn lại sau 1 ngày.')).toBeVisible()

  await page.getByRole('tab', { name: 'Sổ tay' }).click()
  const row = page.locator('li').filter({ hasText: 'QA v24 line' }).first()
  await row.getByRole('button', { name: /Xóa/ }).click()

  await page.getByRole('tab', { name: 'Luyện nhớ' }).click()
  await expect(page.getByText('Đã hẹn ôn lại sau 1 ngày.')).toHaveCount(0)
})
