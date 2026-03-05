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
  render(): void
  setTheme(tokens: ThemeTokens): void
  dispose(): void
}
