import { describe, expect, it, vi } from 'vitest'

import { createGpuGridEngine } from './gpuGridEngine'
import type { BatchParams, PatternCandidate, PatternParams } from './types'

type EngineWithPattern = {
  init: (canvas: HTMLCanvasElement) => Promise<void>
  pattern: PatternParams
  resize: (config: { dimension: number; canvasSizePx: number }) => void
  regenerateBatch: (params?: Partial<BatchParams>) => Promise<PatternCandidate[]>
  applyCandidate: (candidate: PatternCandidate) => Promise<void>
  regenerate: (params?: Partial<PatternParams>) => Promise<void>
}

const hash32 = (value: number, seed: number): number => {
  let x = (value + Math.imul(seed, 747_796_405) + 2_891_336_453) >>> 0
  x = Math.imul(x ^ (x >>> 16), 2_246_822_519) >>> 0
  x = Math.imul(x ^ (x >>> 13), 3_266_489_917) >>> 0
  return (x ^ (x >>> 16)) >>> 0
}

const randomCellValue = (index: number, seed: number): number =>
  (hash32(index, seed) & 0xffff) / 65535

const countFilledCells = (dimension: number, pattern: PatternParams): number => {
  let filled = 0
  const threshold = Math.min(0.82, Math.max(0.18, pattern.fillThreshold))
  for (let i = 0; i < dimension * dimension; i += 1) {
    if (randomCellValue(i, pattern.seed) < threshold) {
      filled += 1
    }
  }
  return filled
}

const findEmptySeed = (dimension: number, threshold: number): number => {
  for (let seed = 0; seed < 2_000_000; seed += 1) {
    if (countFilledCells(dimension, { seed, fillThreshold: threshold }) === 0) {
      return seed
    }
  }
  throw new Error('No empty seed found in search window')
}

describe('gpuGridEngine', () => {
  it('avoids repeating same random params on consecutive regenerate calls', async () => {
    const engine = createGpuGridEngine() as unknown as EngineWithPattern
    engine.resize({ dimension: 12, canvasSizePx: 560 })

    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5)

    await engine.regenerate()
    const first = { ...engine.pattern }
    await engine.regenerate()
    const second = { ...engine.pattern }

    randomSpy.mockRestore()

    expect(second).not.toEqual(first)
  })

  it('uses provided params when regenerate receives explicit values', async () => {
    const engine = createGpuGridEngine() as unknown as EngineWithPattern

    await engine.regenerate({ seed: 123, fillThreshold: 0.4 })

    expect(engine.pattern).toEqual({ seed: 123, fillThreshold: 0.4 })
  })

  it('never keeps an empty-fill pattern after regenerate', async () => {
    const engine = createGpuGridEngine() as unknown as EngineWithPattern
    const dimension = 2
    const threshold = 0.18
    engine.resize({ dimension, canvasSizePx: 560 })

    const emptySeed = findEmptySeed(dimension, threshold)
    await engine.regenerate({ seed: emptySeed, fillThreshold: threshold })

    expect(countFilledCells(dimension, engine.pattern)).toBeGreaterThan(0)
  })

  it('biases random 3x3 patterns away from single-cell marks', async () => {
    const engine = createGpuGridEngine() as unknown as EngineWithPattern
    engine.resize({ dimension: 3, canvasSizePx: 560 })

    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0)
    await engine.regenerate()
    randomSpy.mockRestore()

    expect(countFilledCells(3, engine.pattern)).toBeGreaterThanOrEqual(2)
  })

  it('renders filled cells flush against grid lines (no inner gap)', async () => {
    const engine = createGpuGridEngine() as unknown as EngineWithPattern
    const fillRect = vi.fn()
    const context = {
      imageSmoothingEnabled: false,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      clearRect: vi.fn(),
      fillRect,
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
    }
    const canvas = {
      style: {},
      width: 0,
      height: 0,
      getContext: vi.fn(() => context),
    }

    await engine.init(canvas as unknown as HTMLCanvasElement)
    engine.resize({ dimension: 3, canvasSizePx: 300 })
    fillRect.mockClear()
    await engine.regenerate({ seed: 0, fillThreshold: 1 })

    const firstCellCall = fillRect.mock.calls.find(
      (call) => call[2] > 10 && call[3] > 10 && call[2] < 200 && call[3] < 200,
    )
    expect(firstCellCall).toBeDefined()
    expect(firstCellCall?.[0]).toBe(1)
    expect(firstCellCall?.[1]).toBe(1)
    expect(firstCellCall?.[2]).toBe(100)
    expect(firstCellCall?.[3]).toBe(100)
  })

  it('regenerateBatch returns exactly requested count', async () => {
    const engine = createGpuGridEngine() as unknown as EngineWithPattern
    engine.resize({ dimension: 4, canvasSizePx: 560 })

    const list = await engine.regenerateBatch({ count: 16, preset: 'curated-strict' })

    expect(list).toHaveLength(16)
  })

  it('applyCandidate updates active pattern params', async () => {
    const engine = createGpuGridEngine() as unknown as EngineWithPattern
    const candidate: PatternCandidate = {
      seed: 987,
      fillThreshold: 0.31,
      signature: '010111010',
      score: 0.9,
      metrics: {
        filled: 5,
        density: 5 / 9,
        components: 1,
        isolated: 0,
        balanceX: 1,
        balanceY: 1,
        symmetryX: 1,
        symmetryY: 1,
        edgeTouch: 0.6,
      },
    }

    await engine.applyCandidate(candidate)

    expect(engine.pattern.seed).toBe(candidate.seed)
    expect(engine.pattern.fillThreshold).toBe(candidate.fillThreshold)
  })
})
