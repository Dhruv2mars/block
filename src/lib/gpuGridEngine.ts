import { clampDimension } from './grid'
import { generateCandidatesWithTypeGpu } from './typegpuBatch'
import { signatureFromSeed } from './patternScoring'
import { getThemeTokens } from './theme'
import type {
  BatchParams,
  GridConfig,
  GpuGridEngine,
  PatternCandidate,
  PatternParams,
  ThemeTokens,
} from './types'

const MIN_CANVAS_SIZE = 240

const DEFAULT_BATCH: BatchParams = {
  dimension: 3,
  count: 16,
  preset: 'curated-strict',
  symmetryMode: 'none',
}

class CanvasGridEngine implements GpuGridEngine {
  private canvas: HTMLCanvasElement | null = null
  private context: CanvasRenderingContext2D | null = null

  private config: GridConfig = { dimension: 3, canvasSizePx: 560 }
  private pattern: PatternParams = { seed: 1, fillThreshold: 0.34 }
  private patternSignature = signatureFromSeed(3, 1, 0.34, 'none')
  private tokens: ThemeTokens = getThemeTokens('dark')
  private lastBatch: PatternCandidate[] = []
  private batchNonce = 1

  private buildSafeSignature(seed: number, fillThreshold: number): { seed: number; signature: string } {
    const total = this.config.dimension * this.config.dimension
    let nextSeed = seed >>> 0
    let signature = signatureFromSeed(this.config.dimension, nextSeed, fillThreshold, 'none')
    const empty = '0'.repeat(total)
    const full = '1'.repeat(total)

    for (let i = 0; i < 1_024 && (signature === empty || signature === full); i += 1) {
      nextSeed = (nextSeed + 1) >>> 0
      signature = signatureFromSeed(this.config.dimension, nextSeed, fillThreshold, 'none')
    }

    return { seed: nextSeed, signature }
  }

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
      const seed = (params.seed ?? this.pattern.seed) >>> 0
      const fillThreshold = Math.min(1, Math.max(0, params.fillThreshold ?? this.pattern.fillThreshold))
      const safe = this.buildSafeSignature(seed, fillThreshold)
      const candidate: PatternCandidate = {
        seed: safe.seed,
        fillThreshold,
        signature: safe.signature,
        score: 0,
        metrics: {
          filled: 0,
          density: 0,
          components: 0,
          isolated: 0,
          balanceX: 0,
          balanceY: 0,
          symmetryX: 0,
          symmetryY: 0,
          edgeTouch: 0,
        },
      }
      await this.applyCandidate(candidate)
      return
    }

    const batch = await this.regenerateBatch({
      dimension: this.config.dimension,
      count: this.lastBatch.length > 0 ? this.lastBatch.length : DEFAULT_BATCH.count,
    })
    if (batch.length > 0) {
      await this.applyCandidate(batch[0] as PatternCandidate)
    }
  }

  async regenerateBatch(params?: Partial<BatchParams>): Promise<PatternCandidate[]> {
    const merged: BatchParams = {
      ...DEFAULT_BATCH,
      ...params,
      dimension: clampDimension(params?.dimension ?? this.config.dimension),
      count: Math.max(1, Math.min(64, Math.round(params?.count ?? DEFAULT_BATCH.count))),
      seedBase:
        params?.seedBase ??
        (((Date.now() ^ (this.batchNonce * 2_654_435_761)) >>> 0) + this.batchNonce) >>> 0,
    }
    this.batchNonce += 1

    const list = await generateCandidatesWithTypeGpu(merged, this.patternSignature)
    this.lastBatch = list
    return list
  }

  async applyCandidate(candidate: PatternCandidate): Promise<void> {
    this.pattern = {
      seed: candidate.seed >>> 0,
      fillThreshold: Math.min(1, Math.max(0, candidate.fillThreshold)),
    }

    this.patternSignature = candidate.signature
    this.render()
  }

  private resolveSignature(dim: number): string {
    const expectedLength = dim * dim
    if (this.patternSignature.length === expectedLength) {
      return this.patternSignature
    }

    const fallback = signatureFromSeed(dim, this.pattern.seed, this.pattern.fillThreshold, 'none')
    this.patternSignature = fallback
    return fallback
  }

  render(): void {
    if (!this.canvas || !this.context) {
      return
    }

    const { width, height } = this.canvas
    const dim = clampDimension(this.config.dimension)
    const signature = this.resolveSignature(dim)

    const frameSize = Math.min(width, height)
    const offsetX = Math.floor((width - frameSize) / 2)
    const offsetY = Math.floor((height - frameSize) / 2)

    const baseCellSize = frameSize / dim
    const lineWidth = Math.min(2, Math.max(1, Math.round(baseCellSize * 0.018)))
    const outerPadding = lineWidth / 2
    const contentSize = frameSize - lineWidth
    const cellSize = contentSize / dim

    this.context.clearRect(0, 0, width, height)

    this.context.fillStyle = this.tokens.bg
    this.context.fillRect(offsetX, offsetY, frameSize, frameSize)

    this.context.fillStyle = this.tokens.fill
    for (let row = 0; row < dim; row += 1) {
      for (let col = 0; col < dim; col += 1) {
        const index = row * dim + col
        if (signature[index] !== '1') {
          continue
        }

        const cellX = offsetX + outerPadding + col * cellSize
        const cellY = offsetY + outerPadding + row * cellSize
        this.context.fillRect(
          Math.floor(cellX),
          Math.floor(cellY),
          Math.ceil(cellSize),
          Math.ceil(cellSize),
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
    this.lastBatch = []
  }
}

export const isWebGpuSupported = (): boolean =>
  typeof window !== 'undefined' && Boolean(navigator?.gpu)

export const createGpuGridEngine = (): GpuGridEngine => new CanvasGridEngine()
