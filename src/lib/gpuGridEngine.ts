import tgpu from 'typegpu'
import * as d from 'typegpu/data'

import { MAX_DIMENSION, clampDimension, normalizePatternParams, randomPatternParams } from './grid'
import { getThemeTokens } from './theme'
import type {
  GridConfig,
  GpuGridEngine,
  PatternParams,
  ThemeTokens,
} from './types'

const MIN_CANVAS_SIZE = 200
const MAX_CELLS = MAX_DIMENSION * MAX_DIMENSION
const WORKGROUP_SIZE = 64

const paramsSchema = d.struct({
  dimension: d.u32,
  fillThreshold: d.f32,
  seed: d.u32,
  _padding: d.u32,
})

const themeSchema = d.struct({
  bg: d.vec4f,
  grid: d.vec4f,
  fill: d.vec4f,
})

const cellsSchema = d.arrayOf(d.u32, MAX_CELLS)

type ParamsUniformData = {
  dimension: number
  fillThreshold: number
  seed: number
  _padding: number
}

type ThemeUniformData = {
  bg: [number, number, number, number]
  grid: [number, number, number, number]
  fill: [number, number, number, number]
}

type WritableUniform<T> = {
  buffer: {
    buffer: GPUBuffer
  }
  write(data: T): void
}

type TypedStorageBuffer = {
  buffer: GPUBuffer
  $usage(...usages: ['storage', ...('uniform' | 'vertex' | 'index' | 'indirect')[]]): TypedStorageBuffer
}

const computeShader = /* wgsl */ `
struct Params {
  dimension: u32,
  fillThreshold: f32,
  seed: u32,
  _padding: u32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> cells: array<u32, ${MAX_CELLS}u>;

fn hash32(value: u32) -> u32 {
  var x = value + params.seed * 747796405u + 2891336453u;
  x = (x ^ (x >> 16u)) * 2246822519u;
  x = (x ^ (x >> 13u)) * 3266489917u;
  return x ^ (x >> 16u);
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let cellCount = params.dimension * params.dimension;

  if (idx >= cellCount || idx >= ${MAX_CELLS}u) {
    return;
  }

  let threshold = clamp(params.fillThreshold, 0.0, 1.0);
  let value = f32(hash32(idx) & 0xffffu) / 65535.0;
  cells[idx] = select(0u, 1u, value < threshold);
}
`

const renderShader = /* wgsl */ `
struct Params {
  dimension: u32,
  fillThreshold: f32,
  seed: u32,
  _padding: u32,
};

struct Theme {
  bg: vec4f,
  grid: vec4f,
  fill: vec4f,
};

struct VertexOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<uniform> theme: Theme;
@group(0) @binding(2) var<storage, read> cells: array<u32, ${MAX_CELLS}u>;

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOut {
  var positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0)
  );

  let p = positions[index];
  var out: VertexOut;
  out.position = vec4f(p, 0.0, 1.0);
  out.uv = (p + vec2f(1.0, 1.0)) * 0.5;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let dim = max(1u, params.dimension);
  let safeUv = clamp(in.uv, vec2f(0.0), vec2f(0.999999));
  let scaled = safeUv * f32(dim);

  let x = u32(floor(scaled.x));
  let y = u32(floor(scaled.y));
  let index = y * dim + x;

  var color = theme.bg;
  if (index < ${MAX_CELLS}u && cells[index] == 1u) {
    color = theme.fill;
  }

  let frac = fract(scaled);
  let lineWidth = max(0.012, 0.25 / f32(dim));
  let isGridLine =
    frac.x < lineWidth ||
    frac.y < lineWidth ||
    frac.x > 1.0 - lineWidth ||
    frac.y > 1.0 - lineWidth;

  if (isGridLine) {
    color = theme.grid;
  }

  return color;
}
`

