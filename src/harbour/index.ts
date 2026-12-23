import { Group } from 'three'
import { seaLevel } from '../sea/waves.ts'
import { makeCabin } from './cabin.ts'
import { makeFloats } from './boats.ts'
import { makeMoorings } from './mooring.ts'
import { makeLanding } from './landing.ts'
import { harbourMaterial } from './materials.ts'

export type Harbour = ReturnType<typeof createHarbour>

export function createHarbour() {
  const group = new Group()
  group.name = 'Winter harbour'
  const glow = { value: 0.65 }
  const lamp = { value: 1 }
  const material = harbourMaterial(glow, lamp)
  const { cabin, windowPosition, setDetail, garland } = makeCabin(material)
  let festive = 1
  const floats = makeFloats(material)
  const lines = makeMoorings(floats, material)
  const landing = makeLanding(floats[2], material)
  group.add(cabin, ...floats.map((body) => body.mesh), lines.ropes, landing.mesh)
  let sampler = seaLevel
  function setWaveSampler(height?: typeof seaLevel) {
    sampler = height ?? seaLevel
  }
  function setLamp(on: boolean) {
    lamp.value = on ? 1 : 0
  }
  function setQuality(level: number) {
    setDetail(level)
    floats.forEach(({ mesh }) => {
      mesh.castShadow = level > 0
    })
  }
  function update(time: number, activity = 0.65) {
    glow.value = activity
    garland?.update(time, festive)
    for (const body of floats) body.floatAt(time, sampler)
    landing.update()
    lines.update()
  }
  update(0)
  landing.mesh.geometry.computeBoundingSphere()
  landing.mesh.geometry.boundingSphere!.radius += 0.22
  // The sea shader uses these same live rigid transforms for contact shading.
  const supports = floats.map(({ mesh, length, beam }) => ({ mesh, length, beam }))
  return {
    group,
    floats: supports,
    landing,
    windowPosition,
    setQuality,
    setLamp,
    setWaveSampler,
    update,
    garland,
    cabin,
    setFestive(value: boolean) {
      festive = value ? 1 : 0
    },
  }
}
