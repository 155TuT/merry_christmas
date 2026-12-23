import * as T from 'three'
import chart from '../../assets/scarf/design/chart.json' with { type: 'json' }
import { randomSequence, twistNormal, yarnBatch } from '../../assets/scarf/runtime/yarn.ts'

export type SampleHem = (
  fraction: number,
  end: 0 | 1,
  anchor: T.Vector3,
  across: T.Vector3,
  along: T.Vector3,
  normal: T.Vector3,
) => void

const tau = 2 * Math.PI
function textile(name: string, data: Uint8Array, w: number, h: number, colour: boolean) {
  const sampler = new T.DataTexture(data, w, h)
  sampler.name = name
  sampler.colorSpace = colour ? T.SRGBColorSpace : T.NoColorSpace
  sampler.generateMipmaps = true
  sampler.magFilter = T.LinearFilter
  sampler.minFilter = T.LinearMipmapLinearFilter
  sampler.anisotropy = 8
  sampler.needsUpdate = true
  return sampler
}

// Cell (0,0) is the boot end of the grey-haired figure, with positive
// rows going towards the centre. The second chart is already inverted.
export function dyeMap(extra = 0) {
  const { width: cols, colors } = chart
  const rows = chart.height + extra * 96
  const w = 2 * cols,
    h = 2 * rows,
    rgba = new Uint8Array(4 * w * h)
  const swatches: Record<string, [number, number, number, number]> = {}
  for (const [code, dye] of Object.entries(colors)) {
    const n = parseInt(dye.slice(1), 16)
    swatches[code] = [n >> 16, (n >> 8) & 255, n & 255, 255]
  }
  for (let row = 0; row < h; row++) {
    // Retain both 64-row portraits in full. Continue the existing 96-row
    // repeat through the middle, at the same stitch size in both axes.
    const y = row >> 1
    const source = y < chart.height - 64 ? y : y < rows - 64 ? 64 + ((y - 64) % 96) : y - extra * 96
    for (let x = 0; x < w; x++) rgba.set(swatches[chart.rows[source][x >> 1]], 4 * (w * row + x))
  }
  return textile('Chestnut · 45 stitches by ' + rows + ' courses', rgba, w, h, true)
}

// A repeatable pair of slanting ridges for the two legs of each stitch.
// Albedo is kept separate, so the folded fabric can react to moving lights.
function stitchRelief(rows: number) {
  const samples = 10,
    courses = 12
  const w = chart.width * samples,
    h = courses * samples
  const rgba = new Uint8Array(4 * w * h),
    z = new Float32Array(w * h)
  const r = randomSequence(2925)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / samples,
        v = (y + 0.5) / samples
      const s = 2 * (u % 1) - 1
      const arch = tau * (v - (0.62 - 0.095 * Math.abs(s)) * Math.abs(s))
      const stitch = 0.58 * Math.cos(arch) - 0.21 * Math.cos(tau * u) - 0.26 * Math.cos(tau * u * 2)
      const twist = 0.061 * Math.sin(3 * arch + tau * u) + 0.044 * Math.sin(tau * u * 6)
      z[w * y + x] = stitch + twist + 0.12 * (r() - 0.5)
    }
  const at = (x: number, y: number) => z[((h + y) % h) * w + ((x + w) % w)]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * 0.42
      const dy = (at(x, y - 1) - at(x, y + 1)) * 0.54
      const k = 127 / Math.hypot(dx, dy, 1),
        i = (y * w + x) * 4
      rgba[i] = Math.round(128 + k * dx)
      rgba[i + 1] = Math.round(128 + k * dy)
      rgba[i + 2] = Math.round(128 + k)
      // Pack self-shadow within the stitch into the unused normal alpha.
      rgba[i + 3] = T.MathUtils.clamp(Math.round(132 + 108 * z[y * w + x]), 0, 255)
    }
  const t = textile('Wool · hooked stitches', rgba, w, h, false)
  t.wrapT = T.RepeatWrapping
  t.repeat.y = rows / courses
  return t
}

export function knittedWool(extra = 0) {
  const map = dyeMap(extra),
    normalMap = stitchRelief(map.image.height / 2)
  return new T.MeshPhysicalMaterial({
    name: 'Gold lozenges and cat ears · caramel double knit',
    map,
    normalMap,
    roughness: 0.94,
    metalness: 0,
    specularIntensity: 0.38,
    diffuseRoughness: 0.72,
    sheen: 0.41,
    sheenRoughness: 0.8,
    sheenColor: 0xefd4b1,
    shadowSide: T.DoubleSide,
  })
}