const toRgba = (hexColor: string): [number, number, number, number] => {
  const value = hexColor.startsWith('#') ? hexColor.slice(1) : hexColor
  if (value.length !== 6) {
    throw new Error(`Expected 6-char hex color, got: ${hexColor}`)
  }

  const r = Number.parseInt(value.slice(0, 2), 16) / 255
  const g = Number.parseInt(value.slice(2, 4), 16) / 255
  const b = Number.parseInt(value.slice(4, 6), 16) / 255

  return [r, g, b, 1]
}

const toThemeUniform = (tokens: ThemeTokens): ThemeUniformData => ({
  bg: toRgba(tokens.bg),
  grid: toRgba(tokens.grid),
  fill: toRgba(tokens.fill),
})

const toParamsUniform = (
  config: GridConfig,
  pattern: PatternParams,
): ParamsUniformData => ({
  dimension: clampDimension(config.dimension),
  fillThreshold: pattern.fillThreshold,
  seed: pattern.seed >>> 0,
  _padding: 0,
})

class TypeGpuGridEngine implements GpuGridEngine {
  private canvas: HTMLCanvasElement | null = null
  private context: GPUCanvasContext | null = null
  private device: GPUDevice | null = null
  private root: ReturnType<typeof tgpu.initFromDevice> | null = null
  private format: GPUTextureFormat | null = null

  private config: GridConfig = { dimension: 3, canvasSizePx: 560 }
  private pattern: PatternParams = randomPatternParams()
  private tokens: ThemeTokens = getThemeTokens('dark')

  private paramsBuffer: WritableUniform<ParamsUniformData> | null = null
  private themeBuffer: WritableUniform<ThemeUniformData> | null = null
  private cellsBuffer: TypedStorageBuffer | null = null

  private computePipeline: GPUComputePipeline | null = null
  private renderPipeline: GPURenderPipeline | null = null
  private computeBindGroup: GPUBindGroup | null = null
  private renderBindGroup: GPUBindGroup | null = null

  private ready = false

  async init(canvas: HTMLCanvasElement): Promise<void> {
    if (!isWebGpuSupported()) {
      throw new Error('WebGPU not supported')
    }

    const adapter = await navigator.gpu.requestAdapter()
    if (!adapter) {
      throw new Error('WebGPU adapter not available')
    }

    const device = await adapter.requestDevice()
    const context = canvas.getContext('webgpu') as GPUCanvasContext | null

    if (!context) {
      throw new Error('WebGPU context unavailable')
    }

    const format = navigator.gpu.getPreferredCanvasFormat()
    context.configure({
      device,
      format,
      alphaMode: 'premultiplied',
    })

    this.canvas = canvas
    this.context = context
    this.device = device
    this.format = format
    this.root = tgpu.initFromDevice({ device })

    this.paramsBuffer = this.root.createUniform(paramsSchema) as WritableUniform<ParamsUniformData>
    this.themeBuffer = this.root.createUniform(themeSchema) as WritableUniform<ThemeUniformData>
    this.cellsBuffer = this.root.createBuffer(cellsSchema).$usage('storage') as TypedStorageBuffer

    this.buildPipelines()
    this.writeUniforms()

    this.ready = true

    void this.device.lost.then(() => {
      this.ready = false
    })
  }

  resize(config: GridConfig): void {
    this.config = {
      dimension: clampDimension(config.dimension),
      canvasSizePx: Math.max(MIN_CANVAS_SIZE, Math.round(config.canvasSizePx)),
    }

    if (!this.canvas) {
      return
    }

    const dpr = window.devicePixelRatio || 1
    const logicalSize = this.config.canvasSizePx

    this.canvas.style.width = `${logicalSize}px`
    this.canvas.style.height = `${logicalSize}px`
    this.canvas.width = Math.floor(logicalSize * dpr)
    this.canvas.height = Math.floor(logicalSize * dpr)

    this.writeUniforms()
    this.render()
  }

