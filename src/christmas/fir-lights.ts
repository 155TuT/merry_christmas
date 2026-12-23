import * as T from 'three'
import { responses } from '../../assets/abies/runtime/response.ts'
import { randomSequence } from '../../assets/scarf/runtime/yarn.ts'

import type { Abies } from './fir.ts'
import { isFirMesh } from './fir-materials.ts'

export interface TreeBulb {
  socket: T.Vector3
  p: T.Vector3
  aim: T.Vector3
  colour: T.Color
  gain: number
}

interface FirLightUniforms {
  fairyLight: T.IUniform<T.Data3DTexture>
  fairyFlow: T.IUniform<T.Data3DTexture>
  fairyAxes: T.IUniform<T.Matrix3>
  fairyPower: T.IUniform<number>
  paperPower: T.IUniform<number>
}

const tau = 2 * Math.PI
const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)

// A loose path for the electrician, not a cone model. Every support is
// moved to an actual needle spray before the cable is tensioned.
function supports(tree: Abies, rng: () => number) {
  const shoots = []
  for (const mesh of tree.parts.fir.children)
    if (mesh instanceof T.InstancedMesh) {
      const a = mesh.instanceMatrix.array
      for (let i = 0; i < mesh.count; i++) {
        const k = i * 16 + 12
        const p = vec(a[k], a[k + 1], a[k + 2])
        if (p.y < 0.4 || p.y > 2.072) continue
        shoots.push({ p, azimuth: Math.atan2(p.x, p.z), r: Math.hypot(p.x, p.z) })
      }
    }
  const hooks = []
  // Alternately high at the left and right. Slacker swags in gaps
  // between the lower tiers, tighter near the leader.
  for (let a = -2.8; a < 4.95 * tau; a += (0.219 / (0.82 - 0.0157 * a)) * (0.77 + 0.5 * rng())) {
    const q = (a + 2.8) / (4.95 * tau + 2.8)
    const h = 0.545 + q * 1.48 + 0.081 * Math.sin(a * 1.46 + 0.33) + 0.027 * Math.cos(3.73 * a)
    const r = Math.min(0.743, 1.014 - 0.367 * h - 0.06 * Math.max(0, h - 1.44))
    let support = null,
      best = Infinity
    for (const shoot of shoots) {
      const { p, azimuth } = shoot
      const delta = Math.abs(((azimuth - a + tau * 7.5) % tau) - Math.PI) * r
      if (delta > 0.27 || Math.abs(p.y - h) > 0.235) continue
      const score = delta * delta + 0.59 * (p.y - h) ** 2 + 1.46 * (shoot.r - r) ** 2
      if (score < best) {
        support = shoot
        best = score
      }
    }
    if (support && (!hooks.length || hooks[hooks.length - 1].distanceTo(support.p) > 0.1)) {
      hooks.push(support.p.clone().addScaledVector(vec(support.p.x, 0.001, support.p.z).normalize(), 0.007))
    }
  }
  // Bring the free end round the last whorl, under the paper star.
  // Choosing the nearest twig keeps both lamps embedded in the tree.
  for (const [x, y, z] of [
    [0.015, 2.008, 0.164],
    [0.154, 2.046, 0.096],
  ]) {
    const target = vec(x, y, z)
    const near = shoots.reduce((a, b) =>
      a.p.distanceToSquared(target) < b.p.distanceToSquared(target) ? a : b,
    )
    hooks.push(near.p.clone())
  }
  return hooks
}

