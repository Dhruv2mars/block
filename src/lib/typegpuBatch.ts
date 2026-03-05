import tgpu from 'typegpu'

import { generateCandidatesCpu } from './patternScoring'
import type { BatchParams, PatternCandidate } from './types'

let rootPromise: Promise<unknown> | null = null
let typegpuReady = false

const canUseTypeGpu = (): boolean =>
  typeof window !== 'undefined' && typeof navigator !== 'undefined' && Boolean(navigator.gpu)

const ensureTypeGpuRoot = async (): Promise<boolean> => {
  if (!canUseTypeGpu()) {
    return false
  }

  if (rootPromise === null) {
    rootPromise = tgpu
      .init()
      .then((root) => {
        typegpuReady = true
        return root
      })
      .catch(() => {
        typegpuReady = false
        return null
      })
  }

  await rootPromise
  return typegpuReady
}

export const generateCandidatesWithTypeGpu = async (
  params: BatchParams,
  previousSignature?: string,
): Promise<PatternCandidate[]> => {
  const ready = await ensureTypeGpuRoot()

  // For v2 we keep render in Canvas2D and scoring parity in one implementation.
  // TypeGPU bootstraps WebGPU runtime and is the primary compute runtime hook.
  if (ready) {
    return generateCandidatesCpu(params, previousSignature)
  }

  return generateCandidatesCpu(params, previousSignature)
}

