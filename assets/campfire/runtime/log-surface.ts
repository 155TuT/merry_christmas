import * as T from 'three'
import type { LogFrame } from './logs.ts'

export function sequence(seed: number) {
  let x = seed >>> 0
  return () => {
    x = (x + 0x6d2b79f5) >>> 0
    let s = Math.imul(x ^ (x >>> 15), x | 1)
    s ^= s + Math.imul(s ^ (s >>> 7), s | 61)
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296
  }
}
const tau = 2 * Math.PI
const sat = (n: number) => Math.max(0, Math.min(1, n))
const smooth = (n: number) => n * n * (3 - 2 * n)
const gate = (a: number, b: number, t: number) => smooth(sat((t - a) / (b - a)))
const mix = (a: number, b: number, t: number) => a + t * (b - a)

function grain(seed: number) {
  const rand = sequence(seed)
  const lut = Float32Array.from({ length: 128 * 128 }, () => rand() * 2 - 1)
  // Values wrap only in the circumferential direction. The axial direction
  // runs into a cross section at either end.
  return (s: number, t: number, n: number, k: number) => {
    const x = s * n,
      y = t * k
    const a = Math.floor(x),
      b = Math.floor(y)
    const i = (b < 0 ? b + k : b >= k ? b - k : b) * 128
    const j = i === 128 * (k - 1) ? 0 : i + 128
    const u = smooth(x - a),
      v = smooth(y - b)
    return mix(
      mix(lut[i + (a & 127)], lut[i + ((a + 1) & 127)], u),
      mix(lut[j + (a & 127)], lut[j + ((a + 1) & 127)], u),
      v,
    )
  }
}

// Staggered fracture cells, periodic in t. First/second cell difference
// yields the crevice width. The winning cell carries a separate ash value.
function mosaic(seed: number, n: number, k: number) {
  const rand = sequence(seed)
  const cells = Array.from({ length: k * (n + 6) }, () => ({
    x: 0.1 + 0.8 * rand(),
    y: 0.08 + 0.84 * rand(),
    age: rand(),
    gap: rand(),
  }))
  const grid = cells.concat(cells, cells)
  let depth: number,
    age = 0,
    broken = 0
  const result = { depth: 0, age: 0, broken: 0 }
  return (s: number, t: number) => {
    const x = s * n + 3,
      y = (t + 1) * k
    const i = Math.floor(x),
      j = Math.floor(y)
    let d = 10,
      e = 10
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++) {
        const pick = grid[b * (n + 6) + a]
        const dx = x - a - pick.x,
          dy = y - b - pick.y
        const r = dx * dx + dy * dy
        if (r < d) {
          e = d
          d = r
          age = pick.age
          broken = pick.gap
        } else if (r < e) e = r
      }
    depth = (e - d) / (Math.sqrt(d) + Math.sqrt(e) + 1e-6)
    result.depth = depth
    result.age = age
    result.broken = broken
    return result
  }
}

