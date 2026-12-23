import {
  AdditiveBlending,
  CatmullRomCurve3,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector3,
  type IUniform,
} from 'three'

// Each spline traces the foot of an auroral curtain on the 110 km shell.
// Coordinates are east, north (km), relative electron flux and the strength
// of prompt nitrogen emission along the lower rim. Folds toward
// the observer put multiple, spatially separate rays on the same sightline.
// Broad downrange folds have less pronounced filaments than the near arc.
type EmissionPoint = [east: number, north: number, flux: number, nitrogen?: number]
function sheet(spread: number, height: number, filaments: number, points: EmissionPoint[]) {
  return { spread, height, filaments, points }
}

const arcs = [
  // Western curtain and the end-on fold below it
  sheet(1, 0.88, 0.6, [
    [-450, 441, 0],
    [-383, 421, 0.12],
    [-345, 413, 0.08],
    [-349, 461, 0.01],
    [-315, 487, 0.03],
    [-262, 460, 0.14],
    [-242, 446, 0.078],
    [-264, 503, 0.12],
    [-227, 492, 0.25, 0.06],
    [-198, 498, 0.51, 0.23],
    [-172, 534, 0.42, 0.07],
    [-147, 518, 0.78, 0.39],
    [-130, 523, 0.51, 0.11],
    [-110, 461, 0.08],
    [-103, 466, 0],
  ]),
  sheet(0.75, 0.78, 0.85, [
    [-341, 684, 0],
    [-297, 671, 0.21],
    [-254, 631, 0.36, 0.03],
    [-234, 603, 0.85, 0.35],
    [-192, 506, 0.33, 0.15],
    [-175, 454, 0],
  ]),
  sheet(0.61, 0.83, 1.05, [
    [-269, 601, 0],
    [-205, 582, 0.14],
    [-176, 580, 0.31],
    [-126, 541, 0.36],
    [-90, 496, 0.42, 0.21],
    [-61, 436, 0.59, 0.39],
    [-47, 363, 0.49, 0.18],
    [-36, 331, 0.45, 0.05],
    [-8, 320, 0.47, 0.025],
    [7, 297, 0.3],
    [22, 265, 0.25],
    [24, 232, 0.12],
    [26, 200, 0],
  ]),
  // Distant fold above the valley
  sheet(1.08, 0.97, 0.36, [
    [-137, 713, 0],
    [-109, 653, 0.17],
    [-94, 609, 0.27],
    [-59, 571, 0.22],
    [-35, 477, 0.21],
    [-18, 431, 0.32, 0.1],
    [16, 389, 0.51, 0.26],
    [53, 420, 0.72, 0.38],
    [71, 402, 0.31],
    [73, 347, 0.15],
    [65, 302, 0],
  ]),
  sheet(0.98, 0.99, 0.58, [
    [-32, 672, 0],
    [-13, 590, 0.34, 0.59],
    [5, 555, 0.72, 0.61],
    [29, 525, 0.32, 0.09],
    [21, 489, 0.64, 0.52],
    [40, 488, 0.21],
    [81, 528, 0.29],
    [104, 486, 0.39, 0.14],
    [135, 488, 0.37],
    [171, 514, 0],
  ]),
  // Closest pair, rising towards the northeast
  sheet(0.82, 0.9, 0.81, [
    [53, 532, 0],
    [74, 419, 0.12],
    [111, 445, 0.43, 0.17],
    [101, 365, 0.48, 0.41],
    [91, 344, 0.35, 0.42],
    [84, 284, 0.46, 0.41],
    [88, 273, 0.32, 0.17],
    [97, 258, 0.49],
    [85, 234, 0.63, 0.17],
    [71, 232, 0.46, 0.14],
    [52, 241, 0.11],
    [41, 201, 0],
  ]),
  sheet(0.56, 0.69, 0.49, [
    [208, 478, 0],
    [175, 460, 0.3],
    [152, 431, 0.55, 0.14],
    [136, 391, 0.95, 0.58],
    [126, 345, 0.85, 0.47],
    [124, 300, 0.73, 0.22],
    [124, 263, 0.875, 0.14],
    [126, 217, 0.75, 0.035],
    [128, 198, 0.55, 0.01],
    [128, 181, 0.55],
    [127, 168, 0.56],
    [114, 151, 0.26],
    [90, 129, 0.06],
    [75, 117, 0],
  ]),
  sheet(1.25, 0.94, 0.18, [
    [-36, 593, 0],
    [29, 590, 0.22, 0.09],
    [108, 615, 0.48, 0.12],
    [153, 608, 0.53, 0.09],
    [214, 590, 0.4, 0.04],
    [242, 515, 0.37],
    [226, 452, 0],
  ]),
  sheet(0.85, 0.92, 0.62, [
    [240, 495, 0],
    [240, 421, 0.08],
    [281, 412, 0.47],
    [292, 383, 0.49],
    [320, 355, 0.41],
    [311, 323, 0.13],
    [352, 298, 0.05],
    [428, 308, 0.16],
    [472, 288, 0],
  ]),
  sheet(0.66, 0.77, 0.2, [
    [144, 268, 0],
    [137, 224, 0.16],
    [139, 208, 0.2],
    [142, 193, 0.215],
    [141, 180, 0.32],
    [127, 155, 0.18],
    [111, 135, 0],
  ]),
  // The broad base of the far fold disperses as it turns into the bay.
  sheet(1.96, 1.46, 0.11, [
    [-300, 865, 0],
    [-190, 788, 0.075],
    [-133, 742, 0.28],
    [-92, 701, 0.19],
    [-57, 735, 0.15],
    [-38, 690, 0.09],
    [-21, 621, 0.045],
    [2, 542, 0],
  ]),
  sheet(0.86, 1.18, 0.85, [
    [-294, 484, 0],
    [-230, 408, 0.072],
    [-206, 376, 0.04],
    [-220, 429, 0.036],
    [-210, 438, 0.061],
    [-184, 410, 0],
  ]),
  // A recessed fold catches the dark opening above the saddle. The
  // steep part is seen nearly end-on between the two larger curtains.
  sheet(0.64, 0.82, 0.84, [
    [-124, 732, 0],
    [-106, 714, 0.077],
    [-96, 656, 0.18, 0.04],
    [-79, 618, 0.08],
    [-69, 565, 0.13, 0.27],
    [-53, 537, 0.126, 0.24],
    [-46, 486, 0.069],
    [-57, 446, 0],
  ]),
  sheet(0.55, 0.92, 0.44, [
    [38, 446, 0],
    [55, 537, 0.07],
    [78, 553, 0.15, 0.12],
    [115, 548, 0.128, 0.2],
    [144, 553, 0.148, 0.18],
    [159, 520, 0.086],
    [216, 539, 0],
  ]),
]

