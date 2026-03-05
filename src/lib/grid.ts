import type { PatternParams } from './types'

export const MIN_DIMENSION = 2
export const MAX_DIMENSION = 64

export const clampDimension = (value: number): number =>
  Math.min(MAX_DIMENSION, Math.max(MIN_DIMENSION, Math.round(value)))

const clampThreshold = (value: number): number => Math.min(1, Math.max(0, value))

export const normalizePatternParams = (params: PatternParams): PatternParams => ({
  seed: params.seed >>> 0,
  fillThreshold: clampThreshold(params.fillThreshold),
})

export const randomPatternParams = (randomFn: () => number = Math.random): PatternParams =>
  normalizePatternParams({
    seed: Math.floor(randomFn() * 0xffffffff),
    fillThreshold: randomFn(),
  })