function texture(name: string, pixels: Uint8ClampedArray, W: number, H: number, colour: boolean) {
  const t = new T.DataTexture(new Uint8Array(pixels.buffer), W, H, T.RGBAFormat)
  t.name = 'Billet · ' + name
  t.wrapS = t.wrapT = T.ClampToEdgeWrapping
  t.flipY = false
  t.colorSpace = colour ? T.SRGBColorSpace : T.NoColorSpace
  t.generateMipmaps = true
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

export function woodMaps(frames: LogFrame[], quality: string, seed: number) {
  const scale = quality === 'high' ? 1 : 0.5
  const bw = 672 * scale,
    end = 112 * scale,
    W = 2 * bw
  // The two thick billets nearest the bed get a denser circumferential
  // sample grid to preserve thin glowing seams at ground-level views.
  const rows = [0, 340 * scale, 586 * scale, 790 * scale]
  const capY = rows[3],
    H = capY + end
  const pad = 4 * scale,
    w = bw - 2 * pad
  const albedo = new Uint8ClampedArray(4 * W * H),
    shade = new Uint8ClampedArray(4 * W * H)
  const emission = new Uint8ClampedArray(4 * W * H),
    normal = new Uint8ClampedArray(4 * W * H)
  const height = new Float32Array(W * H)
  function pixel(
    k: number,
    r: number,
    g: number,
    b: number,
    mm: number,
    temp = 0,
    rough = 0.96,
    indirect = 0,
  ) {
    height[k] = mm
    const j = k * 4
    albedo[j] = r
    albedo[j + 1] = g
    albedo[j + 2] = b
    albedo[j + 3] = 255
    // The coolest coals radiate red, only the thinnest/freshest cracks
    // approach orange. sRGB transfer is decoded by the material sampler.
    emission[j] = 255 * Math.min(1, temp) + indirect
    emission[j + 1] = 114 * temp * temp + 0.41 * indirect
    emission[j + 2] = 25 * temp * temp * temp + 0.17 * indirect
    emission[j + 3] = 255
    shade[j] = 255
    shade[j + 1] = rough * 255
    shade[j + 2] = 255
    shade[j + 3] = 255
  }

  const pages = frames.map((f, i) => {
    const row = Math.floor(i / 2),
      y0 = rows[row],
      bh = rows[row + 1] - y0,
      h = bh - 2 * pad
    const x0 = bw * (i % 2),
      base = x0 + W * y0
    const N = grain(seed + 13977 * i),
      cracks = mosaic(seed + 3719 * i, 10 + (i % 3), 14),
      rng = sequence(seed + 71119 * i)
    const dominant = i === 0 ? 0.9 : i === 4 ? 0.58 : i === 5 ? 0.66 : 0.82
    const dir = f.a
      .clone()
      .lerp(f.b, 0.5)
      .negate()
      .setY(0.158 - (f.a.y + f.b.y) * 0.5)
      .normalize()
    const sa = f.side.dot(dir),
      sy = f.up.dot(dir)
    const length = f.a.distanceTo(f.b)
    for (let j = 0; j < bh; j++) {
      const t = (j - pad + 0.5) / h
      const a = t * tau - Math.PI / 2,
        elevation = Math.sin(a),
        inner = 0.5 + 0.5 * (sa * Math.cos(a) + sy * elevation)
      for (let l = 0; l < bw; l++) {
        const u = (l - pad + 0.5) / w
        const cut = gate(
          -0.017,
          0.027,
          Math.max(
            Math.cos(a - f.split + 0.09 * (u - 0.5)) - f.cut,
            Math.cos(a - f.wedge - 0.17 * (u - 0.5)) - f.lip,
          ),
        )
        const broad = N(u, t, 6, 4),
          wart = N(u, t, 19, 8)
        const s = u + 0.019 * broad + 0.009 * wart + 0.0044 * N(u, t, 95, 52)
        const v = t + 0.012 * N(u, t, 3, 6) + 0.005 * N(u, t, 13, 13) + 0.0019 * N(u, t, 48, 27)
        const fibre = 0.66 * N(u, v, 4, 65) + 0.34 * N(s, v, 11, 122)
        const grain = N(u, v, 5, 24)
        const narrow = N(u, v, 7, 86)
        const bark = 0.73 * N(u, v, 7, 16) + 0.27 * N(u, v, 23, 28)
        const cracks1 = cracks(s, v + 0.006 * fibre + 0.003 * grain)
        const section = cracks1.age
        const edge = cracks1.depth
        // Thin opened fibres. A warped distance to the centre gives each
        // glowing filament a dark carbon lip and a narrow incandescent core.
        const line =
          (25 + i) * v +
          0.36 * bark +
          0.187 * grain +
          0.085 * fibre +
          0.19 * wart +
          0.097 * N(s, v, 38, 21) +
          0.27 * section
        const dist = Math.abs(line - Math.floor(line + 0.5))
        const open = gate(
          -0.31,
          0.42,
          0.32 * wart - 0.36 * bark + 0.26 * narrow + 0.14 * grain + 0.14 * fibre + 0.23 * section - 0.12,
        )
        const seam = gate(0.07 + 0.08 * section, 0.016, dist) * open
        const lip = gate(0.32, 0.125, dist) * open
        const width = 0.055 + 0.032 * wart + 0.018 * fibre
        const scar = 1 - gate(0.02, 0.082 + width, edge)
        const fissure = 1 - gate(0.006, width, edge)
        const deep = gate(-0.33, -0.84, grain + fibre * 0.18)
        const fine = gate(-0.47, -0.9, narrow - 0.16 * wart)
        const grainCrack = gate(-0.29, -0.88, bark + 0.15 * wart)
        const fuzz = rng() - 0.5
        const ashNoise = 0.54 * N(s, v, 54, 33) + 0.32 * N(s, v, 105, 68) + 0.14 * fuzz
        const zone = 1 - 1.56 * Math.abs(u - 0.5)
        const heat =
          zone * (0.57 + 0.34 * inner) + 0.072 * inner + 0.145 * broad + 0.062 * wart + 0.035 * grain
        const black = gate(0.205, 0.483, heat + 0.16 * (dominant - 0.69) + 0.042 * ashNoise)
        const ash =
          gate(
            0.04,
            0.57,
            broad * 0.44 + ashNoise * 0.47 + section * 0.25 + fibre * 0.43 + 0.36 * bark - 0.16,
          ) *
          black *
          (0.68 + 0.32 * wart)
        const raw =
          mix(72 + 33 * bark + 17 * wart + 12 * grain, 149 + 24 * grain + 17 * broad, cut) +
          fibre * 31 +
          fuzz * 16 -
          42 * deep -
          12 * fine
        const dark = 23 + 16 * section + 12 * ashNoise + 17 * fibre + 12 * fuzz + 61 * ash + 11 * scar
        const trench = Math.max(fissure * black, 0.9 * grainCrack * (1 - cut * 0.72), deep * 0.73, 0.87 * lip)
        const rgb = mix(raw, dark, black) * (1 - 0.72 * trench)
        const relief =
          0.87 * bark * (1 - cut * 0.85) +
          0.43 * grain +
          0.21 * fibre +
          0.09 * fuzz -
          0.78 * seam +
          (section - 0.35) * black -
          0.78 * deep -
          0.16 * fine -
          0.99 * black * scar -
          0.85 * grainCrack * (1 - cut)
        const ember = gate(0.3, 0.77, heat + 0.23 * wart + 0.044 * section + 0.115 * ashNoise)
        const vein = gate(-0.62, -0.94, grain + 0.44 * fibre - 0.12 * wart)
        const core = Math.max(
          (0.25 + 0.88 * cracks1.broken) * fissure,
          (0.96 + 0.21 * section) * seam,
          0.19 * vein,
          0.28 * fine,
          0.16 * grainCrack,
        )
        const temp =
          dominant *
          ember *
          (0.089 + 0.107 * scar + 0.063 * lip + 1.04 * core) *
          (1 - 0.53 * ash) *
          (0.945 + 0.26 * fuzz + 0.33 * ashNoise)
        pixel(
          base + j * W + l,
          rgb,
          rgb * mix(0.62, 0.96, black),
          rgb * mix(0.34, 0.931, black),
          relief,
          temp,
          mix(0.882, 0.947, black) + 0.059 * fibre + 0.27 * ash,
          rgb * (0.225 - 0.103 * elevation),
        )
      }
    }
    // Endgrain is mapped in the local cross-section plane. The pith drifts
    // towards the split, displacing the growth rings and radial checks.

    for (let e = 0; e < 2; e++) {
      const capX = (2 * i + e) * end
      // Landmark positions must survive a change of texture resolution.
      const cuts = sequence(seed + 13909 * i + 52391 * e)
      const checks = Array.from({ length: 7 }, () => {
        const angle = cuts() * tau
        return {
          x: Math.cos(angle),
          y: Math.sin(angle),
          length: 0.25 + 0.81 * cuts(),
          width: 0.008 + 0.021 * cuts(),
        }
      })
      const offset = 0.242 + 0.39 * cuts()
      const darkEnd = (i === 1 && e) || (i === 2 && !e) || i === 5
      for (let j = 0; j < end; j++)
        for (let l = 0; l < end; l++) {
          const x = ((l + 0.5) / end - 0.5) * 2.4,
            y = ((j + 0.5) / end - 0.5) * 2.4
          const dx = x - offset * Math.cos(f.split),
            dy = y - offset * Math.sin(f.split)
          const r = Math.hypot(dx, dy),
            a = Math.atan2(dy, dx)
          const t = 0.5 + a / tau
          const phi = r + 0.042 * N(r, t, 3, 5) + 0.019 * N(r, t, 8, 13) + 0.006 * N(r, t, 11, 29)
          const sap = gate(0.72, 1.03, Math.hypot(x, y) + N(r, t, 6, 12) * 0.064)
          const line = Math.cos(tau * (phi * 9.1 + 0.34 * Math.sin(phi * 6) + 0.11 * Math.cos(phi * 18)))
          const bands = gate(0.19, 0.92, line)
          const grain = 14 * N(x, y * 0.32 + 0.5, 19, 19) + 16 * (rng() - 0.5)
          const bend = 0.06 * N(r, t, 3, 10) + 0.019 * N(r, t, 18, 13)
          const sx = dx - bend * dy,
            sy = dy + bend * dx
          let score = 0
          for (const c of checks) {
            if (sx * c.x + sy * c.y < 0) continue
            const gap = Math.abs(sx * c.y - sy * c.x)
            score = Math.max(
              score,
              (1 - gate(c.width * 0.1, c.width, gap)) * gate(c.length * 0.19, c.length * 0.93, r),
            )
          }
          const tone = (148 - 36 * bands + grain - 42 * sap + 30 * N(r, t, 4, 7)) * (darkEnd ? 0.61 : 0.96)
          const light = tone * (1 - 0.85 * score)
          const mm = -0.188 * bands + 0.018 * grain - 0.91 * score - 0.12 * sap
          // Bake a weak, warm return from the bed at the outer cut faces.
          // It shares the dimmer with the glowing seams and dies at power 0.
          const indirect = light * Math.max(0, 0.185 - 0.096 * y) * (i === 4 ? 0.52 : 1)
          pixel(capX + W * (capY + j) + l, light, light * 0.626, light * 0.354, mm, 0, 0.88, indirect)
        }
    }
    // Return only the local UV/height sampler to the matching billet.
    return {
      bark: (u: number, v: number): [number, number] => [(x0 + pad + u * w) / W, (y0 + pad + v * h) / H],
      end: (e: number, x: number, y: number): [number, number] => [
        ((2 * i + e + 0.5 + x / 2.4) * end) / W,
        (capY + end * (0.5 + y / 2.4)) / H,
      ],
      relief: (u: number, v: number) =>
        0.001 * height[base + pad + Math.floor(u * w) + (pad + Math.floor(v * h)) * W],
      du: (1000 * length) / w,
      dv: (1000 * tau * f.radius) / h,
    }
  })
  for (let j = 0, k = 0; j < H; j++)
    for (let i = 0; i < W; i++, k++) {
      const cap = j >= capY
      const page =
        pages[
          cap ? Math.floor(i / (2 * end)) : Math.floor(i / bw) + 2 * (j < rows[1] ? 0 : j < rows[2] ? 1 : 2)
        ]
      const dx = height[k - (i > 0 ? 1 : 0)] - height[k + (i < W - 1 ? 1 : 0)]
      const dy = height[k - (j > 0 ? W : 0)] - height[k + (j < H - 1 ? W : 0)]
      const u = (0.5 * dx) / page.du,
        v = (0.5 * dy) / page.dv
      const len = 127.5 / Math.sqrt(1 + u * u + v * v)
      normal[k * 4] = 127.5 + u * len
      normal[k * 4 + 1] = 127.5 + v * len
      normal[k * 4 + 2] = 127.5 + len
      normal[k * 4 + 3] = 255
    }
  return {
    pages,
    maps: {
      map: texture('dye', albedo, W, H, true),
      normalMap: texture('relief', normal, W, H, false),
      emissiveMap: texture('fractures', emission, W, H, true),
      roughnessMap: texture('roughness', shade, W, H, false),
    },
  }
}
