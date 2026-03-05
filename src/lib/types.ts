export interface GridConfig {
  dimension: number
  canvasSizePx: number
}

export interface PatternParams {
  seed: number
  fillThreshold: number
}

export type ThemeMode = 'system' | 'light' | 'dark'
export type AppliedTheme = 'light' | 'dark'
export type ScorePreset = 'curated-strict' | 'balanced' | 'exploratory'
export type SymmetryMode = 'none' | 'mirror-x' | 'mirror-y' | 'both'

export interface PatternMetrics {
  filled: number
  density: number
  components: number
  isolated: number
  balanceX: number
  balanceY: number
  symmetryX: number
  symmetryY: number
  edgeTouch: number
}

export interface PatternCandidate {
  seed: number
  fillThreshold: number
  signature: string
  score: number
  metrics: PatternMetrics
}

export interface BatchParams {
  dimension: number
  count: number
  preset: ScorePreset
  symmetryMode: SymmetryMode
  seedBase?: number
}

export interface ThemeTokens {
  bg: string
  grid: string
  fill: string
  text: string
}

export interface GpuGridEngine {
  init(canvas: HTMLCanvasElement): Promise<void>
  resize(config: GridConfig): void
  regenerate(params?: Partial<PatternParams>): Promise<void>
  regenerateBatch(params?: Partial<BatchParams>): Promise<PatternCandidate[]>
  applyCandidate(candidate: PatternCandidate): Promise<void>
  render(): void
  setTheme(tokens: ThemeTokens): void
  dispose(): void
}