// Diffuse higher altitude red/blue emission above the western folds.
const violet: EmissionPoint[][] = [
  [
    [-321, 590, 0],
    [-304, 596, 0.015],
    [-248, 539, 0.18],
    [-216, 525, 0.059],
    [-171, 515, 0.099],
    [-105, 436, 0],
  ],
  [
    [-127, 607, 0],
    [-84, 545, 0.048],
    [-41, 364, 0.048],
    [-21, 321, 0.034],
    [-3, 306, 0.012],
    [31, 305, 0],
  ],
  [
    [-38, 505, 0],
    [45, 361, 0.008],
    [102, 345, 0.041],
    [149, 338, 0.005],
    [200, 425, 0.027],
    [267, 492, 0.03],
    [321, 488, 0.031],
    [375, 415, 0],
  ],
]

const diffuse: EmissionPoint[][] = [
  [
    [-255, 402, 0],
    [-226, 418, 0.018],
    [-208, 433, 0.06],
    [-174, 471, 0.073],
    [-130, 486, 0.064],
    [-99, 554, 0.038],
    [-64, 686, 0.07],
    [11, 657, 0.099],
    [41, 522, 0.098],
    [58, 399, 0.109],
    [75, 346, 0.125],
    [123, 417, 0.145],
    [177, 460, 0.101],
    [228, 487, 0.087],
    [247, 401, 0.041],
    [284, 378, 0.032],
    [309, 312, 0],
  ],
  [
    [-54, 361, 0],
    [-25, 248, 0.015],
    [-1, 236, 0.033],
    [25, 203, 0.039],
    [50, 211, 0.023],
    [77, 226, 0.031],
    [99, 231, 0.004],
    [107, 205, 0.004],
    [122, 199, 0.027],
    [137, 183, 0.055],
    [142, 159, 0],
  ],
]

