import * as T from 'three'
import type { buildLogs } from './logs.ts'
import { random, wave, type FireState } from './pulse.ts'

// Small gas outlets sit just above the charred faces. In order: contact
// point xyz, outward drift xz, typical reach and radius in metres.
const seams = [
  [-0.07, 0.092, 0.202, 0.01, 0.036, 0.13, 0.019],
  [0.064, 0.123, 0.182, 0.009, 0.034, 0.167, 0.019],
  [-0.206, 0.142, 0.175, -0.018, 0.004, 0.194, 0.021],
  [-0.183, 0.191, 0.068, -0.035, 0.001, 0.186, 0.023],
  [0.155, 0.191, 0.035, 0.048, 0.014, 0.197, 0.021],
  [0.206, 0.132, -0.154, 0.023, -0.01, 0.215, 0.022],
  [-0.04, 0.113, -0.175, 0.0, -0.031, 0.167, 0.021],
  [-0.03, 0.247, -0.155, 0.009, -0.034, 0.138, 0.02],
  [0.19, 0.136, 0.115, 0.026, 0.017, 0.171, 0.019],
]

function turbulence(seed: number) {
  const n = 64,
    rand = random(seed ^ 0xb5e1)
  const tex = new T.Data3DTexture(
    Uint8Array.from({ length: 4 * n * n * n }, () => (rand() * 256) | 0),
    n,
    n,
    n,
  )
  tex.name = 'Campfire · advected noise'
  tex.format = T.RGBAFormat
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping
  tex.minFilter = tex.magFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}

export const volumeVertex = `
  uniform vec3 lo,hi;
  varying vec3 exitPoint;
  varying vec3 origin;
  varying vec3 parallel;
  varying vec4 clip;
  void main(){
    mat4 inv=inverse(modelViewMatrix);
    origin=inv[3].xyz;
    parallel=-normalize(inv[2].xyz);
    // Draw just the active extent, retaining a conservative CPU bound.
    exitPoint=mix(lo,hi,step(vec3(0.),position));
    clip=projectionMatrix*modelViewMatrix*vec4(exitPoint,1.);
    gl_Position=clip;
  }`

