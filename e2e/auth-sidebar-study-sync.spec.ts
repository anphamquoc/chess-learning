import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

function square(page: Page, name: string) {
  return page.getByRole('button', { name: new RegExp(`^Ô ${name},`) })
}

test('desktop sidebar fits vertically when expanded and keeps every button inside 64px rail when collapsed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const sidebar = page.locator('aside.sidebar')
  const settingsBtn = sidebar.getByRole('button', { name: 'Cài đặt' })
  await expect(settingsBtn).toBeVisible()
  const settingsBox = await settingsBtn.boundingBox()
  expect(settingsBox).not.toBeNull()
  expect((settingsBox?.y ?? 0) + (settingsBox?.height ?? 0)).toBeLessThanOrEqual(800)

  await sidebar.locator('.sidebar-collapse-btn').click()
  await expect(page.locator('.shell')).toHaveAttribute('data-collapsed', 'true')
  const railBox = await sidebar.boundingBox()
  expect(railBox).not.toBeNull()
  expect(railBox?.width ?? 999).toBeLessThanOrEqual(66)

  const buttons = sidebar.locator('button:visible')
  const count = await buttons.count()
  expect(count).toBeGreaterThan(5)
  for (let i = 0; i < count; i += 1) {
    const b = await buttons.nth(i).boundingBox()
    if (!b || !railBox) continue
    expect(b.x + b.width).toBeLessThanOrEqual(railBox.x + railBox.width + 1)
  }
})

test('AuthModal validates password mismatch, toggles visibility, and logs in via PostgreSQL session API', async ({
  page,
}) => {
  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ authenticated: false, user: null }) }),
  )
  await page.route('**/api/auth?action=login', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: { id: 'u-1', email: 'player@example.com', displayName: 'Minh' },
      }),
    }),
  )
  await page.route('**/api/progress', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        attempts: [],
        progress: {},
        ratingLedger: {},
        mistakes: [],
        personalPuzzles: [],
        kv: {},
        syncedAt: new Date().toISOString(),
      }),
    }),
  )

  await page.goto('/')
  await page.getByRole('button', { name: 'Đăng nhập / Đăng ký' }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  await dialog.getByRole('tab', { name: 'Đăng ký' }).click()
  await dialog.getByPlaceholder('you@example.com').fill('new@example.com')
  const pwInput = dialog.getByPlaceholder('Tối thiểu 8 ký tự')
  await pwInput.fill('SecretPass123!')
  await dialog.getByRole('button', { name: 'Hiện mật khẩu', exact: true }).click()
  await expect(pwInput).toHaveAttribute('type', 'text')
  await dialog.getByPlaceholder('Nhập lại mật khẩu').fill('DifferentPass!')
  await dialog.getByRole('button', { name: 'Tạo tài khoản' }).click()
  await expect(dialog.locator('.auth-alert')).toContainText('Mật khẩu xác nhận không khớp')

  await dialog.getByRole('tab', { name: 'Đăng nhập' }).click()
  await dialog.getByPlaceholder('you@example.com').fill('player@example.com')
  await dialog.getByPlaceholder('••••••••').fill('SecretPass123!')
  await dialog.locator('button[type="submit"]').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.sidebar-account-name')).toHaveText('Minh')
  await expect(page.locator('.sidebar-sync-label')).toContainText('PostgreSQL')
})

test('StudyHub localizes levels and endgame categories, distinguishes Skip vs Next lesson, and tracks 1/30 completion', async ({
  page,
}) => {
  await page.goto('/#/study')
  await page.getByRole('tab', { name: 'Bài học' }).click()
  await expect(page.getByText('Kiểm soát trung tâm').first()).toBeVisible()
  await expect(page.locator('.badge', { hasText: 'Cơ bản' }).first()).toBeVisible()
  await expect(page.getByText(/^beginner$/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Bỏ qua → Bài tiếp theo' })).toBeVisible()
  await expect(page.getByText('Chuyển bài không đánh dấu hoàn thành bài hiện tại.')).toBeVisible()

  await square(page, 'e2').click()
  await square(page, 'e4').click()
  await square(page, 'g1').click()
  await square(page, 'f3').click()
  await expect(page.getByText('1/30').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Bài tiếp theo', exact: true })).toBeVisible()

  await page.getByRole('tab', { name: 'Tàn cuộc' }).click()
  await expect(page.getByRole('button', { name: /Chiếu hết/ }).first()).toBeVisible()
  await expect(page.getByText(/Chỉ hoàn thành bằng nước đi thực tế/)).toBeVisible()
})

test('Notebook persists via mocked PostgreSQL across reload and Settings shows ownership matrix + JSON restore preview', async ({
  page,
}) => {
  const serverKv: Record<string, string> = {}
  await page.route('**/api/auth?action=me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        user: { id: 'u-sync', email: 'sync@example.com', displayName: 'Sync User' },
      }),
    }),
  )
  await page.route('**/api/progress', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          attempts: [],
          progress: {},
          ratingLedger: {},
          mistakes: [],
          personalPuzzles: [],
          kv: serverKv,
          syncedAt: new Date().toISOString(),
        }),
      })
    }
    const payload = route.request().postDataJSON() as { setKv?: Record<string, string>; deleteKv?: string[] } | null
    if (payload?.setKv) Object.assign(serverKv, payload.setKv)
    for (const key of payload?.deleteKv ?? []) delete serverKv[key]
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) })
  })

  await page.goto('/#/notebook')
  await expect(page.locator('.sidebar-sync-label')).toContainText('PostgreSQL đã đồng bộ', { timeout: 10_000 })
  await page.getByPlaceholder('Tiêu đề ghi chú…').fill('Ghi chú kiểm thử')
  await page.getByRole('button', { name: 'Lưu ghi chú' }).click()
  await expect(page.getByText(/PostgreSQL/).first()).toBeVisible()
  await expect(page.getByText('Đã lưu trên thiết bị')).toHaveCount(0)
  await expect(page.locator('.sidebar-sync-label')).toContainText('PostgreSQL đã đồng bộ', { timeout: 10_000 })

  // Reload to prove note hydrates back from mocked PostgreSQL
  await page.reload()
  await expect(page.getByText('Ghi chú kiểm thử').first()).toBeVisible({ timeout: 10_000 })

  await page.goto('/#/settings')
  await expect(page.getByRole('heading', { name: 'Quyền sở hữu & Đồng bộ dữ liệu' })).toBeVisible()
  await expect(page.locator('.ownership-table')).toBeVisible()

  await page.locator('input[type="file"][accept=".json,application/json"]').first().setInputFiles({
    name: 'games-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, games: [] })),
  })
  await expect(page.getByText(/Xem trước: games-backup\.json/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Xác nhận gộp' })).toBeVisible()
})
