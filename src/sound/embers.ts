import { Vector3 } from 'three'
import { fireState, random } from '../../assets/campfire/runtime/pulse.ts'
import { hearthSite, heatAt, hearthWind } from '../christmas/site.ts'

const seed = 20261225
const tau = 2 * Math.PI
export const delay = Math.hypot(hearthSite.x, hearthSite.z, 7.8 - hearthSite.y - 0.56) / 330

// Same 2.25 s independent resin pockets as campfire/runtime/sparks.ts.
// An audible snap leads the cloud of sparks by its short launch spread,
// and reaches the observer only after the trip across the snowy bank.
export function resinTime(slot: number) {
  const pop = random(seed ^ Math.imul(slot, 0x589965cd) ^ 0x2bba)
  return pop() < 0.36 ? slot * 2.25 + 0.27 + 1.48 * pop() + delay : Infinity
}

export function fireVoice(rate: number, start = 0) {
  const rand = random(45669 + Math.floor(start * 441))
  const wind = new Vector3(),
    k = (f: number) => 1 - Math.exp((-tau * f) / rate)
  const k1 = k(80),
    k2 = k(322),
    k3 = k(1190),
    k4 = k(4050),
    fade = k(9.7)
  const ashDecay = 1 - k(23)
  const taps = new Float32Array(Math.ceil(rate * 0.23))
  const control = Math.round(rate / 160)
  const scale = Math.sqrt(rate / 48000)
  let cursor = 0,
    until = 0,
    slot = -100,
    next = Infinity,
    level = 0.93,
    drive = 0.93
  let sub = 0,
    rumble = 0,
    broad = 0,
    rustle = 0,
    fine = 0,
    embers = 0,
    grain = 0

  // Short irregular pressure pulses excite two damped modes in the wood.
  // Closely spaced secondary cracks mark the splitting of the same seam.
  function snap(gain: number, big = false, after = 0) {
    const f = big ? 290 + rand() * 490 : 490 + 2400 * rand() ** 1.5
    const w = (tau * f) / rate,
      w2 = w * (1.46 + rand() * 0.53)
    const life = (big ? 0.0126 : 0.0035) * (0.7 + 1.2 * rand())
    const decay = Math.exp(-1 / (life * rate)),
      fadeIn = k(big ? 436 : 960)
    const n = Math.ceil(rate * life * 5.4)
    let a = 0,
      x = 0,
      y = 0,
      amp = gain,
      loc = (cursor + Math.floor(after * rate)) % taps.length,
      noise = 0
    for (let j = 0; j < n; j++) {
      const t = j / n
      x += w * (1 - 0.14 * t)
      y += w2
      a += fadeIn * (1 - a)
      noise += k4 * (rand() * 2 - 1 - noise)
      taps[loc] += a * amp * (0.32 * Math.sin(x) + 0.135 * Math.sin(y) + 1.19 * noise)
      amp *= decay
      if (++loc === taps.length) loc = 0
    }
  }
  return (output: Float32Array, seconds: number) => {
    for (let i = 0; i < output.length; i++) {
      if (--until <= 0) {
        until = control
        const now = seconds + i / rate,
          time = now - delay
        const f = fireState(time, heatAt(time), hearthWind(time, wind))
        drive = 0.21 + (0.57 * f.intensity) / 5.15 + 0.22 * f.heat
        const id = Math.floor(time / 2.25)
        if (id !== slot) {
          slot = id
          next = resinTime(id)
          if (next < now - 0.012) next = Infinity
        }
        if (now >= next) {
          snap(0.057, true)
          for (let j = 0; j < 5; j++) snap(0.009 + rand() * 0.018, false, 0.005 + 0.122 * rand() ** 1.7)
          next = Infinity
        }
      }
      level += fade * (drive - level)
      const n = rand() * 2 - 1
      rustle += k4 * (n - rustle)
      broad += k3 * (rustle - broad)
      rumble += k2 * (broad - rumble)
      sub += k1 * (rumble - sub)
      // A fluctuating high band over the lower combustion and draft noise.
      if (rand() * rate < 8.6 * level) {
        const g = 0.0056 + 0.029 * rand() ** 2.5
        snap(g)
        if (g > 0.022) snap(g * 0.47, false, 0.007 + rand() * 0.026)
      }
      if (rand() * rate < 62 * level) embers += 0.05 + 0.31 * rand()
      embers *= ashDecay
      grain += k3 * ((rustle - broad) * embers - grain)
      const sample =
        scale *
          ((rumble - sub) * 0.072 + (broad - rumble) * 0.0117 + (rustle - broad) * 0.0045 + 0.073 * grain) *
          level +
        taps[cursor]
      // Distant listener, air and snow absorb the very highest band.
      fine += k4 * (sample - fine)
      output[i] = fine
      taps[cursor] = 0
      if (++cursor === taps.length) cursor = 0
    }
  }
}
