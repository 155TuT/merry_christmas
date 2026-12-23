import * as THREE from 'three'
import type { Coast } from '../coast/index.ts'
import type { Harbour } from '../harbour/index.ts'
import { createHearth } from './hearth.ts'
import { createSnowman } from './snowman.ts'
import { createSnowmanScarf } from './scarf.ts'
import { hearthSite, firSite, woodSite, snowmanSite } from './site.ts'
import { windAt } from '../weather/wind.ts'
import { makeBillets } from './billets.ts'
import { makeThaw } from './thaw.ts'
import { createFestiveFir } from './fir.ts'
import { makeParcels } from './parcels.ts'
import { bakeYule } from './irradiance.ts'

// For each azimuth, keep the highest point of the ring. Dilating by the
// projected separation between vertices closes pinholes, not the gaps
// between stones. Heights are in metres, measured from the fire floor.
export function scanStones(fire: ReturnType<typeof createHearth>['fire']) {
  const stones = fire.group.getObjectByName('campfire-stones')
  if (!(stones instanceof THREE.Mesh)) throw new Error('Missing hearth rim')
  const n = 512,
    data = new Uint8Array(n),
    points = stones.geometry.attributes.position
  for (let i = 0; i < points.count; i++) {
    const theta = Math.atan2(points.getX(i), points.getZ(i)) / (2 * Math.PI) + 0.5
    const k = Math.floor(theta * n)
    const h = Math.min(255, Math.round((points.getY(i) * hearthSite.scale * 255) / 0.26))
    for (let j = -1; j <= 1; j++) {
      const slot = (k + j + n) % n
      data[slot] = Math.max(data[slot], h)
    }
  }
  const t = new THREE.DataTexture(data, n, 1, THREE.RedFormat)
  t.name = 'Azimuthal height of hearth rim'
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.wrapS = THREE.RepeatWrapping
  t.needsUpdate = true
  return t
}

export type Christmas = ReturnType<typeof createChristmas>

export function createChristmas(coast: Coast, harbour: Harbour) {
  const group = new THREE.Group()
  group.name = 'Jul ved fjorden'
  const wind = new THREE.Vector3()
  const snow = coast.snow.material.uniforms
  const hearth = createHearth(),
    { fire } = hearth
  group.add(fire.group)
  const snowman = createSnowman(snow),
    scarf = createSnowmanScarf()
  const figure = new THREE.Group()
  figure.name = 'Snowman · hearth companion'
  figure.add(snowman.group, scarf.group)
  figure.rotation.y = snowmanSite.yaw
  figure.position.set(snowmanSite.x, snowmanSite.y, snowmanSite.z)
  const frame = figure.quaternion.clone().invert()
  const localWind = new THREE.Vector3(),
    offset = new THREE.Vector3(),
    emitter = new THREE.Vector4()
  group.add(figure)
  const fir = createFestiveFir({ quality: 2, starPower: 1 })
  fir.group.position.set(firSite.x, firSite.y, firSite.z)
  fir.group.rotation.y = firSite.yaw
  fir.group.scale.setScalar(firSite.scale)
  group.add(fir.group)
  const parcels = makeParcels(snow.uYule)
  group.add(parcels)
  const wood = makeBillets()
  wood.rotation.y = woodSite.yaw
  wood.position.set(woodSite.x, woodSite.y, woodSite.z)
  group.add(wood)
  const thaw = makeThaw(coast.snow.geometry, coast.snow.material)
  snow.uShingle.value = thaw.mask
  snow.uPatchSize.value = thaw.extent
  group.add(thaw.mesh)
  const lighting = bakeYule(coast, harbour, fir, parcels)
  snow.uStoneTop.value = scanStones(fire)
  const flags = { festive: true, fire: true, ice: true }
  let detail = 2
  function setQuality(level: number) {
    detail = level
    fir.setQuality(level)
    fire.parts.smoke.visible = level !== 0 && flags.fire
  }
  function update(t: number, glow = 0.65) {
    windAt(t, wind)
    fir.update(t, wind, flags.festive ? 1 : 0)
    hearth.update(t, flags.fire, detail > 0, snow.uEmber.value)
    const ember = snow.uEmber.value
    offset.set(ember.x, ember.y, ember.z).sub(figure.position).applyQuaternion(frame)
    emitter.set(offset.x, offset.y, offset.z, ember.w)
    localWind.copy(wind).applyQuaternion(frame)
    scarf.update(t, localWind, emitter)
    snowman.update(t, localWind, emitter, glow, scarf)
    snow.uYule.value = flags.festive ? 1 : 0
  }
  function beforeMain(renderer: THREE.WebGLRenderer, camera: THREE.Camera, reset: boolean) {
    if (flags.fire && detail > 0) fire.captureDepth(renderer, camera, reset)
    else fire.captureDepth(null)
  }
  // These objects stand on the raised bank entirely in front of the
  // waterline. No refracted ray or oblique mirror ray can see through it.
  // Keep them in the main and directional shadow passes only.
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line)
      obj.layers.set(3)
    if (obj instanceof THREE.Light) obj.layers.enable(1)
  })
  return {
    group,
    fire,
    figure,
    snowman,
    scarf,
    fir,
    parcels,
    wood,
    thaw,
    lighting,
    flags,
    update,
    beforeMain,
    setQuality,
    setFire(value: boolean) {
      flags.fire = !!value
    },
    setIce(value: boolean) {
      flags.ice = !!value
      snow.uIce.value = value ? 1 : 0
    },
    setFestive(value: boolean) {
      flags.festive = !!value
      harbour.setFestive(value)
    },
  }
}