const frag = `
  varying vec3 origin,exitPoint,parallel;
  varying vec4 clip;
  uniform highp sampler3D field;
  uniform sampler2D solids;
  uniform mat4 modelViewMatrix,projectionMatrix;
  uniform bool depthReady;
  uniform float t,power,height,heat;
  uniform vec2 bend;
  uniform vec3 lo,hi;
  uniform vec4 endsA[LOGS],endsB[LOGS];
  uniform float flameGain;
  uniform vec4 roots[SEAMS],tips[SEAMS];
  vec4 noiseAt(vec3 q){ return texture(field,q/64.)-.5; }

  // Optional fallback for hosts without a depth pass. Intersect the
  // inscribed wood capsules only once per ray, not for every march step.
  float occluder(vec3 ro,vec3 rd,float bound){
    for(int i=0;i<LOGS;i++){
      vec3 a=endsA[i].xyz, ba=endsB[i].xyz-a, oa=ro-a;
      float r=endsA[i].w;
      float ds=dot(ba,ba),s=dot(ba,rd),u=dot(ba,oa);
      float A=ds-s*s,B=ds*dot(rd,oa)-u*s,C=ds*(dot(oa,oa)-r*r)-u*u;
      float det=B*B-A*C;
      if(det<0.)continue;
      float hit=(-B-sqrt(det))/max(1.e-8,A);
      float v=u+hit*s;
      if(v<=0.||v>=ds){
        vec3 d=oa-(v<=0.?vec3(0.):ba);
        float h=dot(d,rd),q=h*h-dot(d,d)+r*r;
        if(q<0.)continue;
        hit=-h-sqrt(q);
      }
      if(hit>0.)bound=min(bound,hit);
    }
    return bound;
  }

  // The five reaction zones originate between the sticks. Their widths
  // shrink at different rates. Fuel-rich interiors are less bright than
  // the oxygenated folds that wrap them.
  float jet(vec2 q,vec2 c,float radius,float h,float rate){
    return radius*(1.-h*rate)-length(q-c);
  }
  void main(){
    bool ortho=projectionMatrix[3][3]==1.;
    vec3 rd=ortho?parallel:normalize(exitPoint-origin);
    vec3 ro=ortho?exitPoint-rd*3.:origin;
    vec3 nearP=(mix(hi,lo,step(vec3(0.),rd))-ro)/(rd+vec3(1.e-8));
    float entry=max(0.,max(nearP.x,max(nearP.y,nearP.z)));
    float endT=dot(exitPoint-ro,rd);
    mat4 m=projectionMatrix*modelViewMatrix;
    vec4 p0=m*vec4(ro,1.),dp=m*vec4(rd,0.);
    if(depthReady){
      float depth=texture2D(solids,clip.xy/clip.w*.5+.5).x*2.-1.;
      float dist=(depth*p0.w-p0.z)/(dp.z-depth*dp.w);
      if(dist>0.)endT=min(endT,dist);
    }else endT=occluder(ro,rd,endT);
    // Limit integration to the inclined column and skip empty corners.
    vec3 start=ro+rd*entry;
    vec2 b=bend*1.53/height;
    vec2 d=rd.xz-b*rd.y,o=start.xz-b*(start.y-.15);
    float dd=max(dot(d,d),.00001),ax=dot(d,o);
    float envelope=.397-.118*clamp((start.y-.155)/height,0.,1.)*(1.-abs(rd.y));
    float disc=ax*ax-dd*(dot(o,o)-envelope*envelope);
    if(disc<0.)discard;
    endT=min(endT,entry+(-ax+sqrt(disc))/dd);
    entry+=max(0.,(-ax-sqrt(disc))/dd);
    if(endT<=entry)discard;
    float stepLen=(endT-entry)/float(STEPS);
    float dist=entry+stepLen*.5;
    vec3 sum=vec3(0.);
    float trans=1.,first=endT,halo=0.;
    for(int i=0;i<STEPS;i++,dist+=stepLen){
      vec3 p=ro+rd*dist;
      float h=max(0.,(p.y-.105)/height);
      if(h>1.44)continue;
      vec2 gas=p.xz-bend*h*(1.+.52*h);
      float r=length(gas);
      if(r>.401-.10*h)continue;
      float y=p.y-.055;
      float glow=exp(-18.*r*r-10.*(y-.29)*(y-.29))*(1.-smoothstep(.20,.32,r));
      halo+=glow*stepLen;
      if(h>1.20||r>.397-.12*h)continue;
      // Buoyant flow speeds up above the logs. Successive lookups are
      // advected by larger eddies, producing continuous licks and breaks.
      float z=log(1.+y*2.8);
      vec3 flow=vec3(gas.x,z,gas.y);
      vec4 a=noiseAt(flow*vec3(6.2,2.35,6.2)+vec3(.39*t,-3.46*t,.21*t));
      vec3 q=flow*vec3(11.,4.7,11.)+vec3(-.41*t,-6.3*t,.32*t)+a.xyz*.77;
      vec4 f=noiseAt(q);
      vec4 k=noiseAt(q*2.04+f.zxy*.92+vec3(t*.38,-t*.87,.7*t));
      vec4 fine=noiseAt(q*4.13+k.xyz*1.03+vec3(.2*t,-t*2.3,-t*.54));
      vec2 s=gas+(a.xy*.168+f.xz*.092+k.xy*.036+fine.xy*.015)*(.57+1.23*h);
      s+=.024*sin(21.*gas.yx+vec2(14.,-18.)*z+vec2(-14.,20.)*t+3.7*f.xy);
      vec2 squish=vec2(.92,1.18);
      float plume=jet(s*squish,vec2(-.016,0.),.09,h,1.015);
      float A=jet(s,vec2(-.148,.042)*(1.-.20*h),.056,h,1.45+.36*sin(t*4.2));
      float B=jet(s,vec2(.136,-.066)*(1.-.23*h),.056,h,1.37+.36*cos(t*4.9));
      float C=jet(s,vec2(.072,.135)*(1.-.28*h),.051,h,2.11+.45*sin(t*5.3+1.));
      float D=jet(s,vec2(-.083,-.14)*(1.-.21*h),.054,h,1.71+.49*cos(t*4.1));
      float shape=max(plume,max(max(A,B),max(C,D)));
      float wrinkle=.093*a.w+.061*f.y+.036*k.z+.017*fine.w+.026*k.w;
      float zone=shape+wrinkle-.011;
      float foot=smoothstep(.074,.159,p.y+.036*f.x);
      float amount=foot*(1.-smoothstep(.76,1.19,h))*smoothstep(.0,.39,1.3-h);

      // Each tip is bent relative to its own base. Restrict the smallest
      // eddies to the tip so that the foot remains anchored to the fuel.
      float seam=0.;
      if(p.y<.64&&length(p.xz)>.055){
        for(int j=0;j<SEAMS;j++){
          vec4 root=roots[j],tip=tips[j];
          float v=(p.y-root.y+.014*f.y+.024*a.x)*tip.z;
          if(v<-.17||v>1.24)continue;
          float u=max(0.,v);
          vec2 offset=p.xz-root.xz-tip.xy*u;
          if(dot(offset,offset)>.009)continue;
          vec2 curl=(s-gas)*(.24+.58*u);
          curl+=vec2(f.y,k.x)*.018+u*.013*sin(u*8.1+vec2(5.2,-6.3)*t+float(j)*3.61);
          vec2 delta=offset+curl;
          float w=root.w*(1.-.93*u+.13*sin(5.2*u+2.*f.z));
          float skin=(w-length(delta)+wrinkle*(.25+.25*u))*1.55;
          float fade=smoothstep(-.16,.16,v)*(1.-smoothstep(.74,1.22,u));
          float edge=skin-.056*(1.-fade);
          float mixWeight=smoothstep(-.009,.009,edge-zone)*smoothstep(0.,.35,fade);
          zone=mix(zone,edge,mixWeight);
          amount=mix(amount,fade*tip.w,mixWeight);
          seam=mix(seam,1.,mixWeight);
        }
      }
      float lip=zone-.006;
      // Integrate the bright sheet across a small footprint, avoiding
      // bands of concentrated light when the sampling rate is lower.
      float fringe=exp(-sqrt(lip*lip+.36*stepLen*stepLen)*112.);
      float inside=smoothstep(-.006,.012,zone);
      float sheet=amount*((1.09+24.*stepLen)*fringe+.31*inside)*(.88+.53*k.w+.18*fine.z);
      if(sheet<.0005)continue;
      float temp=clamp(.29+.26*inside+(.294+5.*stepLen)*fringe+.22*f.w+.12*fine.y+.15*heat-.28*h,0.,1.);
      vec3 hot=mix(vec3(1.,.041,.0006),vec3(1.,.32,.021),smoothstep(.29,.92,temp));
      float blue=(1.-smoothstep(.111,.179,p.y))*smoothstep(.012,.035,zone)*.75;
      hot=mix(hot,vec3(.064,.12,.8),blue);
      float absorb=1.-exp(-stepLen*sheet*(5.45+1.94*temp+6.8*seam));
      if(sheet>.022)first=min(first,dist);
      sum+=trans*hot*absorb*(.21+6.4*temp*temp);
      trans*=1.-absorb;
      if(trans<.012)break;
    }
    float mask=1.-trans;
    if(mask+.38*halo<.001)discard;
    vec4 P=p0+dp*first;
    gl_FragDepth=clamp(.5+.5*P.z/P.w,0.,1.);
    // Retain chroma in translucent folds, with a white shoulder where
    // several burning sheets overlap on the same ray.
    vec3 radiance=sum*flameGain*power;
    float core=smoothstep(.59,3.3,radiance.r);
    radiance.g*=.66+1.21*core;
    radiance.b+=.36*core*core;
    gl_FragColor=vec4(radiance,mask);
    #include <tonemapping_fragment>
    gl_FragColor.rgb=mix(gl_FragColor.rgb,radiance/(.65+radiance),.74);
    #include <colorspace_fragment>
    float coverage=smoothstep(.002,.47,mask);
    gl_FragColor.rgb*=vec3(1.15,1.01,.39+.39*core)*sqrt(coverage);
    gl_FragColor.rgb+=vec3(1.,.292,.029)*halo*.31*sqrt(power);
    gl_FragColor.a=clamp(mask*smoothstep(0.,.12,power)+.15*halo*sqrt(power),0.,1.);
  }`

