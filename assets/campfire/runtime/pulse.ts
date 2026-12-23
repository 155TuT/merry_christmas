import * as T from 'three'

export function random(seed: number) {
  let x = seed | 0
  return () => {
    x = (x + 0x6d2b79f5) | 0
    let v = Math.imul(x ^ (x >>> 15), 1 | x)
    v ^= v + Math.imul(v ^ (v >>> 7), 61 | v)
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296
  }
}
function hash(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1
}
export function wave(t: number) {
  const i = Math.floor(t),
    x = t - i
  return T.MathUtils.lerp(hash(i), hash(i + 1), x * x * (3 - 2 * x))
}

export type Wind = number | readonly number[] | T.Vector2 | { x: number; z: number }
export type FireState = ReturnType<typeof fireState>

export function fireState(time: number, power = 1, wind: Wind = 0, seed = 20261225) {
  if (typeof wind !== 'number' && (typeof wind !== 'object' || wind === null))
    throw new RangeError('Expected finite fire time, power, local wind and integer seed')
  const x = typeof wind === 'number' ? wind : 'x' in wind ? wind.x : wind[0]
  const z = typeof wind === 'number' ? 0 : 'isVector2' in wind ? wind.y : 'z' in wind ? wind.z : wind[2]
  if (![time, power, x, z].every(Number.isFinite) || !Number.isSafeInteger(seed))
    throw new RangeError('Expected finite fire time, power, local wind and integer seed')
  const speed = Math.hypot(x, z),
    k = 2.8 / Math.max(2.8, speed)
  const windX = x * k,
    windZ = z * k
  power = T.MathUtils.clamp(power, 0, 1.7)
  const clock = time + ((seed % 7777) - (20261225 % 7777)) * 0.173
  const draught = wave(clock * 1.51 + 83),
    flutter = wave(clock * 5.17 + 4),
    fine = wave(clock * 11.03 + 77)
  const lift = 0.205 * draught + 0.095 * flutter + 0.034 * fine + 0.036 * Math.sin(14.2 * clock)
  const heat = 0.52 + 0.26 * draught + 0.12 * flutter + 0.065 * fine
  const pitch = 0.5 + 0.32 * wave(clock * 3.27 + 128) + 0.14 * fine
  const lean = 0.07 * wave(clock * 1.52 + 8) + 0.036 * wave(clock * 3.81 + 24) + 0.138 * windX
  const depth = 0.048 * wave(clock * 1.73 + 43) + 0.025 * wave(clock * 3.45 + 202) + 0.138 * windZ
  const height =
    ((0.71 + 0.43 * lift + 0.042 * wave(clock * 3.64 + 21)) * (0.58 + 0.42 * Math.sqrt(power))) /
    (1 + 0.036 * Math.min(2.8, speed) ** 2)
  return {
    time,
    clock,
    power,
    windX,
    windZ,
    intensity: 5.15 * power * (1 + lift),
    lift,
    lean,
    depth,
    heat,
    pitch,
    height,
  }
}

// Omnidirectional firelight only. A single soft cube shadow approximates
// occlusion over the extent of the burning stack.
export function buildLighting(mode: false | 'point', quality: string, castShadow: boolean) {
  const group = new T.Group()
  group.name = 'Campfire · radiant sources'
  const lights: T.PointLight[] = []
  if (!mode) return { group, lights, update() {} }
  const balanced = quality === 'balanced'
  for (let i = 0; i < 3; i++) {
    const lamp = new T.PointLight(0xffffff, 0, 0, 2)
    lamp.name = ['Campfire · fuel', 'Campfire · plume', 'Campfire · coals'][i]
    lamp.castShadow = castShadow && i === 0
    lamp.shadow.mapSize.setScalar(balanced ? 512 : 1024)
    Object.assign(lamp.shadow.camera, { near: 0.047, far: 6.5 })
    lamp.shadow.camera.updateProjectionMatrix()
    lamp.shadow.radius = balanced ? 10 : 20
    lamp.shadow.normalBias = 0.0014
    lamp.shadow.bias = -0.00005
    lights.push(lamp)
    group.add(lamp)
  }
  const [low, high, bed] = lights
  const hot = new T.Color(0xffb963),
    red = new T.Color(0xff7821)
  function update(f: FireState, scale: number) {
    const i = f.intensity * scale
    low.position.set(-0.064 + f.lean * 0.62, 0.202 + 0.35 * f.height, 0.012 + f.depth * 0.63)
    high.position.set(0.085 + 1.04 * f.lean, 0.122 + 0.64 * f.height, 0.013 + f.depth * 1.09)
    bed.position.set(0.015 + f.lean * 0.09, 0.245, -0.083)
    low.intensity = i * (0.53 + 0.08 * f.pitch)
    high.intensity = i * (0.33 - 0.08 * f.pitch)
    bed.intensity = i * 0.14
    low.color.copy(red).lerp(hot, f.heat)
    high.color.copy(hot).lerp(red, 0.19 + 0.28 * f.pitch)
    bed.color.set(0xff6729)
    for (const lamp of lights) lamp.shadow.autoUpdate = i > 0
  }
  return { group, lights, update }
}
