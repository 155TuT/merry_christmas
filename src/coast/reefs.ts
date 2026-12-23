import * as THREE from 'three'
import type { Skylight } from './skylight.ts'
import { clamp, field, smooth, surfaceTexture } from '../field.ts'

// A striated ridge at the mouth of the inlet and two separate outcrops
// on the far side. Metres along the strike and across it, facing the quay.
// Each slab gives a summit, its two reach lengths, height and bedding dip.
type Joint = [x: number, dip: number, width: number, depth: number]
type Slab = [x: number, z: number, radius: number, depth: number, height: number, dip: number]
interface Bank {
  x: number
  z: number
  angle: number
  span: number
  depth: number
  nx: number
  nz: number
  joints?: Joint[]
  slabs: Slab[]
}
const banks: Bank[] = [
  {
    x: -275,
    z: -341,
    angle: 0.55,
    span: 126,
    depth: 46,
    nx: 424,
    nz: 120,
    joints: [
      [-39, 0.26, 1.7, 0.91],
      [-25, -0.4, 2.9, 0.94],
      [-4, -0.27, 1.34, 1.5],
      [7, -0.41, 1.08, 0.71],
      [18, 0.17, 1.52, 0.56],
      [34, -0.33, 1.59, 1.16],
    ],
    slabs: [
      [-53, -4, 4.2, 2.6, 0.62, -0.12],
      [-47, -2, 6.2, 4.5, 1.1, 0.26],
      [-39, -5, 9, 7.1, 2.2, 0.27],
      [-33, 0, 8.6, 5.2, 1.65, -0.33],
      [-28, 6, 6.7, 3.7, 1.1, 0.26],
      [-23, -6, 10.1, 6.3, 1.54, 0.31],
      [-16, 4, 6.3, 5.1, 0.75, -0.39],
      [-10, -3, 11.7, 9.3, 2.78, 0.24],
      [-2, -7, 10.7, 8.2, 3.61, 0.14],
      [4, -2, 8.6, 7.4, 3.05, -0.12],
      [1.8, 6.8, 7.9, 4.7, 1.42, 0.14],
      [8.1, 5.2, 9.2, 3.2, 1.08, 0.22],
      [13, -1, 8.2, 6.5, 2.01, -0.31],
      [18, -6, 7, 4.5, 0.79, 0.62],
      [22, 6, 5.6, 4.5, 1.38, 0.22],
      [30, 3.1, 10.5, 6.6, 2.84, -0.13],
      [34, -3.3, 7.7, 5.2, 2.32, -0.28],
      [39, 8.2, 5.1, 3.6, 1.09, -0.27],
      [46, 6, 5.6, 3.2, 0.83, 0.17],
      [54, 5.4, 4.4, 2.7, 0.42, 0.24],
      [-45, 9, 4, 3.7, 0.62, 0.24],
      [-37, 12.9, 2.6, 2, 0.35, 0.33],
      [-19, 14.2, 6.1, 2.2, 0.33, -0.1],
      [9.1, 13.1, 2.7, 2.6, 0.69, 0.22],
      [16, 14.5, 2.3, 2, 0.41, 0.24],
      [35, 12.3, 2.9, 2, 0.64, 0.1],
    ],
  },
  {
    x: -390,
    z: -588,
    angle: 0.54,
    span: 54,
    depth: 32,
    nx: 124,
    nz: 72,
    joints: [
      [-11, 0.22, 1.57, 0.87],
      [2, -0.36, 1.08, 1.7],
    ],
    slabs: [
      [-16, 1, 5.1, 4.5, 1.72, 0.39],
      [-10, -1, 6.4, 6.7, 3.35, 0.16],
      [-3, -3, 8.2, 7.4, 4.57, -0.12],
      [5, 1, 7.4, 6.8, 3.21, 0.22],
      [11, -2, 6, 5.2, 2.84, -0.44],
      [17, -4, 5.6, 3.6, 1.02, 0.07],
    ],
  },
  {
    x: -366,
    z: -553,
    angle: 0.49,
    span: 36,
    depth: 22,
    nx: 92,
    nz: 52,
    slabs: [
      [-11, -1, 4.5, 3.4, 0.57, -0.16],
      [-4, -0.5, 6.8, 4.2, 1.53, 0.18],
      [2, 1, 4.5, 5.2, 0.96, -0.21],
      [8, 0.3, 5.1, 3, 1.26, 0.34],
      [11, -3, 2.8, 2.3, 0.82, -0.38],
    ],
  },
]

