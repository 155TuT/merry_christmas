import { type Vector3, Group, MeshStandardMaterial } from 'three'
import { Batch, V, noise, smooth } from '../harbour/geometry.ts'

const BARK = 0,
  SPLIT = 1,
  END = 2,
  SNOW = 3
const height = 0.134
// Centre x,z, heading from +Z, length, trunk radius, lean of the split.
// The two crossing pairs bear on flat split faces. The top pair keeps
// the curved outside of the trunk, with the last snow caught on it.
type Billet = [x: number, z: number, yaw: number, length: number, radius: number, lean: number]
const billets: Billet[] = [
  [0.007, 0.134, -1.853, 0.906, 0.112, 0.023],
  [-0.018, -0.151, 1.343, 0.826, 0.121, -0.026],
  [-0.233, -0.003, -0.107, 0.631, 0.109, 0.034],
  [0.179, 0.028, 0.284, 0.631, 0.115, -0.026],
  [0.056, -0.156, -1.345, 0.7, 0.098, 0.009],
  [-0.025, 0.131, 1.929, 0.767, 0.121, 0.023],
]

function birchMaterial() {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.86 })
  m.name = 'Silver birch · paper bark, split fibres and checked end grain'
  m.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `
      attribute float finish;
      varying vec3 vBirch;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vBirch=vec3(uv,finish);
    `,
      )
    shader.fragmentShader =
      `
      varying vec3 vBirch;
      float birchHash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1137,.1591,.1269));
        q+=dot(q,q.yzx+19.29);
        return fract((q.x+q.y)*q.z);
      }
      float birchNoise(vec2 p){
        vec2 a=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(birchHash(a),birchHash(a+vec2(1.,0.)),f.x),
                   mix(birchHash(a+vec2(0.,1.)),birchHash(a+1.),f.x),f.y);
      }
    ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec2 p=vBirch.xy;
      float footprint=max(length(dFdx(p)),length(dFdy(p)));
      float detail=1.-smoothstep(.002,.014,footprint);
      float warp=birchNoise(24.*p)-.5;
      if(vBirch.z<.5) {
        // Birch lenticels run around the trunk, across the fibres.
        float peel=birchNoise(p*vec2(19.,27.));
        p.y+=.006*warp+.011*peel;
        float tears=birchNoise(p*vec2(113.,159.));
        float scars=birchNoise(p*vec2(47.,267.));
        float paper=birchNoise(p*vec2(128.,26.));
        float ink=smoothstep(.747,.88,scars+.11*warp+.16*(tears-.5))*(.22+.46*detail);
        float bleached=smoothstep(.24,.76,peel+.142*warp+.32*(tears-.5));
        diffuseColor.rgb*=mix(vec3(.69,.514,.394),vec3(1.12,1.09,1.),bleached);
        diffuseColor.rgb*=(1.-.66*ink)*(.61+.39*paper+.17*tears);
      } else if(vBirch.z<1.5) {
        // The fibres bend round a former twig as they approach the cut.
        float knot=birchHash(vec2(floor(p.y/.83),3.4));
        vec2 d=vec2(p.x-.034-.064*knot, (mod(p.y,.83)-.237-.135*knot)*.54);
        float radial=length(d)+.003*warp;
        p.x-=d.x*.75*(1.-smoothstep(.009,.056,radial));
        float broad=birchNoise(p*vec2(67.,3.8));
        p.x+=.005*warp+.0028*broad;
        float fibre=birchNoise(p*vec2(372.,10.));
        float thorn=birchNoise(p*vec2(143.,9.));
        float split=1.-smoothstep(.02,.24,thorn+.15*warp);
        float whorl=(1.-smoothstep(.008,.025,radial))*(.46+.18*cos(920.*radial)*detail);
        diffuseColor.rgb*=(.64+.49*broad+.63*(fibre-.5)*detail-.39*split)*(1.-whorl);
      } else if(vBirch.z<2.5) {
        float rough=birchNoise(p*93.)-.5;
        float r=length(p)+.005*warp+.0011*rough;
        float grain=sin(1260.*r+2.9*sin(r*167.)+1.2*rough);
        float check=min(abs(p.x+.34*p.y),abs(p.y+.62*p.x))+.003*warp+.0017*rough;
        float crack=(1.-smoothstep(.0004,.0012+footprint,check))*smoothstep(.025,.063,r);
        float rim=smoothstep(.353,.382,vBirch.z-2.+.017*rough);
        diffuseColor.rgb*=.90+.35*warp+.12*rough-detail*(.092*grain+.74*crack);
        diffuseColor.rgb*=mix(vec3(1.),vec3(.31,.225,.17),rim);
      } else {
        diffuseColor.rgb*=.91+.15*birchNoise(p*91.)+.1*warp;
      }
    `,
      )
  }
  return m
}

