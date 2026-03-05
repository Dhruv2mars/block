import { clampDimension, normalizePatternParams, randomPatternParams } from './grid'
import { getThemeTokens } from './theme'
import type { GridConfig, GpuGridEngine, PatternParams, ThemeTokens } from './types'

const MIN_CANVAS_SIZE = 240
const SEED_SEARCH_STEPS = 1_024

const hash32 = (value: number, seed: number): number => {
  let x = (value + Math.imul(seed, 747_796_405) + 2_891_336_453) >>> 0
  x = Math.imul(x ^ (x >>> 16), 2_246_822_519) >>> 0
  x = Math.imul(x ^ (x >>> 13), 3_266_489_917) >>> 0
  return (x ^ (x >>> 16)) >>> 0
}

const randomCellValue = (index: number, seed: number): number =>
  (hash32(index, seed) & 0xffff) / 65535

const clampThreshold01 = (value: number): number => Math.min(1, Math.max(0, value))

const toRandomThreshold = (value: number): number => Math.min(0.82, Math.max(0.18, value))

const getPatternSignature = (dimension: number, params: PatternParams): string => {
  const dim = clampDimension(dimension)
  const threshold = clampThreshold01(params.fillThreshold)
  let signature = ''

  for (let index = 0; index < dim * dim; index += 1) {
    signature += randomCellValue(index, params.seed) <= threshold ? '1' : '0'
  }

  return signature
}

type PatternStats = {
  filled: number
  components: number
  isolated: number
  density: number
}

const getPatternStats = (dimension: number, signature: string): PatternStats => {
  const dim = clampDimension(dimension)
  const total = dim * dim
  const filledIndices: number[] = []

  for (let i = 0; i < total; i += 1) {
    if (signature[i] === '1') {
      filledIndices.push(i)
    }
  }

  if (filledIndices.length === 0) {
    return { filled: 0, components: 0, isolated: 0, density: 0 }
  }

  const filledSet = new Set(filledIndices)
  const visited = new Set<number>()
  let components = 0
  let isolated = 0

  for (const start of filledIndices) {
    if (visited.has(start)) {
      continue
    }

    components += 1
    const stack = [start]
    visited.add(start)
    let compSize = 0

    while (stack.length > 0) {
      const current = stack.pop() as number
      compSize += 1
      const row = Math.floor(current / dim)
      const col = current % dim

      const neighbors = [
        [row - 1, col],
        [row + 1, col],
        [row, col - 1],
        [row, col + 1],
      ]

      for (const [nextRow, nextCol] of neighbors) {
        if (nextRow < 0 || nextCol < 0 || nextRow >= dim || nextCol >= dim) {
          continue
        }
        const next = nextRow * dim + nextCol
        if (!filledSet.has(next) || visited.has(next)) {
          continue
        }
        visited.add(next)
        stack.push(next)
      }
    }

    if (compSize === 1) {
      isolated += 1
    }
  }

  return {
    filled: filledIndices.length,
    components,
    isolated,
    density: filledIndices.length / total,
  }
}

const isLogoFriendlySignature = (dimension: number, signature: string): boolean => {
  const dim = clampDimension(dimension)
  const total = dim * dim
  const stats = getPatternStats(dim, signature)

  if (stats.filled === 0 || stats.filled === total) {
    return false
  }

  if (dim <= 2) {
    return stats.filled >= 1 && stats.filled <= 3
  }

  if (dim <= 3 && stats.filled < 2) {
    return false
  }

  const minDensity = dim <= 3 ? 0.22 : dim <= 6 ? 0.14 : 0.08
  const maxDensity = dim <= 3 ? 0.78 : dim <= 6 ? 0.62 : 0.44
  if (stats.density < minDensity || stats.density > maxDensity) {
    return false
  }

  const maxComponents = dim <= 3 ? 2 : dim <= 6 ? 4 : Math.max(4, Math.ceil(dim / 3))
  if (stats.components > maxComponents) {
    return false
  }

  return stats.isolated <= Math.floor(stats.filled * 0.34)
}

