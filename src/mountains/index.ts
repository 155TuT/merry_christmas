import {
  Color,
  Data3DTexture,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RepeatWrapping,
  ShaderMaterial,
} from 'three'
import { ridges, joints, type RangeName } from './profiles.ts'
import { buildTerrain } from './terrain.ts'

// The wind-scoured central horn and hanging snowfields are separated in
// depth. Each mass has a full front, crest, lee slope and submerged skirt.
// Grid, headwall falloff, sweep (deg), stratum dip, relief, snow retention
// threshold, and local diffuse irradiance on snow and exposed rock.
type RangeSpec = [
  ridge: RangeName,
  columns: number,
  rows: number,
  power: number,
  sweep: number,
  dip: number,
  reliefScale: number,
  threshold: number,
  snow: number,
  rock: number,
]
const ranges: RangeSpec[] = [
  ['central', 384, 168, 1.47, -2.3, 1.13, 0.94, 0.72, 0x505b63, 0x0d090b],
  ['villageBluff', 320, 116, 2.24, 0.47, 0.74, 0.59, 0.5, 0x4b5658, 0x0e1010],
  ['eastHead', 280, 108, 1.68, -1.79, 0.48, 0.76, 0.62, 0x434e5c, 0x060a12],
  ['westCliff', 400, 156, 1.55, 3.1, -0.77, 0.92, 0.49, 0x456861, 0x04110d],
  ['eastCliff', 432, 148, 1.4, -2.66, 0.37, 0.84, 0.5, 0x2c4654, 0x020711],
  ['plateau', 440, 144, 1.38, 2.32, -0.29, 0.99, 0.45, 0x32545b, 0x081720],
  ['westIce', 448, 136, 1.49, -1.67, -0.73, 1.0, 0.44, 0x4c5e5c, 0x192828],
  ['westCol', 224, 104, 1.36, 2.29, -0.53, 0.92, 0.48, 0x446964, 0x0a2124],
  ['valleyFront', 336, 108, 1.42, 1.39, 0.67, 0.94, 0.44, 0x3d6063, 0x0c2328],
  ['outerEast', 288, 92, 1.46, 0.33, 0.52, 1.16, 0.6, 0x304d59, 0x07141e],
  ['outerWest', 256, 88, 1.48, -0.33, -0.48, 1.19, 0.56, 0x465959, 0x0d171f],
  ['valley', 240, 84, 1.48, 0.96, 0.43, 1.12, 0.59, 0x496061, 0x1b3233],
]

function weatherMap() {
  const data = new Uint8Array(64 * 64 * 64 * 4)
  for (let i = 0, s = 1898; i < data.length; ++i) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    data[i] = s >>> 24
  }
  const map = new Data3DTexture(data, 64, 64, 64)
  map.generateMipmaps = true
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.wrapS = map.wrapT = map.wrapR = RepeatWrapping
  map.needsUpdate = true
  return map
}

const vertexShader = /* glsl */ `
  attribute vec4 weather;
  attribute float shelter;
  varying float vShelter;
  varying vec4 vWeather;
  varying vec3 vPosition;
  #include <clipping_planes_pars_vertex>
  void main() {
    vWeather = weather;
    vShelter = shelter;
    vPosition = (modelMatrix * vec4(position, 1.0)).xyz;
    vec4 mvPosition = viewMatrix * vec4(vPosition, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }`

