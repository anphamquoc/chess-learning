import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

function square(page: Page, name: string) {
  return page.getByRole('button', { name: new RegExp(`^${name},`) })
}

async function play(page: Page, from: string, to: string) {
  await square(page, from).click()
  await square(page, to).click()
}

test('dashboard navigates to play, rejects illegal moves, saves, resumes and replays', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()
  await page.getByRole('button', { name: '2 người cùng máy' }).click()
  await expect(page.getByText('Trắng đi', { exact: true })).toBeVisible()

  await play(page, 'e2', 'e5')
  await expect(square(page, 'e2')).toHaveAccessibleName(/white pawn/)
  await play(page, 'e2', 'e4')
  await play(page, 'e7', 'e5')
  await expect(page.getByText('Đã lưu trên thiết bị')).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: 'Chơi tiếp' }).first().click()
  await expect(square(page, 'e5')).toHaveAccessibleName(/black pawn/)
  await page.getByRole('button', { name: 'Trước' }).click()
  await expect(square(page, 'e5')).toHaveAccessibleName(/empty/)
  await page.getByRole('button', { name: 'Cuối' }).click()
  await expect(square(page, 'e5')).toHaveAccessibleName(/black pawn/)
})

test('keyboard play and mobile responsive layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: '2 người cùng máy' }).click()
  await expect(page.getByRole('heading', { name: 'Chơi cờ' })).toBeVisible()
  await square(page, 'e2').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Space')
  await expect(square(page, 'e4')).toHaveAccessibleName(/white pawn/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
