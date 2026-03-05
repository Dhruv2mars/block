import { clampDimension } from './grid'
import type {
  BatchParams,
  PatternCandidate,
  PatternMetrics,
  ScorePreset,
  SymmetryMode,
} from './types'

const hash32 = (value: number, seed: number): number => {
  let x = (value + Math.imul(seed, 747_796_405) + 2_891_336_453) >>> 0
  x = Math.imul(x ^ (x >>> 16), 2_246_822_519) >>> 0
  x = Math.imul(x ^ (x >>> 13), 3_266_489_917) >>> 0
  return (x ^ (x >>> 16)) >>> 0
}

const randomCellValue = (index: number, seed: number): number =>
  (hash32(index, seed) & 0xffff) / 65535

const thresholdRange = (preset: ScorePreset): [number, number] => {
  if (preset === 'curated-strict') {
    return [0.24, 0.46]
  }
  if (preset === 'balanced') {
    return [0.18, 0.58]
  }
  return [0.12, 0.68]
}

const thresholdFromSeed = (seed: number, preset: ScorePreset): number => {
  const [min, max] = thresholdRange(preset)
  const t = (hash32(9_781, seed) & 0xffff) / 65535
  return min + (max - min) * t
}

const mappedCoordinates = (
  row: number,
  col: number,
  dimension: number,
  symmetryMode: SymmetryMode,
): [number, number] => {
  let mappedRow = row
  let mappedCol = col
  if (symmetryMode === 'mirror-x' || symmetryMode === 'both') {
    mappedRow = Math.min(row, dimension - 1 - row)
  }
  if (symmetryMode === 'mirror-y' || symmetryMode === 'both') {
    mappedCol = Math.min(col, dimension - 1 - col)
  }
  return [mappedRow, mappedCol]
}

export const signatureFromSeed = (
  dimension: number,
  seed: number,
  fillThreshold: number,
  symmetryMode: SymmetryMode,
): string => {
  const dim = clampDimension(dimension)
  const threshold = Math.min(1, Math.max(0, fillThreshold))
  let signature = ''

  for (let row = 0; row < dim; row += 1) {
    for (let col = 0; col < dim; col += 1) {
      const [sourceRow, sourceCol] = mappedCoordinates(row, col, dim, symmetryMode)
      const sourceIndex = sourceRow * dim + sourceCol
      signature += randomCellValue(sourceIndex, seed) <= threshold ? '1' : '0'
    }
  }

  return signature
}

const countComponents = (
  dimension: number,
  filledSet: Set<number>,
): { components: number; isolated: number } => {
  const visited = new Set<number>()
  let components = 0
  let isolated = 0

  for (const start of filledSet) {
    if (visited.has(start)) {
      continue
    }
    components += 1
    let componentSize = 0
    const stack = [start]
    visited.add(start)

    while (stack.length > 0) {
      const current = stack.pop() as number
      componentSize += 1
      const row = Math.floor(current / dimension)
      const col = current % dimension
      const neighbors = [
        [row - 1, col],
        [row + 1, col],
        [row, col - 1],
        [row, col + 1],
      ]

      for (const [nRow, nCol] of neighbors) {
        if (nRow < 0 || nCol < 0 || nRow >= dimension || nCol >= dimension) {
          continue
        }
        const next = nRow * dimension + nCol
        if (!filledSet.has(next) || visited.has(next)) {
          continue
        }
        visited.add(next)
        stack.push(next)
      }
    }

    if (componentSize === 1) {
      isolated += 1
    }
  }

  return { components, isolated }
}

const symmetryScoreX = (dimension: number, signature: string): number => {
  let same = 0
  let total = 0
  for (let row = 0; row < dimension; row += 1) {
    for (let col = 0; col < dimension; col += 1) {
      const a = row * dimension + col
      const b = (dimension - 1 - row) * dimension + col
      same += signature[a] === signature[b] ? 1 : 0
      total += 1
    }
  }
  return total === 0 ? 0 : same / total
}

const symmetryScoreY = (dimension: number, signature: string): number => {
  let same = 0
  let total = 0
  for (let row = 0; row < dimension; row += 1) {
    for (let col = 0; col < dimension; col += 1) {
      const a = row * dimension + col
      const b = row * dimension + (dimension - 1 - col)
      same += signature[a] === signature[b] ? 1 : 0
      total += 1
    }
  }
  return total === 0 ? 0 : same / total
}

