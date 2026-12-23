import { bearings, createVoice, fireChannel, sourcePan } from './synthesis.ts'

type Voice = { pan: StereoPannerNode; gain: GainNode; fill: ReturnType<typeof createVoice> }
interface Device {
  ctx: AudioContext
  bus: GainNode
  tracks: Voice[]
  head: number
  angle: number
  x: number
  z: number
}

function createDevice(time: number, fire: boolean): Device {
  const ctx = new AudioContext()
  const bus = ctx.createGain()
  bus.gain.value = 0
  bus.connect(ctx.destination)
  const tracks = bearings.map((_, i) => {
    const pan = ctx.createStereoPanner()
    const gain = ctx.createGain()
    gain.gain.value = i === fireChannel && !fire ? 0 : 1
    pan.connect(gain).connect(bus)
    return { pan, gain, fill: createVoice(ctx.sampleRate, i, time) }
  })
  return { ctx, bus, tracks, head: -1, angle: NaN, x: 0, z: 0 }
}

export function createAmbient(onError: () => void) {
  let device: Device | undefined
  let running = false,
    fire = true
  let seconds = 0,
    yaw = 0,
    x = 0,
    z = 0,
    level = 0

  function follow(t: number, angle: number, eye?: { x: number; z: number }) {
    seconds = t
    yaw = angle
    if (eye) ({ x, z } = eye)
    const d = device
    if (!d || !running || d.ctx.state !== 'running') return
    const { ctx, tracks } = d
    const now = ctx.currentTime
    if (d.angle !== yaw || d.x !== x || d.z !== z) {
      for (const [i, { pan }] of tracks.entries()) {
        pan.pan.setTargetAtTime(sourcePan(i, yaw, x, z), now, 0.085)
      }
      d.angle = yaw
      d.x = x
      d.z = z
    }
    // Schedule on the audio clock. Only the swell forecast uses scene time.
    if (d.head < now) d.head = now + 0.04
    const frames = Math.round(ctx.sampleRate / 4)
    while (d.head < now + 0.32) {
      for (const { pan, fill } of tracks) {
        const mono = ctx.createBuffer(1, frames, ctx.sampleRate)
        fill(mono.getChannelData(0), seconds + d.head - now)
        const source = ctx.createBufferSource()
        source.buffer = mono
        source.connect(pan)
        source.start(d.head)
      }
      d.head += frames / ctx.sampleRate
    }
  }

  async function resume() {
    if (!running) return
    try {
      const d = (device ??= createDevice(seconds, fire))
      await d.ctx.resume()
      if (device !== d || !running) return
      follow(seconds, yaw)
      d.bus.gain.setTargetAtTime(level, d.ctx.currentTime, 0.075)
    } catch {
      if (running) onError()
    }
  }

  function sync(play: boolean, gain: number) {
    level = gain
    const d = device
    if (running === play) {
      if (d && running) d.bus.gain.setTargetAtTime(level, d.ctx.currentTime, 0.025)
      return
    }
    running = play
    if (running) {
      void resume()
    } else if (d) {
      // Silence first, then freeze the clock and its queued sample blocks.
      d.bus.gain.cancelScheduledValues(0)
      d.bus.gain.value = 0
      void d.ctx.suspend().catch(onError)
    }
  }

  return {
    follow,
    sync,
    unlock() {
      if (running && device?.ctx.state === 'suspended') void resume()
    },
    setFire(on: boolean) {
      fire = on
      if (device)
        device.tracks[fireChannel].gain.gain.setTargetAtTime(fire ? 1 : 0, device.ctx.currentTime, 0.058)
    },
    dispose() {
      running = false
      void device?.ctx.close()
      device = undefined
    },
  }
}
