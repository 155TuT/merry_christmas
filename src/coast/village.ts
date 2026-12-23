import * as THREE from 'three'
import type { Skylight } from './skylight.ts'
import { randomSource, field, smooth } from '../field.ts'
import { createReefs } from './reefs.ts'

type Point = [x: number, y: number, z: number]
type LocalFrame = (u: number, y: number, v: number) => Point
type TerrainSample = [...Point, hex: number, gain: number]

// Across the sound, the fishing village occupies an exposed shelf in
// front of the mountain. Individual buildings cover only a few pixels at
// the reference focal length, but the gables can be seen with a longer lens.
export function village(
  map: THREE.Texture,
  glow: THREE.IUniform<number>,
  skylight: Pick<Skylight, 'radiance'>,
) {
  const group = new THREE.Group()
  group.name = 'Fishing village across the sound'
  const rng = randomSource(20782),
    n = field(2701)
  const pos: number[] = [],
    colors: number[] = [],
    lightPos: number[] = [],
    glows: number[] = []
  const color = new THREE.Color()
  function point(x: number, y: number, z: number, hex: number, gain: number) {
    pos.push(x, y, z)
    color.setHex(hex).multiplyScalar(gain)
    colors.push(color.r, color.g, color.b)
  }
  function quad(a: Point, b: Point, c: Point, d: Point, hex: number, gain = 1) {
    for (const p of [a, b, c, a, c, d]) point(...p, hex, gain)
  }

  // Foundations and quays sample one height field, including the steep
  // rise behind the second row. The silhouettes meet below the waterline.
  function ground(x: number, z: number) {
    function ridge(cx: number, cz: number, rx: number, rz: number, h: number, tilt: number) {
      const u = (x - cx) / rx,
        e = 1 - u * u
      if (e <= 0) return -2
      const v = (z - cz - tilt * (x - cx) + 7.8 * n(x * 0.034, z * 0.019)) / rz
      return h * Math.min(1, Math.sqrt(e) * 1.78) * (1 - (v * v) / e)
    }
    const island = Math.max(
      ridge(-921, -1501, 378, 173, 5.4, -0.35),
      ridge(-1002, -1474, 134, 121, 12.4, -0.37),
      ridge(-866, -1395, 152, 44, 3.48, -0.22),
    )
    return Math.max(-2, island + 0.59 * n(x * 0.082, z * 0.062) + 0.35 * n(x * 0.164, z * 0.15))
  }
  let prev: TerrainSample[] | undefined
  for (let x = -1311; x <= -531; x += 5) {
    const row: TerrainSample[] = []
    for (let z = -1795; z <= -1255; z += 6) {
      const y = ground(x, z)
      const icy = smooth(0.04, 2.36, y + 0.62 * n(x * 0.1, z * 0.15))
      const shore = 0.071 + icy * (0.55 + 0.21 * n(x * 0.16, z * 0.13))
      const p: TerrainSample = [x, y, z, 0x607574, shore],
        b = row.length
      if (prev && b && Math.max(y, row[b - 1][1], prev[b][1], prev[b - 1][1]) > -0.35) {
        for (const q of [prev[b - 1], prev[b], p, prev[b - 1], p, row[b - 1]]) point(...q)
      }
      row.push(p)
    }
    prev = row
  }
  const terrainEnd = pos.length / 3
  function lantern(x: number, y: number, z: number, energy: number, width: number, tint: number) {
    lightPos.push(x, y, z)
    glows.push(energy, width, tint)
  }
  // Chimneys, sill plates and lamp posts share the same batch. The bottom
  // of each extrusion always sits inside the supporting geometry.
  function box(
    v: LocalFrame,
    a: number,
    b: number,
    y0: number,
    y1: number,
    c: number,
    d: number,
    tint: number,
    cap: number,
  ) {
    const f = v(a, y1, d),
      g = v(b, y1, d),
      h = v(b, y1, c),
      i = v(a, y1, c)
    quad(f, g, v(b, y0, d), v(a, y0, d), tint, 0.76)
    quad(g, h, v(b, y0, c), v(b, y0, d), tint, 0.56)
    quad(i, f, v(a, y0, d), v(a, y0, c), tint, 0.71)
    quad(h, i, v(a, y0, c), v(b, y0, c), tint, 0.53)
    quad(f, i, h, g, cap, 0.76)
  }
  const homes: { x: number; z: number; sill: number; w: number; d: number; angle: number }[] = [],
    aspect = randomSource(588)
  function house(x: number, z: number, w: number, d: number, height: number, tint: number, lit: boolean) {
    const side = aspect() > 0.73
    const angle = side ? -Math.PI / 2 + 0.22 * (rng() - 0.5) : -0.19 + 0.39 * rng()
    const co = Math.cos(angle),
      si = Math.sin(angle)
    const v: LocalFrame = (u, y, p) => [x + u * co - p * si, y, z + p * co + u * si]
    const footing = Math.max(
      ground(x, z),
      ...[-1, 1].flatMap((s) =>
        [-1, 1].map((t) => {
          const [a, , b] = v(s * w, 0, t * d)
          return ground(a, b)
        }),
      ),
    )
    const sill = footing + 0.26,
      wall = sill + height,
      peak = wall + 0.62 * w
    homes.push({ x, z, sill, w, d, angle })
    const f = v(-w, wall, d),
      g = v(w, wall, d),
      b = v(-w, wall, -d),
      c = v(w, wall, -d)
    const ridge = v(0, peak, d),
      back = v(0, peak, -d)
    const siding = [0x56221c, 0x3b291f, 0x67594a, 0x67402f][tint]
    const trim = 0x918671,
      ice = 0x99aeb1
    box(v, -w, w, -0.67, sill, -d, d, 0x353738, 0x594e43)
    quad(f, g, v(w, sill, d), v(-w, sill, d), siding, 0.68)
    quad(b, c, v(w, sill, -d), v(-w, sill, -d), siding, 0.44)
    quad(f, b, v(-w, sill, -d), v(-w, sill, d), siding, 0.55)
    quad(g, c, v(w, sill, -d), v(w, sill, d), siding, 0.48)
    for (const p of [f, g, ridge, b, c, back]) point(...p, siding, 0.63)
    // Snow over a vented roof, with a free rake and a dark soffit.
    for (const sign of [-1, 1]) {
      const edge = sign * (w + 0.41),
        e = d + 0.38,
        fall = wall - 0.25
      quad(v(edge, fall, e), v(0, peak, e), v(0, peak + 0.26, e), v(edge, fall + 0.26, e), trim, 0.71)
      quad(v(edge, fall, e), v(edge, fall, -e), v(edge, fall + 0.26, -e), v(edge, fall + 0.26, e), trim, 0.57)
      quad(
        v(edge, fall + 0.26, e),
        v(edge, fall + 0.26, -e),
        v(0, peak + 0.26, -e),
        v(0, peak + 0.26, e),
        ice,
        sign < 0 ? 0.55 : 0.36,
      )
      quad(v(sign * w, wall, d), v(edge, fall, e), v(edge, fall, -e), v(sign * w, wall, -d), 0x271e19)
      quad(
        v(sign * w, sill, d + 0.03),
        v(sign * (w - 0.17), sill, d + 0.03),
        v(sign * (w - 0.17), wall, d + 0.03),
        v(sign * w, wall, d + 0.03),
        trim,
        0.65,
      )
    }
    if (rng() > 0.34) box(v, 0.62, 1.28, peak - 1.23, peak + 1.22, -2.3, -1.54, 0x453733, ice)
    box(v, -0.65, 0.65, sill, sill + 2.37, d - 0.03, d + 0.18, 0x231f1d, ice)
    if (height > 3.77)
      quad(
        v(-0.42, wall + 0.26, d + 0.16),
        v(0.42, wall + 0.26, d + 0.16),
        v(0.42, wall + 1.07, d + 0.16),
        v(-0.42, wall + 1.07, d + 0.16),
        lit && tint !== 0 ? 0xf6b379 : 0x191918,
        0.54,
      )
    for (const sign of [-1, 1]) {
      const u = sign * w * 0.54,
        y = sill + 1.81
      const warm = lit && rng() > 0.17
      box(v, u - 0.84, u + 0.84, y - 0.8, y + 0.8, d - 0.04, d + 0.17, trim, ice)
      quad(
        v(u - 0.69, y - 0.64, d + 0.24),
        v(u + 0.69, y - 0.64, d + 0.24),
        v(u + 0.69, y + 0.64, d + 0.24),
        v(u - 0.69, y + 0.64, d + 0.24),
        warm ? 0xffbd7b : 0x131d20,
        warm ? 0.45 + 0.45 * rng() : 1,
      )
      quad(
        v(u - 0.055, y - 0.69, d + 0.28),
        v(u + 0.055, y - 0.69, d + 0.28),
        v(u + 0.055, y + 0.69, d + 0.28),
        v(u - 0.055, y + 0.69, d + 0.28),
        trim,
        0.34,
      )
      const end = (side ? -1 : 1) * (w + 0.09)
      quad(
        v(end, y - 0.7, sign * d * 0.52 - 0.61),
        v(end, y - 0.7, sign * d * 0.52 + 0.61),
        v(end, y + 0.7, sign * d * 0.52 + 0.61),
        v(end, y + 0.7, sign * d * 0.52 - 0.61),
        warm && rng() > 0.48 ? 0xffb36c : 0x131d20,
        0.45,
      )
      if (warm) lantern(...v(u, y, d + 0.53), 0.21 + rng() * 0.73, 0.45 + rng() * 0.33, rng())
    }
  }
  for (const [sx, sz, count] of [
    [-1131, -1382, 10],
    [-1077, -1425, 8],
    [-943, -1487, 6],
    [-873, -1380, 9],
    [-818, -1421, 6],
    [-746, -1488, 8],
  ]) {
    for (let i = 0; i < count; i++) {
      const dx = (i - count * 0.5) * 13.8
      house(
        sx + dx,
        sz - dx * 0.21 + (rng() - 0.5) * 9,
        3.18 + rng() * 1.76,
        4.15 + rng() * 2.05,
        3.3 + rng() * 1.86,
        Math.floor(4 * rng()),
        rng() > 0.29,
      )
    }
  }
  function post(x: number, y: number, z: number, e: number, w: number, t: number) {
    // Keep the luminous centre in front of its supporting pole. The two
    // main centres are also used by pathOfLight in the sea shader.
    const v: LocalFrame = (u, h, p) => [x + u, h, z + p - 0.24]
    const top = Math.max(y, ground(x, z) + 2.14)
    box(v, -0.11, 0.11, -1, top + 0.15, -0.11, 0.11, 0x352c25, 0xa28254)
    box(v, -0.44, 0.44, top + 0.15, top + 0.33, -0.28, 0.6, 0x1d2022, 0x67727a)
    lantern(x, top, z, e, w, t)
  }
  for (const [x, y, z, e, w, t] of [
    [-850, 7.1, -1450, 11, 1.74, 0.65],
    [-792, 6.3, -1346, 6.3, 1.42, 0.86],
    [-820, 6.4, -1350, 1.7, 1.08, 0.36],
    [-864, 7.1, -1411, 2.4, 1.13, 0.12],
    [-1028, 10.2, -1379, 6.7, 1.46, 0.49],
    [-1014, 10, -1385, 3.51, 1.22, 0.35],
    [-988, 11.5, -1401, 2.12, 1.15, 0.22],
    [-740, 8.3, -1443, 1.05, 1.01, 0.5],
  ])
    post(x, y, z, e, w, t)
  // Two low timber quays on piles, with lamps along their seaward edges.
  for (const [cx, cz, y, width, count, h] of [
    [-1009, -1364, 9.3, 93, 13, 5.2],
    [-798, -1349, 5.2, 61, 9, 1.65],
  ]) {
    const v: LocalFrame = (u, a, p) => [cx + u, a, cz - 0.19 * u + p]
    box(v, -width * 0.5, width * 0.5, h - 0.7, h, -3.2, 5.7, 0x39312d, 0x819598)
    for (let i = 0; i < count; i++) {
      const s = ((i + 0.5) / count - 0.5) * width
      for (const p of [-2.7, 4.2])
        box(v, s - 0.31, s + 0.31, -3, h - 0.64, p - 0.34, p + 0.34, 0x312822, 0x5d5246)
      post(
        cx + s,
        y + 1.37 * (rng() - 0.5),
        cz - s * 0.19 + 4.2,
        0.18 + rng() ** 2 * 2.24,
        0.57 + rng() * 0.43,
        rng(),
      )
    }
  }
  // Bake soft pools from the static windows and lamps into the snow.
  for (let i = 0; i < terrainEnd * 3; i += 3) {
    const x = pos[i],
      y = pos[i + 1],
      z = pos[i + 2]
    if (y < 0.27 || z < -1550 || x < -1230 || x > -657) continue
    let light = 0
    for (let j = 0; j < lightPos.length; j += 3) {
      const dx = x - lightPos[j],
        dz = z - lightPos[j + 2]
      if (Math.abs(dx) > 22 || Math.abs(dz) > 22) continue
      const dy = lightPos[j + 1] - y,
        r2 = dx * dx + dy * dy + dz * dz
      light += (glows[j] * Math.max(0, dy) * (1 - smooth(196, 484, r2))) / Math.pow(6 + r2, 1.5)
    }
    colors[i] += 0.68 * light
    colors[i + 1] += 0.31 * light
    colors[i + 2] += 0.1 * light
  }
  const base = new THREE.BufferGeometry()
  base.userData.terrainEnd = terrainEnd
  base.userData.homes = homes
  base.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  base.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  const land = new THREE.Mesh(
    base,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  )
  land.name = 'Headlands, cabins and snowy breakwater'
  const gl = new THREE.BufferGeometry()
  gl.setAttribute('position', new THREE.Float32BufferAttribute(lightPos, 3))
  gl.setAttribute('light', new THREE.Float32BufferAttribute(glows, 3))
  const pixelScale = { value: 1 }
  const mat = new THREE.ShaderMaterial({
    name: 'Lanterns through coastal air',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { pixelScale },
    vertexShader: `
      attribute vec3 light;
      uniform float pixelScale;
      varying vec3 rgb;
      void main(){
        vec4 pos=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*pos;
        gl_PointSize=clamp(15.*pixelScale*light.y*1450./(-pos.z),3.,170.);
        rgb=light.x*mix(vec3(1.,.33,.072),vec3(1.,.62,.29),light.z);
      }`,
    fragmentShader: `
      varying vec3 rgb;
      void main(){
        vec2 d=(gl_PointCoord-.5)*15.;
        float r=dot(d,d);
        float k=exp(-r*1.48)+.101*exp(-r*.30)+.018*exp(-r*.066);
        k+=(.054+.104*smoothstep(.61,3.,rgb.r))*exp(-dot(d*d,vec2(.082,3.56)));
        gl_FragColor=vec4(rgb*k,1.);
      }`,
  })
  const lights = new THREE.Points(gl, mat),
    vp = new THREE.Vector4()
  lights.name = 'Quay lamps and individual windows'
  lights.onBeforeRender = (renderer, _scene, camera) => {
    pixelScale.value = (renderer.getCurrentViewport(vp).w * camera.projectionMatrix.elements[5]) / 1670
  }
  group.add(land, lights, ...createReefs(map, glow, skylight))
  return group
}