// A quiet parallel lamp cord. The parabolic short-span approximation to
// a catenary is adequate for 2–4% slack. Bulbs follow the *arc length*.
function cable(tree: Abies, rng: () => number) {
  const hooks = supports(tree, rng),
    points = []
  for (let i = 1; i < hooks.length; i++) {
    const a = hooks[i - 1],
      b = hooks[i]
    const sag = a.distanceTo(b) * (0.076 + 0.085 * rng())
    const out = vec(a.x + b.x, 0, a.z + b.z).normalize()
    for (let k = 0; k < 5; k++) {
      const t = k / 5,
        drop = sag * 4 * t * (1 - t)
      const p = vec()
        .lerpVectors(a, b, t)
        .addScaledVector(out, 0.58 * drop)
      p.y -= drop
      points.push(p)
    }
  }
  points.push(hooks[hooks.length - 1])
  const curve = new T.CatmullRomCurve3(points)
  curve.arcLengthDivisions = points.length * 2
  const length = curve.getLength(),
    bulbs: TreeBulb[] = []
  const tint = [0xffdb9b, 0xffc572, 0xffad42, 0xffd69a, 0xffe4ba, 0xff971e, 0xff4a27]
  for (let s = 0.022; s < length; s += 0.126 * (0.9 + 0.18 * rng())) {
    const socket = curve.getPointAt(s / length)
    const aim = vec(socket.x, -0.66 - 0.9 * rng(), socket.z).normalize()
    aim.x += 0.56 * (rng() - 0.5)
    aim.z += 0.51 * (rng() - 0.5)
    aim.normalize()
    const p = socket.clone().addScaledVector(aim, 0.021)
    const colour = new T.Color(tint[rng() < 0.085 ? 6 : Math.floor(rng() * 6)])
    const gain = (0.82 + 0.31 * rng()) * (colour.g < 0.08 ? 0.91 : 1)
    bulbs.push({ socket, p, aim, colour, gain })
  }
  return { curve, hooks, bulbs, length }
}

function stringMesh(line: ReturnType<typeof cable>, level: T.IUniform<number>) {
  const { curve, bulbs, length } = line
  const group = new T.Group()
  group.name = 'Enamelled copper wire and warm fairy lamps'
  const cable = new T.Mesh(
    new T.TubeGeometry(curve, Math.ceil(length / 0.019), 0.00172, 4, false),
    new T.MeshStandardMaterial({ name: 'Aged copper', color: 0x513720, roughness: 0.39, metalness: 0.65 }),
  )
  const sockets = new T.InstancedMesh(
    new T.CylinderGeometry(0.0046, 0.0058, 0.017, 6),
    new T.MeshStandardMaterial({ name: 'Brass sockets', color: 0x846035, roughness: 0.43, metalness: 0.64 }),
    bulbs.length,
  )
  const lamps = new T.InstancedMesh(
    new T.SphereGeometry(0.0084, 9, 6),
    new T.MeshStandardMaterial({ name: 'Frosted glass', roughness: 0.36 }),
    bulbs.length,
  )
  cable.name = 'Copper cord'
  sockets.name = 'Fairy light sockets'
  lamps.name = 'Fairy light bulbs'
  const matrix = new T.Matrix4(),
    up = vec(0, 1, 0),
    rotation = new T.Quaternion()
  const pin = vec(),
    size = vec(1, 1, 1),
    pigment = new T.Color()
  const vertices = [],
    colours = [],
    offsets = [],
    indices = []
  for (const [i, { p, socket, aim, colour, gain }] of bulbs.entries()) {
    rotation.setFromUnitVectors(up, aim)
    pin.copy(socket).addScaledVector(aim, 0.0078)
    sockets.setMatrixAt(i, matrix.compose(pin, rotation, size.set(1, 1, 1)))
    lamps.setMatrixAt(i, matrix.compose(p, rotation, size.set(1, 1.36, 1)))
    lamps.setColorAt(i, pigment.copy(colour).multiplyScalar(gain))
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      vertices.push(p.x, p.y, p.z)
      offsets.push(x, y)
      colours.push(pigment.r, pigment.g, pigment.b)
    }
    const k = i * 4
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
  }
  const glare = new T.BufferGeometry()
  glare.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  glare.setAttribute('offset', new T.Float32BufferAttribute(offsets, 2))
  glare.setAttribute('tint', new T.Float32BufferAttribute(colours, 3))
  glare.setIndex(indices)
  const glow = new T.Mesh(
    glare,
    new T.ShaderMaterial({
      uniforms: { level },
      depthWrite: false,
      depthTest: true,
      transparent: true,
      blending: T.AdditiveBlending,
      name: 'Lamp diffusion in cold air',
      vertexShader: `
      attribute vec2 offset;
      attribute vec3 tint;
      varying vec2 uvBulb;
      varying vec3 colour;
      void main(){
        #include <begin_vertex>
        vec4 mv=modelViewMatrix*vec4(transformed,1.);
        float scale=length(modelViewMatrix[0].xyz);
        mv.xyz+=scale*vec3(offset*.081,.0116);
        gl_Position=projectionMatrix*mv;
        uvBulb=offset;colour=tint;
      }`,
      fragmentShader: `
      varying vec2 uvBulb;
      varying vec3 colour;
      uniform float level;
      void main(){
        float r=dot(uvBulb,uvBulb);
        float glow=1.5*exp(-r*82.)+.198*exp(-r*11.)+.045*exp(-r*4.);
        gl_FragColor=vec4(level*colour*glow,1.);
      }`,
    }),
  )
  glow.name = 'Optical diffusion around fairy lamps'
  const parts = [cable, sockets, lamps, glow]
  group.add(...parts)
  const sway = responses(group.children, { windMotion: true, translucency: false })
  const mat = lamps.material,
    base = mat.onBeforeCompile,
    key = mat.customProgramCacheKey()
  mat.onBeforeCompile = (shader, renderer) => {
    base.call(mat, shader, renderer)
    shader.uniforms.fairyPower = level
    shader.fragmentShader =
      'uniform float fairyPower;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        totalEmissiveRadiance+=3.8*fairyPower*diffuseColor.rgb;`,
      )
  }
  mat.customProgramCacheKey = () => key + '-fairy-glass'
  function dispose() {
    for (const obj of parts) {
      obj.geometry.dispose()
      obj.material.dispose()
      if (obj instanceof T.InstancedMesh) obj.dispose()
    }
    group.removeFromParent()
    group.clear()
  }
  return { group, sway, dispose }
}