export type FlameUniforms = ReturnType<typeof buildFlame>['uniforms']

export function buildFlame({
  quality,
  seed,
  volumes,
}: {
  quality: string
  seed: number
  volumes: ReturnType<typeof buildLogs>['volumes']
}) {
  const uniforms = {
    lo: { value: new T.Vector3() },
    hi: { value: new T.Vector3() },
    field: { value: turbulence(seed) },
    t: { value: 0 },
    heat: { value: 0.5 },
    power: { value: 1 },
    height: { value: 0.67 },
    bend: { value: new T.Vector2() },
    roots: { value: seams.map(([x, y, z]) => new T.Vector4(x, y, z, 0)) },
    tips: { value: seams.map(() => new T.Vector4()) },
    flameGain: { value: 1.88 },
    solids: { value: null as T.DepthTexture | null },
    depthReady: { value: false },
    endsA: { value: volumes.map(({ a, radius }) => new T.Vector4(a.x, a.y, a.z, radius)) },
    endsB: { value: volumes.map(({ b }) => new T.Vector4(b.x, b.y, b.z, 0)) },
  }
  const material = new T.ShaderMaterial({
    uniforms,
    defines: { STEPS: quality === 'high' ? 104 : 60, LOGS: volumes.length, SEAMS: seams.length },
    transparent: true,
    depthWrite: false,
    side: T.BackSide,
    premultipliedAlpha: true,
    vertexShader: volumeVertex,
    fragmentShader: frag,
  })
  const box = new T.BoxGeometry(2.8, 3.42, 2.8)
  const mesh = new T.Mesh(box, material)
  mesh.name = 'Campfire · flame volume'
  mesh.renderOrder = 4
  return {
    mesh,
    uniforms,
    update(f: FireState) {
      for (let j = 0; j < seams.length; j++) {
        const [, , , dx, dz, length, radius] = seams[j]
        const time = f.clock,
          base = 23.27 * j + 64.23
        const pulse = wave(base + time * (1.78 + 0.21 * (j % 4)))
        const flare = wave(6.18 * time + 2.8 * base)
        const ripple = Math.sin(2.91 * time + 2.4 * j + 0.97 * pulse)
        const strength = T.MathUtils.smoothstep(
          0.58 + 0.23 * ripple + 0.25 * pulse + 0.116 * flare,
          0.04,
          0.9,
        )
        const reach = length * (0.64 + 0.72 * strength + 0.21 * flare) * (0.51 + 0.49 * Math.sqrt(f.power))
        const drift = reach * (0.16 + 0.12 * strength)
        uniforms.roots.value[j].w = radius * (0.9 + 0.52 * strength)
        uniforms.tips.value[j].set(
          dx + drift * f.windX + 0.038 * wave(base + 4.21 * time),
          dz + drift * f.windZ + 0.029 * wave(75 - base + 3.94 * time),
          1 / reach,
          0.43 + 0.65 * strength,
        )
      }
      const x = f.lean * 2.53,
        z = f.depth * 2.53
      uniforms.lo.value.set(-0.41 + Math.min(0, x), 0.045, -0.41 + Math.min(0, z))
      uniforms.hi.value.set(
        0.41 + Math.max(0, x),
        Math.max(0.65, 0.106 + f.height * 1.44),
        0.41 + Math.max(0, z),
      )
      uniforms.bend.value.set(f.lean, f.depth)
      uniforms.heat.value = f.heat
      uniforms.t.value = f.clock
      uniforms.power.value = f.power
      uniforms.height.value = f.height
      mesh.visible = f.power > 0
    },
  }
}
