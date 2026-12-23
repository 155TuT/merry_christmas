// Keep optics, geometry and reflection resolution coupled. Use elapsed GPU
// time when the driver exposes it. RequestAnimationFrame intervals include
// display refresh and the time other applications occupy on the desktop.
export const qualities = ['low', 'medium', 'high'] as const
export type Quality = (typeof qualities)[number] | 'auto'
type SampleCounts = Int32Array | readonly number[] | null

// Supported sample counts are not necessarily consecutive. In WebGL,
// requesting 2 from a [4] format may silently allocate 4 instead.
export function coverageSamples(colorCounts: SampleCounts, depthCounts: SampleCounts) {
  const common = Array.from(colorCounts ?? []).filter((n) => depthCounts?.includes(n))
  return [0, 2, 4].map((limit) => Math.max(0, ...common.filter((n) => n <= limit)))
}

const percentile = (values: number[], k: number) => {
  const copy = values.slice().sort((a, b) => a - b)
  return copy[Math.min(copy.length - 1, Math.floor(copy.length * k))]
}
export function resolution(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  level: number,
  maxDimension = Infinity,
): [number, number] {
  const width = Math.max(1, cssWidth),
    height = Math.max(1, cssHeight)
  const pixelLimit = [1.08e6, 2.5e6, 5.34e6][level]
  const scale = Math.min(
    Math.min(2, dpr) * [0.78, 0.94, 1][level],
    Math.sqrt(pixelLimit / (width * height)),
    maxDimension / Math.max(width, height),
  )
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))]
}

export class FrameBudget {
  readonly auto: boolean
  level: number
  private time = 0
  private upgraded = -Infinity
  private readonly cooldown = [0, 0, 0]
  private readonly intervals: number[] = []
  private readonly gpuTimes: number[] = []
  private fast = 0
  private slow = 0
  private frames = 0
  private longRun = 0
  private age = 0
  constructor(preference?: string | null) {
    const q = qualities.findIndex((level) => level === preference)
    this.auto = q === -1
    this.level = this.auto ? 2 : q
  }
  restart() {
    this.intervals.length = 0
    this.gpuTimes.length = 0
    this.fast = 0
    this.slow = 0
    this.frames = 0
    this.longRun = 0
    this.age = 0
  }
  recover() {
    // The device may have run out of memory before the first sampling
    // window completed. Reallocate a smaller framebuffer before retrying.
    if (this.auto && this.level > 0) {
      this.cooldown[this.level] = this.time + 15000
      --this.level
    }
    this.restart()
  }
  sample(cadence: number, gpuElapsed: number | null = null) {
    if (!Number.isFinite(cadence) || cadence <= 0) return false
    ++this.frames
    this.longRun = cadence > 300 ? this.longRun + 1 : 0
    if (this.longRun === 1 || (!this.longRun && this.frames < 16)) return false
    cadence = Math.min(300, cadence)
    this.time += cadence
    this.age += cadence
    this.intervals.push(cadence)
    if (gpuElapsed !== null && Number.isFinite(gpuElapsed) && gpuElapsed > 0) this.gpuTimes.push(gpuElapsed)
    if (this.intervals.length < 24 && this.age < 1200) return false
    const ms = percentile(this.intervals, 0.65)
    const gpu = this.gpuTimes.length >= 4 ? percentile(this.gpuTimes, 0.65) : null
    const fps = Math.round((10000 * this.intervals.length) / this.intervals.reduce((a, b) => a + b, 0)) * 0.1
    this.age = 0
    this.intervals.length = 0
    this.gpuTimes.length = 0
    if (!this.auto) return false

    // Asymmetrical thresholds avoid rebounding between two levels on a
    // marginal device. A single hitch, inactive tab or resize never counts.
    const tooSlow = gpu === null ? ms > 24.8 : gpu > 18.8 || (ms > 31 && gpu > 12.6) || ms > 46
    // On high-refresh displays the asynchronous timer can track a full
    // refresh period after a long stall, even at low detail. Sustained
    // delivery above 72 Hz can afford a trial within a 60 Hz frame budget.
    // Both cadence and GPU time must have headroom; retain the back-off
    // below if the additional detail was too expensive.
    const fastDisplay = ms < 13.9 && fps >= 72 && gpu !== null && gpu < 12.4
    const spare = gpu === null ? ms < 17.35 : fastDisplay || (gpu < 8.1 && ms < 19.4)
    this.slow = tooSlow ? this.slow + 1 : 0
    this.fast = spare ? this.fast + 1 : 0
    let next = this.level
    if (this.slow >= 3 && this.level > 0) --next
    if (this.fast >= 18 && this.level < 2 && this.time >= this.cooldown[this.level + 1]) ++next
    if (next === this.level) return false
    // A refresh-limited 60 Hz presentation can conceal the true GPU
    // margin. Back off after a failed trial instead of oscillating.
    if (next > this.level) this.upgraded = this.time
    else if (this.time - this.upgraded < 15000) {
      this.cooldown[this.level] = this.time + 60000
      this.upgraded = -Infinity
    }
    this.level = next
    this.restart()
    return true
  }
}

// Non-blocking timer queue. Never call finish(), readPixels(), or spin on
// an unavailable result as part of the quality control loop.
export function createGPUTimer(gl: WebGL2RenderingContext) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const queries: WebGLQuery[] = []
  let open = false
  function begin() {
    if (!ext || queries.length > 6) return
    const query = gl.createQuery()
    if (!query) return
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
    open = true
    queries.push(query)
  }
  function end() {
    if (open) gl.endQuery(ext.TIME_ELAPSED_EXT)
    open = false
    if (!ext || !queries.length) return null
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT)
    if (disjoint) {
      while (queries.length) gl.deleteQuery(queries.pop()!)
      return null
    }
    if (!gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) return null
    const query = queries.shift()!
    const elapsed = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6
    gl.deleteQuery(query)
    return elapsed
  }
  return { begin, end }
}
