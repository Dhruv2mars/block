import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import './App.css'
import { ModeToggle } from './components/mode-toggle'

import { MAX_DIMENSION, MIN_DIMENSION, clampDimension } from './lib/grid'
import { createGpuGridEngine, isWebGpuSupported } from './lib/gpuGridEngine'
import {
  getThemeTokens,
  resolveAppliedTheme,
  resolveInitialThemeMode,
  type ThemeMode,
} from './lib/theme'
import type {
  GpuGridEngine,
  PatternCandidate,
  ScorePreset,
  SymmetryMode,
} from './lib/types'

const STORAGE_KEY = 'block-theme-mode'
const CANVAS_SIZE = 560

const PRESET_LABELS: Record<ScorePreset, string> = {
  'curated-strict': 'Curated strict',
  balanced: 'Balanced',
  exploratory: 'Exploratory',
}

const SYMMETRY_LABELS: Record<SymmetryMode, string> = {
  none: 'None',
  'mirror-x': 'Mirror X',
  'mirror-y': 'Mirror Y',
  both: 'Both',
}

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
  const [preset, setPreset] = useState<ScorePreset>('curated-strict')
  const [symmetryMode, setSymmetryMode] = useState<SymmetryMode>('none')
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getSystemPrefersDark)
  const [ready, setReady] = useState<boolean>(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [candidates, setCandidates] = useState<PatternCandidate[]>([])
  const [activeSignature, setActiveSignature] = useState<string>('')

  const supportsWebGpu = isWebGpuSupported()
  const appliedTheme = resolveAppliedTheme(themeMode, systemPrefersDark)
  const tokens = useMemo(() => getThemeTokens(appliedTheme), [appliedTheme])

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<GpuGridEngine | null>(null)
  const refreshVersionRef = useRef(0)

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

  const refreshCandidates = async (nextDimension = dimension): Promise<void> => {
    const engine = engineRef.current as GpuGridEngine

    const version = refreshVersionRef.current + 1
    refreshVersionRef.current = version

    const next = await engine.regenerateBatch({
      dimension: nextDimension,
      count: 16,
      preset,
      symmetryMode,
    })

    if (refreshVersionRef.current !== version || engineRef.current !== engine) {
      return
    }

    setCandidates(next)
    if (next.length > 0) {
      const top = next[0] as PatternCandidate
      void engine.applyCandidate(top)
      setActiveSignature(top.signature)
    }
  }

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
        await refreshCandidates(dimension)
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
      refreshVersionRef.current += 1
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
  }, [dimension, ready])

  useEffect(() => {
    const engine = engineRef.current
    if (!ready || !engine) {
      return
    }

    const timeout = window.setTimeout(() => {
      void refreshCandidates(dimension)
    }, 90)

    return () => window.clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimension, preset, symmetryMode, ready])

  useEffect(() => {
    const engine = engineRef.current
    if (!ready || !engine) {
      return
    }

    engine.setTheme(tokens)
  }, [ready, tokens])

  const onRegenerate = (): void => {
    void refreshCandidates(dimension)
  }

  const onDimensionChange = (value: number): void => {
    setDimension(clampDimension(value))
  }

  const onCandidateClick = (candidate: PatternCandidate): void => {
    void engineRef.current?.applyCandidate(candidate)
    setActiveSignature(candidate.signature)
  }

  const unavailable = !supportsWebGpu || Boolean(errorMessage)

  return (
    <main className="studio-shell">
      <header className="hero-block">
        <div className="hero-top-row">
          <div className="hero-copy">
            <p className="eyebrow">Identity System Lab</p>
            <div className="wordmark-row">
              <h1>block</h1>
              <i aria-hidden="true" />
            </div>
            <p className="intro">Craft cleaner grid marks. Regenerate curated candidates instantly.</p>
            <p className="hero-meta">TypeGPU scored · 16 candidates per run · logo-first</p>
          </div>

          <div className="hero-toggle-slot" aria-label="Theme control">
            <ModeToggle appliedTheme={appliedTheme} onChange={setThemeMode} />
          </div>
        </div>
      </header>

      <div className="workspace-grid">
        <section className="control-panel">
          <div className="panel-head">
            <h2>Pattern Controls</h2>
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
              {[3, 4, 5, 8, 12].map((presetValue) => (
                <button
                  key={presetValue}
                  type="button"
                  className={dimension === presetValue ? 'active' : ''}
                  onClick={() => onDimensionChange(presetValue)}
                >
                  {presetValue}
                </button>
              ))}
            </div>
          </div>

          <div className="control-group">
            <p className="group-title">Quality profile</p>
            <div className="theme-switch" role="group" aria-label="Quality profile">
              {(['curated-strict', 'balanced', 'exploratory'] as const).map((profile) => (
                <button
                  key={profile}
                  type="button"
                  className={preset === profile ? 'active' : ''}
                  onClick={() => setPreset(profile)}
                >
                  {PRESET_LABELS[profile]}
                </button>
              ))}
            </div>
          </div>

          <div className="control-group">
            <p className="group-title">Symmetry</p>
            <div className="theme-switch" role="group" aria-label="Symmetry mode">
              {(['none', 'mirror-x', 'mirror-y', 'both'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={symmetryMode === mode ? 'active' : ''}
                  onClick={() => setSymmetryMode(mode)}
                >
                  {SYMMETRY_LABELS[mode]}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="regen-button"
            onClick={onRegenerate}
            disabled={unavailable || !ready}
          >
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
              <canvas ref={canvasRef} className="stage-canvas" aria-label="Pattern canvas" />
              <div className="candidate-grid" aria-label="Candidate patterns">
                {candidates.map((candidate, index) => (
                  <button
                    key={`${candidate.seed}-${candidate.signature}`}
                    type="button"
                    className={`candidate-card ${activeSignature === candidate.signature ? 'active' : ''}`}
                    aria-label={`Candidate ${index + 1}`}
                    onClick={() => onCandidateClick(candidate)}
                  >
                    <span>{index + 1}</span>
                    <small>{candidate.score.toFixed(1)}</small>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  )
}

export default App
