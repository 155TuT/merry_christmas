import * as T from 'three'
import { buildBed } from './bed.ts'
import { buildLogs } from './logs.ts'
import { buildFlame } from './flame.ts'
import { buildSmoke } from './smoke.ts'
import { buildSparks } from './sparks.ts'
import { fireDepth } from './depth.ts'
import { buildLighting, fireState, type Wind } from './pulse.ts'
export { fireState } from './pulse.ts'
export const defaultSeed = 20261225

interface FirePose {
  time?: number
  power?: number
  lightScale?: number
  wind?: Wind
}

type Lights = boolean | 'point'
export interface CampfireOptions extends FirePose {
  quality?: 'balanced' | 'high'
  seed?: number
  castShadow?: boolean
  receiveShadow?: boolean
  smoke?: boolean
  lights?: Lights
}

export interface Campfire {
  group: T.Group
  parts: {
    bed: T.Group
    logs: T.Group
    flame: ReturnType<typeof buildFlame>['mesh']
    sparks: ReturnType<typeof buildSparks>['mesh']
    smoke: ReturnType<typeof buildSmoke>['mesh']
  }
  state: ReturnType<typeof fireState> & { lightScale: number }
  metrics: {
    seed: number
    quality: 'balanced' | 'high'
    triangles: number
    meshes: number
    textures: number
    bed: ReturnType<typeof buildBed>['metrics']
    logs: ReturnType<typeof buildLogs>['metrics']
  }
  readonly lights: T.PointLight[]
  update(dt?: number, pose?: FirePose): Campfire
  setLights(value: Lights): Campfire
  captureDepth(renderer: T.WebGLRenderer | null, camera?: T.Camera, force?: boolean): Campfire
  dispose(): void
}

function lightingMode(value: Lights) {
  if (value === true) return 'point'
  if (value !== false && value !== 'point') throw new RangeError('Unknown campfire light rig')
  return value
}

export function createCampfire(options: CampfireOptions = {}): Campfire {
  const {
    quality = 'high',
    seed = defaultSeed,
    castShadow = true,
    receiveShadow = true,
    smoke = true,
    lights = 'point',
    time = 0,
    power = 1,
    wind = 0,
    lightScale = 1,
  } = options
  let mode = lightingMode(lights)
  if (
    !['balanced', 'high'].includes(quality) ||
    !Number.isFinite(lightScale) ||
    lightScale < 0 ||
    typeof smoke !== 'boolean'
  )
    throw new RangeError('Invalid campfire configuration')
  const state = Object.assign(fireState(time, power, wind, seed), { lightScale })
  const config = { quality, seed },
    group = new T.Group()
  const bed = buildBed(config),
    logs = buildLogs(config)
  const flame = buildFlame({ ...config, volumes: logs.volumes }),
    sparks = buildSparks(config)
  const trail = buildSmoke(quality, flame.uniforms, smoke)
  const parts = {
    bed: bed.group,
    logs: logs.group,
    flame: flame.mesh,
    sparks: sparks.mesh,
    smoke: trail.mesh,
  }
  group.name = 'Campfire · split wood'
  group.add(...Object.values(parts))
  const solid = [parts.bed, parts.logs]
  const depth = fireDepth(quality, solid, flame.uniforms)
  const resources = new Set<T.Texture | T.Material | T.BufferGeometry>([flame.uniforms.field.value])
  const metrics = {
    seed,
    quality,
    triangles: 0,
    meshes: 0,
    textures: 0,
    bed: bed.metrics,
    logs: logs.metrics,
  }
  group.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    if (o !== flame.mesh && o !== sparks.mesh && o !== trail.mesh) {
      metrics.meshes++
      metrics.triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3
      if (!castShadow) o.castShadow = false
      if (!receiveShadow) o.receiveShadow = false
    }
    resources.add(o.geometry)
    for (const m of [o.material].flat()) {
      resources.add(m)
      for (const t of Object.values(m)) if (t instanceof T.Texture) resources.add(t)
    }
  })
  for (const r of resources) if (r instanceof T.Texture) metrics.textures++
  group.userData = { ...metrics, unit: 'metre', up: '+Y', front: '+Z' }
  let ready = true,
    rig = buildLighting(mode, quality, castShadow)
  group.add(rig.group)
  const check = () => {
    if (!ready) throw new Error('Disposed campfire')
  }
  function removeRig() {
    rig.group.removeFromParent()
    for (const l of rig.lights) l.dispose()
    rig.group.clear()
  }
  function setLights(value: Lights) {
    check()
    const next = lightingMode(value)
    if (next !== mode) {
      removeRig()
      mode = next
      rig = buildLighting(mode, quality, castShadow)
      group.add(rig.group)
    }
    rig.update(state, state.lightScale)
    return api
  }
  function update(dt = 0, pose: FirePose = {}) {
    check()
    const s = pose.lightScale ?? state.lightScale
    if (!Number.isFinite(dt) || dt < 0 || !Number.isFinite(s) || s < 0)
      throw new RangeError('Invalid time step or light scale')
    const f = fireState(
      pose.time ?? state.time + dt,
      pose.power ?? state.power,
      pose.wind ?? [state.windX, 0, state.windZ],
      seed,
    )
    Object.assign(state, f, { lightScale: s })
    bed.update(f)
    logs.update(f)
    flame.update(f)
    sparks.update(f)
    trail.update(f)
    rig.update(f, s)
    return api
  }
  function captureDepth(renderer: T.WebGLRenderer | null, camera?: T.Camera, force?: boolean) {
    check()
    depth.capture(renderer, camera, force)
    return api
  }
  function dispose() {
    if (!ready) return
    ready = false
    group.removeFromParent()
    removeRig()
    depth.dispose()
    for (const item of resources) item.dispose()
    resources.clear()
    group.clear()
  }
  const api: Campfire = {
    group,
    parts,
    state,
    metrics,
    update,
    setLights,
    captureDepth,
    dispose,
    get lights() {
      return rig.lights
    },
  }
  return update()
}
