import * as THREE from 'three'
import type { SnowUniforms } from './snow.ts'
import { randomSource } from '../field.ts'
import { firSite } from '../christmas/site.ts'
import { windAt } from '../weather/wind.ts'
import { terrainY } from './drifts.ts'

// Centre x,z, height, spread, plant count and optional sedge-only flag.
type Patch = [x: number, z: number, height: number, spread: number, count: number, sedgeOnly?: boolean]
const patches: Patch[] = [
  [-3.42, -12.81, 0.386, 0.38, 7],
  [-3.02, -12.29, 0.22, 0.14, 4, true],
  [4.84, -13.69, 0.196, 0.22, 3],
  [9.14, -13.53, 0.66, 0.43, 8],
  [9.09, -13.17, 0.27, 0.16, 5, true],
  [-20.1, -27.9, 1.43, 0.58, 14],
  [-24.1, -34.4, 1.35, 0.76, 7],
  [-17.1, -21.7, 0.58, 0.48, 6],
  [4.64, -13.41, 0.148, 0.27, 4, true],
  [-24.5, -17.25, 0.66, 0.85, 13],
  [15.36, -17.75, 0.47, 0.72, 6],
  [26, -24.5, 0.92, 0.8, 9],
  [-13.3, -10.9, 0.71, 0.25, 6],
  [3.4, -9.12, 0.52, 0.52, 6],
  [-5.1, -9.3, 0.31, 0.6, 4],
]
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const willow = new THREE.Color(0x885136),
  twig = new THREE.Color(0x9d5932)
const bud = new THREE.Color(0xb57945),
  straw = new THREE.Color(0xc29555)

