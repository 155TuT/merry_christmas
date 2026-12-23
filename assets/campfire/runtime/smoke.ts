import * as T from 'three'
import type { FireState } from './pulse.ts'
import { volumeVertex, type FlameUniforms } from './flame.ts'

// A separate low-density pass keeps the nearly transparent plume from
// consuming the finer integration budget used around the burning wood.
const fragmentShader = `
  varying vec3 origin,exitPoint,parallel;
  varying vec4 clip;
  uniform highp sampler3D field;
  uniform mat4 modelViewMatrix,projectionMatrix;
  uniform float t,power,heat;
  uniform vec2 wind,bend;
  uniform vec3 lo,hi;
  vec3 swirl(vec3 p){ return texture(field,p/64.).xyz-.5; }
  void main(){
    bool ortho=projectionMatrix[3][3]==1.;
    vec3 rd=ortho?parallel:normalize(exitPoint-origin);
    vec3 ro=ortho?exitPoint-rd*9.:origin;
    vec3 nearP=(mix(hi,lo,step(vec3(0.),rd))-ro)/(rd+vec3(1.e-8));
    float start=max(0.,max(nearP.x,max(nearP.y,nearP.z)));
    float endT=dot(exitPoint-ro,rd);
    // Bound the ray around the downwind axis for oblique views.
    vec2 d=rd.xz-wind*rd.y*.55;
    vec2 o=ro.xz-wind*(ro.y-.28)*.55;
    float dd=max(dot(d,d),1.e-6),ax=dot(d,o);
    float disc=ax*ax-dd*(dot(o,o)-.58*.58);
    if(disc<0.)discard;
    endT=min(endT,(-ax+sqrt(disc))/dd);
    start=max(start,(-ax-sqrt(disc))/dd);
    if(endT<=start)discard;
    float stepLen=(endT-start)/float(STEPS);
    float weight=0.,moment=0.,warmth=0.;
    for(int j=0;j<STEPS;j++){
      float dist=start+stepLen*(.5+float(j));
      vec3 p=ro+rd*dist;
      float y=p.y-.237;
      float h=y/1.48;
      float flow=y*(.32+.25*smoothstep(.0,.90,y));
      vec2 rel=p.xz-flow*wind-bend*.42;
      if(dot(rel,rel)>.30)continue;
      // Slower bounds of the twisting gas disperse as they cool.
      vec3 u=vec3(rel.x,y,rel.y);
      vec3 advect=vec3(0.,t,0.);
      vec3 n=swirl(u*vec3(4.1,2.24,4.1)-advect*1.80);
      vec3 q=u*vec3(10.,4.84,10.)-advect*3.85+n*1.10;
      vec3 v=swirl(q);
      vec3 micro=swirl(q*2.51+v.yzx*.85-advect*.54);
      vec2 roll=(n.xz*.30+v.xz*.122+micro.xy*.048)*(.69+1.24*h);
      vec2 center=rel+roll;
      float radius=.078+.15*h;
      float left=length(center-vec2(-.107,.068)*(1.-h*.62));
      float right=length(center-vec2(.121,-.046)*(1.-h*.48));
      float r=min(left,right)/radius;
      float fade=smoothstep(.0,.18,h)*(1.-smoothstep(.306,1.,h));
      float density=exp(-1.91*r*r)*smoothstep(-.17,.40,n.y+v.y*.73+micro.z*.41)*fade;
      float s=density*stepLen;
      weight+=s;
      moment+=s*dist;
      warmth+=s*exp(-y*2.38);
    }
    if(weight<.001)discard;
    vec4 screen=projectionMatrix*modelViewMatrix*vec4(ro+rd*(moment/weight),1.);
    gl_FragDepth=clamp(.5+.5*screen.z/screen.w,0.,1.);
    float warm=warmth/weight;
    float alpha=1.-exp(-weight*(.87-.28*heat)*sqrt(power));
    vec3 tint=mix(vec3(.132,.123,.116),vec3(.56,.242,.092),warm);
    gl_FragColor=vec4(tint,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

export function buildSmoke(quality: string, fire: FlameUniforms, enabled: boolean) {
  const uniforms = {
    field: fire.field,
    t: fire.t,
    power: fire.power,
    heat: fire.heat,
    lo: { value: new T.Vector3() },
    hi: { value: new T.Vector3() },
    bend: { value: new T.Vector2() },
    wind: { value: new T.Vector2() },
  }
  const mat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: T.BackSide,
    vertexShader: volumeVertex,
    fragmentShader,
    defines: { STEPS: quality === 'high' ? 36 : 21 },
  })
  const mesh = new T.Mesh(new T.BoxGeometry(6.4, 3.5, 6.4), mat)
  mesh.name = 'Campfire · smoke wisps'
  mesh.renderOrder = 3
  return {
    mesh,
    update(f: FireState) {
      mesh.visible = enabled && f.power > 0
      const { windX: x, windZ: z } = f
      uniforms.bend.value.set(f.lean - 0.138 * x, f.depth - 0.138 * z)
      uniforms.wind.value.set(x, z)
      uniforms.lo.value.set(-0.55 + Math.min(0, x * 0.87), 0.237, -0.55 + Math.min(0, z * 0.87))
      uniforms.hi.value.set(0.55 + Math.max(0, x * 0.87), 1.717, 0.55 + Math.max(0, z * 0.87))
    },
  }
}
