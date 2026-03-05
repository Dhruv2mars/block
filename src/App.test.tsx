import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import App from './App'
import type { PatternCandidate } from './lib/types'

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return { promise, resolve, reject }
}

const sampleCandidates: PatternCandidate[] = Array.from({ length: 16 }, (_value, index) => ({
  seed: index + 1,
  fillThreshold: 0.3,
  signature: `${index}`.padStart(16, '0'),
  score: 16 - index,
  metrics: {
    filled: 4,
    density: 0.25,
    components: 1,
    isolated: 0,
    balanceX: 0.9,
    balanceY: 0.9,
    symmetryX: 0.5,
    symmetryY: 0.5,
    edgeTouch: 0.4,
  },
}))

const mocks = vi.hoisted(() => {
  const mockEngine = {
    init: vi.fn(async () => undefined),
    resize: vi.fn(),
    regenerate: vi.fn(async () => undefined),
    regenerateBatch: vi.fn(async () => sampleCandidates),
    applyCandidate: vi.fn(async () => undefined),
    render: vi.fn(),
    setTheme: vi.fn(),
    dispose: vi.fn(),
  }

  return {
    mockEngine,
    isWebGpuSupported: vi.fn(() => true),
    createGpuGridEngine: vi.fn(() => mockEngine),
  }
})

vi.mock('./lib/gpuGridEngine', () => ({
  isWebGpuSupported: mocks.isWebGpuSupported,
  createGpuGridEngine: mocks.createGpuGridEngine,
}))