function winterGeometry() {
  const pos: number[] = [],
    normals: number[] = [],
    flex: number[] = [],
    dye: number[] = [],
    indices: number[] = []
  const rng = randomSource(12221),
    detail = randomSource(7754)
  let floor: number
  function vertex(
    p: THREE.Vector3,
    n: THREE.Vector3,
    wood: THREE.Color,
    gain: number,
    ice: number,
    bend = 0.027,
  ) {
    pos.push(p.x, p.y, p.z)
    normals.push(Math.round(n.x * 127), Math.round(n.y * 127), Math.round(n.z * 127))
    dye.push(255 * wood.r * gain, 255 * wood.g * gain, 255 * wood.b * gain, 255 * ice)
    flex.push(Math.max(0, p.y - floor), bend)
  }
  // Alternating dormant buds stay close to the cane beneath a single
  // glossy scale. Their collars catch rime on the windward side.
  function sideBud(start: THREE.Vector3, direction: THREE.Vector3, side: THREE.Vector3, radius: number) {
    const first = pos.length / 3,
      axis = direction.clone().addScaledVector(side, 0.48).normalize()
    const cross = axis.clone().cross(side).normalize()
    const root = start.clone().addScaledVector(side, radius * 0.81)
    vertex(root, side, twig, 0.9, 0.46)
    vertex(root.clone().addScaledVector(axis, 0.018), axis, bud, 1, 0.93)
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2,
        n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(cross, Math.sin(a))
      vertex(root.clone().addScaledVector(axis, 0.007).addScaledVector(n, 0.004), n, bud, 1.07, 0.74)
      const j = first + 2 + i,
        k = first + 2 + ((i + 1) % 4)
      indices.push(first, k, j, j, k, first + 1)
    }
  }
  // Transport each cross-section along the curve, then swell it slightly
  // before the terminal bud. Side shoots start on actual parent rings.
  function shoot(
    curve: THREE.CubicBezierCurve3,
    radius: number,
    steps: number,
    sides: number,
    main: boolean,
  ) {
    const up = V(0, 0, 1),
      p = V(),
      tangent = V(),
      other = V(),
      radial = V()
    const tone = 0.76 + 0.47 * rng(),
      glaze = 0.16 + 0.67 * rng()
    for (let j = 0; j <= steps + 1; j++) {
      const u = Math.min(1, j / steps),
        tip = j > steps
      curve.getPoint(u, p)
      curve.getTangent(u, tangent)
      up.addScaledVector(tangent, -up.dot(tangent)).normalize()
      other.crossVectors(tangent, up)
      if (tip) p.addScaledVector(tangent, 0.005)
      const r = tip ? 0.0036 + 0.07 * radius : radius * (1 - 0.8 * u)
      const ring = pos.length / 3
      const pigment = tip ? bud : main ? willow : twig
      for (let i = 0; i < sides; i++) {
        const a = (i * 2 * Math.PI) / sides
        radial.copy(up).multiplyScalar(Math.cos(a)).addScaledVector(other, Math.sin(a))
        const gain = tone * (0.77 + 0.35 * rng()),
          ice = glaze * (0.44 + 0.56 * rng())
        vertex(p.clone().addScaledVector(radial, r), radial, pigment, gain, tip ? 0.5 + 0.5 * ice : ice)
        if (j) {
          const a = ring + i,
            b = ring + ((i + 1) % sides)
          indices.push(a - sides, b - sides, b, a - sides, b, a)
        }
        if (tip) indices.push(ring + i, ring + ((i + 1) % sides), ring + sides)
      }
    }
    vertex(p.addScaledVector(tangent, 0.009), tangent, bud, 1, 0.86)
  }

  function branch(base: THREE.Vector3, h: number, angle: number) {
    const dx = h * Math.cos(angle),
      dz = h * Math.sin(angle)
    const lean = 0.15 + 0.28 * rng(),
      droop = 0.32 * rng()
    const at = (u: number, v: number, bend: number) => base.clone().add(V(dx * u - h * bend, v * h, dz * u))
    const trunk = new THREE.CubicBezierCurve3(
      base,
      at(lean * 0.32, 0.47, 0.005),
      at(lean * 0.57, 0.89, -0.064),
      at(lean, 1.02 - droop, 0.205),
    )
    const radius = 0.0051 + Math.min(h, 0.95) * (0.004 + 0.006 * rng())
    const steps = 10,
      count = 2 + Math.floor(rng() * 3)
    shoot(trunk, radius, steps, 5, true)
    for (const u of [0.4, 0.8]) {
      const tangent = trunk.getTangent(u)
      const side = V(0, 0, u > 0.5 ? -1 : 1)
        .cross(tangent)
        .normalize()
      side.applyAxisAngle(tangent, 0.3 + 0.6 * detail())
      sideBud(trunk.getPoint(u), tangent, side, radius * (1 - 0.8 * u))
    }
    for (let i = 0; i < count; i++) {
      const u = (3 + Math.round((i * 5) / count)) / steps
      const start = trunk.getPoint(u),
        direction = trunk.getTangent(u)
      const a = angle + 2.4 * i,
        len = h * (0.18 + 0.17 * rng())
      const fork = (s: number, t: number, y: number) =>
        start
          .clone()
          .addScaledVector(direction, len * s)
          .add(V(len * t * Math.cos(a), len * y, len * t * Math.sin(a)))
      const lateral = new THREE.CubicBezierCurve3(
        start,
        fork(0.22, 0.185, 0.08),
        fork(0.54, 0.51, 0.37),
        fork(0.66, 0.71, 0.23 + rng() * 0.17).add(V(-0.11 * len, 0, 0)),
      )
      shoot(lateral, radius * (0.59 - 0.34 * u), 5, 4, false)
    }
  }

  // Folded ribbons, broad at the sheath and almost threadlike at the tip.
  function sedge(base: THREE.Vector3, h: number, angle: number) {
    const across = V(Math.cos(angle), 0, Math.sin(angle)),
      side = V(-across.z, 0, across.x)
    const at = (u: number, v: number, bend: number) =>
      base
        .clone()
        .addScaledVector(across, h * u)
        .add(V(-bend * h, h * v, 0))
    const curve = new THREE.CubicBezierCurve3(
      base,
      at(0.035 + 0.29 * detail(), 0.6 + 0.26 * detail(), 0),
      at(0.37 + 0.19 * detail(), 1.14, 0.035),
      at(0.54 + rng() * 0.34, 0.22 + 0.62 * rng(), 0.16),
    )
    const width = 0.0043 + 0.0033 * rng(),
      tone = 0.68 + 0.51 * rng()
    for (let j = 0; j <= 8; j++) {
      const u = j / 8,
        p = curve.getPoint(u),
        normal = side.clone().cross(curve.getTangent(u)).normalize()
      const w = width * (1 - 0.955 * u * u)
      for (let i = -1; i <= 1; i++) {
        const k = pos.length / 3
        const q = p
          .clone()
          .addScaledVector(side, w * i)
          .addScaledVector(normal, i === 0 ? 0.39 * w : 0)
        vertex(
          q,
          normal
            .clone()
            .addScaledVector(side, 0.42 * i)
            .normalize(),
          straw,
          tone * (i ? 0.76 : 1),
          rng() * 0.76,
          0.094,
        )
        if (j && i > -1) indices.push(k - 4, k - 3, k, k - 4, k, k - 1)
      }
    }
  }

  for (const [cx, cz, height, spread, count, grasses] of patches) {
    for (let i = 0; i < count; i++) {
      const x = cx + (rng() - 0.5) * spread,
        z = cz + (rng() - 0.5) * spread
      floor = terrainY(x, z)
      const base = V(x, floor - 0.046, z),
        angle = i * 2.4 + rng()
      const h = height * (0.63 + 0.47 * rng())
      if (grasses) {
        for (let j = 0; j < 3; j++) sedge(base, h * (0.87 + 0.47 * rng()), angle + j * 2.4)
      } else {
        branch(base, h, angle)
        if (i % 2 === 0) sedge(base, Math.min(0.21, h * 0.58), angle + 1.1)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setIndex(indices)
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Int8BufferAttribute(normals, 3, true))
  geo.setAttribute('tint', new THREE.Uint8BufferAttribute(dye, 4, true))
  geo.setAttribute('blade', new THREE.Float32BufferAttribute(flex, 2))
  geo.boundingSphere = new THREE.Sphere()
  geo.computeBoundingSphere()
  geo.boundingSphere.radius += 0.2
  return geo
}

export function winterStems(
  clock: THREE.IUniform<number>,
  uniforms: Partial<Pick<SnowUniforms, 'uEmber' | 'uYule'>> = {},
) {
  const wind = V()
  const mat = new THREE.ShaderMaterial({
    name: 'Dwarf willow and frosted sedge',
    side: THREE.DoubleSide,
    uniforms: {
      uWind: { value: wind },
      uEmber: uniforms.uEmber ?? { value: new THREE.Vector4(0, 0, 0, 0) },
      uYule: uniforms.uYule ?? { value: 0 },
      uTree: { value: V(firSite.x, firSite.y + 1.2 * firSite.scale, firSite.z) },
    },
    vertexShader: `
    attribute vec2 blade;
    attribute vec4 tint;
    uniform vec3 uWind;
    varying vec4 vDye;
    varying vec3 vWorld;
    varying vec4 vNormal;
    void main(){
      // A shared bending field keeps forks together and roots fixed.
      float h=blade.x;
      vec2 drift=uWind.xz*(h*h*blade.y);
      vec3 p=position;
      p.xz+=drift;
      p.y-=.5*dot(drift,drift)/max(.01,h);
      vDye=tint;
      vNormal=vec4(normal,h);
      vNormal.y-=2.*h*blade.y*dot(uWind.xz,normal.xz);
      vWorld=p;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,
    fragmentShader: `
    varying vec4 vDye;
    varying vec3 vWorld;
    varying vec4 vNormal;
    uniform vec3 uTree;
    uniform float uYule;
    uniform vec4 uEmber;
    void main(){
      vec3 N=normalize(vNormal.xyz)*(gl_FrontFacing?1.:-1.);
      vec3 V=normalize(cameraPosition-vWorld);
      float rime=smoothstep(.41,1.,N.y+.53*N.x+.19*N.z+.57*vDye.a)*(.38+.53*vDye.a);
      rime=max(rime,.59*(1.-smoothstep(.002,.026,vNormal.w)));
      vec3 bark=mix(vDye.rgb,vec3(.82,.88,.92),rime);
      vec3 sky=vec3(.112,.159,.214)*(.82+.18*N.y);
      sky+=vec3(.064,.089,.122)*max(0.,dot(N,normalize(vec3(-35.,45.,-18.))));
      vec3 delta=uEmber.xyz-vWorld;
      float d2=dot(delta,delta);
      vec3 L=delta*inversesqrt(.001+d2);
      vec3 fire=vec3(1.,.402,.127)*uEmber.w*(1.-smoothstep(38.,72.,d2))/(d2+.14);
      vec3 G=uTree-vWorld;
      float d=dot(G,G);
      vec3 bulbs=vec3(1.,.576,.226)*uYule*(1.-smoothstep(26.,55.,d))/(d+.72);
      vec3 lit=sky+fire*(.22+.78*max(0.,dot(N,L)))
                  +bulbs*(.16+.84*max(0.,dot(N,normalize(G))));
      float glint=pow(max(0.,dot(N,normalize(L+V))),18.);
      float wax=pow(max(0.,dot(N,normalize(normalize(G)+V))),21.);
      gl_FragColor=vec4(bark*lit+(fire*glint+bulbs*wax)*(.084+.35*rime),1.);
    }`,
  })
  const bush = new THREE.Mesh(winterGeometry(), mat)
  bush.name = 'Dwarf willow'
  bush.castShadow = true
  bush.onBeforeRender = () => windAt(clock.value, wind)
  return bush
}
