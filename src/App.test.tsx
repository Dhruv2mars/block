import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import App from './App'

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  return { promise, resolve, reject }
}

const mocks = vi.hoisted(() => {
  const mockEngine = {
    init: vi.fn(async () => undefined),
    resize: vi.fn(),
    regenerate: vi.fn(async () => undefined),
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

describe('App', () => {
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

  it('renders title', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'block' })).toBeInTheDocument()
  })

  it('updates dimension label via slider', () => {
    render(<App />)

    const slider = screen.getByLabelText('Grid size')
    fireEvent.change(slider, { target: { value: '12' } })

    expect(screen.getByText('12 x 12')).toBeInTheDocument()
  })

  it('updates dimension label via preset buttons', () => {
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: '8' }))

    expect(screen.getByText('8 x 8')).toBeInTheDocument()
  })

  it('calls regenerate on button click', async () => {
    render(<App />)

    await waitFor(() => {
      expect(mocks.mockEngine.regenerate).toHaveBeenCalled()
    })
    const before = mocks.mockEngine.regenerate.mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }))

    await waitFor(() => {
      expect(mocks.mockEngine.regenerate.mock.calls.length).toBeGreaterThan(before)
    })
  })

  it('updates data-theme when theme changes', () => {
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    expect(document.documentElement.dataset.theme).toBe('light')

    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('shows fallback if WebGPU unsupported', () => {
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

  it('shows engine init error details', async () => {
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

  it('uses generic message for non-Error init rejection', async () => {
    const failingEngine = {
      ...mocks.mockEngine,
      init: vi.fn(async () => {
        throw 'bad' // intentional non-Error branch
      }),
    }
    mocks.createGpuGridEngine.mockReturnValueOnce(failingEngine)

    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('Unknown GPU initialization error')).toBeInTheDocument()
    })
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

  it('does not set ready after unmount during regenerate', async () => {
    const regenerateDeferred = createDeferred<void>()
    const slowEngine = {
      ...mocks.mockEngine,
      init: vi.fn(async () => undefined),
      regenerate: vi.fn(() => regenerateDeferred.promise),
    }
    mocks.createGpuGridEngine.mockReturnValueOnce(slowEngine)

    const view = render(<App />)
    await waitFor(() => {
      expect(slowEngine.regenerate).toHaveBeenCalled()
    })

    view.unmount()
    regenerateDeferred.resolve()
    await Promise.resolve()

    expect(slowEngine.dispose).toHaveBeenCalled()
  })

  it('ignores init rejection after unmount', async () => {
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
})
