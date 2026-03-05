import { clampDimension, normalizePatternParams, randomPatternParams } from './grid'
import { getThemeTokens } from './theme'
import type { GridConfig, GpuGridEngine, PatternParams, ThemeTokens } from './types'

const MIN_CANVAS_SIZE = 240

const hash32 = (value: number, seed: number): number => {
  let x = (value + Math.imul(seed, 747_796_405) + 2_891_336_453) >>> 0
  x = Math.imul(x ^ (x >>> 16), 2_246_822_519) >>> 0
  x = Math.imul(x ^ (x >>> 13), 3_266_489_917) >>> 0
  return (x ^ (x >>> 16)) >>> 0
}

const randomCellValue = (index: number, seed: number): number =>
  (hash32(index, seed) & 0xffff) / 65535

const toRandomThreshold = (value: number): number => Math.min(0.82, Math.max(0.18, value))

const getPatternSignature = (dimension: number, params: PatternParams): string => {
  const dim = clampDimension(dimension)
  const threshold = toRandomThreshold(params.fillThreshold)
  let signature = ''

  for (let index = 0; index < dim * dim; index += 1) {
    signature += randomCellValue(index, params.seed) < threshold ? '1' : '0'
  }

  return signature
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
      this.pattern = normalizePatternParams({
        seed: params.seed ?? this.pattern.seed,
        fillThreshold: params.fillThreshold ?? this.pattern.fillThreshold,
      })
      this.patternSignature = getPatternSignature(this.config.dimension, this.pattern)
    } else {
      let next = randomPatternParams()
      this.pattern = {
        seed: next.seed,
        fillThreshold: toRandomThreshold(next.fillThreshold),
      }
      let nextSignature = getPatternSignature(this.config.dimension, this.pattern)

      let attempts = 0
      while (nextSignature === this.patternSignature && attempts < 64) {
        next = randomPatternParams()
        this.pattern = {
          seed: next.seed,
          fillThreshold: toRandomThreshold(next.fillThreshold),
        }
        nextSignature = getPatternSignature(this.config.dimension, this.pattern)
        attempts += 1
      }

      if (nextSignature === this.patternSignature) {
        let seed = (this.pattern.seed + 1) >>> 0
        for (let i = 0; i < 4_096 && nextSignature === this.patternSignature; i += 1) {
          this.pattern = { seed, fillThreshold: this.pattern.fillThreshold }
          nextSignature = getPatternSignature(this.config.dimension, this.pattern)
          seed = (seed + 1) >>> 0
        }
      }

      this.patternSignature = nextSignature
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

    const threshold = Math.min(0.82, Math.max(0.18, this.pattern.fillThreshold))
    const fillInset = Math.max(1, Math.floor(cellSize * 0.08))
    const lineWidth = Math.max(1, Math.floor(cellSize * 0.085))

    this.context.clearRect(0, 0, width, height)

    this.context.fillStyle = this.tokens.bg
    this.context.fillRect(offsetX, offsetY, frameSize, frameSize)

    this.context.fillStyle = this.tokens.fill
    for (let row = 0; row < dim; row += 1) {
      for (let col = 0; col < dim; col += 1) {
        const index = row * dim + col
        if (randomCellValue(index, this.pattern.seed) >= threshold) {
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

    for (let i = 0; i <= dim; i += 1) {
      const x = start + i * cellSize
      this.context.moveTo(x, top)
      this.context.lineTo(x, bottom)

      const y = top + i * cellSize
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
