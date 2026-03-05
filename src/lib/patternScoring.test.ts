import { describe, expect, it } from 'vitest'

import {
  computePatternMetrics,
  generateCandidatesCpu,
  resolveCandidateSearchLimit,
  scorePatternCandidate,
  signatureFromSeed,
} from './patternScoring'
import type { PatternCandidate } from './types'

describe('pattern scoring', () => {
  it('computes core metrics from signature', () => {
    const metrics = computePatternMetrics(3, '010111010')

    expect(metrics.filled).toBe(5)
    expect(metrics.density).toBeCloseTo(5 / 9)
    expect(metrics.components).toBe(1)
    expect(metrics.isolated).toBe(0)
  })

  it('gives lower score to noisy sparse mark in strict preset', () => {
    const clean: PatternCandidate = {
      seed: 1,
      fillThreshold: 0.3,
      signature: '010111010',
      metrics: computePatternMetrics(3, '010111010'),
      score: 0,
    }
    const noisy: PatternCandidate = {
      seed: 2,
      fillThreshold: 0.3,
      signature: '100000001',
      metrics: computePatternMetrics(3, '100000001'),
      score: 0,
    }

    expect(scorePatternCandidate(clean, 3, 'curated-strict', 'none')).toBeGreaterThan(
      scorePatternCandidate(noisy, 3, 'curated-strict', 'none'),
    )
  })

  it('mirrors signatures when symmetry mode is both', () => {
    const signature = signatureFromSeed(5, 91, 0.32, 'both')
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const idx = row * 5 + col
        const mirrorX = (4 - row) * 5 + col
        const mirrorY = row * 5 + (4 - col)
        expect(signature[idx]).toBe(signature[mirrorX])
        expect(signature[idx]).toBe(signature[mirrorY])
      }
    }
  })

  it('returns deduped sorted candidates with requested count', () => {
    const list = generateCandidatesCpu({
      dimension: 4,
      count: 16,
      preset: 'curated-strict',
      symmetryMode: 'none',
      seedBase: 19,
    })

    expect(list).toHaveLength(16)
    expect(new Set(list.map((item) => item.signature)).size).toBe(16)
    expect(list[0].score).toBeGreaterThanOrEqual(list[1].score)
  })

  it('uses smaller candidate search limits for larger dimensions', () => {
    const small = resolveCandidateSearchLimit(4, 16, 'curated-strict')
    const large = resolveCandidateSearchLimit(64, 16, 'curated-strict')

    expect(large).toBeLessThan(small)
    expect(large).toBeGreaterThanOrEqual(16)
  })
})