// Sample the short-range bulb field once in the tree's rest frame. Store
// incident RGB and its first angular moment, not pre-lit surface colours.
// A 4 cm voxel and a soft cutoff yield smooth illumination across sprays.
function volume(bulbs: TreeBulb[]) {
  const n = 48,
    m = 60,
    l = n * m * n
  const fluence = new Float32Array(l * 6)
  const radius = 0.49,
    step = 0.04
  for (const { p, colour, gain } of bulbs) {
    const power = 0.031 * gain
    const begin = (u: number, dim: number) => Math.max(0, Math.floor((u - radius) / step + dim) - 1)
    const end = (u: number, dim: number) => Math.min(dim * 2, Math.ceil((u + radius) / step + dim))
    const x0 = begin(p.x, n / 2),
      x1 = end(p.x, n / 2),
      z0 = begin(p.z, n / 2),
      z1 = end(p.z, n / 2)
    const y0 = begin(p.y - 1.16, m / 2),
      y1 = end(p.y - 1.16, m / 2)
    for (let z = z0; z < z1; z++)
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const dx = p.x + 0.96 - step * (x + 0.5),
            dy = p.y + 0.04 - step * (y + 0.5),
            dz = p.z + 0.96 - step * (z + 0.5)
          const d2 = dx * dx + dy * dy + dz * dz
          if (d2 >= radius * radius) continue
          const f = 1 - d2 / (radius * radius)
          const e = (power * f * f) / (d2 + 0.035 ** 2),
            a = e / Math.sqrt(d2 + 0.00001)
          const k = 6 * (x + n * (y + m * z))
          fluence[k] += colour.r * e
          fluence[k + 1] += colour.g * e
          fluence[k + 2] += colour.b * e
          fluence[k + 3] += dx * a
          fluence[k + 4] += dy * a
          fluence[k + 5] += dz * a
        }
  }
  const light = new Uint8Array(l * 4),
    direction = new Uint8Array(l * 4)
  for (let i = 0; i < l; i++) {
    for (let c = 0; c < 3; c++) {
      light[4 * i + c] = Math.round(255 * Math.sqrt(Math.min(1, fluence[6 * i + c] / 48)))
      direction[4 * i + c] = Math.round(
        127.5 + (127.49 * fluence[6 * i + c + 3]) / Math.max(0.0001, fluence[6 * i]),
      )
    }
    light[i * 4 + 3] = direction[i * 4 + 3] = 255
  }
  function field(data: Uint8Array, name: string) {
    const t = new T.Data3DTexture(data, n, m, n)
    t.name = name
    t.minFilter = t.magFilter = T.LinearFilter
    t.needsUpdate = true
    return t
  }
  return { light: field(light, 'Local bulb irradiance'), direction: field(direction, 'Local light flow') }
}

