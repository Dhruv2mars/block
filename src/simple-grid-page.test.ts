import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'

const pagePath = resolve(__dirname, '../public/simple-grid.html')

function loadPage() {
  const html = readFileSync(pagePath, 'utf8')

  return new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'http://localhost/simple-grid.html',
  })
}

describe('simple grid page', () => {
  it('renders a fixed square 3 by 3 grid by default', () => {
    const { window } = loadPage()

    const grid = window.document.querySelector('[role="grid"]') as HTMLElement
    const cells = window.document.querySelectorAll('[role="gridcell"]')

    expect(window.document.querySelector('.size-readout')?.textContent).toBe('3 x 3')
    expect(grid.classList.contains('grid-box')).toBe(true)
    expect(grid.getAttribute('aria-label')).toBe('3 x 3 grid')
    expect(cells).toHaveLength(9)
    expect(grid.style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))')
    expect(grid.style.gridTemplateRows).toBe('repeat(3, minmax(0, 1fr))')
  })

  it('changes the number of cells without changing the box class', () => {
    const { window } = loadPage()
    const input = window.document.querySelector('#grid-size') as HTMLInputElement
    const grid = window.document.querySelector('[role="grid"]') as HTMLElement

    input.value = '6'
    input.dispatchEvent(new window.Event('input', { bubbles: true }))

    expect(window.document.querySelector('.size-readout')?.textContent).toBe('6 x 6')
    expect(grid.classList.contains('grid-box')).toBe(true)
    expect(window.document.querySelectorAll('[role="gridcell"]')).toHaveLength(36)
    expect(grid.style.gridTemplateColumns).toBe('repeat(6, minmax(0, 1fr))')
  })

  it('toggles a clicked cell between light and dark grey', () => {
    const { window } = loadPage()
    const cell = window.document.querySelector('[aria-label="Cell 5"]') as HTMLButtonElement

    cell.click()
    expect(cell.classList.contains('is-filled')).toBe(true)
    expect(cell.getAttribute('aria-pressed')).toBe('true')

    cell.click()
    expect(cell.classList.contains('is-filled')).toBe(false)
    expect(cell.getAttribute('aria-pressed')).toBe('false')
  })

  it('keeps invalid grid sizes within the supported range', () => {
    const { window } = loadPage()
    const input = window.document.querySelector('#grid-size') as HTMLInputElement

    input.value = '99'
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
    expect(window.document.querySelector('.size-readout')?.textContent).toBe('24 x 24')
    expect(window.document.querySelectorAll('[role="gridcell"]')).toHaveLength(576)

    input.value = '0'
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
    expect(window.document.querySelector('.size-readout')?.textContent).toBe('1 x 1')
    expect(window.document.querySelectorAll('[role="gridcell"]')).toHaveLength(1)
  })
})
