import { BufferAttribute, BufferGeometry, Group, Matrix3, Points, ShaderMaterial, Vector3 } from 'three'
import { responses } from '../../assets/abies/runtime/response.ts'
import { randomSource } from '../field.ts'
import { windAt, driftAt } from './wind.ts'
import { snowLights, snowfallLight } from './snowlight.ts'
import type { Coast } from '../coast/index.ts'
import type { Harbour } from '../harbour/index.ts'
import type { Christmas } from '../christmas/index.ts'

const count = 21024
const span = new Vector3(82, 16, 46),
  low = new Vector3(-41, 0, -43)
const tau = Math.PI * 2

// Terminal speeds (m/s) for aggregates with different mass/area ratios.
// Use bands so the integral of the air velocity can be evaluated in double
// precision and wrapped before upload, including after a long time seek.
const bands = Array.from({ length: 12 }, (_, i) => {
  const k = (i + 0.5) / 12
  return { lag: 0.068 + 0.181 * k, sink: 0.57 + 0.65 * k, carry: 0.991 - 0.132 * k }
})

function updateDrift(t: number, travel: Vector3[], speed: Vector3[]) {
  for (let i = 0; i < bands.length; i++) {
    const { lag, sink, carry } = bands[i]
    const p = driftAt(t - lag, travel[i]).multiplyScalar(carry)
    p.set(p.x % span.x, -((t * sink) % span.y), p.z % span.z)
    const w = windAt(t - lag, speed[i]).multiplyScalar(carry)
    w.y = -sink
  }
}

function seeds() {
  const random = randomSource(25121216)
  const geometry = new BufferGeometry()
  const pos = new BufferAttribute(new Float32Array(count * 3), 3)
  const crystal = new BufferAttribute(new Float32Array(count * 4), 4)
  for (let i = 0; i < count; i++) {
    pos.setXYZ(i, random() * span.x, random() * span.y, random() * span.z)
    // Apparent diameters from individual aggregates to a few loose clumps.
    const size = random()
    crystal.setXYZW(i, i % bands.length, 0.0038 + 0.0124 * size ** 2, random() * tau, random() * tau)
  }
  geometry.setAttribute('position', pos)
  geometry.setAttribute('crystal', crystal)
  return geometry
}

const vertexShader = /* glsl */ `
attribute vec4 crystal;
uniform vec3 uExtent,uBase,uPhase;
uniform vec3 uTravel[BANDS],uSpeed[BANDS];
uniform float uHeight,uRange,uThermal;
uniform vec3 uBowl;
uniform mat4 uHouse;
varying vec4 vSnow;
varying vec2 vAxis,vSpread;
varying float vRough;
${snowfallLight}

void main() {
  gl_PointSize=1.;
  gl_Position=vec4(2.,2.,2.,1.);
  int i=int(crystal.x);
  vec3 phase=uPhase+vec3(crystal.z,crystal.w,crystal.z*2.37+crystal.w);
  vec3 ripple=vec3(.103,.024,.047);
  vec3 p=uBase+mod(position+uTravel[i]+ripple*sin(phase),uExtent);
  vec3 flow=uSpeed[i]+ripple*vec3(1.61,2.17,2.77)*cos(phase);
  // The incandescent core flickers much faster than the convective air.
  // Bend the updraft about the stable fire bed and use the local derivative
  // of the displacement for the short exposure, even as a flake rises.
  float opacity=1.;
  vec3 heat=p-uBowl;
  if(uThermal>0. && heat.y<5.6 && dot(heat.xz,heat.xz)<16.) {
    vec2 axis=normalize(uSpeed[5].xz);
    vec2 d=heat.xz-axis*.144*heat.y;
    vec2 dv=flow.xz-axis*.144*flow.y;
    float h=heat.y-1.58;
    float rise=.34*exp(-1.68*dot(d,d)-.53*h*h);
    p.y+=rise;
    flow.y-=rise*(3.36*dot(d,dv)+1.06*h*flow.y);
    // Melt the core particles and leave a short wake downwind.
    float wake=clamp(dot(d,axis),0.,max(0.,1.8-heat.y));
    opacity*=smoothstep(.24,.73,length(d-axis*wake)+.53*max(0.,heat.y-1.22)+.11*wake);
  }
  vec3 v=(viewMatrix*vec4(p,1.)).xyz;
  float z=-v.z;
  vec4 clip=projectionMatrix*vec4(v,1.);
  if(z<.45 || any(greaterThan(abs(clip.xy),vec2(z*1.03)))) return;
  vec3 toEye=cameraPosition-p;
  float distance=length(toEye);
  vec3 eye=toEye/distance;
  opacity*=smoothstep(1.5,4.,distance)*(1.-smoothstep(.57*uRange,uRange,distance));
  // The vertical snow column thins out above the shore. Lower apparent
  // contrast against the bright curtain keeps the upper sky clear.
  opacity*=smoothstep(-.175,.197,eye.y)*(1.-smoothstep(10.8,15.8,p.y));
  opacity*=smoothstep(.01,.21,p.y)*(1.-smoothstep(.65,2.95,p.z));
  if(opacity<.002) return;

  vec3 house=(uHouse*vec4(p,1.)).xyz;
  float roof=7.81-.7053*abs(house.x);
  if(house.y<roof+.15){
    // A short lee behind the gable compensates for the missing snow
    // supply under the eaves. In the open, depth testing takes over.
    float reach=max((abs(house.x)-3.73)/.46,(abs(house.z+6.)-6.17)/.70);
    opacity*=max(smoothstep(-.07,.125,house.y-roof),smoothstep(.0,1.,reach));
  }
  if(opacity<.002)return;

  // Project velocity, including approach towards the lens. Approximate
  // the shutter path, finite aperture and detector footprint in variance
  // space. Integrated optical coverage stays proportional to flake area.
  float pixels=.5*uHeight*projectionMatrix[1][1]/z;
  vec3 vel=mat3(viewMatrix)*flow;
  vec2 path=(vel.xy+v.xy*(vel.z/z))*(pixels/128.);
  float streak=dot(path,path);
  float turn=sin(phase.x+phase.z)*.5+.5;
  float radius=.5*crystal.y*pixels*(.76+.38*turn);
  float focus=.011*pixels*abs(1.-z/17.);
  float variance=.218+.0625*focus*focus+.213*radius*radius;
  vec2 sigma=sqrt(vec2(variance+streak/12.,variance));
  opacity*=min(.83,.475*radius*radius/(sigma.x*sigma.y));
  if(opacity<.002)return;
  vAxis=streak<.000001?vec2(1.,0.):path*inversesqrt(streak);
  gl_PointSize=clamp(6.*sigma.x,3.,56.);
  vSpread=gl_PointSize/sigma;
  vRough=smoothstep(.64,2.,radius)*sin(phase.y+crystal.z);
  vSnow=vec4(flakesAtLights(p,eye,house,turn),opacity);
  gl_Position=clip;
}
`

