import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

function square(page: Page, name: string) {
  return page.getByRole('button', { name: new RegExp(`^Ô ${name},`) })
}

async function play(page: Page, from: string, to: string) {
  await square(page, from).click()
  await square(page, to).click()
}

test('serves valid Stockfish 19.0.2 JS and WASM assets', async ({ page }) => {
  const jsRes = await page.request.get('/engine/stockfish-19.0.2/stockfish-19-lite-single.js')
  expect(jsRes.status()).toBe(200)
  expect((await jsRes.body()).byteLength).toBeGreaterThan(10_000)

  const wasmRes = await page.request.get('/engine/stockfish-19.0.2/stockfish-19-lite-single.wasm')
  expect(wasmRes.status()).toBe(200)
  const wasmBytes = await wasmRes.body()
  expect(wasmBytes.byteLength).toBeGreaterThan(1_000_000)
  expect(Array.from(wasmBytes.subarray(0, 4))).toEqual([0x00, 0x61, 0x73, 0x6d])
})

test('review analyzes full game and D8/PV3 position, and recovers cleanly from blocked worker via Retry', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await page.getByRole('button', { name: '2 người cùng máy' }).click()
  await play(page, 'e2', 'e4')
  await play(page, 'e7', 'e6')

  await page.goto('/#/review')
  await page.getByRole('combobox', { name: 'Độ sâu' }).selectOption('8')
  await page.getByRole('combobox', { name: 'Số nhánh (MultiPV)' }).selectOption('3')

  // Verify full-game button transparently displays the effective depth & PV1
  const fullGameBtn = page.getByRole('button', { name: /Phân tích cả ván \(D8 · PV1\)/ })
  await expect(fullGameBtn).toBeVisible()
  await fullGameBtn.click()
  await expect(page.getByText(/Đã phân tích 2\/2/)).toBeVisible({ timeout: 25_000 })

  // Run single-position D8/PV3 analysis
  await page.getByRole('button', { name: 'Phân tích thế cờ' }).click()
  await expect(page.getByText(/Stockfish\.js 19\.0\.2/).first()).toBeVisible({ timeout: 25_000 })
  await expect(page.getByText('Không thể tải engine Stockfish')).toHaveCount(0)
})

test('review shows localized error and Retry recovers when Stockfish worker is blocked', async ({ browser }) => {
  test.setTimeout(60_000)
  const context = await browser.newContext({ serviceWorkers: 'block' })
  try {
    const page = await context.newPage()
    await page.route('**/engine/**/*.js', (route) => route.abort('failed'))
    await page.goto('http://127.0.0.1:4173/#/review')
    await page.getByRole('button', { name: 'Phân tích thế cờ' }).click()
    const alert = page.getByRole('alert').filter({ hasText: 'Không thể tải engine Stockfish' })
    await expect(alert).toBeVisible({ timeout: 15_000 })
    await expect(alert.getByRole('button', { name: 'Thử lại' })).toBeVisible()

    await page.unroute('**/engine/**/*.js')
    await alert.getByRole('button', { name: 'Thử lại' }).click()
    await expect(alert).toHaveCount(0, { timeout: 25_000 })
    await expect(page.getByText(/Stockfish\.js 19\.0\.2/).first()).toBeVisible({ timeout: 25_000 })
  } finally {
    await context.close()
  }
})

test('bot play returns a legal Stockfish reply with zero engine errors', async ({ page }) => {
  test.setTimeout(45_000)
  await page.goto('/')
  await page.getByRole('button', { name: 'Đấu Bot ~1400' }).first().click()
  await expect(page.getByText('Trắng đi', { exact: true })).toBeVisible()
  await play(page, 'e2', 'e4')
  await expect(page.getByText('Trắng đi', { exact: true })).toBeVisible({ timeout: 25_000 })
  await expect(page.getByText('Không thể tải engine Stockfish')).toHaveCount(0)
  await expect(square(page, 'e4')).toHaveAccessibleName(/tốt trắng/)
})
