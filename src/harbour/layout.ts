// World-space berth. The underwater channel, float and landing use the same
// reference even if the end of the jetty moves in a later composition.
export const pontoonSite = {
  near: [1.8, -30.4],
  far: [9.0, -46.0],
  beam: 2.18,
  name: 'Floating pontoon',
}
const { near, far, beam } = pontoonSite
const dx = far[0] - near[0],
  dz = far[1] - near[1]
const span = Math.hypot(dx, dz),
  cos = -dz / span,
  sin = dx / span
export function pontoonDistance(x: number, z: number) {
  const a = x - near[0],
    b = z - near[1]
  const across = Math.abs(cos * a + sin * b) - beam / 2
  const along = Math.abs(sin * a - cos * b - span / 2) - span / 2
  return Math.hypot(Math.max(0, across), Math.max(0, along)) + Math.min(0, Math.max(across, along))
}
