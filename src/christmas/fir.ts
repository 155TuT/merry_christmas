import * as T from 'three'
import { createAbies } from '../../assets/abies/runtime/abies.ts'
import { treeLights } from './fir-lights.ts'
import { isFirMesh, shareFirPrograms } from './fir-materials.ts'

export type Abies = ReturnType<typeof createAbies>

// Each template in the balanced Abies asset contains an opposing pair
// of triangles per needle, with different wax textures on each face.
// At distance retain one double-sided face. At the lowest level pair
// neighbouring sprays, broadening the survivors about their true tips.
function needleDetail(mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>) {
  const original = mesh.geometry
  const levels = [2, 1].map((stride) => {
    const g = original.clone()
    const points = g.attributes.position
    const order = []
    for (let k = 0; k < points.count; k += 6) {
      const needle = k / 6
      if (stride === 2 && needle % 4 >= 2) continue
      if (stride === 2)
        for (let axis = 0; axis < 3; axis++) {
          const at = (k + 1) * 3 + axis
          const delta = (points.array[at] - points.array[at + 3]) * 0.29
          points.array[at] += delta
          points.array[at + 3] -= delta
        }
      order.push(k, k + 2, k + 1)
    }
    g.setIndex(order)
    g.computeBoundingSphere()
    return g
  })
  return {
    set(level: number) {
      mesh.geometry = levels[level] ?? original
      const side = level === 2 ? T.FrontSide : T.DoubleSide
      if (mesh.material.side !== side) {
        mesh.material.side = side
        mesh.material.needsUpdate = true
      }
    },
    dispose() {
      levels.forEach((g) => g.dispose())
    },
  }
}

export function createFestiveFir({ quality = 2, starPower = 1 } = {}) {
  const group = new T.Group()
  group.name = 'Gold fan fir · Christmas mooring'
  const tree = createAbies({ quality: 'balanced', starPower })
  const lights = treeLights(tree)
  const releasePrograms = shareFirPrograms(tree, lights)
  const { starLight } = tree
  if (!starLight) throw new Error('Missing star lantern')
  starLight.castShadow = false
  group.add(tree.group, lights.group)
  const needles = tree.parts.fir.children
    .filter(isFirMesh)
    .filter((obj) => obj instanceof T.InstancedMesh)
    .map(needleDetail)
  // Filaments, berries and basket ribs are narrower than a directional
  // shadow texel at the reduced settings. Keep the visible geometry,
  // plus the shadows from the foliage, ribbons and woven wall.
  const fineShadows: T.Object3D[] = []
  tree.group.traverse((obj) => {
    if (
      obj instanceof T.Mesh &&
      obj.castShadow &&
      /-(cotton|petioles|twig|straw|berry|ties|grass|cone|brass|braid|stakes)$/.test(obj.name)
    ) {
      fineShadows.push(obj)
    }
  })
  const bark = tree.parts.fir.getObjectByName('abies-bark')
  if (!bark) throw new Error('Missing fir stem')
  const rotation = new T.Quaternion(),
    scale = new T.Vector3(),
    local = new T.Vector3()
  let active = -1
  const setQuality = (level: number) => {
    if (level === active) return
    if (!Number.isInteger(level) || level < 0 || level > 2)
      throw new RangeError('Expected a quality level from 0 to 2')
    active = level
    for (const part of needles) part.set(level)
    for (const mesh of fineShadows) mesh.castShadow = level === 2
    bark.castShadow = level > 0
  }
  const update = (seconds: number, wind: T.Vector3, light = 1) => {
    group.getWorldQuaternion(rotation).invert()
    group.getWorldScale(scale)
    local.copy(wind).applyQuaternion(rotation)
    local.y = 0
    local.clampLength(0, 2.8)
    tree.update(0, { time: seconds, wind: local, starPower: light * starPower })
    // Keep the same paper luminance when the host scales the whole tree.
    starLight.intensity *= scale.x * scale.z
    lights.update(seconds, local, light, rotation)
  }
  let disposed = false
  function dispose() {
    if (disposed) return
    disposed = true
    needles.forEach((lod) => lod.dispose())
    tree.dispose()
    lights.dispose()
    releasePrograms()
    group.removeFromParent()
    group.clear()
  }
  setQuality(quality)
  return { group, tree, starLight, lights, setQuality, update, dispose }
}
