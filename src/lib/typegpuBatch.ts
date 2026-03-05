import tgpu from 'typegpu'

import { generateCandidatesCpu } from './patternScoring'
import type { BatchParams, PatternCandidate, ScorePreset, SymmetryMode } from './types'

let rootPromise: Promise<unknown> | null = null
let typegpuReady = false
let devicePromise: Promise<GPUDevice | null> | null = null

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

const getComputeDevice = async (): Promise<GPUDevice | null> => {
  if (!canUseTypeGpu()) {
    return null
  }

  if (devicePromise === null) {
    devicePromise = (async () => {
      try {
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) {
          return null
        }
        const device = await adapter.requestDevice()
        void device.lost.then(() => {
          devicePromise = null
        })
        return device
      } catch {
        return null
      }
    })()
  }

  return devicePromise
}

const toSymmetryCode = (mode: SymmetryMode): number => {
  if (mode === 'mirror-x') {
    return 1
  }
  if (mode === 'mirror-y') {
    return 2
  }
  if (mode === 'both') {
    return 3
  }
  return 0
}

const toPresetCode = (preset: ScorePreset): number => {
  if (preset === 'balanced') {
    return 1
  }
  if (preset === 'exploratory') {
    return 2
  }
  return 0
}

const buildMaskBuffer = (candidates: PatternCandidate[], cellCount: number): Uint32Array => {
  const flat = new Uint32Array(candidates.length * cellCount)

  candidates.forEach((candidate, candidateIndex) => {
    const rowOffset = candidateIndex * cellCount
    for (let cellIndex = 0; cellIndex < cellCount; cellIndex += 1) {
      flat[rowOffset + cellIndex] = candidate.signature[cellIndex] === '1' ? 1 : 0
    }
  })

  return flat
}

