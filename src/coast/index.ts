import * as THREE from 'three'
import type { Skylight } from './skylight.ts'
import { snowSurface, seabed } from './drifts.ts'
import { snowMaterial } from './snow.ts'
import { skerries } from './skerries.ts'
import { winterStems } from './willow.ts'
import { village } from './village.ts'
import { createPhaseUniform, swell } from '../sea/waves.ts'

export type Coast = ReturnType<typeof createCoast>

export function createCoast(field: THREE.Texture, windowPosition: THREE.Vector3, skylight: Skylight) {
  const group = new THREE.Group(),
    glow = { value: 0.65 }
  group.name = 'Tidal bank'
  const surface = snowSurface(windowPosition)
  const snow = new THREE.Mesh(surface.geometry, snowMaterial(field, windowPosition, skylight))
  snow.name = 'Wind drifts and submerged shelf'
  snow.receiveShadow = true
  const shelf = new THREE.Mesh(surface.shelf, snow.material)
  shelf.name = 'Submerged triangles of tidal bank'
  shelf.receiveShadow = true
  const time = { value: 0 }
  const phase = createPhaseUniform(swell)
  const rocks = skerries(field, glow, phase, skylight)
  const willow = winterStems(time, snow.material.uniforms)
  group.add(snow, rocks, willow, village(field, glow, skylight), shelf)
  return {
    group,
    bed: seabed(),
    shelf,
    rocks,
    snow,
    setLamp(on: boolean) {
      snow.material.uniforms.uLamp.value = on ? 1 : 0
    },
    setQuality(level: number) {
      willow.castShadow = level > 0
      surface.select(level)
    },
    update(t: number, g: number) {
      glow.value = g
      time.value = t
      phase.update(t)
    },
  }
}