// Fifteen 70 mm tassels at each end. Bend the twisted strands relative to
// the local hem frame so a gust never tears a knot away from its stitch.
export function tassels(scale = 1) {
  const r = randomSequence(6157)
  const strands = 3,
    rings = 7
  const bundle = yarnBatch(30 * strands, rings, 4, 7)
  const knots = yarnBatch(30, 10, 5, 4)
  const material = new T.MeshPhysicalMaterial({
    name: 'Caramel · twisted fringe',
    vertexColors: true,
    roughness: 0.98,
    normalMap: twistNormal(),
    sheen: 0.46,
    sheenColor: 0xf0b17d,
    specularIntensity: 0.38,
  })
  const gold = new T.Color(chart.colors.s),
    brown = new T.Color(chart.colors.b)
  const groups = Array.from({ length: 30 }, (_, index) => ({
    side: index < 15 ? -1 : 1,
    phase: tau * r(),
    u: ((index % 15) + 0.5) / 15,
    binding: gold
      .clone()
      .lerp(brown, 0.32)
      .multiplyScalar(0.78 + 0.26 * r()),
    plies: Array.from({ length: strands }, (_, k) => ({
      phase: (k * tau) / strands + 0.32 * r(),
      twist: 1.9 + 2.4 * r(),
      length: scale * (0.066 + 0.004 * r()),
      tint: gold
        .clone()
        .lerp(brown, r() * 0.32)
        .multiplyScalar(0.85 + 0.31 * r()),
    })),
  }))
  const radii = [0.0015, 0.0018, 0.00162, 0.00151, 0.00138, 0.00116, 0.00038].map((r) => r * scale)
  const trim = Array<number>(10).fill(0.00164 * scale)
  const points = Array.from({ length: rings }, () => new T.Vector3())
  const loop = Array.from({ length: 10 }, () => new T.Vector3())
  const tangent = new T.Vector3(),
    p = new T.Vector3(),
    u = new T.Vector3(),
    n = new T.Vector3()
  const drag = new T.Vector3()
  let first = true
  function update(sample: SampleHem, t: number, wind: T.Vector3) {
    const speed = Math.min(2.8, wind.length())
    for (let i = 0; i < 30; i++) {
      const g = groups[i],
        { side, phase } = g
      sample(g.u, side < 0 ? 0 : 1, p, u, tangent, n)
      const pulse = 0.91 + 0.23 * Math.sin(5.4 * t + 0.43 * phase) + 0.12 * Math.cos(9.7 * t + phase)
      drag.copy(wind).multiplyScalar(speed * 0.16 * pulse)
      drag.y = -1
      tangent.multiplyScalar(side).lerp(drag.normalize(), 0.65).normalize()
      n.crossVectors(tangent, u).normalize()
      u.crossVectors(n, tangent).normalize()
      for (let j = 0; j < loop.length; j++) {
        const a = (tau * j) / (loop.length - 1)
        loop[j]
          .copy(p)
          .addScaledVector(tangent, scale * (0.0035 + 0.00066 * Math.cos(2 * a)))
          .addScaledVector(n, scale * 0.0036 * Math.sin(a))
          .addScaledVector(u, scale * 0.004 * Math.cos(a))
      }
      knots.strand(i, loop, tangent, trim, first ? g.binding : null)
      for (let k = 0; k < strands; k++) {
        const ply = g.plies[k]
        for (let j = 0; j < rings; j++) {
          const s = j / (rings - 1)
          const a = ply.phase + ply.twist * s
          const spread = scale * (0.0021 + 0.0029 * s * s)
          points[j]
            .copy(p)
            .addScaledVector(tangent, s * ply.length)
            .addScaledVector(n, spread * Math.sin(a) + 0.0017 * s * Math.sin(8 * t + phase + s * 3) * speed)
            .addScaledVector(u, spread * Math.cos(a) + 0.0011 * s * Math.sin(13 * s + phase))
        }
        bundle.strand(i * strands + k, points, u, radii, first ? ply.tint : null)
      }
    }
    first = false
    knots.flush()
    bundle.flush()
  }
  return { bundle: bundle.geometry, knots: knots.geometry, material, update }
}

// The scene's point sources supply direct firelight. The down-facing
// fibres also receive a broad, warm diffuse return from the snow at the
// hearth. At a grazing angle some light scatters through the knitted loops.
export function lightWool(...materials: T.MeshPhysicalMaterial[]) {
  const flame = { value: new T.Vector4(0, 0, 0, 0) }
  for (const material of materials) {
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        #ifdef USE_MAP
          float stitch=texture2D(normalMap,vNormalMapUv).a;
          diffuseColor.rgb*=.766+.45*stitch;
        #endif
      `,
      )
      shader.uniforms.uHearth = flame
      shader.vertexShader =
        `
        varying vec3 vHeat;
        varying float vOpen;
        uniform vec4 uHearth;
      ` +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `
        #include <project_vertex>
        vHeat=normalMatrix*(uHearth.xyz-transformed);
        vOpen=1.-.66*smoothstep(-.03,.21,transformed.x);
      `,
        )
      shader.fragmentShader =
        `
        varying vec3 vHeat;
        varying float vOpen;
        uniform vec4 uHearth;
      ` +
        shader.fragmentShader.replace(
          '#include <aomap_fragment>',
          `
        #include <aomap_fragment>
        float h2=dot(vHeat,vHeat);
        float incidence=dot(normal,vHeat*inversesqrt(h2+.0001));
        float fibres=.228+.16*(1.-abs(incidence))+.179*max(0.,-incidence);
        vec3 warm=vec3(1.,.425,.14)*uHearth.w*vOpen*fibres/(h2+.32);
        reflectedLight.indirectDiffuse+=material.diffuseContribution*warm;
      `,
        )
    }
    material.customProgramCacheKey = () => 'wool-near-hearth'
  }
  return flame.value
}
