import * as THREE from 'three'
import type { Skylight } from './skylight.ts'
import { field, randomSource } from '../field.ts'
import { terrainY, shoreZ } from './drifts.ts'
import { swell, swellGLSL } from '../sea/waves.ts'
import { pontoonDistance } from '../harbour/layout.ts'

const vertex = /* glsl */ `
attribute vec3 weather;
uniform float uPhase[${swell.length}];
varying float vTide;
varying vec3 vP,vN,vWear;
void main() {
  vWear=weather;
  vP=position;vN=normal;
  vec2 p=position.xz;
  float dist=length(p-cameraPosition.xz),wave=0.;
  if(position.y<.6) {
    ${swellGLSL}
  }
  vTide=position.y-wave;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const fragment = /* glsl */ `
uniform sampler2D uField,uSky;
uniform float uGlow;
varying float vTide;
varying vec3 vP,vN,vWear;
void main(){
  vec3 V=normalize(cameraPosition-vP);
  vec2 q=vP.xz+vP.y*vec2(.34,1.22);
  vec3 b=texture2D(uField,q*vec2(.080,.185)).rgb-.5;
  vec3 a=texture2D(uField,q*.427).rgb-.5;
  vec3 n=normalize(vN+vec3(b.x+a.y,a.x,a.z+b.z)*.21);
  vec3 l=normalize(vec3(-.6,.76,-.39));
  float up=max(0.,n.y);
  float moon=max(0.,dot(l,n));
  float sky=clamp(.30+.55*up+.15*moon,.17,1.);
  float ice=vWear.x+.48*b.z+.23*a.y;
  float snow=smoothstep(.54,.86,.66*up+.37*vWear.z+ice-.68);
  snow*=smoothstep(.03,.43,vP.y);
  float wet=1.-smoothstep(.02,.41,vTide+b.x*.064);
  float facing=clamp(dot(n,V),0.,1.);
  float seam=abs(sin(dot(vP,vec3(1.2,23.4,6.5))+b.z*1.6+.41*a.g));
  float stratum=.51+.49*smoothstep(.06,.95,seam);
  vec3 stone=mix(vec3(.0062,.012,.013),vec3(.021,.023,.023),vWear.y);
  stone*=sky*(.52+stratum*.47+.36*a.x+.33*b.g)*(1.-.72*wet);
  stone+=vec3(.013,.014,.014)*smoothstep(.18,.39,a.z+b.z*.37)*(1.-smoothstep(.0,.22,seam))*(1.-.8*wet);
  vec3 r=reflect(-V,n);
  float sheen=(.031+.45*pow(1.-facing,4.))*smoothstep(.0,.31,r.y);
  vec2 uv=r.xy/max(.1,-r.z)/vec2(3.52,1.64)+vec2(.5,0.);
  vec3 skySpecular=textureLod(uSky,uv,3.15).rgb;
  stone+=mix(vec3(.026,.054,.073),skySpecular,smoothstep(.04,.49,-r.z))*sheen*wet;
  stone+=vec3(.006,.013,.012)*(1.-smoothstep(.0,.052,abs(vTide)))*max(.0,.59+b.x);
  vec3 white=vec3(.065,.12,.13)*(.22+.78*sky)*(.69+.31*moon);
  vec3 color=mix(stone,white,snow);
  color*=.74+.26*smoothstep(-.16,.36,vWear.z);
  color*=1.+(uGlow-.65)*vec3(.17,.44,.27);
  gl_FragColor=vec4(color,1.);
}`

// Chipped, bedded gneiss. Shaping the vertices before computing each face
// normal keeps the specular response of the tide-wet facets coherent.
export function skerries(
  map: THREE.Texture,
  glow: THREE.IUniform<number>,
  phase: THREE.IUniform<Float32Array>,
  skylight: Pick<Skylight, 'radiance'>,
) {
  const rng = randomSource(1158),
    noise = field(92)
  const raw = [0, 1, 2, 3, 4, 6].map((i) => new THREE.IcosahedronGeometry(1, i).attributes.position.array)
  const pos: number[] = [],
    normals: number[] = [],
    climate: number[] = []
  const v0 = new THREE.Vector3(),
    v1 = new THREE.Vector3(),
    v2 = new THREE.Vector3()
  const n = new THREE.Vector3()
  function add(x: number, y: number, z: number, rx: number, ry: number, rz: number, angle: number, snow = 0) {
    const embed = Math.max(0, y - terrainY(x, z) - 0.52 * ry)
    const seed = rng() * 49,
      tint = rng(),
      ca = Math.cos(angle),
      sa = Math.sin(angle)
    const tilt = rng() * 0.38 - 0.19,
      skew = rng() * 0.34 - 0.17
    const power = 0.56 + 0.33 * rng()
    if (z < -27 && x > -1.5 && x < 12 && pontoonDistance(x, z) < Math.max(rx, rz) * 1.31 + 0.16) return
    const box = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), power)
    const close = x > 0 && x < 20 && z > -35
    const coords =
      raw[
        close && rx > 0.65 ? 5 : close && rx > 0.36 ? 4 : rx > 1.05 ? 3 : rx > 0.44 ? 2 : rx > 0.105 ? 1 : 0
      ]
    for (let i = 0; i < coords.length; i += 9) {
      const start = pos.length
      for (let j = i; j < i + 9; j += 3) {
        const a = box(coords[j]),
          b = box(coords[j + 1]),
          c = box(coords[j + 2])
        const f = noise(2.6 * a + 1.3 * c + seed, 2.2 * b + 3.9 * c)
        const bed = b + 0.19 * a + 0.266 * c
        const joint = close ? 0.039 * noise(bed * 5.7 + seed, 0.62 * c + 0.23 * a) : 0
        const r = 0.98 + 0.135 * f + 0.11 * noise(a + b, seed + c) + joint
        const px = (a + 0.14 * b) * r * rx,
          pz = c * r * rz
        const py =
          ry * (Math.min(b, 0.87 + 0.12 * f) * r + tilt * a + skew * c + 0.51 * joint) +
          Math.min(b, 0) * embed
        pos.push(x + ca * px - sa * pz, y + py, z + sa * px + ca * pz)
        normals.push((ca * a) / rx - (sa * c) / rz, b / ry, (sa * a) / rx + (ca * c) / rz)
        climate.push(snow, tint, b)
      }
      v0.fromArray(pos, start)
      v1.fromArray(pos, start + 3)
      v2.fromArray(pos, start + 6)
      n.crossVectors(v1.sub(v0), v2.sub(v0)).normalize()
      for (let p = start; p < pos.length; p += 3) {
        v1.fromArray(normals, p)
          .normalize()
          .lerp(n, close ? 0.53 : 0.68)
          .normalize()
          .toArray(normals, p)
      }
    }
  }
  // The slates by the landing, and a broken line of skerries further east.
  for (const block of [
    [3.48, 0.24, -28.74, 0.92, 0.45, 0.59, -0.26, 0.13],
    [4.84, 0.09, -26.4, 0.72, 0.45, 0.41, 0.79, 0.18],
    [5.05, 0.28, -25.79, 0.91, 0.48, 0.57, 0.71, 0.31],
    [6.61, 0.07, -26.98, 0.58, 0.36, 0.32, -0.26, 0.1],
    [9.42, 0.22, -25.1, 1.26, 0.55, 0.77, 0.53, 0.03],
    [10.11, 0.08, -25.21, 0.85, 0.34, 0.52, 0.32, 0.06],
    [11.38, 0.12, -24.08, 0.99, 0.37, 0.48, 0.84, 0.03],
    [12.79, 0.02, -24.7, 0.85, 0.42, 0.59, 1.05, 0.11],
    [-38, 0.32, -63.6, 2.2, 0.89, 1.35, 0.28, 0.52],
    [-46, 0.66, -67.8, 3.22, 1.38, 2.05, 0.1, 0.33],
    [-51.42, 0.32, -70.35, 4.5, 1.42, 2.21, 0.4, 0.55],
  ] satisfies Parameters<typeof add>[])
    add(...block)
  for (let i = 0; i < 285; i++) {
    const x = 2.85 + rng() * 32
    const z = shoreZ(x) + 0.89 - rng() ** 1.3 * 3.94
    const natural = terrainY(x, z)
    const size = 0.11 + rng() ** 3 * 0.85
    const y = Math.min(0.17, natural * 0.29) + 0.24 * (rng() - 0.5)
    if (y + size * 0.6 < natural - 0.17) continue
    add(
      x,
      y,
      z,
      size,
      size * (0.29 + 0.27 * rng()),
      size * (0.51 + 0.58 * rng()),
      0.54 + rng() * 0.65,
      y > 0.0 ? 0.14 + 0.39 * rng() : 0.13 * rng(),
    )
  }
  for (let i = 0; i < 102; i++) {
    const x = -95 + rng() * 84,
      z = shoreZ(x) - rng() * 4
    const size = 0.43 + rng() ** 2.5 * 2.8
    add(x, 0.39 * rng() - 0.12, z, size, size * 0.42, size * 0.79, 0.12 + rng(), 0.18 + rng() * 0.59)
  }
  // Thinly bedded stone shelves are discontinuous at the tide line.
  // Keep their tops close enough for passing waves to cover them.
  for (const [cx, cz, spread, count] of [
    [7.27, -28.1, 1.05, 44],
    [8.13, -27.44, 1.54, 36],
    [11.75, -26.58, 1.67, 52],
    [13.78, -26.0, 1.72, 43],
    [4.3, -28.26, 0.64, 17],
    [-0.04, -32.55, 1.05, 32],
  ])
    for (let i = 0; i < count; i++) {
      const d = (rng() - 0.5) * spread * 2
      const x = cx + d,
        z = cz + d * 0.42 + (rng() - 0.5) * spread * 1.14
      const a = 0.043 + rng() ** 2 * 0.21,
        b = a * (0.49 + 0.24 * rng())
      const crown = -0.89 * b + (rng() - 0.61) * 0.128
      add(x, Math.min(crown, terrainY(x, z) + b * 1.37), z, a, b, 0.86 * a, 0.28 + rng() * 0.8, 0)
    }
  // Wet gravel, flakes caught along the foundation, and tracks of stone
  // poking through the snow. Only a little of each block is exposed.
  for (let i = 0; i < 58; i++) {
    const x = -14.48 + 7.51 * rng(),
      z = -22.77 + 0.304 * (x + 13.9) + rng() * 0.85
    const h = terrainY(x, z),
      r = 0.036 + 0.22 * rng() ** 2
    add(x, h - r * 0.43, z, r, r * 0.68, r * 0.91, rng(), 0.24 + rng() * 0.54)
  }
  for (const [xx, zz, size, count] of [
    [-17, -20, 1.4, 22],
    [-7.1, -19.4, 0.7, 19],
    [-3.2, -22.1, 0.39, 24],
    [2.03, -27.7, 0.51, 14],
    [-1.57, -14.78, 0.35, 7],
    [3.39, -12.74, 0.31, 8],
    [4.97, -13.27, 0.32, 6],
    [5.3, -26.7, 1.2, 20],
    [12.4, -24.3, 1.42, 30],
    [-1.04, -31.1, 0.65, 44],
  ])
    for (let i = 0; i < count; i++) {
      const x = xx + size * (rng() - 0.5) * 3.3,
        z = zz + size * (rng() - 0.5) * 1.9
      const r = size * (0.04 + 0.24 * rng() ** 2)
      const h = terrainY(x, z)
      add(x, h - r * (0.15 + 0.37 * rng()), z, r, r * 0.46, r * 0.57, 0.12 + rng() * 0.6, 0.02 + 0.56 * rng())
    }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('weather', new THREE.Float32BufferAttribute(climate, 3))
  const mat = new THREE.ShaderMaterial({
    name: 'Wet gneiss',
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uField: { value: map },
      uGlow: glow,
      uPhase: phase,
      uSky: { value: skylight.radiance.texture },
    },
  })
  const blocks = new THREE.Mesh(geo, mat)
  blocks.name = 'Skerries, tidal shelf and gravel'
  blocks.castShadow = true
  return blocks
}