const fragmentShader = /* glsl */ `
  varying vec4 vWeather;
  varying float vShelter;
  varying vec3 vPosition;
  uniform highp sampler3D uField;
  uniform float uThreshold, uDip, uGlow, uCavity;
  uniform vec3 uSnow, uRock;
  #include <clipping_planes_pars_fragment>
  void main() {
    #include <clipping_planes_fragment>
    vec3 normal = normalize(vWeather.xyz);
    vec3 p = vPosition;
    float hollow = vWeather.w;
    // World-locked mineral bands, exposed ledges, and fine blown snow.
    vec3 broad = texture(uField, p / (64.0 * 43.0)).xyz - .5;
    vec3 bed = vec3(p.x, p.y - uDip * p.x, p.z) + 26.0 * broad;
    vec3 strata = texture(uField, bed / (64.0 * vec3(15., 7., 18.))).rgb - .5;
    vec3 grain = texture(uField, p / (64.0 * 3.4)).rgb - .5;
    vec3 chips = texture(uField, p / (64.0 * 1.45)).rgb - .5;
    float deposition = .63 * broad.x + .77 * strata.y + .77 * grain.z + .62 * chips.x;
    float drift = .13 * (1.0 - smoothstep(32., 142., p.y));
    // Keep the unresolved slope variation when vertex normals diverge.
    // Re-normalizing for deposition would whiten a coarser LOD.
    float support = mix(normal.y, vWeather.y, .67) + .34 * hollow + deposition + drift + .53 * vShelter;
    float snow = smoothstep(uThreshold - .16, uThreshold + .16, support);
    // Two intersecting systems of tilted joints. Small ledges hold thin
    // deposits even where the bare face is too steep for a snow blanket.
    vec3 slab = p + 17.0 * broad + 4.8 * strata + 2.1 * grain;
    vec3 first = vec3(slab.x, slab.y - uDip * slab.x, slab.z);
    vec3 second = vec3(slab.x, slab.y + 1.3 * uDip * slab.x, slab.z);
    float f1 = texture(uField, first / (64.0 * vec3(135., 38., 134.))).a - .5;
    float f2 = texture(uField, second / (64.0 * vec3(185., 65., 180.))).b - .5;
    float cracks = 1.0 - smoothstep(.008, .040, min(abs(f1), abs(f2) * 2.15));
    float ledge = clamp(.53 + .66 * strata.x + 1.1 * grain.x + .92 * chips.y, 0.0, 1.0);
    snow = mix(snow, 1.0, cracks * ledge * .65);
    snow += (1.0 - snow) * .29 * smoothstep(-.06, .48, grain.y + .56 * strata.z + .24 * broad.y + .68 * chips.z);
    snow *= smoothstep(-.2, 9.0, p.y + 8.0 * grain.y - 12.0 * broad.y);
    float sky = clamp(.62 + .35 * normal.y + .16 * normal.x, .21, 1.06);
    float crest = smoothstep(110., 425., p.y);
    float scatter = (.18 + .06 * crest) * smoothstep(.1, .98, normal.y);
    float occlusion = 1.0 - .31 * max(0.0, hollow);
    float fissure = .47 * strata.x + .38 * grain.x + .28 * broad.y;
    vec3 rock = uRock * (sky + .25 + fissure);
    vec3 powder = uSnow * (sky + scatter + .23 * broad.z + .21 * grain.y);
    vec3 color = mix(rock, powder, snow) * occlusion * uCavity;
    // Reflected light from the village under the western bluff.
    vec3 town = p - vec3(-956., 7., -1475.);
    float bounce = 1.0 / (1.0 + dot(town, town) / 67200.);
    color += vec3(.221, .114, .057) * bounce * (.045 + .95 * snow);
    // Low, green light catches the east-facing rim of an otherwise blue
    // night massif. The fill varies with the same auroral energy as the sea.
    float rim = max(0.0, dot(normal, vec3(.73, .48, -.49)));
    color += vec3(.009, .085, .038) * uGlow * rim * (.08 + .68 * snow);
    color *= 1.0 + (uGlow - .65) * vec3(.25, .56, .32);
    // The spray-darkened rock picks up green light reflected from the fjord.
    float wet = 1.0 - smoothstep(.0, 8.6, p.y + 8.0 * grain.y - 12.0 * broad.y);
    color += vec3(.007, .024, .023) * wet * (1.0 - snow) * (.53 + .7 * uGlow + .52 * grain.x);
    float mist = 1.0 - exp(-.000024 * length(cameraPosition - p));
    color = mix(color, vec3(.012, .034, .048), mist);
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }`

export function createMountains() {
  const group = new Group()
  group.name = 'Fjord • glacial ranges'
  const uGlow = { value: 0.65 },
    uField = { value: weatherMap() },
    uCavity = { value: 1 }
  const levels = ranges.map(
    ([name, columns, rows, power, sweep, dip, reliefScale, threshold, snow, rock], i) => {
      const terrain = buildTerrain({
        profile: ridges[name],
        joints: joints[name],
        columns,
        rows,
        seed: 37 + i * 19,
        power,
        sweep,
        dip,
        reliefScale,
      })
      const material = new ShaderMaterial({
        vertexShader,
        fragmentShader,
        toneMapped: false,
        uniforms: {
          uGlow,
          uField,
          uCavity,
          uDip: { value: dip },
          uThreshold: { value: threshold },
          uSnow: { value: new Color(snow) },
          uRock: { value: new Color(rock) },
        },
      })
      const mesh = new Mesh(terrain.geometry, material)
      mesh.name = 'Fjord • ' + name
      group.add(mesh)
      return { ...terrain, material }
    },
  )
  function setQuality(level: number) {
    // Account for sub-grid self-shadowing lost to decimation. Calibrated
    // against the full-resolution diffuse response in the reference view.
    uCavity.value = [0.77, 0.895, 1][level]
    for (const { geometry, ranges } of levels) {
      const { start, count } = ranges[level]
      geometry.setDrawRange(start, count)
    }
  }
  function update(_time: number, glow = 0.65) {
    uGlow.value = glow
  }
  function dispose() {
    uField.value.dispose()
    for (const { geometry, material } of levels) {
      geometry.dispose()
      material.dispose()
    }
  }
  return { group, setQuality, update, dispose }
}
