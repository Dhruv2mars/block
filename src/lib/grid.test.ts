import { describe, expect, it, vi } from 'vitest'
import {
  MAX_DIMENSION,
  MIN_DIMENSION,
  clampDimension,
  normalizePatternParams,
  randomPatternParams,
} from './grid'

describe('grid utils', () => {
  it('clamps dimension to 2..64', () => {
    expect(clampDimension(1)).toBe(MIN_DIMENSION)
    expect(clampDimension(2)).toBe(2)
    expect(clampDimension(64)).toBe(64)
    expect(clampDimension(65)).toBe(MAX_DIMENSION)
  })

  it('normalizes threshold to 0..1', () => {
    expect(normalizePatternParams({ seed: 3, fillThreshold: -2 })).toEqual({
      seed: 3,
      fillThreshold: 0,
    })

    expect(normalizePatternParams({ seed: 7, fillThreshold: 2 })).toEqual({
      seed: 7,
      fillThreshold: 1,
    })
  })

  it('creates random params in range', () => {
    const random = vi
      .fn<() => number>()
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.25)

    const params = randomPatternParams(random)

    expect(params.seed).toBeGreaterThanOrEqual(0)
    expect(params.seed).toBeLessThanOrEqual(0xffffffff)
    expect(params.fillThreshold).toBeCloseTo(0.25)
  })
})
