import * as T from 'three'
import { random, type FireState } from './pulse.ts'

// Source points along exposed seams of the crossed billets, in local metres.
const seams = [
  [-0.135, 0.214, 0.09],
  [0.129, 0.209, 0.116],
  [0.025, 0.135, 0.14],
  [0.052, 0.283, -0.09],
  [-0.021, 0.202, 0.208],
  [-0.054, 0.129, -0.132],
]
const windowSeconds = 2.25
interface Ember {
  start: number
  x: number
  y: number
  z: number
  vx: number
  vz: number
  launch: number
  entrain: number
  drag: number
  life: number
  phase: number
  curl: number
  gain: number
  radius: number
  exposure: number
}
const pick = (rand: () => number, values: number[][]) => values[Math.floor(rand() * values.length)]

// Each window owns only births in that window. All lives are shorter than
// one window, so keeping the previous births is enough even after a seek.
function births(id: number, seed: number, high: boolean) {
  const key = seed ^ Math.imul(id, 0x589965cd)
  const ember = random(key ^ 0x6343),
    pop = random(key ^ 0x2bba)
  const list: Ember[] = []
  function launch(rand: () => number, start: number, site: number[], bearing: number, burst: boolean) {
    const [x, y, z] = site
    const spread = burst ? 0.013 : 0.047
    const angle = bearing + (rand() - 0.5) * (burst ? 2.38 : 4.2)
    const sideways = burst ? 0.22 + 1.21 * rand() ** 1.5 : 0.04 + 0.39 * rand()
    const life = burst ? 0.4 + 1.46 * rand() ** 1.35 : 0.47 + 1.39 * rand() ** 1.16
    list.push({
      start,
      x: x + (rand() - 0.5) * spread,
      y: y + (rand() - 0.5) * spread * 0.46,
      z: z + (rand() - 0.5) * spread,
      vx: sideways * Math.cos(angle),
      vz: sideways * Math.sin(angle),
      launch: burst ? 1.44 + 1.59 * rand() : 0.75 + 0.78 * rand(),
      entrain: 0.61 + 0.56 * rand(),
      drag: 2.37 + 2.23 * rand(),
      life,
      phase: rand() * Math.PI * 2,
      curl: 4.4 + 3.9 * rand(),
      gain: burst ? 1.45 + 1.52 * rand() : 0.64 + 1.19 * rand(),
      radius: (burst ? 0.00116 : 0.00087) + 0.00151 * rand() ** 2,
      exposure: 0.006 + 0.013 * rand(),
    })
  }
  const start = id * windowSeconds
  for (let i = 0; i < (high ? 24 : 17); i++) {
    const site = pick(ember, seams)
    launch(ember, start + windowSeconds * ember(), site, Math.atan2(site[2], site[0]), false)
  }
  // Resin pops are intermittent. Keep the event seed independent of
  // the steady stream so quality changes retain the same ignition times.
  if (pop() < 0.36) {
    const when = start + 0.27 + 1.48 * pop()
    const count = Math.ceil((11 + 25 * pop()) * (high ? 1 : 0.7))
    const site = pick(pop, seams),
      bearing = Math.atan2(site[2], site[0]) + 1.43 * (0.5 - pop())
    for (let i = 0; i < count; i++) launch(pop, when + 0.16 * pop() ** 2, site, bearing, true)
  }
  return { id, list }
}

export function buildSparks({ quality, seed }: { quality: string; seed: number }) {
  const high = quality === 'high',
    n = high ? 196 : 102
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3))
  g.setIndex([0, 1, 2, 2, 1, 3])
  g.instanceCount = 0
  const attr = () => new T.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(T.DynamicDrawUsage)
  const from = attr(),
    to = attr()
  g.setAttribute('head', to)
  g.setAttribute('tail', from)
  const material = new T.ShaderMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader: `
      attribute vec4 head,tail;
      varying vec2 xy;
      varying vec2 span;
      void main(){
        vec4 a=modelViewMatrix*vec4(tail.xyz,1.),b=modelViewMatrix*vec4(head.xyz,1.);
        vec2 axis=b.xy-a.xy;
        float r=max(head.w*length(modelViewMatrix[0].xyz),.00005),len=length(axis);
        vec2 along=len>.000001?axis/len:vec2(0.,1.);
        vec2 side=vec2(-along.y,along.x);
        vec4 p=mix(a,b,position.y);
        p.xy+=r*3.7*(position.x*side+(position.y*2.-1.)*along);
        xy=vec2(position.x*3.7,mix(-3.7,len/r+3.7,position.y));
        span=vec2(len/r,tail.w);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      varying vec2 xy,span;
      void main(){
        float f=clamp(xy.y/max(.001,span.x),0.,1.);
        vec2 s=vec2(xy.x,xy.y-clamp(xy.y,0.,span.x));
        float d=dot(s,s);
        float a=.99*exp(-1.92*d)+.18*exp(-.29*d);
        vec3 coal=mix(vec3(1.,.164,.005),vec3(1.,.75,.26),clamp(span.y*.82,0.,1.));
        gl_FragColor=vec4(coal,min(1.,span.y)*a*(.38+.62*f));
      }`,
  })
  const mesh = new T.Mesh(g, material)
  mesh.name = 'Campfire · lifted embers'
  mesh.renderOrder = 5
  mesh.frustumCulled = false
  const cache: ReturnType<typeof births>[] = []
  function update(f: FireState) {
    mesh.visible = f.power > 0
    if (!mesh.visible) {
      g.instanceCount = 0
      return
    }
    const slot = Math.floor(f.clock / windowSeconds)
    const lift = 0.52 + 0.48 * Math.sqrt(f.power)
    let count = 0
    for (let old = 1; old >= 0; old--) {
      const id = slot - old,
        key = id & 1
      if (cache[key]?.id !== id) cache[key] = births(id, seed, high)
      for (const p of cache[key].list) {
        const age = f.clock - p.start
        if (age <= 0 || age >= p.life) continue
        const t = age / p.life
        const tumble = 0.82 + 0.18 * Math.sin(16 * age + p.phase)
        const heat = f.power * (0.7 + 0.5 * f.heat) * p.gain * tumble
        const brightness = heat * Math.min(1, age / 0.024) * (1 - t ** 1.4)
        if (brightness < 0.01) continue
        for (let j = 0; j < 2; j++) {
          const q = Math.max(0, age - (j ? 0 : p.exposure))
          // Drag damps the initial kick as the rising air takes over.
          // The head and tail sample the same path at different ages.
          const kick = (1 - Math.exp(-p.drag * q)) / p.drag
          const drift = q - kick,
            curl = 0.035 * kick * p.drag
          const x = p.x + p.vx * kick + 0.64 * drift * f.windX + curl * Math.sin(p.curl * q + p.phase)
          const z = p.z + p.vz * kick + 0.64 * drift * f.windZ + curl * Math.cos(0.83 * p.curl * q + p.phase)
          const y = p.y + (p.launch * kick + p.entrain * drift) * lift - 0.221 * q * q
          ;(j ? to : from).setXYZW(count, x, y, z, j ? p.radius : brightness)
        }
        count++
      }
    }
    g.instanceCount = count
    from.needsUpdate = to.needsUpdate = true
  }
  return { mesh, update }
}
