import { expect, test } from '@playwright/test'

const sampleFilledCells = async (page: import('@playwright/test').Page): Promise<number> =>
  page.evaluate(() => {
    const canvas = document.querySelector('canvas')
    const label = document.querySelector('.dimension-row span')
    if (!canvas || !label) return -1

    const ctx = canvas.getContext('2d')
    if (!ctx) return -1

    const dim = Number((label.textContent || '3').split('x')[0]?.trim())
    const width = canvas.width
    const height = canvas.height
    const frame = Math.min(width, height)
    const offsetX = Math.floor((width - frame) / 2)
    const offsetY = Math.floor((height - frame) / 2)
    const baseCellSize = frame / dim
    const lineWidth = Math.min(2, Math.max(1, Math.round(baseCellSize * 0.018)))
    const outerPadding = lineWidth / 2
    const contentSize = frame - lineWidth
    const cellSize = contentSize / dim

    const getColor = (x: number, y: number): string => {
      const data = ctx.getImageData(x, y, 1, 1).data
      return `${data[0]},${data[1]},${data[2]},${data[3]}`
    }

    const bg = getColor(offsetX, offsetY)
    let filled = 0
    for (let row = 0; row < dim; row += 1) {
      for (let col = 0; col < dim; col += 1) {
        const x = Math.floor(offsetX + outerPadding + (col + 0.5) * cellSize)
        const y = Math.floor(offsetY + outerPadding + (row + 0.5) * cellSize)
        if (getColor(x, y) !== bg) {
          filled += 1
        }
      }
    }
    return filled
  })

test('loads redesigned app and mode toggle works', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'block' })).toBeVisible()
  await expect(page.getByText('Pattern Controls')).toBeVisible()
  await expect(page.getByText(/gpu live/i)).toHaveCount(0)

  const root = page.locator('html')
  const before = await root.getAttribute('data-theme')
  await page.getByRole('button', { name: /toggle theme/i }).click()
  await expect
    .poll(async () => root.getAttribute('data-theme'))
    .not.toBe(before)
})

test('regenerate updates candidates and strict mode avoids 1-cell 3x3', async ({ page }) => {
  await page.goto('/')

  const fallback = page.getByText(/WebGPU not available/i)
  if (await fallback.isVisible().catch(() => false)) {
    test.skip(true, 'WebGPU unavailable in runner')
  }

  await page.getByLabel('Grid size').fill('3')

  const readTopDigest = async () => {
    const values = await Promise.all(
      [1, 2, 3, 4].map((index) =>
        page
          .getByRole('button', { name: `Candidate ${index}`, exact: true })
          .textContent(),
      ),
    )
    return values.join('|')
  }

  const beforeDigest = await readTopDigest()
  let changed = false
  for (let i = 0; i < 4; i += 1) {
    await page.getByRole('button', { name: 'Regenerate' }).click()
    await page.waitForTimeout(120)
    if ((await readTopDigest()) !== beforeDigest) {
      changed = true
      break
    }
  }
  expect(changed).toBe(true)

  const filled = await sampleFilledCells(page)
  expect(filled).toBeGreaterThanOrEqual(2)
})

test('symmetry mode alters output', async ({ page }) => {
  await page.goto('/')

  const fallback = page.getByText(/WebGPU not available/i)
  if (await fallback.isVisible().catch(() => false)) {
    test.skip(true, 'WebGPU unavailable in runner')
  }

  const canvas = page.locator('canvas')
  await page.getByRole('button', { name: 'Regenerate' }).click()
  await page.waitForTimeout(120)
  const before = await canvas.screenshot()

  await page.getByRole('button', { name: 'Both' }).click()
  await page.waitForTimeout(120)
  const after = await canvas.screenshot()

  expect(before.equals(after)).toBe(false)
})