const earthRadius = 6371
// Shared between the CPU sampler and the vertex shader's compile-time defines.
const emission = { HALO: 0, CURTAIN: 1, FILAMENT: 2, VIOLET: 3, HAZE: 4, NITROGEN: 5 } as const

// In a vertical slice the lower boundary is sharply defined, while oxygen
// continues radiating at progressively greater altitude. Resolve a diffuse
// component, the folded sheet and individual narrow magnetic filaments.
//    cross-field σ, lower σ, upper σ (km), share, phase mode
type Phase = (typeof emission)[keyof typeof emission]
type Layer = [radius: number, lower: number, upper: number, fraction: number, mode: Phase]
const profiles: Layer[] = [
  [21, 22, 40, 0.235, emission.HALO],
  [5.15, 4.35, 13.2, 0.51, emission.CURTAIN],
  [0.865, 3.92, 22, 0.219, emission.FILAMENT],
  [2.6, 3.0, 6, 0.24, emission.NITROGEN],
]
const upperProfile: Layer[] = [
  [29, 37, 58, 0.66, emission.VIOLET],
  [7, 29, 56, 0.23, emission.VIOLET],
  [2.4, 28, 60, 0.16, emission.VIOLET],
]

function magneticTubes(quality: number) {
  const geometry = new InstancedBufferGeometry()
  // Cut the cross section off at 2.73 σ. An octagonal support reduces
  // transparent overdraw in both the main and reflected views.
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(
      [
        0, -2.96, 0, -2.1, -2.1, 0, 2.1, -2.1, 0, -2.96, 0, 0, 2.96, 0, 0, -2.1, 2.1, 0, 2.1, 2.1, 0, 0, 2.96,
        0,
      ],
      3,
    ),
  )
  geometry.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5, 4, 6, 5, 5, 6, 7])
  const base: number[] = [],
    normal: number[] = [],
    profile: number[] = []
  const p = new Vector3(),
    tangent = new Vector3()
  const widthFactor = [1.7, 1.16, 1][quality]
  const spacing = [1.32, 1.18, 1.02][quality]

  function addArc(
    points: readonly EmissionPoint[],
    layers: readonly Layer[],
    phase: number,
    shell: number,
    { spread = 1, height = 1, filaments = 1 } = {},
  ) {
    const curve = new CatmullRomCurve3(points.map(([e, n, flux]) => new Vector3(e, flux, -n)))
    const length = curve.getLength()
    for (const [radius, lower, upper, fraction, mode] of layers) {
      let share = fraction
      if (mode === emission.FILAMENT) share *= filaments
      if (mode === emission.CURTAIN) share += 0.13 * (1 - filaments)
      const broad = mode === emission.HALO || mode === emission.VIOLET
      const sigma = radius * spread * (broad ? 1 : widthFactor)
      const count = Math.ceil(length / (spacing * sigma * (radius > 3 ? 1.17 : 1)))
      const ds = length / count
      for (let i = 0; i < count; i++) {
        const u = (i + 0.5) / count
        curve.getPointAt(u, p)
        curve.getTangentAt(u, tangent)
        const y = Math.sqrt(shell * shell - p.x * p.x - p.z * p.z) - earthRadius
        const incidence = Math.abs(p.z * tangent.x - p.x * tangent.z) / Math.hypot(p.x, p.z)
        // Account for an arc seen nearly end-on, retaining a small boost
        // where several rays line up. Normalize by projected kernel width.
        const weight = (ds * Math.hypot(incidence, 0.218)) / (2.5066 * sigma)
        const t = curve.getUtoTmapping(u) * (points.length - 1)
        const j = Math.floor(t)
        const edge = (points[j][3] ?? 0) * (1 - (t - j)) + (points[j + 1][3] ?? 0) * (t - j)
        if (mode === emission.NITROGEN && edge < 0.008) continue
        // A fold viewed along the sheet integrates over more lines of
        // force. A wider footprint avoids razor-thin, over-bright seams.
        const smear = 1 + (mode === emission.FILAMENT ? 0.73 : 0.08) * (1 - incidence) ** 3
        base.push(p.x, y, p.z, (Math.max(0, p.y) * share * weight) / smear)
        normal.push(-tangent.z, tangent.x, u * length + phase, mode)
        profile.push(sigma * smear, lower * height, upper * height, edge)
      }
    }
  }
  arcs.forEach((arc, i) => addArc(arc.points, profiles, i * 401.7, earthRadius + 110, arc))
  violet.forEach((arc, i) => addArc(arc, upperProfile, i * 214.6, earthRadius + 173))
  diffuse.forEach((arc, i) => {
    addArc(arc, [[36, 31, 41, i ? 0.56 : 0.69, emission.HAZE]], i * 345.2, earthRadius + 110)
  })
  geometry.setAttribute('foot', new InstancedBufferAttribute(new Float32Array(base), 4))
  geometry.setAttribute('across', new InstancedBufferAttribute(new Float32Array(normal), 4))
  geometry.setAttribute('widths', new InstancedBufferAttribute(new Float32Array(profile), 4))
  geometry.instanceCount = base.length / 4
  return geometry
}