const localPosition = `
  #ifdef USE_INSTANCING
    vAbies=(instanceMatrix*vec4(position,1.)).xyz;
  #else
    vAbies=position;
  #endif
`
const incident = `
  vec3 lookup=(vAbies+vec3(.96,.04,.96))/vec3(1.92,2.4,1.92);
  vec3 src=texture(fairyLight,lookup).rgb;
  vec3 flux=src*src*48.;
  // Finite emitter size and mutual leaf occlusion limit the peak. Apply
  // one compression factor to all components to retain the lamp hue.
  flux*=fairyPower/(1.+max(0.,flux.r-1.52)*.228);
  vec3 moment=texture(fairyFlow,lookup).xyz*2.-1.;
  vec3 l=mat3(viewMatrix)*fairyAxes*moment;
  float k=clamp(length(l),.0,1.);
  l/=max(k,.001);
  float nl=dot(normal,l);
  float pooled=.282*(1.-k);
  float direct=k*max(nl,0.);
  float through=k*max(-nl,0.)*TRANSMISSION;
  float response=.087+direct*.86+through+pooled;
  vec3 scatter=material.diffuseContribution*response*RECIPROCAL_PI;
  vec3 halfVector=l+geometryViewDir;
  float nh=saturate(dot(normal,halfVector*inversesqrt(max(.00001,dot(halfVector,halfVector)))));
  float a=max(.084,material.roughness*material.roughness);
  float denom=nh*nh*(a*a-1.)+1.;
  float spec=min(1.8,a*a*RECIPROCAL_PI/(denom*denom));
  vec3 sheen=material.specularColorBlended*(spec*direct+.08*pooled);
  // Diffuse return from the illuminated snow underneath the low lamps,
  // and the folded paper on the leader. Both decay with distance.
  float snowReturn=.73/(1.+3.34*vAbies.y*vAbies.y);
  vec3 toStar=vAbies-vec3(0.,2.357,0.);
  float paperReturn=.060/(.035+dot(toStar,toStar));
  vec3 bounce=fairyPower*snowReturn*vec3(1.,.69,.42)+paperPower*paperReturn*vec3(1.,.595,.296);
  reflectedLight.indirectDiffuse+=flux*scatter+bounce*material.diffuseContribution*RECIPROCAL_PI;
  reflectedLight.directSpecular+=flux*sheen;
`

function illuminate(mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>, uniforms: FirLightUniforms) {
  const m = mesh.material
  const kind = mesh.userData.botanical
  const transmit = kind === 'ginkgo' ? 0.44 : kind === 'needle' ? 0.18 : 0.08
  const original = m.onBeforeCompile,
    key = m.customProgramCacheKey()
  m.onBeforeCompile = (shader, renderer) => {
    original.call(m, shader, renderer)
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader =
      'varying vec3 vAbies;\n' +
      shader.vertexShader.replace('#include <project_vertex>', localPosition + '\n#include <project_vertex>')
    shader.fragmentShader =
      `
      varying vec3 vAbies;
      uniform highp sampler3D fairyLight,fairyFlow;
      uniform mat3 fairyAxes;
      uniform float fairyPower,paperPower;
      ` +
      shader.fragmentShader.replace(
        '#include <aomap_fragment>',
        incident.replace('TRANSMISSION', transmit.toFixed(2)) + '\n#include <aomap_fragment>',
      )
  }
  m.customProgramCacheKey = () => key + '-lightfield-' + transmit
}

export function treeLights(tree: Abies) {
  const line = cable(tree, randomSequence(251224))
  const field = volume(line.bulbs)
  const uniforms = {
    fairyPower: { value: 1 },
    paperPower: { value: tree.state.starPower },
    fairyAxes: { value: new T.Matrix3() },
    fairyLight: { value: field.light },
    fairyFlow: { value: field.direction },
  }
  const wire = stringMesh(line, uniforms.fairyPower)
  const materials = new Set<T.MeshStandardMaterial>()
  for (const g of [tree.parts.fir, tree.parts.ginkgo, tree.parts.ornaments, tree.parts.crate]) {
    for (const mesh of g.children)
      if (isFirMesh(mesh) && !materials.has(mesh.material)) {
        materials.add(mesh.material)
        illuminate(mesh, uniforms)
      }
  }
  const rot = new T.Matrix4()
  function update(time: number, wind: T.Vector3, level: number, inverseRotation: T.Quaternion) {
    uniforms.fairyPower.value = level
    uniforms.paperPower.value = tree.state.starPower
    uniforms.fairyAxes.value.setFromMatrix4(rot.makeRotationFromQuaternion(inverseRotation)).transpose()
    wire.sway.time.value = time
    wire.sway.wind.value.set(wind.x, wind.z)
  }
  function dispose() {
    wire.dispose()
    field.light.dispose()
    field.direction.dispose()
  }
  return { group: wire.group, update, dispose, line }
}
