import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

function square(page: Page, name: string) {
  return page.getByRole('button', { name: new RegExp(`^Ô ${name},`) })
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
  await expect(square(page, 'e2')).toHaveAccessibleName(/tốt trắng/)
  await play(page, 'e2', 'e4')
  await play(page, 'e7', 'e5')
  await expect(page.getByText('Đã lưu trên thiết bị')).toBeVisible()

  await page.reload()
  await page.goto('/')
  await page.getByRole('button', { name: 'Chơi tiếp' }).first().click()
  await expect(square(page, 'e5')).toHaveAccessibleName(/tốt đen/)
  await page.getByRole('button', { name: 'Trước' }).click()
  await expect(square(page, 'e5')).toHaveAccessibleName(/trống/)
  await page.getByRole('button', { name: 'Cuối' }).click()
  await expect(square(page, 'e5')).toHaveAccessibleName(/tốt đen/)
})

test('keyboard play including Home/End and mobile responsive layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: '2 người cùng máy' }).click()
  await expect(page.getByRole('heading', { name: 'Chơi cờ' })).toBeVisible()
  await square(page, 'e2').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Space')
  await expect(square(page, 'e4')).toHaveAccessibleName(/tốt trắng/)

  await square(page, 'e4').focus()
  await page.keyboard.press('Home')
  await expect(square(page, 'a4')).toBeFocused()
  await page.keyboard.press('End')
  await expect(square(page, 'h4')).toBeFocused()

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