export const computePatternMetrics = (dimension: number, signature: string): PatternMetrics => {
  const dim = clampDimension(dimension)
  const totalCells = dim * dim
  const filledSet = new Set<number>()

  let left = 0
  let right = 0
  let top = 0
  let bottom = 0
  let edge = 0

  for (let index = 0; index < totalCells; index += 1) {
    if (signature[index] !== '1') {
      continue
    }
    filledSet.add(index)
    const row = Math.floor(index / dim)
    const col = index % dim

    if (col < dim / 2) {
      left += 1
    } else if (col >= Math.ceil(dim / 2)) {
      right += 1
    }

    if (row < dim / 2) {
      top += 1
    } else if (row >= Math.ceil(dim / 2)) {
      bottom += 1
    }

    if (row === 0 || col === 0 || row === dim - 1 || col === dim - 1) {
      edge += 1
    }
  }

  const filled = filledSet.size
  const { components, isolated } = countComponents(dim, filledSet)
  const density = totalCells === 0 ? 0 : filled / totalCells
  const balanceX = filled === 0 ? 0 : 1 - Math.abs(left - right) / filled
  const balanceY = filled === 0 ? 0 : 1 - Math.abs(top - bottom) / filled

  return {
    filled,
    density,
    components,
    isolated,
    balanceX: Math.max(0, Math.min(1, balanceX)),
    balanceY: Math.max(0, Math.min(1, balanceY)),
    symmetryX: symmetryScoreX(dim, signature),
    symmetryY: symmetryScoreY(dim, signature),
    edgeTouch: filled === 0 ? 0 : edge / filled,
  }
}

const hammingDistanceRatio = (a: string, b: string): number => {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 1
  }
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      diff += 1
    }
  }
  return diff / a.length
}

export const scorePatternCandidate = (
  candidate: PatternCandidate,
  dimension: number,
  preset: ScorePreset,
  symmetryMode: SymmetryMode,
  previousSignature?: string,
): number => {
  const dim = clampDimension(dimension)
  const total = dim * dim
  const metrics = candidate.metrics

  if (metrics.filled === 0 || metrics.filled === total) {
    return -1_000
  }

  const densityTarget = preset === 'curated-strict' ? 0.34 : preset === 'balanced' ? 0.31 : 0.28
  const densityWeight =
    preset === 'curated-strict' ? 96 : preset === 'balanced' ? 62 : 36
  const componentsWeight =
    preset === 'curated-strict' ? 20 : preset === 'balanced' ? 13 : 7
  const isolatedWeight =
    preset === 'curated-strict' ? 28 : preset === 'balanced' ? 18 : 9
  const balanceWeight = preset === 'curated-strict' ? 20 : preset === 'balanced' ? 14 : 8

  let score = 100
  score -= Math.abs(metrics.density - densityTarget) * densityWeight
  score -= Math.max(0, metrics.components - 1) * componentsWeight
  score -= metrics.isolated * isolatedWeight
  score += (metrics.balanceX + metrics.balanceY - 1.2) * balanceWeight

  if (dim <= 3 && metrics.filled < 2) {
    score -= 60
  }

  if (symmetryMode === 'mirror-x' || symmetryMode === 'both') {
    score += metrics.symmetryX * 12
  }
  if (symmetryMode === 'mirror-y' || symmetryMode === 'both') {
    score += metrics.symmetryY * 12
  }

  if (metrics.edgeTouch < 0.12 || metrics.edgeTouch > 0.9) {
    score -= 8
  }

  if (previousSignature) {
    score += hammingDistanceRatio(candidate.signature, previousSignature) * 14
  }

  return score
}

const normalizeBatch = (params: BatchParams): BatchParams => ({
  dimension: clampDimension(params.dimension),
  count: Math.max(1, Math.min(64, Math.round(params.count))),
  preset: params.preset,
  symmetryMode: params.symmetryMode,
  seedBase: params.seedBase,
})

export const generateCandidatesCpu = (
  params: BatchParams,
  previousSignature?: string,
): PatternCandidate[] => {
  const normalized = normalizeBatch(params)
  const seen = new Set<string>()
  const candidates: PatternCandidate[] = []
  const totalCells = normalized.dimension * normalized.dimension

  const hardLimit = Math.max(4_096, normalized.count * 512)
  for (let i = 0; i < hardLimit; i += 1) {
    const seedBase = normalized.seedBase ?? ((Date.now() + performance.now()) >>> 0)
    const seed = hash32(i + 17, seedBase)
    const fillThreshold = thresholdFromSeed(seed, normalized.preset)
    const signature = signatureFromSeed(
      normalized.dimension,
      seed,
      fillThreshold,
      normalized.symmetryMode,
    )

    if (
      seen.has(signature) ||
      signature === previousSignature ||
      signature === '0'.repeat(totalCells) ||
      signature === '1'.repeat(totalCells)
    ) {
      continue
    }

    const metrics = computePatternMetrics(normalized.dimension, signature)
    const candidate: PatternCandidate = {
      seed,
      fillThreshold,
      signature,
      score: 0,
      metrics,
    }
    candidate.score = scorePatternCandidate(
      candidate,
      normalized.dimension,
      normalized.preset,
      normalized.symmetryMode,
      previousSignature,
    )
    seen.add(signature)
    candidates.push(candidate)
  }

  candidates.sort((a, b) => b.score - a.score)
  return candidates.slice(0, normalized.count)
}