const vertexShader = /* glsl */ `
  uniform float time;
  uniform float glow;
  attribute vec4 foot;
  attribute vec4 across;
  attribute vec4 widths;
  varying vec2 offset;
  varying vec3 intensity;
  varying vec3 fade;
  varying float rim;

  float charge(float x) {
    vec2 p = fract((floor(x) + vec2(0.,1.)) * .1031);
    p *= p + 33.33;
    p = fract(2. * p * p);
    return mix(p.x, p.y, smoothstep(0., 1., fract(x))) * 2. - 1.;
  }

  void main() {
    float s = across.z;
    float t = time;
    int mode = int(across.w);
    // Slower drift of the entire current sheet, with faster counter-travelling
    // waves along its length. Material features move through the field.
    float swell = sin(s * .0181 + t * .102 + .69 * sin(.027 * s - t * .066));
    float fold = sin(.083 * s - t * .158 + 1.1 * sin(.032 * s + t * .092));
    float ripple = sin(.207 * s + t * .32 + 1.4 * fold);
    // Integrate a broad current across the sheet. The two packets have
    // separate drift speeds. Both start at their fitted footpoint positions.
    float front=.014*s-.113*t;
    float shear=6.9*(sin(front)-sin(.014*s))+2.6*(sin(.041*s+.192*t)-sin(.041*s));
    float drift = 4.6 * swell + 1.75 * fold + .61 * ripple + shear;
    vec3 p = foot.xyz;
    float extent = smoothstep(200., 440., -p.z);
    p.xz += across.xy * drift * (.37 + .63 * extent);
    p.x += 2.2 * sin(.006 * s + .078 * t);
    p.y += (1.6 * fold + .59 * ripple + .7 * swell) * (.28 + .72 * extent);
    float phase = s + 1.7 * t + 1.22 * ripple + 3.0 * fold + .43*shear;
    float pulse = .71 * charge(.067 * phase) + .41 * charge(.21 * phase - .43 * t);
    float fine = charge(.52 * phase - .16 * t);
    // The lower edge has both travelling folds and finer structure
    // advected along the sheet. Neither is locked to a screen coordinate.
    float curl = charge(.046*s+.27*fold-.076*t);
    float fringe = charge(.138*phase+.28*curl+.074*t);
    p.xz += across.xy*(1.6*curl+.59*fringe);
    p.y += 1.43*curl+.82*fringe;
    // Faster modulations travel ALONG the curtain, independent of the
    // motion of the supporting field. The upper diffuse halo responds less.
    float packet=.185*(sin(.038*s-.197*t+.54*swell)-sin(.038*s+.54*swell))
                  +.113*(sin(.016*s+.136*t)-sin(.016*s));
    float activity=1.+packet*((mode==HALO||mode==HAZE||mode==VIOLET)?.43:1.);
    float energy = (1.0 + .078 * swell + .09 * fold) * (.54 + glow * .71) * activity;
    p.y -= 3.9*packet;
    if (mode == CURTAIN) {
      energy *= 1.02 + .39 * pulse + .114*fringe;
      p.y += 2.4 * pulse + .75 * fine;
    }
    if (mode == FILAMENT) {
      float burst = .96 + .73 * charge(.021 * s + t * .085 + .28 * swell) + .33 * fold;
      energy *= max(.08, burst) * max(.07, .96 + 1.12 * pulse + 1.35 * fine+.40*fringe);
      p.y += .95 * swell + 3.2 * pulse + 1.25 * fine;
    }
    if (mode == VIOLET) {
      energy *= 1.0 + .46 * pulse + .14 * fine;
      p.y += 6.5 * fold;
    }
    if (mode == NITROGEN) {
      // More energetic electrons penetrate lower, producing a short-lived
      // blue and red fringe beneath selected bright folds.
      p.y -= 4.5 + 1.7 * fold + 2.3 * pulse;
      p.xz += across.xy * (1.1 * ripple + 1.75 * pulse);
      energy *= smoothstep(.0, .50, widths.w) * (.9 + .65 * pulse + .21 * fold);
    }

    // A ray runs along the local magnetic field. Its transverse direction
    // is perpendicular to the sightline; this integrates the optically thin
    // Gaussian cross section analytically instead of stepping through it.
    vec3 field = normalize(vec3(.102-.00014*p.x+.006*curl, 1.0, -.159+.00014*p.z));
    vec3 side = normalize(cross(p, field));
    float height = position.y < 0.0 ? widths.y : widths.z * (1.0 + (mode == FILAMENT ? .35 : .11) * pulse);
    vec3 ray = p + side * (position.x * widths.x) + field * (position.y * height);
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * ray, 1.0);
    gl_Position = clip.xyww;
    offset = position.xy;

    float low = 1.0 - smoothstep(.12, .31, normalize(p).y);
    vec3 base = vec3(.002 + .321 * low, 1.0, .193 - .182 * low);
    vec3 top = vec3(.002 + .098 * low, 1.0, .193 - .138 * low);
    if (mode == VIOLET) {
      float red = smoothstep(-235., -155., p.x) * (1. - smoothstep(-143., -86., p.x));
      base = vec3(1. + .14 * red, .17, .99 - .39 * red);
      top = vec3(.54, .11, 1.34);
    }
    if (mode == HAZE) {
      base = vec3(.19, 1., .37);
      top = vec3(.083, 1., .43);
    }
    if (mode == NITROGEN) {
      base = vec3(1., .18 + .39 * smoothstep(10., 55., abs(p.x)), .53);
      top = vec3(.45, 1., .33);
    }
    intensity = base * (energy * foot.w);
    fade = (top - base) * (energy * foot.w);
    rim = mode == NITROGEN ? 0. : widths.w * (energy * foot.w);
  }
`

const fragmentShader = /* glsl */ `
  varying vec2 offset;
  varying vec3 intensity;
  varying vec3 fade;
  varying float rim;
  void main() {
    float k = max(0., exp2(-.7213475 * dot(offset, offset)) - .024) * 1.105;
    vec3 radiance = intensity + fade * smoothstep(-.15, 1.05, offset.y);
    float dy = offset.y + .32;
    radiance += vec3(1.05, .055, .65) * (rim * exp2(-1.15 * dy * dy));
    gl_FragColor = vec4(k * radiance, 1.);
  }
`

export function createCurtains(uniforms: { time: IUniform<number>; glow: IUniform<number> }) {
  const material = new ShaderMaterial({
    name: 'Magnetic field emission',
    vertexShader,
    fragmentShader,
    uniforms,
    defines: emission,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  })
  const mesh = new Mesh(magneticTubes(2), material)
  mesh.name = 'Aurora · folded curtains'
  mesh.frustumCulled = false
  mesh.renderOrder = -900
  let current = 2
  return {
    mesh,
    setQuality(level: number) {
      if (current === level) return
      const previous = mesh.geometry
      mesh.geometry = magneticTubes(level)
      previous.dispose()
      current = level
    },
  }
}
