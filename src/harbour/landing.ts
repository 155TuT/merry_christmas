import type { FloatingBody } from './boats.ts'
import { type Material, type Vector3, DynamicDrawUsage, Matrix4 } from 'three'
import { terrainY } from '../coast/drifts.ts'
import { type HeightField, Batch, V, noise, randomStream } from './geometry.ts'
import { powder } from './cabin.ts'
import { Finish as F } from './materials.ts'
import { pontoonSite } from './layout.ts'

// The frame is centred on the inshore end of the unloaded pontoon.
// +Z goes up the bank, +X goes across the gangway and +Y is vertical.
const TRACK = 0.484,
  RADIUS = 0.043,
  GAUGE = 0.374,
  OVERLAP = 0.48
const WIDTH = 1.22,
  DECK = 0.1,
  SHORE = 2.08,
  CENTRE = -0.142
const POST_Z = -0.41,
  POST_RADIUS = 0.046
const TAR = 0x573d2a,
  PINE = 0xa68358,
  IRON = 0x818682

function abutment(b: Batch, hinge: Vector3, ground: HeightField, postX: number) {
  const { x, y, z } = hinge
  for (const sign of [-1, 1]) {
    const side = x + sign * 0.552
    // Driven timbers support the crosshead. Each foot is seated individually,
    // since the snow on the right bank is appreciably deeper.
    const bottom = ground(side, z + 0.14) - 0.26
    b.beam(V(side, bottom, z + 0.14), V(side, y - 0.147, z + 0.14), 0.16, 0.191, TAR)
    b.box(side, y - 0.004, z + 0.209, 0.076, 0.115, 0.298, PINE)
    b.box(side, y - 0.029, z, 0.059, 0.135, 0.113, IRON, F.IRON)
    b.rod(V(side - 0.044, y, z), V(side + 0.044, y, z), 0.04, IRON, F.IRON, 0.87)

    // A pair of low steel piles locates the otherwise free float. The
    // collar on the pontoon can slide vertically and has room for roll.
    const px = sign * postX
    b.rod(
      V(px, ground(px, POST_Z) - 0.34, POST_Z),
      V(px, 0.669, POST_Z),
      POST_RADIUS,
      0x57504a,
      F.IRON,
      0.85,
      10,
    )
    b.rod(V(px, 0.663, POST_Z), V(px, 0.692, POST_Z), 0.063, IRON, F.IRON, 0.76, 10)
    b.rod(V(px, 0.692, POST_Z), V(px, 0.705, POST_Z), 0.054, 0xc1c8b3, F.POWDER, 0.73)
  }
  b.box(x, y - 0.109, z + 0.137, 1.331, 0.104, 0.271, TAR)
  b.rod(V(x - 0.613, y, z), V(x + 0.613, y, z), 0.023, IRON, F.IRON)
  for (const dz of [0.138, 0.302]) {
    b.box(x, y + 0.071, z + dz, 1.231, 0.053, 0.157, PINE, F.TIMBER, 0.86)
  }
  b.box(x, y + 0.104, z - 0.014, 1.14, 0.014, 0.2, IRON, F.IRON, 0.7)
}

function floatingHardware(b: Batch, hinge: Vector3, postX: number) {
  for (const sign of [-1, 1]) {
    const x = hinge.x + sign * GAUGE
    b.box(x, 0.437, -OVERLAP, 0.172, 0.066, 0.445, TAR)
    b.box(x, 0.477, -OVERLAP, 0.161, 0.014, 0.408, IRON, F.IRON)
    for (const dz of [-0.175, 0.175]) {
      b.rod(V(x, TRACK, dz - OVERLAP), V(x, TRACK + 0.007, dz - OVERLAP), 0.011, IRON, F.IRON, 0.75, 6)
    }
    const px = sign * postX
    for (const dz of [-0.092, 0.092]) {
      b.box(px - sign * 0.053, 0.269, POST_Z + dz, 0.311, 0.092, 0.029, IRON, F.IRON)
    }
    b.box(px + sign * 0.092, 0.269, POST_Z, 0.026, 0.092, 0.184, IRON, F.IRON)
    b.box(px - sign * 0.102, 0.269, POST_Z, 0.043, 0.111, 0.241, IRON, F.IRON)
  }
}

function walkway(b: Batch, span: number) {
  const rng = randomStream(527)
  for (const sign of [-1, 1]) {
    const x = sign * 0.47
    b.box(x, 0.007, -span / 2 + 0.027, 0.083, 0.094, span - 0.117, TAR)
    b.box(x, 0.004, -0.068, 0.094, 0.084, 0.152, IRON, F.IRON)
    // Shallow kerbs retain the planks without obscuring the little boats.
    b.box(sign * 0.574, DECK + 0.026, -span / 2, 0.059, 0.061, span - 0.185, PINE)
  }
  b.box(0, 0.026, -span + 0.115, 0.926, 0.055, 0.107, TAR)
  b.box(0, 0.022, -span, 0.101, 0.071, 0.137, IRON, F.IRON)
  const count = Math.ceil(span / 0.166),
    step = span / count
  for (let i = 0; i < count; i++) {
    const z = -0.053 - (i + 0.5) * step
    b.box(0, DECK - 0.024, z, WIDTH, 0.048, step - 0.008, PINE, F.TIMBER, 0.74 + 0.27 * rng())
    if (i % 3 === 2) b.box(0, DECK + 0.006, z, WIDTH - 0.158, 0.015, 0.031, 0x92724d)
  }
  powder(
    b,
    -0.551,
    0.551,
    -span - 0.038,
    -0.069,
    DECK,
    (x, z) => 0.02 + 0.024 * noise(x * 3.7, z * 4.4) + 0.036 * Math.exp(-19 * x * x),
    0.78,
  )
}