  async regenerate(params?: Partial<PatternParams>): Promise<void> {
    if (!this.ready || !this.device || !this.computePipeline || !this.computeBindGroup) {
      return
    }

    if (params) {
      this.pattern = normalizePatternParams({
        seed: params.seed ?? this.pattern.seed,
        fillThreshold: params.fillThreshold ?? this.pattern.fillThreshold,
      })
    } else {
      this.pattern = randomPatternParams()
    }

    this.writeUniforms()

    const encoder = this.device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(this.computePipeline)
    pass.setBindGroup(0, this.computeBindGroup)

    const cellCount = this.config.dimension * this.config.dimension
    pass.dispatchWorkgroups(Math.ceil(cellCount / WORKGROUP_SIZE))
    pass.end()

    this.device.queue.submit([encoder.finish()])

    this.render()
  }

  render(): void {
    if (
      !this.ready ||
      !this.device ||
      !this.context ||
      !this.renderPipeline ||
      !this.renderBindGroup ||
      !this.themeBuffer
    ) {
      return
    }

    this.themeBuffer.write(toThemeUniform(this.tokens))

    const clear = toRgba(this.tokens.bg)
    const encoder = this.device.createCommandEncoder()
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          clearValue: { r: clear[0], g: clear[1], b: clear[2], a: clear[3] },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    })

    pass.setPipeline(this.renderPipeline)
    pass.setBindGroup(0, this.renderBindGroup)
    pass.draw(3)
    pass.end()

    this.device.queue.submit([encoder.finish()])
  }

  setTheme(tokens: ThemeTokens): void {
    this.tokens = tokens
    this.writeUniforms()
    this.render()
  }

  dispose(): void {
    this.ready = false
    this.root?.destroy()

    this.canvas = null
    this.context = null
    this.device = null
    this.root = null
    this.format = null

    this.paramsBuffer = null
    this.themeBuffer = null
    this.cellsBuffer = null

    this.computePipeline = null
    this.renderPipeline = null
    this.computeBindGroup = null
    this.renderBindGroup = null
  }

  private buildPipelines(): void {
    if (!this.device || !this.format || !this.paramsBuffer || !this.themeBuffer || !this.cellsBuffer) {
      return
    }

    const computeModule = this.device.createShaderModule({ code: computeShader })
    const renderModule = this.device.createShaderModule({ code: renderShader })

    const computeLayout = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'uniform' },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'storage' },
        },
      ],
    })

    const renderLayout = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform' },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform' },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.FRAGMENT,
          buffer: { type: 'read-only-storage' },
        },
      ],
    })

    this.computePipeline = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [computeLayout] }),
      compute: {
        module: computeModule,
        entryPoint: 'main',
      },
    })

    this.renderPipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [renderLayout] }),
      vertex: {
        module: renderModule,
        entryPoint: 'vs_main',
      },
      fragment: {
        module: renderModule,
        entryPoint: 'fs_main',
        targets: [{ format: this.format }],
      },
      primitive: {
        topology: 'triangle-list',
      },
    })

    this.computeBindGroup = this.device.createBindGroup({
      layout: computeLayout,
      entries: [
        {
          binding: 0,
          resource: { buffer: this.paramsBuffer.buffer.buffer },
        },
        {
          binding: 1,
          resource: { buffer: this.cellsBuffer.buffer },
        },
      ],
    })

    this.renderBindGroup = this.device.createBindGroup({
      layout: renderLayout,
      entries: [
        {
          binding: 0,
          resource: { buffer: this.paramsBuffer.buffer.buffer },
        },
        {
          binding: 1,
          resource: { buffer: this.themeBuffer.buffer.buffer },
        },
        {
          binding: 2,
          resource: { buffer: this.cellsBuffer.buffer },
        },
      ],
    })
  }

  private writeUniforms(): void {
    if (!this.paramsBuffer || !this.themeBuffer) {
      return
    }

    this.paramsBuffer.write(toParamsUniform(this.config, this.pattern))
    this.themeBuffer.write(toThemeUniform(this.tokens))
  }
}

export const isWebGpuSupported = (): boolean =>
  typeof navigator !== 'undefined' && typeof navigator.gpu !== 'undefined'

export const createGpuGridEngine = (): GpuGridEngine => new TypeGpuGridEngine()
