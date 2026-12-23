import { type Vector4, Vector3 } from 'three'
import { createCampfire } from '../../assets/campfire/runtime/campfire.ts'
import { hearthSite, hearthWind, heatAt } from './site.ts'

// The fuel pile and its surrounding stones are uniformly larger. Only the
// buoyant part rises farther above the wood. The nine gas outlets remain
// anchored to the original split faces, in the asset's local metre frame.
export function createHearth() {
  const fire = createCampfire({ quality: 'high', power: 1, lights: 'point', smoke: true })
  const { x, y, z, scale } = hearthSite
  fire.group.position.set(x, y, z)
  fire.group.scale.setScalar(scale)
  for (const l of fire.lights) {
    l.castShadow = false
    l.distance = 8.4
  }
  const flow = new Vector3()
  const flame = fire.parts.flame.material.uniforms
  function update(t: number, on: boolean, smoke: boolean, ember: Vector4) {
    hearthWind(t, flow)
    fire.update(0, { time: t, wind: flow, power: on ? heatAt(t) : 0, lightScale: 1.56 })
    const f = fire.state
    if (!smoke) fire.parts.smoke.visible = false
    // Resolve the asset's small, independent fuel eddies around the
    // downwind direction. Their lateral excursions survive, while a weak
    // gust cannot turn the whole column against the drifting sparks.
    const turbulenceX = f.lean - 0.138 * f.windX
    const turbulenceZ = f.depth - 0.138 * f.windZ
    const dx = 0.212 * f.windX,
      dz = 0.212 * f.windZ
    const k = Math.min(
      0.58,
      (0.48 * Math.hypot(dx, dz)) / Math.max(0.0001, Math.hypot(turbulenceX, turbulenceZ)),
    )
    const lean = dx + k * turbulenceX,
      depth = dz + k * turbulenceZ
    const height = f.height * 1.176
    flame.bend.value.set(lean, depth)
    flame.height.value = height
    flame.lo.value.set(-0.41 + 2.53 * Math.min(0, lean), 0.045, -0.41 + 2.53 * Math.min(0, depth))
    flame.hi.value.set(
      0.41 + 2.53 * Math.max(0, lean),
      Math.max(0.65, 0.106 + 1.44 * height),
      0.41 + 2.53 * Math.max(0, depth),
    )
    const [logs, plume] = fire.lights
    logs.position.set(-0.064 + lean * 0.62, 0.202 + 0.35 * height, 0.012 + depth * 0.63)
    plume.position.set(0.085 + 1.04 * lean, 0.122 + 0.64 * height, 0.013 + depth * 1.09)
    // One radiant centre is shared by the snow, willow shoots, falling
    // crystals and moving textile. Its motion is driven by the same burn.
    ember.set(
      x + lean * scale * 0.68,
      y + (0.164 + height * 0.492) * scale,
      z + depth * scale * 0.71,
      (2.38 * f.intensity) / 5.15,
    )
  }
  return { fire, update }
}