function bedrock(
  n: ReturnType<typeof field>,
  slabs: readonly Slab[],
  joints: readonly Joint[],
  u: number,
  v: number,
) {
  // Longitudinal glacial abrasion has softened the stoss faces. Transverse
  // joints and short steps in the bedding remain on individual outcrops.
  const a = u + 0.73 * n(0.19 * u, 0.32 * v) + 0.2 * n(0.6 * u, 0.56 * v)
  const b = v + 1.37 * n(0.11 * u, 0.07 * v) + 0.47 * n(0.36 * u, 0.21 * v)
  let y = -1.7
  for (const [x, z, r, d, h, dip] of slabs) {
    if (Math.abs(a - x) > r * 1.55 || Math.abs(b - z) > d * 1.62) continue
    const s = (a - x) / r,
      t = (b - z) / d + 0.147 * s
    const p = s * s,
      q = t * t
    const cap = 1 - p * (0.55 + 0.45 * p) - q * (0.32 + 0.68 * q) - 0.14 * t + dip * s
    y = Math.max(y, h * cap)
  }
  if (y < -0.95) return -1.7
  const axis = u + 0.31 * v + 0.66 * n(0.17 * u, 0.12 * v)
  const beds = v - 0.14 * u + 0.25 * n(u * 0.53, v * 0.51)
  const cleavage = Math.abs(n(axis * 0.22, beds * 0.037))
  const fault = 1 - smooth(0.008, 0.099, cleavage)
  const stratum = n(axis * 0.14, beds * 0.78)
  const scarp = n(axis * 0.72, beds * 0.31)
  let crackDepth = fault * (0.37 + 0.42 * smooth(-0.4, 0.61, scarp))
  for (const [x, dip, width, depth] of joints) {
    const r = Math.abs(u - x + dip * v + 0.31 * stratum)
    if (r < width) crackDepth += depth * (1 - smooth(0, width, r))
  }
  return y + 0.29 * stratum + 0.23 * scarp + 0.082 * n(1.3 * u, 1.76 * v) - crackDepth
}

