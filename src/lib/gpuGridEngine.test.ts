import { describe, expect, it, vi } from 'vitest'

import { createGpuGridEngine } from './gpuGridEngine'
import type { PatternParams } from './types'

type EngineWithPattern = {
  pattern: PatternParams
  resize: (config: { dimension: number; canvasSizePx: number }) => void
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
})