// The small gaps underneath each crossing are shaded even in the diffuse
// sky pass. This remains attached when the whole woodpile moves or turns.
function contact(point: Vector3, layer: number) {
  // The compacted bed rises about 19 mm up both bottom pieces.
  let ao = layer === 0 ? 0.46 + 0.54 * smooth((point.y - 0.018) / 0.048) : 1
  billets.forEach(([x, z, yaw, length], i) => {
    const other = Math.floor(i / 2)
    if (Math.abs(other - layer) !== 1) return
    const h = Math.abs(point.y - Math.max(layer, other) * height)
    if (h > 0.106) return
    const u = point.x - x,
      v = point.z - z,
      c = Math.cos(yaw),
      s = Math.sin(yaw)
    const edge = Math.max(0, Math.abs(u * c - v * s) - 0.063, Math.abs(u * s + v * c) - length / 2)
    ao *= 0.32 + 0.68 * smooth(Math.hypot(h, edge) / 0.106)
  })
  return ao
}

function splitBirch(batch: Batch, data: Billet, id: number) {
  const [x, z, yaw, length, radius, lean] = data
  const layer = Math.floor(id / 2),
    top = layer === 2
  const along = V(Math.sin(yaw), 0, Math.cos(yaw)),
    side = V(along.z, 0, -along.x)
  const cx = top ? -0.015 : -0.034,
    cy = top ? 0.026 : 0.065
  const start = -Math.asin(cy / radius)
  const span = (top ? 1.91 + lean * 14 : Math.asin((height - cy) / radius)) - start
  const phase = id * 1.279,
    segments = 17
  const bark = id % 2 ? 0xb6a28b : 0xbdb29e
  const wood = id % 2 ? 0xd1a36f : 0xd4ae7f

  // Coordinates in the cross section are shared by the side faces and
  // the saw cuts. Keeping the split planes horizontal prevents floating.
  function section(t: number, s: number, h: number) {
    const drift = 0.014 * Math.sin(phase + t * 4.1)
    const tilt = (s * Math.sin(phase + 1) + (h - cy) * Math.cos(phase)) * 0.233
    const cut = tilt + 0.009 * (noise(s * 127, h * 93 + id) - 0.5)
    const point = V(x, layer * height + h, z)
      .addScaledVector(side, s + drift)
      .addScaledVector(along, (t - 0.5) * length + cut)
    return { point, s, h }
  }
  function shell(u: number, t: number) {
    const angle = start + span * u
    const bump =
      0.014 * (noise(phase + t * 6, u * 5) - 0.5) +
      0.018 * (t - 0.5) +
      (top ? 0.021 * Math.sin(phase * 0.39 + t * 4.12) : 0)
    return section(
      t,
      cx + (radius + bump) * Math.cos(angle),
      cy + (radius + bump * Math.sin(u * Math.PI)) * Math.sin(angle),
    )
  }
  function cleft(a: Section, b: Section, u: number, t: number) {
    const chip = (top ? 0.034 : 0.019) * Math.sin(u * Math.PI) * (noise(t * 4 + phase, u * 9) - 0.5)
    return section(t, a.s * (1 - u) + b.s * u + chip, a.h * (1 - u) + b.h * u)
  }

  type Section = ReturnType<typeof section>
  type SawCut = Section & { rim?: boolean }
  const ends: SawCut[][] = [[], []]
  function surface(
    count: number,
    fn: (u: number, t: number) => Section,
    finish: number,
    shade: number,
    across: (q: Section) => number = (q) => q.h,
  ) {
    return batch.grid(count, segments, (u, t, i, j) => {
      const q = fn(u, t)
      if (i < count && (!j || j === segments)) ends[t].push({ ...q, rim: finish === BARK })
      const ao = shade * (0.61 + 0.39 * smooth(q.h / 0.068)) * contact(q.point, layer)
      batch.vertex(
        q.point,
        finish === BARK ? bark : wood,
        finish,
        finish === BARK ? u * span * radius : across(q),
        t * length + phase,
        ao,
      )
    })
  }
  const base = (t: number) => section(t, (top ? -0.039 : -0.017) - lean * 0.65, 0)
  const shoulder = (t: number) => (top ? shell(1, t) : section(t, -0.024 + lean * 0.87, height))
  const ridge = (t: number) =>
    section(
      t,
      -0.083 + 0.017 * Math.sin(phase + t * 2),
      cy - lean * 0.63 + 0.013 * Math.sin(t * 3.75 + phase),
    )
  surface(
    2,
    (u, t) => cleft(base(t), shell(0, t), u, t),
    SPLIT,
    0.63,
    (q) => q.s - 0.155,
  )
  const skin = surface(top ? 16 : 10, shell, BARK, 1)
  if (!top)
    surface(
      3,
      (u, t) => cleft(shell(1, t), shoulder(t), u, t),
      SPLIT,
      0.92,
      (q) => q.s + 0.181,
    )
  if (top) surface(6, (u, t) => cleft(shoulder(t), base(t), u, t), SPLIT, 0.98)
  else {
    surface(4, (u, t) => cleft(shoulder(t), ridge(t), u, t), SPLIT, 0.98)
    surface(4, (u, t) => cleft(ridge(t), base(t), u, t), SPLIT, 0.86)
  }

  ends.forEach((ring, t) => {
    if (!t) ring.reverse()
    // Rotate the end-grain coordinates to vary the drying checks. The
    // radial weight at the bark boundary keeps the dark cambium strip.
    const c = Math.cos(phase + t),
      s = Math.sin(phase + t)
    const cut = (q: SawCut) =>
      batch.vertex(
        q.point,
        wood,
        END + (q.rim ? 0.39 : 0),
        c * (q.s - cx) - s * (q.h - cy),
        s * (q.s - cx) + c * (q.h - cy),
        (0.74 + (0.22 * q.h) / height) * contact(q.point, layer),
      )
    const center = cut(section(t, cx, cy))
    const rim = ring.map(cut)
    for (let i = 0; i < rim.length; i++) batch.indices.push(center, rim[i], rim[(i + 1) % rim.length])
  })

  if (top) {
    // Subdivide the actual bark triangles, including their saw-cut tilt.
    // Negative depth buries the entire edge of each patch in the trunk.
    const stride = skin.columns + 1
    const at = (i: number) => V().fromArray(batch.positions, 3 * (skin.first + i))
    batch.grid(11, 2 * (segments - 2), (u, t, i, j) => {
      const a = 4 + i,
        b = 1 + Math.floor(j / 2)
      const point = at(a + stride * b)
      if (j % 2) point.lerp(at(a + stride * (b + 1)), 0.5)
      const slope = start + (a / skin.columns) * span - Math.PI / 2
      const cover =
        smooth(12 * Math.min(t, 1 - t)) *
        smooth(6 * Math.min(u, 1 - u)) *
        smooth(1.48 - Math.abs(slope) * 2.1)
      const patch = noise(t * 6 + phase, u * 2.7) + 0.64 * noise(t * 16, u * 6 + phase)
      const depth = -0.006 + cover * (0.006 + 0.02 * (patch - 0.738))
      point.y += depth
      batch.vertex(point, 0xd5e4eb, SNOW, u * span * radius, t * length, 0.66 + 0.31 * smooth(depth / 0.013))
    })
  }
}

export function makeBillets() {
  const group = new Group(),
    batch = new Batch()
  group.name = 'Hearth · dry firewood'
  billets.forEach((log, i) => splitBirch(batch, log, i))
  group.add(batch.mesh('Six split birch billets', birchMaterial()))
  return group
}
