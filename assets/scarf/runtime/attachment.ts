import { Matrix4, Vector3, Quaternion, type Object3D } from 'three'
import type { Scarf } from './scarf.ts'
import { DEFAULT_NECK_Y, type VectorInput } from './drape.ts'

interface BindingOptions {
  leftOffset?: VectorInput
  rightOffset?: VectorInput
  unitsPerMeter?: number
  facing?: Object3D | VectorInput
}
const Y = new Vector3(0, 1, 0)

/**
 * Follow actual Object3D or bone anchors. Supply local offsets in each anchor's
 * own units (e.g. to move from a bone pivot into the centre of the neck).
 * Pass a common facing direction (world vector or an Object3D's +Z axis)
 * for staggered poses. It keeps the shoulder frame independent of depth.
 * Neither anchor nor the facing object may be a descendant of the scarf.
 */
export function bindNecks(
  scarf: Scarf,
  left: Object3D,
  right: Object3D,
  { leftOffset = [0, 0, 0], rightOffset = [0, 0, 0], unitsPerMeter = 1, facing }: BindingOptions = {},
) {
  if (!left?.isObject3D || !right?.isObject3D) throw new TypeError('Expected two THREE.Object3D neck anchors')
  if (!Number.isFinite(unitsPerMeter) || unitsPerMeter <= 0) throw new RangeError('Invalid scale')
  const group = scarf.group
  const auto = group.matrixAutoUpdate
  const l = new Vector3(),
    r = new Vector3(),
    delta = new Vector3(),
    center = new Vector3()
  const forward = new Vector3(),
    midpoint = new Vector3()
  const rot = new Quaternion(),
    invRot = new Quaternion(),
    toLocal = new Matrix4(),
    world = new Matrix4()
  const scale = new Vector3().setScalar(unitsPerMeter)
  const pose = { left: new Vector3(), right: new Vector3(), wind: new Vector3(), flat: false }
  const state = { active: false, distance: 0, step: 0, depth: 0 }
  const copy = (v: Vector3, a: VectorInput) => ('x' in a ? v.copy(a) : v.fromArray(a))
  function update(dt: number, worldWind: VectorInput = [0, 0, 0]) {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Expected nonnegative seconds')
    left.localToWorld(copy(l, leftOffset))
    right.localToWorld(copy(r, rightOffset))
    delta.subVectors(r, l).divideScalar(unitsPerMeter)
    if (facing != null) {
      if ('isObject3D' in facing) facing.getWorldDirection(forward)
      else copy(forward, facing)
      if (!(Math.hypot(forward.x, forward.z) > 1e-8))
        throw new RangeError('facing must have a horizontal component')
      rot.setFromAxisAngle(Y, Math.atan2(forward.x, forward.z))
    } else rot.setFromAxisAngle(Y, -Math.atan2(delta.z, delta.x))
    invRot.copy(rot).invert()
    delta.applyQuaternion(invRot)
    const gap = delta.x,
      h = delta.y,
      depth = delta.z
    state.distance = gap
    state.step = h
    state.depth = depth
    // Reject an impossible pose instead of stretching the motifs or tethering
    // distant characters together. Callers decide when to change their animation.
    if (!(
      gap >= 0.48 - 1e-8 &&
      gap <= 0.78 + 1e-8 &&
      Math.abs(h) <= 0.14 + 1e-8 &&
      Math.abs(depth) <= 0.1 + 1e-8
    )) {
      state.active = false
      group.visible = false
      return false
    }
    // Holding the origin fixed lets the damping model see both actors' shared
    // breathing and lateral sway, instead of moving all vertices in lockstep.
    midpoint.addVectors(l, r).multiplyScalar(0.5)
    midpoint.y -= DEFAULT_NECK_Y * unitsPerMeter
    const reset = !state.active || dt === 0 || midpoint.distanceToSquared(center) > (unitsPerMeter * 4) ** 2
    if (facing == null || reset) center.copy(midpoint)
    world.compose(center, rot, scale)
    const parent = group.parent
    if (parent) {
      parent.updateWorldMatrix(true, false)
      if (Math.abs(parent.matrixWorld.determinant()) < 1e-12)
        throw new RangeError('Neck binding needs an invertible parent')
      toLocal.copy(parent.matrixWorld).invert().multiply(world)
    } else toLocal.copy(world)
    // Decomposition alone loses the compensating shear under a rotated,
    // non-uniformly scaled ancestor. Use the full local affine transform.
    group.matrixAutoUpdate = false
    group.matrix.copy(toLocal)
    toLocal.decompose(group.position, group.quaternion, group.scale)
    group.matrixWorldNeedsUpdate = true
    pose.left.subVectors(l, center).divideScalar(unitsPerMeter).applyQuaternion(invRot)
    pose.right.subVectors(r, center).divideScalar(unitsPerMeter).applyQuaternion(invRot)
    copy(pose.wind, worldWind).applyQuaternion(invRot)
    scarf.update(reset ? 0 : dt, pose)
    group.visible = true
    state.active = true
    return true
  }
  function release() {
    group.matrixAutoUpdate = auto
    group.visible = true
    state.active = false
  }
  return { update, state, release }
}