describe('App v2', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    mocks.isWebGpuSupported.mockReturnValue(true)
    mocks.createGpuGridEngine.mockReturnValue(mocks.mockEngine)

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('dark'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  })

  it('renders title and no gpu live label', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'block' })).toBeInTheDocument()
    expect(screen.queryByText(/gpu live/i)).not.toBeInTheDocument()
  })

  it('uses new branding and keeps top-right control icon-only', () => {
    render(<App />)
    expect(screen.getByText(/homelabs technologies/i)).toBeInTheDocument()
    expect(screen.queryByText(/mark studio/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/TypeGPU scored · 16 candidates per run · logo-first/i)).toBeNull()
  })

  it('updates dimension label via slider', () => {
    render(<App />)

    fireEvent.change(screen.getByLabelText('Grid size'), { target: { value: '12' } })

    expect(screen.getByText('12 x 12')).toBeInTheDocument()
  })

  it('debounces regenerate calls during rapid slider changes', async () => {
    render(<App />)
    await waitFor(() => {
      expect(mocks.mockEngine.regenerateBatch).toHaveBeenCalled()
    })

    mocks.mockEngine.regenerateBatch.mockClear()
    const slider = screen.getByLabelText('Grid size')

    fireEvent.change(slider, { target: { value: '10' } })
    fireEvent.change(slider, { target: { value: '11' } })
    fireEvent.change(slider, { target: { value: '12' } })

    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(mocks.mockEngine.regenerateBatch).toHaveBeenCalledTimes(0)

    await waitFor(
      () => {
        expect(mocks.mockEngine.regenerateBatch).toHaveBeenCalledTimes(1)
      },
      { timeout: 300 },
    )
  })

  it('updates via preset and symmetry/profile controls', async () => {
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: '8' }))
    fireEvent.click(screen.getByRole('button', { name: 'Balanced' }))
    fireEvent.click(screen.getByRole('button', { name: 'Both' }))

    expect(screen.getByText('8 x 8')).toBeInTheDocument()

    await waitFor(() => {
      const lastCall = mocks.mockEngine.regenerateBatch.mock.calls.at(-1) as
        | [Record<string, unknown>]
        | undefined
      expect(lastCall?.[0]).toMatchObject({ preset: 'balanced', symmetryMode: 'both' })
    })
  })

  it('uses single-click mode toggle to switch light/dark theme', async () => {
    render(<App />)

    const toggle = screen.getByRole('button', { name: /toggle theme/i })
    fireEvent.click(toggle)

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('light')
    })

    fireEvent.click(toggle)
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark')
    })
  })

  it('does not render stage note text line', () => {
    render(<App />)
    expect(
      screen.queryByText(/Balanced marks\. Connected forms\. No empty states\./i),
    ).not.toBeInTheDocument()
  })

  it('does not render stage legend strip', () => {
    const view = render(<App />)
    expect(view.container.querySelector('.legend-row')).toBeNull()
  })

  it('regenerate triggers batch generation and applies top candidate', async () => {
    render(<App />)

    await waitFor(() => {
      expect(mocks.mockEngine.regenerateBatch).toHaveBeenCalled()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }))

    await waitFor(() => {
      expect(mocks.mockEngine.regenerateBatch.mock.calls.length).toBeGreaterThanOrEqual(2)
      expect(mocks.mockEngine.applyCandidate).toHaveBeenCalled()
    })
  })

  it('renders candidate list and applies clicked candidate', async () => {
    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /candidate 2/i })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /candidate 2/i }))

    await waitFor(() => {
      expect(mocks.mockEngine.applyCandidate).toHaveBeenCalledWith(
        expect.objectContaining({ seed: 2 }),
      )
    })
  })

  it('shows fallback if webgpu unsupported', () => {
    mocks.isWebGpuSupported.mockReturnValue(false)
    render(<App />)
    expect(screen.getByText(/WebGPU not available/i)).toBeInTheDocument()
  })

  it('handles missing matchMedia', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: undefined,
    })
    mocks.isWebGpuSupported.mockReturnValue(false)

    render(<App />)
    expect(screen.getByRole('heading', { name: 'block' })).toBeInTheDocument()
  })

  it('reacts to system theme change event', async () => {
    let onThemeChange: ((event: MediaQueryListEvent) => void) | null = null

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        media: '(prefers-color-scheme: dark)',
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: (_event: string, callback: (event: MediaQueryListEvent) => void) => {
          onThemeChange = callback
        },
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }),
    })
    mocks.isWebGpuSupported.mockReturnValue(false)

    render(<App />)
    expect(document.documentElement.dataset.theme).toBe('dark')

    onThemeChange?.({ matches: false } as MediaQueryListEvent)
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('light')
    })
  })

  it('shows init error details', async () => {
    const failingEngine = {
      ...mocks.mockEngine,
      init: vi.fn(async () => {
        throw new Error('boot failed')
      }),
    }
    mocks.createGpuGridEngine.mockReturnValueOnce(failingEngine)

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('boot failed')).toBeInTheDocument()
    })
  })

  it('shows generic init error for non-Error rejection', async () => {
    const failingEngine = {
      ...mocks.mockEngine,
      init: vi.fn(async () => {
        throw 'bad'
      }),
    }
    mocks.createGpuGridEngine.mockReturnValueOnce(failingEngine)

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('Unknown GPU initialization error')).toBeInTheDocument()
    })
  })

  it('handles empty candidate list without apply', async () => {
    const emptyEngine = {
      ...mocks.mockEngine,
      regenerateBatch: vi.fn(async () => []),
    }
    mocks.createGpuGridEngine.mockReturnValueOnce(emptyEngine)

    render(<App />)

    await waitFor(() => {
      expect(emptyEngine.regenerateBatch).toHaveBeenCalled()
    })
    expect(emptyEngine.applyCandidate).not.toHaveBeenCalled()
  })

  it('stops boot flow after unmount', async () => {
    const initDeferred = createDeferred<void>()
    const slowEngine = {
      ...mocks.mockEngine,
      init: vi.fn(() => initDeferred.promise),
    }
    mocks.createGpuGridEngine.mockReturnValueOnce(slowEngine)

    const view = render(<App />)
    view.unmount()

    initDeferred.resolve()
    await Promise.resolve()

    expect(slowEngine.resize).not.toHaveBeenCalled()
  })

  it('ignores late init rejection after unmount', async () => {
    const initDeferred = createDeferred<void>()
    const slowEngine = {
      ...mocks.mockEngine,
      init: vi.fn(() => initDeferred.promise),
    }
    mocks.createGpuGridEngine.mockReturnValueOnce(slowEngine)

    const view = render(<App />)
    view.unmount()

    initDeferred.reject(new Error('late failure'))
    await Promise.resolve()

    expect(screen.queryByText('late failure')).not.toBeInTheDocument()
  })

  it('does not set ready after unmount during batch refresh', async () => {
    const batchDeferred = createDeferred<PatternCandidate[]>()
    const slowEngine = {
      ...mocks.mockEngine,
      regenerateBatch: vi.fn(() => batchDeferred.promise),
    }
    mocks.createGpuGridEngine.mockReturnValueOnce(slowEngine)

    const view = render(<App />)
    await waitFor(() => {
      expect(slowEngine.regenerateBatch).toHaveBeenCalled()
    })

    view.unmount()
    batchDeferred.resolve(sampleCandidates)
    await Promise.resolve()

    expect(slowEngine.dispose).toHaveBeenCalled()
  })
})