function buildBank(bank: Bank, seed: number) {
  const { x, z, angle, nx, nz, span, depth, slabs, joints = [] } = bank
  const n = field(seed),
    cols = nx + 1,
    count = (nz + 1) * cols
  const cs = Math.cos(angle),
    sn = Math.sin(angle),
    du = span / nx,
    dv = depth / nz
  const p = new Float32Array(3 * count),
    weather = new Float32Array(3 * count)
  const rock = new Float32Array(count)
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const k = j * cols + i,
        u = i * du - 0.5 * span,
        v = j * dv - 0.5 * depth
      p[k * 3] = x + u * cs + v * sn
      p[k * 3 + 2] = z - u * sn + v * cs
      rock[k] = bedrock(n, slabs, joints, u, v)
    }
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const k = j * cols + i,
        y = rock[k]
      p[k * 3 + 1] = y
      if (!i || !j || i === nx || j === nz) continue
      const r = (rock[k + 1] - rock[k - 1]) / (2 * du)
      const t = (rock[k + cols] - rock[k - cols]) / (2 * dv)
      const upward = 1 / Math.hypot(1, r, t)
      const u = du * i,
        v = dv * j
      // Snow remains on the upward shelves and fills small sheltered
      // hollows. The splash zone at the foot stays bare and dark.
      const lee = 0.25 * (rock[k - 1] + rock[k + 1] + rock[k + cols] + rock[k - cols]) - y
      const wind = n(0.35 * u, 0.17 * v) + 0.41 * n(u * 0.94, v * 0.63)
      const snow =
        smooth(0.56, 1.09, upward + 0.26 * wind + 0.65 * lee) *
        smooth(0.32, 1.34, y + 0.32 * wind) *
        smooth(0.11, 0.36, y)
      p[k * 3 + 1] += snow * (0.21 + 0.083 * wind + 0.45 * clamp(lee, -0.13, 0.32))
      weather[3 * k] = snow
      weather[3 * k + 1] = clamp(1 - 0.6 * lee, 0.42, 1.14)
      weather[3 * k + 2] = n(0.17 * u, 0.41 * v)
    }
  // Evaluate normals even under water. A coarse triangle crossing the
  // waterline may reference a point that was submerged on the fine grid.
  const normal = new Float32Array(count * 3)
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const k = j * cols + i
      const l = i ? k - 1 : k,
        r = i < nx ? k + 1 : k
      const a = j ? k - cols : k,
        b = j < nz ? k + cols : k
      const su = (p[3 * l + 1] - p[3 * r + 1]) / (du * (r - l))
      const sv = ((p[3 * a + 1] - p[3 * b + 1]) * cols) / (dv * (b - a))
      const inv = 1 / Math.hypot(1, su, sv)
      normal[3 * k] = (su * cs + sv * sn) * inv
      normal[3 * k + 1] = inv
      normal[3 * k + 2] = (sv * cs - su * sn) * inv
    }
  // Reuse full-detail vertex samples. Skip faces below the water.
  const levels = [4, 2, 1].map((step) => {
    const index = []
    for (let j = 0; j < nz; j += step)
      for (let i = 0; i < nx; i += step) {
        const a = j * cols + i,
          b = a + step * cols,
          c = b + step,
          d = a + step
        if (Math.max(p[3 * a + 1], p[3 * b + 1], p[3 * c + 1], p[3 * d + 1]) < -0.14) continue
        if ((i + j) % (2 * step)) index.push(a, b, c, a, c, d)
        else index.push(a, b, d, b, c, d)
      }
    return index
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3))
  geo.setAttribute('weather', new THREE.BufferAttribute(weather, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  let start = 0
  const ranges = levels.map((ix) => {
    const range = { start, count: ix.length }
    start += ix.length
    return range
  })
  geo.setIndex(levels.flat())
  geo.setDrawRange(ranges[2].start, ranges[2].count)
  geo.userData.ranges = ranges
  geo.boundingSphere = new THREE.Sphere()
  geo.computeBoundingSphere()
  return { geometry: geo, center: geo.boundingSphere.center, ranges }
}

const vertexShader = /* glsl */ `
attribute vec3 weather;
varying vec3 vWeather,vNormalW,vP;
void main(){
  vWeather=weather;
  vNormalW=normal;
  vP=position;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const fragmentShader = /* glsl */ `
uniform sampler2D uField,uSky;
uniform float uGlow;
varying vec3 vWeather,vNormalW,vP;
void main(){
  vec3 p=vP;
  vec3 face=normalize(cross(dFdx(p),dFdy(p)));
  vec2 st=vec2(.852*p.x-.524*p.z,.524*p.x+.852*p.z);
  vec2 q=vec2(st.x+.28*p.y, st.y-p.y*1.39);
  vec3 deposits=texture2D(uField,q*vec2(.018,.043)).rgb-.5;
  vec3 grain=texture2D(uField,q*.092).rgb-.5;
  float level=p.y+.13*deposits.g+.09*grain.b;
  float wet=1.-smoothstep(.02,.57,level);
  float cap=smoothstep(.25,.62,vWeather.x+.36*deposits.y+.23*grain.b)*smoothstep(.11,.36,p.y);
  vec3 N=normalize(mix(vNormalW,face,.49-.36*cap)+.21*vec3(grain.x,.18*grain.z,grain.y));
  vec3 V=normalize(cameraPosition-p);
  float view=max(.0,dot(V,N));
  float up=max(0.,N.y);
  float moon=max(0.,dot(N,normalize(vec3(-35.,45.,-18.))));
  float cleft=abs(sin(5.3*p.y+.63*st.x+.47*st.y+.71*deposits.x+.59*grain.x));
  float bands=smoothstep(.07,.49,cleft);
  float flint=1.-smoothstep(.10,.29,abs(deposits.y-.17+.36*grain.z));
  vec3 stone=vec3(.016,.023,.026)*(.66+.52*grain.x+.58*deposits.z+.24*vWeather.z);
  stone*= (.62+.51*up+.32*moon)*(.57+.43*bands)*(1.-.75*wet);
  stone+=vec3(.012,.017,.017)*flint*flint*(.35+.65*bands)*(1.-.72*wet);
  vec3 R=reflect(-V,N);
  vec2 uv=R.xy/max(.13,-R.z)/vec2(3.52,1.64)+vec2(.5,0.);
  vec3 bounced=textureLod(uSky,uv,3.).rgb;
  float visible=smoothstep(.04,.4,-R.z)*smoothstep(.0,.19,R.y);
  float fresnel=.028+.76*pow(1.-view,5.);
  stone+=wet*fresnel*mix(vec3(.015,.034,.045),min(bounced,vec3(.19,.30,.22)),visible);
  vec3 snow=vec3(.077,.126,.14)*(.19+.53*up+.38*moon)*(.97+.19*deposits.g+.14*grain.z);
  vec3 color=mix(stone,snow,cap)*vWeather.y;
  color*=1.+(uGlow-.65)*vec3(.18,.47,.27);
  color+=vec3(.0038,.009,.009)*(1.-smoothstep(.0,.063,abs(level)));
  float mist=1.-exp(-.000044*length(cameraPosition-p));
  gl_FragColor=vec4(mix(color,vec3(.018,.046,.058),mist),1.);
}`

// Independent camera-dependent LOD for both the eye and its sea reflection.
export function createReefs(
  map: THREE.Texture = surfaceTexture(128),
  glow = { value: 0.65 },
  skylight?: Pick<Skylight, 'radiance'>,
) {
  const material = new THREE.ShaderMaterial({
    name: 'Snow on scoured gneiss',
    uniforms: { uField: { value: map }, uGlow: glow, uSky: { value: skylight?.radiance?.texture ?? map } },
    vertexShader,
    fragmentShader,
  })
  const vp = new THREE.Vector4()
  return banks.map((bank, i) => {
    const { geometry, center, ranges } = buildBank(bank, 917 + i * 3729)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = ['Inlet skerry', 'Outer skerry', 'Tide-washed spur'][i]
    mesh.onBeforeRender = (renderer, _scene, camera) => {
      const distance = center.distanceTo(camera.position)
      const focal = 0.5 * renderer.getCurrentViewport(vp).w * camera.projectionMatrix.elements[5]
      const size = (focal * bank.span) / (distance * bank.nx)
      const level = size < 0.45 ? 0 : size < 1.09 ? 1 : 2
      const range = ranges[level]
      geometry.setDrawRange(range.start, range.count)
    }
    return mesh
  })
}