const scoreCandidatesGpu = async (
  candidates: PatternCandidate[],
  params: BatchParams,
): Promise<number[] | null> => {
  if (candidates.length === 0) {
    return []
  }

  const device = await getComputeDevice()
  if (!device) {
    return null
  }

  const dimension = params.dimension
  const candidateCount = candidates.length
  const cellCount = dimension * dimension

  const maskData = buildMaskBuffer(candidates, cellCount)
  const maskUpload = new ArrayBuffer(maskData.byteLength)
  new Uint32Array(maskUpload).set(maskData)

  const maskBuffer = device.createBuffer({
    size: maskData.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(maskBuffer, 0, maskUpload)

  const scoreBuffer = device.createBuffer({
    size: candidateCount * Float32Array.BYTES_PER_ELEMENT,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })

  const readBuffer = device.createBuffer({
    size: candidateCount * Float32Array.BYTES_PER_ELEMENT,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  })

  const paramData = new Uint32Array(8)
  paramData[0] = cellCount
  paramData[1] = dimension
  paramData[2] = candidateCount
  paramData[3] = toSymmetryCode(params.symmetryMode)
  paramData[4] = toPresetCode(params.preset)
  const paramUpload = new ArrayBuffer(paramData.byteLength)
  new Uint32Array(paramUpload).set(paramData)

  const paramsBuffer = device.createBuffer({
    size: paramData.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(paramsBuffer, 0, paramUpload)

  const shaderModule = device.createShaderModule({
    code: `
      struct Params {
        cellCount: u32,
        dimension: u32,
        candidateCount: u32,
        symmetryMode: u32,
        preset: u32,
        _pad0: u32,
        _pad1: u32,
        _pad2: u32,
      };

      @group(0) @binding(0) var<storage, read> masks: array<u32>;
      @group(0) @binding(1) var<storage, read_write> scores: array<f32>;
      @group(0) @binding(2) var<uniform> params: Params;

      fn clamp01(value: f32) -> f32 {
        return min(max(value, 0.0), 1.0);
      }

      @compute @workgroup_size(64)
      fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
        let candidateIndex = gid.x;
        if (candidateIndex >= params.candidateCount) {
          return;
        }

        let dim = params.dimension;
        let rowOffset = candidateIndex * params.cellCount;

        var filled: f32 = 0.0;
        var xSum: f32 = 0.0;
        var ySum: f32 = 0.0;
        var edgeTouch: f32 = 0.0;
        var symmetryPairs: f32 = 0.0;
        var symmetryMatch: f32 = 0.0;

        for (var i: u32 = 0u; i < params.cellCount; i = i + 1u) {
          let value = f32(masks[rowOffset + i]);
          if (value < 0.5) {
            continue;
          }

          filled = filled + 1.0;
          let x = i % dim;
          let y = i / dim;
          xSum = xSum + f32(x);
          ySum = ySum + f32(y);

          if (x == 0u || y == 0u || x == dim - 1u || y == dim - 1u) {
            edgeTouch = edgeTouch + 1.0;
          }
        }

        for (var i: u32 = 0u; i < params.cellCount; i = i + 1u) {
          let x = i % dim;
          let y = i / dim;
          let here = masks[rowOffset + i];

          if (params.symmetryMode == 1u || params.symmetryMode == 3u) {
            let mx = (dim - 1u) - x;
            let mirror = masks[rowOffset + (y * dim + mx)];
            symmetryPairs = symmetryPairs + 1.0;
            if (mirror == here) {
              symmetryMatch = symmetryMatch + 1.0;
            }
          }

          if (params.symmetryMode == 2u || params.symmetryMode == 3u) {
            let my = (dim - 1u) - y;
            let mirror = masks[rowOffset + (my * dim + x)];
            symmetryPairs = symmetryPairs + 1.0;
            if (mirror == here) {
              symmetryMatch = symmetryMatch + 1.0;
            }
          }
        }

        if (filled <= 0.0 || filled >= f32(params.cellCount)) {
          scores[candidateIndex] = -1000.0;
          return;
        }

        var densityTarget: f32 = 0.41;
        var densityWidth: f32 = 0.20;
        if (params.preset == 1u) {
          densityTarget = 0.45;
          densityWidth = 0.28;
        }
        if (params.preset == 2u) {
          densityTarget = 0.50;
          densityWidth = 0.40;
        }

        let density = filled / f32(params.cellCount);
        let densityDelta = abs(density - densityTarget);
        let densityScore = clamp01(1.0 - densityDelta / densityWidth);

        let center = f32(dim - 1u) * 0.5;
        let cx = xSum / filled;
        let cy = ySum / filled;
        let bx = clamp01(1.0 - abs(cx - center) / max(center, 1.0));
        let by = clamp01(1.0 - abs(cy - center) / max(center, 1.0));
        let balanceScore = (bx + by) * 0.5;

        var symmetryScore: f32 = 0.55;
        if (symmetryPairs > 0.0) {
          symmetryScore = symmetryMatch / symmetryPairs;
        }

        let edgeScore = edgeTouch / filled;

        var total =
          densityScore * 52.0 +
          balanceScore * 24.0 +
          symmetryScore * 14.0 +
          edgeScore * 10.0;

        if (params.preset == 0u && density < 0.15) {
          total = total - 30.0;
        }

        scores[candidateIndex] = total;
      }
    `,
  })

  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: {
      module: shaderModule,
      entryPoint: 'main',
    },
  })

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: maskBuffer } },
      { binding: 1, resource: { buffer: scoreBuffer } },
      { binding: 2, resource: { buffer: paramsBuffer } },
    ],
  })

  const encoder = device.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, bindGroup)
  pass.dispatchWorkgroups(Math.ceil(candidateCount / 64))
  pass.end()

  encoder.copyBufferToBuffer(scoreBuffer, 0, readBuffer, 0, candidateCount * 4)
  device.queue.submit([encoder.finish()])

  await readBuffer.mapAsync(GPUMapMode.READ)
  const mapped = readBuffer.getMappedRange()
  const values = Array.from(new Float32Array(mapped.slice(0)))
  readBuffer.unmap()

  maskBuffer.destroy()
  scoreBuffer.destroy()
  readBuffer.destroy()
  paramsBuffer.destroy()

  return values
}

export const generateCandidatesWithTypeGpu = async (
  params: BatchParams,
  previousSignature?: string,
): Promise<PatternCandidate[]> => {
  const baseline = generateCandidatesCpu(params, previousSignature)
  const ready = await ensureTypeGpuRoot()
  if (!ready) {
    return baseline
  }

  try {
    const scores = await scoreCandidatesGpu(baseline, params)
    if (!scores || scores.length !== baseline.length) {
      return baseline
    }

    return baseline
      .map((candidate, index) => ({
        candidate: { ...candidate, score: scores[index] as number },
        index,
      }))
      .sort((left, right) => right.candidate.score - left.candidate.score || left.index - right.index)
      .map((entry) => entry.candidate)
  } catch {
    return baseline
  }
}
