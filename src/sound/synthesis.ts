import { randomSource } from '../field.ts'
import { swell } from '../sea/waves.ts'
import { fireVoice } from './embers.ts'
import { hearthSite } from '../christmas/site.ts'
import { Vector3 } from 'three'
import { windAt, meanSpeed } from '../weather/wind.ts'

const tau = 2 * Math.PI
const boats: [number, number][] = [
  [3.8, -42.85],
  [7.92, -36.9],
]
export const fireChannel = 4
export const bearings = [
  -1.22,
  1.16,
  ...boats.map(([x, z]) => Math.atan2(x, -z)),
  Math.atan2(hearthSite.x, -hearthSite.z),
]

// Wind is distant. For the two boats and fire include the lateral travel
// of the eye; changing the focal length alone must not amplify the fire.
const emitters = [null, null, ...boats, [hearthSite.x, hearthSite.z]]
export function sourcePan(channel: number, yaw: number, x = 0, z = 0) {
  const site = emitters[channel]
  return Math.sin(yaw + (site ? Math.atan2(site[0] - x, z - site[1]) : bearings[channel]))
}

// Positive vertical velocity of the same swell that lifts each boat.
// Account for travel time through cold air before the sound reaches shore.
function lift(x: number, z: number, seconds: number) {
  const t = seconds - Math.hypot(x, z, 7.8) / 330
  let speed = 0
  for (const w of swell) {
    speed -= w.amplitude * w.omega * Math.cos(w.kx * x + w.kz * z - w.omega * t + w.phase)
  }
  return Math.min(1, 6.7 * (Math.max(0, speed) + 0.27 * Math.abs(speed)))
}

// Each source keeps its filter memory and resonant tails across audio buffers.
export function createVoice(rate: number, channel: number, start = 0) {
  if (channel === fireChannel) return fireVoice(rate, start)
  const boat = boats[channel - 2]
  const random = randomSource(57231 + channel * 93289 + Math.floor(start * 100))
  const filter = (hz: number) => 1 - Math.exp((-tau * hz) / rate)
  const low = filter(boat ? 151 : 81),
    mid = filter(boat ? 894 : 264)
  const high = filter(boat ? 1810 : 742)
  const slow = filter(boat ? 2.25 : 0.19)
  const scale = Math.sqrt(rate / 48000)
  const control = Math.round(rate / 80)
  const tails = new Float32Array(Math.ceil(rate * 0.22))
  let cursor = 0,
    until = 0,
    treble = 0,
    band = 0,
    bass = 0,
    gain = 0,
    target = 0
  let impulse = 0,
    wash = 0,
    decay = 0,
    next = start,
    fray = 0,
    rub = start + 8 + random() * 6
  const breeze = new Vector3()
  // Cross the two listening directions a fraction of a second apart.
  // Both channels share the gust envelope, with independent fine noise.
  const lag = channel === 0 ? 0.19 : 0.04

  // Air bubbles ring briefly and drift upwards in pitch as they collapse.
  // The same short resonance with slower decay models vibration of the planks.
  function ring(frequency: number, volume: number, life: number, drift: number) {
    const n = Math.min(tails.length, Math.ceil(rate * life * 5))
    let phase = 0,
      envelope = volume,
      attack = 0,
      j = cursor
    const base = (tau * frequency) / rate,
      fall = Math.exp(-1 / (rate * life))
    for (let i = 0; i < n; ++i) {
      phase += base * (1 + (drift * i) / n)
      attack += (1 - attack) * 0.084
      tails[j] += envelope * attack * Math.sin(phase)
      if (++j === tails.length) j = 0
      envelope *= fall
    }
  }

  return function fill(output: Float32Array, seconds: number) {
    for (let i = 0; i < output.length; ++i) {
      if (--until <= 0) {
        until = control
        const t = seconds + i / rate
        if (boat) {
          const speed = lift(...boat, t)
          if (speed > 0.39 && t > next && random() < speed * 0.098) {
            impulse = (0.47 + 0.44 * random()) * speed
            decay = Math.exp(-(2.5 + random() * 2.7) / rate)
            next = t + 0.64 + random() * 0.86
            ring(118 + random() * 83, impulse * 0.015, 0.043, -0.056)
            if (channel === 2 && t > rub) {
              fray = 9 + Math.floor(random() * 15)
              rub = t + 13 + random() * 16
            }
          }
          if (fray && random() < 0.67) {
            ring(178 + random() * 55 + fray * 2, 0.004 + 0.004 * random(), 0.015, -0.09)
            --fray
          }
          target = speed
        } else {
          const speed = windAt(t - lag, breeze).length()
          target = 0.627 * (speed / meanSpeed) ** 1.28 + 0.054 * Math.sin(1.64 * t + channel * 2.7)
        }
      }
      gain += slow * (target - gain)
      treble += high * (random() * 2 - 1 - treble)
      band += mid * (treble - band)
      bass += low * (band - bass)
      const air = scale * (band - bass)
      if (boat) {
        impulse *= decay
        wash += slow * (impulse - wash)
        const froth = gain * 0.29 + 0.74 * wash
        if (random() * rate < 2 + 210 * froth * froth) {
          const radius = random()
          ring(
            215 + 1390 * radius * radius,
            (0.0027 + 0.022 * froth) * random(),
            0.005 + 0.008 * random(),
            0.075 + 0.25 * random(),
          )
        }
        output[i] = air * (0.018 + 0.047 * gain + 0.081 * wash) + tails[cursor]
        tails[cursor] = 0
        if (++cursor === tails.length) cursor = 0
      } else output[i] = 0.174 * gain * air
    }
  }
}
