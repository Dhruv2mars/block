import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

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

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = appliedTheme
    root.style.colorScheme = appliedTheme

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
    <main className="studio-shell">
      <header className="hero-block">
        <p className="eyebrow">identity playground</p>
        <h1>block</h1>
        <p className="intro">
          Fast visual lab for grid-based logo marks. Shift size, regenerate motifs, lock theme contrast.
        </p>
      </header>

      <div className="workspace-grid">
        <section className="control-panel">
          <div className="panel-head">
            <h2>Pattern Controls</h2>
            <span className="badge">{ready ? 'GPU live' : 'booting'}</span>
          </div>

          <div className="control-group">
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
            <div className="preset-row" aria-label="Grid presets">
              {[3, 4, 5, 8, 12].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={dimension === preset ? 'active' : ''}
                  onClick={() => onDimensionChange(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="control-group">
            <p className="group-title">Theme mode</p>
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

          <button type="button" className="regen-button" onClick={onRegenerate} disabled={unavailable || !ready}>
            Regenerate
          </button>
        </section>

        <section className="stage-panel" aria-live="polite">
          {unavailable ? (
            <div className="fallback">
              <h2>WebGPU not available</h2>
              <p>Use a WebGPU-enabled Chromium build to run the full TypeGPU render path.</p>
              {errorMessage ? <code>{errorMessage}</code> : null}
            </div>
          ) : (
            <>
              <div className="stage-frame">
                <canvas ref={canvasRef} aria-label="Pattern canvas" />
              </div>
              <div className="legend-row">
                <span>
                  <i className="swatch grid" />
                  Grid
                </span>
                <span>
                  <i className="swatch fill" />
                  Fill
                </span>
                <span>
                  <i className="swatch bg" />
                  Background
                </span>
              </div>
              <p className="stage-note">Balanced marks. Connected forms. No empty states.</p>
            </>
          )}
        </section>
      </div>
    </main>
  )
}

export default App