const fragmentShader = /* glsl */ `
varying vec4 vSnow;
varying vec2 vAxis,vSpread;
varying float vRough;
void main(){
  vec2 xy=(gl_PointCoord-.5)*vec2(1.,-1.);
  vec2 q=vec2(dot(xy,vAxis),dot(xy,vec2(-vAxis.y,vAxis.x)))*vSpread;
  // The rare close aggregate has uneven lobes as it turns, while
  // distant crystals stay subpixel and integrate to a single sample.
  q.y+=vRough*(.21*sin(2.38*q.x+.65)+.15*q.x);
  q.x+=vRough*.16*sin(3.7*q.y+.35);
  float a=exp(-.5*dot(q,q))*vSnow.a;
  gl_FragColor=vec4(vSnow.rgb,a);
}
`

interface SnowfallInputs {
  coast: Pick<Coast, 'snow'>
  harbour: Pick<Harbour, 'cabin' | 'garland'>
  christmas: Pick<Christmas, 'fir'>
}

export function createSnowfall({ coast, harbour, christmas }: SnowfallInputs) {
  const group = new Group()
  group.name = 'Light snowfall over the inlet'
  const { fir } = christmas,
    bulbs = snowLights(harbour, fir)
  const { uWindow, uLamp, uBough, uEmber, uBowl, uYule } = coast.snow.material.uniforms
  const travel = bands.map(() => new Vector3()),
    speed = bands.map(() => new Vector3())
  const uniforms = {
    uWindow,
    uLamp,
    uBough,
    uEmber,
    uBowl,
    uYule,
    uEaves: harbour.garland.drive,
    uThermal: { value: 0 },
    uHouse: { value: harbour.cabin.matrixWorld.clone().invert() },
    uFirLocal: { value: fir.group.matrixWorld.clone().invert() },
    uFirBasis: { value: new Matrix3().setFromMatrix4(fir.group.matrixWorld) },
    uStar: { value: new Vector3() },
    uBulbs: { value: bulbs.map },
    uEaveCount: { value: bulbs.eaves },
    uBulbCount: { value: bulbs.count },
    uHeight: { value: 0 },
    uRange: { value: 38 },
    uGlow: { value: 0.65 },
    uPhase: { value: new Vector3() },
    uExtent: { value: span },
    uBase: { value: low },
    uTravel: { value: travel },
    uSpeed: { value: speed },
  }
  const material = new ShaderMaterial({
    name: 'Airborne crystals · projected motion and local light',
    uniforms,
    defines: { BANDS: bands.length },
    vertexShader,
    fragmentShader,
    depthWrite: false,
    depthTest: true,
    transparent: true,
    toneMapped: false,
  })
  const flakes = new Points(seeds(), material)
  // Register the actual fir's shader function. Our custom vertex shader
  // uses swayAt only on source positions, never on the snow trajectories.
  const treeMotion = responses([flakes], { windMotion: true, translucency: false })
  treeMotion.wind.value = fir.tree.state.wind
  flakes.name = 'Falling aggregates'
  flakes.frustumCulled = false
  flakes.layers.set(3)
  flakes.renderOrder = 6
  flakes.onBeforeRender = (renderer) => {
    uniforms.uHeight.value = renderer.getRenderTarget()?.height ?? renderer.domElement.height
  }
  group.add(flakes)
  function update(t: number, glow = 0.65) {
    uniforms.uGlow.value = glow
    treeMotion.time.value = t
    uniforms.uStar.value.copy(fir.starLight.position).applyMatrix4(fir.group.matrixWorld)
    uniforms.uThermal.value = uEmber.value.w > 0 ? 1 : 0
    uniforms.uPhase.value.set((1.61 * t) % tau, (2.17 * t) % tau, (2.77 * t) % tau)
    updateDrift(t, travel, speed)
  }
  function setQuality(level: number) {
    uniforms.uRange.value = [30, 34, 38][level]
  }
  function dispose() {
    flakes.geometry.dispose()
    material.dispose()
    bulbs.map.dispose()
    group.removeFromParent()
    group.clear()
  }
  update(0)
  return { group, flakes, update, setQuality, dispose }
}
