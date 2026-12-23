import {
  type Texture,
  type LoadingManager,
  type MeshPhysicalMaterialParameters,
  type ColorRepresentation,
  TextureLoader,
  RepeatWrapping,
  ClampToEdgeWrapping,
  SRGBColorSpace,
  NoColorSpace,
  MeshPhysicalMaterial,
  ShaderChunk,
  Vector2,
  DoubleSide,
} from 'three'
import { twistNormal } from './yarn.ts'

// The albedo covers the entire scarf. Microgeometry repeats every 64 courses.
export const textureFiles = Object.freeze([
  'front-color.png',
  'front-normal.png',
  'front-orm.png',
  'back-color.png',
  'back-normal.png',
  'back-orm.png',
] as const)

type ImageName = (typeof textureFiles)[number]
export type WoolMaps = Partial<Record<ImageName, Texture>>
export type YarnColors = { s?: ColorRepresentation; b?: ColorRepresentation }
export interface WoolOptions {
  urls?: Partial<Record<ImageName, string | URL>>
  textureBase?: string | URL
  manager?: LoadingManager
  anisotropy?: number
  grazingLight?: boolean
  normalStrength?: number
  colors?: YarnColors
}
const defaultImage = {
  'front-color.png': () => new URL('../textures/front-color.png', import.meta.url),
  'front-normal.png': () => new URL('../textures/front-normal.png', import.meta.url),
  'front-orm.png': () => new URL('../textures/front-orm.png', import.meta.url),
  'back-color.png': () => new URL('../textures/back-color.png', import.meta.url),
  'back-normal.png': () => new URL('../textures/back-normal.png', import.meta.url),
  'back-orm.png': () => new URL('../textures/back-orm.png', import.meta.url),
}

export async function loadWool({ urls = {}, textureBase, manager, anisotropy = 8 }: WoolOptions = {}) {
  const loader = new TextureLoader(manager)
  const results = await Promise.allSettled(
    textureFiles.map(async (name) => {
      const src =
        urls[name] ??
        (textureBase == null ? defaultImage[name]().href : String(textureBase).replace(/\/?$/, '/') + name)
      const t = await loader.loadAsync(String(src))
      const albedo = name.endsWith('-color.png')
      t.name = name
      t.flipY = true
      t.colorSpace = albedo ? SRGBColorSpace : NoColorSpace
      t.wrapS = ClampToEdgeWrapping
      t.wrapT = albedo ? ClampToEdgeWrapping : RepeatWrapping
      t.repeat.set(1, albedo ? 1 : 14)
      t.anisotropy = Math.max(1, Math.min(16, anisotropy))
      return t
    }),
  )
  const textures: WoolMaps = {}
  for (const [j, entry] of results.entries()) {
    if (entry.status === 'rejected') {
      for (const other of results) if (other.status === 'fulfilled') other.value.dispose()
      throw new Error('Cannot load scarf texture ' + textureFiles[j], { cause: entry.reason })
    }
    textures[textureFiles[j]] = entry.value
  }
  return textures
}

// Extra grazing-angle scattering from fine fibres. directLight.color already carries
// shadow visibility, distance decay and light intensity. No ambient or emissive rim.
const hook = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );'
const grazing = `
  float woolView = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
  float woolEdge = woolView * woolView * woolView;
  float woolFacing = dot(geometryNormal, directLight.direction);
  float woolOpposite = max(0.0, dot(-directLight.direction, geometryViewDir));
  float woolWrap = smoothstep(-0.65, 0.12, woolFacing) * (1.0 - dotNL);
  vec3 woolTint = sqrt(max(material.diffuseColor,vec3(0.0001)));
  vec3 woolScatter = 0.27 * woolEdge * woolTint * (
    0.49 * woolWrap + 0.51 * woolOpposite * woolOpposite
  );
  reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * woolScatter;
`
const chunk = ShaderChunk.lights_physical_pars_fragment
// The small tapered triangles are sparse fibres, not a solid cloth surface.
// Light directed toward the viewer may scatter along the fibre even when the
// triangle faces away. Use the same shadowed irradiance as the base shading.
export function lightLooseFibers(material: MeshPhysicalMaterial) {
  if (!chunk?.includes(hook)) return
  const scatter = `
    float backLight = max(0., dot(-directLight.direction, geometryViewDir));
    vec3 fibreTint = sqrt(max(vec3(.0001), material.diffuseColor));
    reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI *
      fibreTint * (.12 * backLight * backLight) * (1. - dotNL);
  `
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      chunk.replace(hook, hook + scatter),
    )
  }
  material.customProgramCacheKey = () => 'scarf-fibre-transmission-1'
}
function fiberResponse(material: MeshPhysicalMaterial) {
  // Different Three revisions and WebGPU keep the built-in Charlie sheen as fallback.
  if (!chunk?.includes(hook)) return material
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', chunk.replace(hook, hook + grazing))
      .replace(
        '#include <lights_physical_fragment>',
        `
        #include <lights_physical_fragment>
        #ifdef USE_SHEEN
          material.sheenColor *= mix(vec3(1.), sqrt(max(diffuseColor.rgb, vec3(0.00001))), 0.69);
        #endif
      `,
      )
      .replace(
        '#include <aomap_fragment>',
        `
        #include <aomap_fragment>
        #ifdef USE_AOMAP
          reflectedLight.directDiffuse *= mix(1.0, ambientOcclusion, 0.43);
        #endif
      `,
      )
  }
  material.customProgramCacheKey = () => 'scarf-grazing-1'
  return material
}

export const woolDefaults = Object.freeze({
  roughness: 1.0,
  metalness: 0,
  specularIntensity: 0.38,
  sheen: 0.52,
  sheenRoughness: 0.79,
  sheenColor: 0xffead2,
  diffuseRoughness: 0.72,
})

export function woolMaterials(
  textures: WoolMaps = {},
  { grazingLight = true, normalStrength = 0.9, colors = {} }: WoolOptions = {},
) {
  const make = (overrides: MeshPhysicalMaterialParameters) => {
    const m = new MeshPhysicalMaterial({ ...woolDefaults, ...overrides })
    return grazingLight ? fiberResponse(m) : m
  }
  const panel = (side: 'front' | 'back') => {
    const orm = textures[`${side}-orm.png`] ?? null
    return make({
      name: 'Wool · ' + side,
      shadowSide: DoubleSide,
      map: textures[`${side}-color.png`] ?? null,
      normalMap: textures[`${side}-normal.png`] ?? null,
      normalScale: new Vector2(normalStrength, normalStrength),
      roughnessMap: orm,
      aoMap: orm,
      aoMapIntensity: 0.92,
    })
  }
  function knottedYarn() {
    const normalMap = twistNormal()
    const yarn = make({
      name: 'Wool · knotted yarn',
      vertexColors: true,
      roughness: 0.94,
      sheen: 0.48,
      normalMap,
      normalScale: new Vector2(0.86, 0.86),
    })
    return Object.assign(yarn, { normalMap })
  }
  return {
    front: panel('front'),
    back: panel('back'),
    edge: make({
      name: 'Wool · bound hem',
      shadowSide: DoubleSide,
      color: textures['front-color.png'] ? 0xffffff : (colors.b ?? 0x924826),
      map: textures['front-color.png'] ?? null,
      normalMap: textures['front-normal.png'] ?? null,
      normalScale: new Vector2(0.65, 0.65),
      roughness: 0.95,
    }),
    fringe: knottedYarn(),
  }
}
