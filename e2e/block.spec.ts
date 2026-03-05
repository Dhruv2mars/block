import { expect, test } from '@playwright/test'

test('loads block app and toggles theme', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'block' })).toBeVisible()
  await page.getByRole('button', { name: 'Dark' }).click()

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('regenerate changes pattern when webgpu available', async ({ page }) => {
  await page.goto('/')

  const fallback = page.getByText(/WebGPU not available/i)
  if (await fallback.isVisible().catch(() => false)) {
    test.skip(true, 'WebGPU unavailable in runner')
  }

  const canvas = page.locator('canvas')
  const before = await canvas.screenshot()
  await page.getByRole('button', { name: 'Regenerate' }).click()
  const after = await canvas.screenshot()

  expect(before.equals(after)).toBe(false)
})
