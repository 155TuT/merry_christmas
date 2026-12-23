import * as T from 'three'

// Branch displacement is evaluated in the tree's rest frame, independent
// of any world transform. One expression drives colour, depth and distance.
const motion = `
uniform vec2 firFlow;
uniform float firTime;
#ifdef FIR_FLEX
  attribute vec4 aFlex;
#endif
vec3 swayAt(vec3 p) {
  vec3 q = p;
  float h = smoothstep(0.32,2.19,q.y);
  float height = min(q.y,2.19);
  float gust = 0.72 + .20*sin(1.74*firTime-1.23*height) + .12*sin(3.07*firTime+.8*height);
  vec2 drift = firFlow*(.013*h*gust);
  float extension = length(q.xz);
  float tip = extension * smoothstep(.39,.62,p.y)*(1.0-smoothstep(2.07,2.20,q.y));
  float phase = dot(q,vec3(4.81,-5.44,-3.96)) + 2.04*firTime;
  float swing = .48 + .54*sin(phase) + .23*sin(2.65*phase + 8.*q.x);
  drift += firFlow*(.035*tip*swing);
  float bob = -.019 * dot(q.xz,firFlow) * tip * (.6+.5*cos(phase+.22));
  return vec3(drift.x,bob,drift.y);
}
#ifdef FIR_FLEX
vec3 swingVector(vec3 delta) {
  float speed = length(firFlow);
  vec2 dir = firFlow / max(speed,.001);
  float phase = dot(aFlex.xyz,vec3(27.,7.,-9.));
  float wave = sin(4.34*firTime+phase)+.36*sin(7.61*firTime+phase*.85);
  float angle = min(speed,2.8)*aFlex.w*(.105+.092*wave);
  #ifdef FIR_PENDANT
    angle *= -1.;
  #endif
  vec3 axis = vec3(dir.y,0.,-dir.x);
  float s = sin(angle), c = cos(angle);
  return delta*c + cross(axis,delta)*s + axis*(dot(axis,delta)*(1.-c));
}
#endif
`
const bend = `
#include <begin_vertex>
#ifdef FIR_FLEX
  transformed = aFlex.xyz+swayAt(aFlex.xyz)+swingVector(transformed-aFlex.xyz);
#elif defined(USE_INSTANCING)
  vec3 centre = (instanceMatrix * vec4(transformed,1.)).xyz;
  vec3 offset = swayAt(centre);
  mat3 basis = mat3(instanceMatrix);
  // Instances are TRS, with no shear. The scaled transpose is their inverse.
  vec3 length2 = vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
  transformed += (offset*basis)/max(length2,vec3(.000001));
#else
  transformed += swayAt(transformed);
#endif
`
const hook = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );'
const physical = T.ShaderChunk.lights_physical_pars_fragment
const scatter = `
  // Use incident irradiance *after* inverse-square falloff and visibility.
  float nr = dot(geometryNormal,directLight.direction);
  float forward = max(0.,dot(-directLight.direction,geometryViewDir));
  float back = max(0.,-nr);
  float nv = 1. - saturate(dot(geometryNormal,geometryViewDir));
  float rim = nv*nv*nv * smoothstep(-.88,.06,nr)*(1.-dotNL);
  vec3 dye = max(material.diffuseColor,vec3(.0002));
  vec3 tint = mix(dye,sqrt(dye),.45);
  vec3 scatterThrough = tint * (back*(.44+.80*forward*forward) + rim*.32);
  FIR_TISSUE
  reflectedLight.directDiffuse += FIR_SCATTER * directLight.color * RECIPROCAL_PI * scatterThrough;
`
// Eight tiles in ginkgo-surface.ts. Each v coordinate runs from the bound
// leaf base to the outer margin. Dried edges and tissue between veins admit
// more light, while the veins, brown spots and base attenuate transmission.
type WindUniforms = { time: T.IUniform<number>; wind: T.IUniform<T.Vector2> }
const tissue: Record<string, string> = {
  ginkgo: `
    #ifdef USE_MAP
      vec2 fan=fract(vMapUv * vec2(4.,2.));
      float distal=smoothstep(.04,.975,fan.y);
      float fringe=smoothstep(.878,.977,fan.y)+
        .54*smoothstep(.39,.484,abs(fan.x-.5))*distal;
      float clearArea=.54+.46*smoothstep(.08,.64,dye.g);
      float thickness=.31+.36*distal+.27*fringe;
      scatterThrough *= thickness*clearArea*vec3(1.,.94,.69);
      scatterThrough += tint*(.24*fringe+.075*rim)*smoothstep(-.30,.55,nr)*(1.-dotNL*.74);
    #endif`,
  needle: `
    #ifdef USE_MAP
      float edge=smoothstep(.22,.468,abs(fract(2.*vMapUv.x)-.5));
      scatterThrough *= (.70+.38*edge)*(.82+.18*vMapUv.y);
      scatterThrough += tint*edge*rim*.15;
    #endif`,
}
const gain: Record<string, number> = {
  ginkgo: 0.59,
  needle: 0.3,
  grass: 0.52,
  straw: 0.24,
  velvet: 0.11,
  cotton: 0.17,
}
function modify(
  material: T.Material,
  uniforms: WindUniforms,
  code: string,
  tag: string,
  translucency: boolean,
  wind: boolean,
) {
  const m = material
  const light = translucency && physical?.includes(hook) ? gain[tag] || 0 : 0
  m.onBeforeCompile = (shader) => {
    if (wind) {
      shader.uniforms.firTime = uniforms.time
      shader.uniforms.firFlow = uniforms.wind
      let vert = code + motion + shader.vertexShader
      if (code)
        vert = vert.replace(
          '#include <beginnormal_vertex>',
          '#include <beginnormal_vertex>\nobjectNormal=swingVector(objectNormal);',
        )
      shader.vertexShader = vert.replace('#include <begin_vertex>', bend)
    }
    if (light) {
      const extra = scatter.replace('FIR_SCATTER', light.toFixed(3)).replace('FIR_TISSUE', tissue[tag] || '')
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_pars_fragment>',
        physical.replace(hook, hook + extra),
      )
    }
  }
  m.customProgramCacheKey = () => ['fir-3', code, light, wind, tissue[tag] ? tag : ''].join('/')
  return m
}
export function responses(meshes: readonly T.Object3D[], { windMotion = true, translucency = true } = {}) {
  const uniforms = { time: { value: 0 }, wind: { value: new T.Vector2() } }
  const variants = new Map<string, T.Material>(),
    materials = new Set<T.Material>()
  const depthBatch = new Map<string, { depth: T.MeshDepthMaterial; range: T.MeshDistanceMaterial }>()
  for (const mesh of meshes) {
    if (mesh.userData.rigid || !(mesh instanceof T.Mesh || mesh instanceof T.Points)) continue
    const kind: string = mesh.userData.botanical || ''
    let code = mesh.geometry.getAttribute('aFlex') ? '#define FIR_FLEX\n' : ''
    if (code && /^abies-(cone|bell|bow|straw)-/.test(mesh.name)) code += '#define FIR_PENDANT\n'
    const key = mesh.material.uuid + code
    if (!variants.has(key)) {
      const copy = materials.has(mesh.material) ? mesh.material.clone() : mesh.material
      materials.add(mesh.material)
      variants.set(key, modify(copy, uniforms, code, kind, translucency, windMotion))
    }
    mesh.material = variants.get(key)!
    if (windMotion && mesh.castShadow) {
      // Keep distinct cutouts and opaque materials out of the same shadow
      // material. The renderer copies map/alphaTest from the visible mesh.
      if (!depthBatch.has(key)) {
        const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking })
        const range = new T.MeshDistanceMaterial()
        for (const mat of [depth, range]) modify(mat, uniforms, code, '', false, true)
        depthBatch.set(key, { depth, range })
      }
      const { depth, range } = depthBatch.get(key)!
      mesh.customDepthMaterial = depth
      mesh.customDistanceMaterial = range
    }
    // Frustum culling needs to allow for motion outside the static bounds.
    const obj: T.InstancedMesh | T.BufferGeometry = mesh instanceof T.InstancedMesh ? mesh : mesh.geometry
    if (!obj.boundingSphere) obj.computeBoundingSphere()
    obj.boundingSphere!.radius += 0.135
  }
  return uniforms
}
