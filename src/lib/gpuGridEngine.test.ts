import { describe, expect, it, vi } from 'vitest'

import { createGpuGridEngine } from './gpuGridEngine'
import type { PatternParams } from './types'

type EngineWithPattern = {
  pattern: PatternParams
  resize: (config: { dimension: number; canvasSizePx: number }) => void
  regenerate: (params?: Partial<PatternParams>) => Promise<void>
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
})