const ensureFilledPattern = (
  dimension: number,
  pattern: PatternParams,
): { pattern: PatternParams; signature: string } => {
  const normalized = normalizePatternParams(pattern)
  let signature = getPatternSignature(dimension, normalized)
  const allFilled = '1'.repeat(clampDimension(dimension) * clampDimension(dimension))
  if (signature.includes('1') && signature !== allFilled) {
    return { pattern: normalized, signature }
  }

  let seed = normalized.seed
  for (let i = 0; i < SEED_SEARCH_STEPS; i += 1) {
    seed = (seed + 1) >>> 0
    const candidate = { seed, fillThreshold: normalized.fillThreshold }
    signature = getPatternSignature(dimension, candidate)
    if (signature.includes('1') && signature !== allFilled) {
      return { pattern: candidate, signature }
    }
  }

  const fallbackThreshold = clampDimension(dimension) <= 3 ? 0.36 : 0.24
  const fallback = { seed, fillThreshold: Math.max(fallbackThreshold, normalized.fillThreshold) }
  signature = getPatternSignature(dimension, fallback)
  return { pattern: fallback, signature }
}

const walkForLogoPattern = (
  dimension: number,
  seedStart: number,
  threshold: number,
  blockedSignature: string,
): { pattern: PatternParams; signature: string } | null => {
  let seed = seedStart >>> 0
  for (let i = 0; i < SEED_SEARCH_STEPS; i += 1) {
    const candidate = ensureFilledPattern(dimension, { seed, fillThreshold: threshold })
    if (
      candidate.signature !== blockedSignature &&
      isLogoFriendlySignature(dimension, candidate.signature)
    ) {
      return candidate
    }
    seed = (seed + 1) >>> 0
  }
  return null
}

class CanvasGridEngine implements GpuGridEngine {
  private canvas: HTMLCanvasElement | null = null
  private context: CanvasRenderingContext2D | null = null

  private config: GridConfig = { dimension: 3, canvasSizePx: 560 }
  private pattern: PatternParams = randomPatternParams()
  private patternSignature = getPatternSignature(this.config.dimension, this.pattern)
  private tokens: ThemeTokens = getThemeTokens('dark')

  async init(canvas: HTMLCanvasElement): Promise<void> {
    const context = canvas.getContext('2d')

    if (!context) {
      throw new Error('Canvas 2D context unavailable')
    }

    this.canvas = canvas
    this.context = context
    this.context.imageSmoothingEnabled = false

    this.render()
  }

  resize(config: GridConfig): void {
    this.config = {
      dimension: clampDimension(config.dimension),
      canvasSizePx: Math.max(MIN_CANVAS_SIZE, Math.round(config.canvasSizePx)),
    }

    if (!this.canvas) {
      return
    }

    const dpr = window.devicePixelRatio || 1
    const logicalSize = this.config.canvasSizePx

    this.canvas.style.width = `${logicalSize}px`
    this.canvas.style.height = `${logicalSize}px`
    this.canvas.width = Math.floor(logicalSize * dpr)
    this.canvas.height = Math.floor(logicalSize * dpr)

    this.render()
  }