function rollerAxle(b: Batch) {
  b.rod(V(-0.433, 0, 0), V(0.433, 0, 0), 0.016, IRON, F.IRON)
  for (const sign of [-1, 1]) {
    const x = sign * GAUGE
    b.rod(V(x - 0.036, 0, 0), V(x + 0.036, 0, 0), RADIUS, 0x373435, F.IRON, 1, 16)
    b.rod(V(x - 0.04, 0, 0), V(x + 0.04, 0, 0), 0.027, IRON, F.IRON)
  }
}

export function makeLanding(pontoon: FloatingBody, material: Material) {
  const { near, far, beam } = pontoonSite
  const yaw = Math.atan2(near[0] - far[0], near[1] - far[1])
  const frame = new Matrix4().makeRotationY(yaw).setPosition(near[0], 0, near[1])
  const inverse = frame.clone().invert()
  const sample = V()
  function ground(x: number, z: number) {
    sample.set(x, 0, z).applyMatrix4(frame)
    return terrainY(sample.x, sample.z)
  }

  // Set the hinge high enough for the undersides of both stringers to
  // clear the measured bank, including its steeper eastern shoulder.
  let crest = -Infinity
  for (let i = 0; i <= 32; i++) {
    for (let j = 0; j <= 20; j++) {
      const x = CENTRE + WIDTH * (i / 32 - 0.5)
      const rise = j * 0.053
      crest = Math.max(crest, ground(x, SHORE - rise) + rise * 0.26)
    }
  }
  const hinge = V(CENTRE, crest + 0.143, SHORE)
  const span = Math.hypot(SHORE + OVERLAP, hinge.y - TRACK - RADIUS)
  const postX = beam / 2 + 0.133
  const b = new Batch()
  abutment(b, hinge, ground, postX)
  const hardware = b.finishes.length
  floatingHardware(b, hinge, postX)
  const ramp = b.finishes.length
  walkway(b, span)
  const wheels = b.finishes.length
  rollerAxle(b)
  const mesh = b.mesh('Hinged shore gangway', material)
  mesh.position.set(near[0], 0, near[1])
  mesh.rotation.y = yaw
  mesh.updateMatrix()
  const { position, normal } = mesh.geometry.attributes
  const rest = position.array.slice(),
    normals = normal.array.slice()
  position.setUsage(DynamicDrawUsage)
  normal.setUsage(DynamicDrawUsage)
  const move = (start: number, end: number, matrix: Matrix4) => {
    const m = matrix.elements
    for (let i = 3 * start; i < 3 * end; i += 3) {
      const x = rest[i],
        y = rest[i + 1],
        z = rest[i + 2]
      const a = normals[i],
        c = normals[i + 1],
        d = normals[i + 2]
      for (let k = 0; k < 3; k++) {
        position.array[i + k] = x * m[k] + y * m[4 + k] + z * m[8 + k] + m[12 + k]
        normal.array[i + k] = a * m[k] + c * m[4 + k] + d * m[8 + k]
      }
    }
  }

  const deck = new Matrix4(),
    bridge = new Matrix4(),
    rocker = new Matrix4()
  const roll = new Matrix4(),
    end = new Matrix4().makeTranslation(0, 0, pontoon.length / 2)
  const normalUp = V(),
    along = V(),
    axis = V(),
    pin = V(),
    toe = V(),
    plane = V()
  function update() {
    deck.multiplyMatrices(inverse, pontoon.mesh.matrix).multiply(end)
    normalUp.setFromMatrixColumn(deck, 1)
    plane.set(CENTRE, TRACK, -OVERLAP).applyMatrix4(deck)
    // Intersect a circle about the fixed hinge with the plane a wheel
    // radius above the moving tracks. Neither the gangway nor its axle
    // stretches as waves change the height and pitch of the float.
    const sine =
      (RADIUS + plane.dot(normalUp) - hinge.dot(normalUp)) / (span * Math.hypot(normalUp.y, normalUp.z))
    const angle = Math.atan2(normalUp.z, normalUp.y) + Math.asin(Math.max(-1, Math.min(1, sine)))
    bridge.makeRotationX(angle).setPosition(hinge)
    toe.set(0, 0, -span).applyMatrix4(bridge)
    // A transverse rocker allows both rollers to bear even as the dock
    // rolls. Its centre is pinned to the end of the rigid gangway.
    along.subVectors(toe, hinge)
    axis.crossVectors(along, normalUp).normalize()
    rocker.makeBasis(axis, normalUp, pin.crossVectors(axis, normalUp)).setPosition(toe)
    const travel = along.subVectors(toe, plane).dot(pin.setFromMatrixColumn(deck, 2))
    rocker.multiply(roll.makeRotationX(travel / RADIUS))
    move(hardware, ramp, deck)
    move(ramp, wheels, bridge)
    move(wheels, position.count, rocker)
    for (const attribute of [position, normal]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(3 * hardware, 3 * (position.count - hardware))
      attribute.needsUpdate = true
    }
  }
  return {
    mesh,
    update,
    hinge,
    span,
    toe,
    axis,
    hardware,
    ramp,
    wheels,
    postX,
    postZ: POST_Z,
    postRadius: POST_RADIUS,
    gauge: GAUGE,
    radius: RADIUS,
    trackY: TRACK,
    overlap: OVERLAP,
  }
}
