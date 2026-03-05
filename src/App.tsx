import { useEffect, useMemo, useRef, useState } from 'react'

import './App.css'

import { MAX_DIMENSION, MIN_DIMENSION, clampDimension } from './lib/grid'
import { createGpuGridEngine, isWebGpuSupported } from './lib/gpuGridEngine'
import {
  getThemeTokens,
  resolveAppliedTheme,
  resolveInitialThemeMode,
  type ThemeMode,
} from './lib/theme'
import type { GpuGridEngine } from './lib/types'

const STORAGE_KEY = 'block-theme-mode'
const CANVAS_SIZE = 560

const getSystemPrefersDark = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true
  }

  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function App() {
  const [dimension, setDimension] = useState<number>(3)
  const [themeMode, setThemeMode] = useState<ThemeMode>(() =>
    resolveInitialThemeMode(localStorage.getItem(STORAGE_KEY)),
  )
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getSystemPrefersDark)
  const [ready, setReady] = useState<boolean>(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const supportsWebGpu = isWebGpuSupported()
  const appliedTheme = resolveAppliedTheme(themeMode, systemPrefersDark)
  const tokens = useMemo(() => getThemeTokens(appliedTheme), [appliedTheme])

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<GpuGridEngine | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }

    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent): void => {
      setSystemPrefersDark(event.matches)
    }

    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, themeMode)
  }, [themeMode])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = appliedTheme

    root.style.setProperty('--color-bg', tokens.bg)
    root.style.setProperty('--color-grid', tokens.grid)
    root.style.setProperty('--color-fill', tokens.fill)
    root.style.setProperty('--color-text', tokens.text)
  }, [appliedTheme, tokens])

  useEffect(() => {
    if (!supportsWebGpu || !canvasRef.current) {
      return
    }

    const engine = createGpuGridEngine()
    engineRef.current = engine

    let alive = true

    const boot = async (): Promise<void> => {
      try {
        await engine.init(canvasRef.current as HTMLCanvasElement)
        if (!alive) {
          return
        }

        engine.resize({ dimension, canvasSizePx: CANVAS_SIZE })
        engine.setTheme(tokens)
        await engine.regenerate()
        if (alive) {
          setReady(true)
        }
      } catch (error) {
        if (alive) {
          const message =
            error instanceof Error ? error.message : 'Unknown GPU initialization error'
          setErrorMessage(message)
        }
      }
    }

    void boot()

    return () => {
      alive = false
      setReady(false)
      engine.dispose()
      engineRef.current = null
    }
    // init once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supportsWebGpu])

  useEffect(() => {
    const engine = engineRef.current
    if (!ready || !engine) {
      return
    }

    engine.resize({ dimension, canvasSizePx: CANVAS_SIZE })
    void engine.regenerate()
  }, [dimension, ready])

  useEffect(() => {
    const engine = engineRef.current
    if (!ready || !engine) {
      return
    }

    engine.setTheme(tokens)
  }, [ready, tokens])

  const onRegenerate = (): void => {
    void engineRef.current?.regenerate()
  }

  const onDimensionChange = (value: number): void => {
    setDimension(clampDimension(value))
  }

  const unavailable = !supportsWebGpu || Boolean(errorMessage)

  return (
    <main className="app-shell">
      <header className="title-block">
        <h1>block</h1>
        <p>
          Explore grid-cell logos. Random patterns, muted fills, sharp structure.
        </p>
      </header>

      <section className="control-block">
        <label htmlFor="grid-size">Grid size</label>
        <div className="dimension-row">
          <input
            id="grid-size"
            type="range"
            min={MIN_DIMENSION}
            max={MAX_DIMENSION}
            value={dimension}
            onChange={(event) => onDimensionChange(Number(event.target.value))}
          />
          <span>{`${dimension} x ${dimension}`}</span>
        </div>

        <div className="button-row">
          <button type="button" onClick={onRegenerate} disabled={unavailable || !ready}>
            Regenerate
          </button>

          <div className="theme-switch" role="group" aria-label="Theme mode">
            {(['system', 'light', 'dark'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={themeMode === mode ? 'active' : ''}
                onClick={() => setThemeMode(mode)}
              >
                {mode[0].toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="canvas-block" aria-live="polite">
        {unavailable ? (
          <div className="fallback">
            <h2>WebGPU not available</h2>
            <p>
              Use a WebGPU-enabled Chromium build to run the full TypeGPU render path.
            </p>
            {errorMessage ? <code>{errorMessage}</code> : null}
          </div>
        ) : (
          <canvas ref={canvasRef} aria-label="Pattern canvas" />
        )}
      </section>
    </main>
  )
}

export default App