  async regenerate(params?: Partial<PatternParams>): Promise<void> {
    if (params) {
      const next = normalizePatternParams({
        seed: params.seed ?? this.pattern.seed,
        fillThreshold: params.fillThreshold ?? this.pattern.fillThreshold,
      })
      const ensured = ensureFilledPattern(this.config.dimension, next)
      this.pattern = ensured.pattern
      this.patternSignature = ensured.signature
    } else {
      let chosen: { pattern: PatternParams; signature: string } | null = null
      let fallback: { pattern: PatternParams; signature: string } | null = null
      const logoThreshold =
        clampDimension(this.config.dimension) <= 3
          ? 0.36
          : clampDimension(this.config.dimension) <= 6
            ? 0.26
            : 0.18

      for (let attempt = 0; attempt < 12; attempt += 1) {
        const next = randomPatternParams()
        const ensured = ensureFilledPattern(this.config.dimension, {
          seed: next.seed,
          fillThreshold: toRandomThreshold(next.fillThreshold),
        })

        if (ensured.signature === this.patternSignature) {
          const walked = walkForLogoPattern(
            this.config.dimension,
            (ensured.pattern.seed + 1) >>> 0,
            ensured.pattern.fillThreshold,
            this.patternSignature,
          )
          if (walked) {
            chosen = walked
            break
          }
          continue
        }

        if (isLogoFriendlySignature(this.config.dimension, ensured.signature)) {
          chosen = ensured
          break
        }

        fallback = fallback ?? ensured
      }

      if (!chosen) {
        chosen =
          walkForLogoPattern(
            this.config.dimension,
            (this.pattern.seed + 1) >>> 0,
            Math.max(logoThreshold, this.pattern.fillThreshold),
            this.patternSignature,
          ) ?? fallback
      }

      if (!chosen || !isLogoFriendlySignature(this.config.dimension, chosen.signature)) {
        chosen =
          walkForLogoPattern(this.config.dimension, 1, logoThreshold, this.patternSignature) ??
          chosen
      }

      if (!chosen || !isLogoFriendlySignature(this.config.dimension, chosen.signature)) {
        chosen = ensureFilledPattern(this.config.dimension, {
          seed: (this.pattern.seed + 1) >>> 0,
          fillThreshold: logoThreshold,
        })
      }

      this.pattern = chosen.pattern
      this.patternSignature = chosen.signature
    }

    this.render()
  }

  render(): void {
    if (!this.canvas || !this.context) {
      return
    }

    const { width, height } = this.canvas
    const dim = clampDimension(this.config.dimension)

    const frameSize = Math.min(width, height)
    const offsetX = Math.floor((width - frameSize) / 2)
    const offsetY = Math.floor((height - frameSize) / 2)
    const outerPadding = Math.floor(frameSize * 0.06)
    const contentSize = frameSize - outerPadding * 2
    const cellSize = contentSize / dim

    const threshold = clampThreshold01(this.pattern.fillThreshold)
    const fillInset = Math.max(1, Math.floor(cellSize * 0.08))
    const lineWidth = Math.min(2, Math.max(1, Math.round(cellSize * 0.018)))

    this.context.clearRect(0, 0, width, height)

    this.context.fillStyle = this.tokens.bg
    this.context.fillRect(offsetX, offsetY, frameSize, frameSize)

    this.context.fillStyle = this.tokens.fill
    for (let row = 0; row < dim; row += 1) {
      for (let col = 0; col < dim; col += 1) {
        const index = row * dim + col
        if (randomCellValue(index, this.pattern.seed) > threshold) {
          continue
        }

        const cellX = offsetX + outerPadding + col * cellSize
        const cellY = offsetY + outerPadding + row * cellSize
        this.context.fillRect(
          Math.floor(cellX + fillInset),
          Math.floor(cellY + fillInset),
          Math.ceil(cellSize - fillInset * 2),
          Math.ceil(cellSize - fillInset * 2),
        )
      }
    }

    this.context.strokeStyle = this.tokens.grid
    this.context.lineWidth = lineWidth
    this.context.beginPath()

    const start = offsetX + outerPadding
    const end = offsetX + outerPadding + contentSize
    const top = offsetY + outerPadding
    const bottom = offsetY + outerPadding + contentSize
    const align = (value: number): number =>
      lineWidth % 2 === 1 ? Math.round(value) + 0.5 : Math.round(value)

    for (let i = 0; i <= dim; i += 1) {
      const x = align(start + i * cellSize)
      this.context.moveTo(x, top)
      this.context.lineTo(x, bottom)

      const y = align(top + i * cellSize)
      this.context.moveTo(start, y)
      this.context.lineTo(end, y)
    }

    this.context.stroke()
  }

  setTheme(tokens: ThemeTokens): void {
    this.tokens = tokens
    this.render()
  }

  dispose(): void {
    this.canvas = null
    this.context = null
  }
}

export const isWebGpuSupported = (): boolean => typeof window !== 'undefined'

export const createGpuGridEngine = (): GpuGridEngine => new CanvasGridEngine()
