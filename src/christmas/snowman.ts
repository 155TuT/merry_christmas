import * as T from 'three'
import type { SnowUniforms } from '../coast/snow.ts'
import type { SnowmanScarf } from './scarf.ts'
import { surfaceTexture } from '../field.ts'
import { crystalGLSL } from '../coast/crystals.ts'
import { sculptSnowman } from './snowman-geometry.ts'

// The tip and puff swing about the pinched fold. Use the same bend for
// the shadow caster, without updating any of the static snow attributes.
const hat = /* glsl */ `
attribute float finish;
uniform vec2 lean;
mat3 hood(vec3 p) {
  float bend=abs(finish-3.)<.5?smoothstep(.37,.791,uv.y):step(7.5,finish);
  float x=lean.x*bend, z=lean.y*bend;
  float c=cos(z), s=sin(z), a=cos(x), b=sin(x);
  return mat3(a,b,0., -b*c,a*c,-s, -b*s,a*s,c);
}
vec3 fold(vec3 p,mat3 turn) {
  const vec3 pivot=vec3(.319,1.83,.036);
  return pivot+turn*(p-pivot);
}
`

const vertex = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
${hat}
varying vec3 textile, pointLocal, pointW, normalW, thread;
varying vec3 hearth;
uniform vec4 ember;

void main(){
  mat3 swing=hood(position);
  pointLocal=fold(position,swing);
  vec4 worldPosition=modelMatrix*vec4(pointLocal,1.);
  vec4 mvPosition=viewMatrix*worldPosition;
  pointW=worldPosition.xyz;
  vec3 n=swing*normal;
  vec3 transformedNormal=normalMatrix*n;
  normalW=normalize(mat3(modelMatrix)*n);
  hearth=mat3(modelMatrix)*(ember.xyz-pointLocal);
  thread=color;
  textile=vec3(uv,finish);
  gl_Position=projectionMatrix*mvPosition;
  #include <shadowmap_vertex>
}`

const fragment = /* glsl */ `
#include <common>
#include <packing>
uniform bool receiveShadow;
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform sampler2D grain,irradiance;
uniform float ice,glow;
uniform vec4 ember;
uniform bool dressed;
uniform vec3 hem[48];
varying vec3 textile, pointLocal, pointW, normalW, thread;
varying vec3 hearth;
${crystalGLSL}

// Ribbon cross sections in the snowman's frame. Diffuse occlusion is
// limited to the contact region. The second term follows the fire ray,
// with increasing penumbra as the ends lift away from the snow.
vec2 drape(vec3 p) {
  if(!dressed||p.y>1.41||p.y<.21)return vec2(1.);
  // The wrapped section sits below the chin, all the way round the neck.
  // The exposed snow sees progressively more of the sky outside its rim.
  float seam=1.-smoothstep(.043,.137,abs(p.y-1.268-.017*p.x));
  vec2 contact=vec2(1.-.67*seam,1.-.74*seam);
  if(p.z<-.11)return contact;
  vec3 ray=normalize(ember.xyz-p);
  float d2=.16, shade=0.;
  for(int i=0;i<48;i+=2){
    vec3 a=hem[i]-p, b=hem[i+1]-hem[i];
    vec3 q=a-b*clamp(dot(a,b)/max(.00001,dot(b,b)),0.,1.);
    d2=min(d2,dot(q,q));
    vec3 u=a-ray*dot(a,ray), v=b-ray*dot(b,ray);
    float t=clamp(-dot(u,v)/max(.00001,dot(v,v)),0.,1.);
    vec3 delta=u+t*v;
    float h=dot(a+t*b,ray);
    float pen=.042+.211*max(h,0.);
    float area=1.-smoothstep(.14,.86,h);
    shade=max(shade,area*smoothstep(-.013,.035,h)*(1.-smoothstep(0.,pen*pen,dot(delta,delta))));
  }
  float zone=smoothstep(.21,.33,p.y)*(1.-smoothstep(1.302,1.41,p.y))*smoothstep(-.11,.058,p.z);
  return contact*vec2(1.-.67*zone*exp(-151.*d2),1.-.78*zone*shade);
}

void main(){
  vec3 p=pointLocal, V=normalize(cameraPosition-pointW);
  vec3 N0=normalize(normalW), L=normalize(vec3(-35.,45.,-18.));
  vec3 F=normalize(hearth);
  float nf=dot(N0,F), moon=max(0.,dot(N0,L));
  vec2 st=vec2(p.x+.57*p.z,p.y-.43*p.z);
  vec2 uv=vec2(p.z-.36*p.y,p.x+.27*p.z+.68*p.y);
  vec4 fleck=texture2D(grain,st*.931);
  vec3 frost=mix(texture2D(grain,st*2.19).rgb,texture2D(grain,uv*2.03).rgb,.49)-.5;
  vec3 ridges=texture2D(grain,st*.163).rgb-.5;
  float fine=textureLod(grain,st*.721,0.).a+textureLod(grain,uv*.718,0.).a-1.;
  vec3 N=normalize(N0+.119*(fleck.rgb-.5)+.103*frost);
  float shadow=getShadowMask();
  float incoming=ember.w/(dot(hearth,hearth)+.125);
  float facing=saturate(dot(N0,V));
  vec3 sky=texture2D(irradiance,.5+.5*N0.xz).rgb;
  vec3 skyTop=texture2D(irradiance,vec2(.5)).rgb;
  vec3 reflected=mix(sky,skyTop,.41)*vec3(2.91,3.34,3.09);
  reflected*=.52+.48*smoothstep(-.51,.83,N0.y);
  vec3 ambient=reflected+vec3(.061,.097,.137)*(.318+.682*smoothstep(-.64,.75,N0.y));
  ambient+=glow*vec3(.002,.009,.007);
  vec3 cold=ambient+vec3(.057,.101,.137)*(.137+.863*moon)*mix(.16,1.,shadow);
  vec3 heat=vec3(1.,.383,.124)*incoming;
  float f=textile.z;
  vec3 light;
  if(f<.5){
    vec2 ao=drape(p);
    float diffuse=clamp(.22+.778*dot(N,F),0.,1.);
    // A carrot casts a soft, short shadow as the fire moves beside it.
    vec3 ray=normalize(ember.xyz-p);
    vec3 carrot=vec3(-.007,1.473,.293)-p;
    float gap=dot(ray,carrot);
    float miss=length(carrot-ray*gap);
    float root=smoothstep(0.,.051,gap)*(1.-smoothstep(.075,.143,gap));
    float noseShade=1.-.54*root*(1.-smoothstep(.018,.058,miss));
    // Snow packed around the base sees less sky and less bounce from
    // the hearth. Keep the direct light on the exposed slope intact.
    float seat=1.-smoothstep(.006,.125,p.y+.011*ridges.x+.006*frost.x);
    float outward=dot(normalize(p.xz),normalize(ember.xz));
    float bounce=(.061+.081*(1.-N.y))*(1.-seat*mix(.88,.43,smoothstep(-.35,.58,outward)));
    vec3 fire=heat*(bounce+diffuse)*ao.y*noseShade;
    vec3 edge=vec3(.028,.043,.055)*pow(1.-facing,4.);
    light=thread*(cold+fire+edge);
    vec2 cylinder=vec2(atan(p.x,p.z),p.y);
    float pocket=pow(saturate(texture2D(grain,cylinder*vec2(.89,2.8)).x),4.);
    float rind=.125*fine+.12*frost.r+.059*ridges.y+.134*(fleck.a-.5);
    light*=1.+rind+.18*(pocket-.13);
    // Cylindrical ice coordinates let facets on the steep front face
    // catch side light just as the horizontal powder bank catches moonlight.
    vec3 tangent=normalize(vec3(N0.z,0.,-N0.x));
    mat3 frame=mat3(tangent,N0,cross(tangent,N0));
    vec3 spark=glints(cylinder*vec2(.374,1.)*1.93,vec3(0.,1.,0.),
                      V*frame,L*frame,F*frame,min(vec3(1.43),fire*3.7),
                      vec3(.62,.81,1.09)*(.36+.64*moon));
    light+=ice*.78*spark;
    float charcoal=smoothstep(.39,.787,textile.x+.117*fine);
    light*=mix(vec3(1.),vec3(.038,.031,.029),charcoal);
    light*=ao.x*(1.-.36*seat);
  }else if(f<1.5){
    // Damp dark pebbles. A reflection of the sky is visible above the
    // smaller orange catchlight on the side facing the flames.
    vec3 H=normalize(F+V);
    float flame=.29*pow(saturate(dot(N,H)),29.)+1.21*pow(saturate(dot(N,H)),128.);
    float pin=pow(saturate(dot(N,normalize(V+L))),82.);
    light=thread*(cold+heat*max(0.,nf))*(.94+.36*fleck.r+.14*fine);
    light+=vec3(.18,.211,.235)*pin+heat*flame+.009*vec3(.76,.91,1.)*saturate(N.y);
  }else if(f<2.5){
    vec2 carrot=vec2(textile.y*1.38,cos(textile.x+.41)*.092);
    vec4 peel=texture2D(grain,carrot);
    float stria=smoothstep(.42,.77,peel.g)*(1.-smoothstep(.027,.076,fwidth(textile.y)));
    float grainLine=texture2D(grain,carrot.yx*vec2(7.3,.082)).x;
    float skin=1.-.221*stria+.121*fine+.153*frost.x+.117*(grainLine-.5);
    vec3 glowThrough=heat*(.36+.74*max(0.,dot(N,F)));
    light=thread*skin*(cold*1.61+glowThrough+vec3(.053,.025,.01));
    light+=heat*.086*pow(saturate(dot(N,normalize(V+F))),22.);
  }else if(f<4.5||abs(f-6.)<.5||f>7.5){
    float fleece=f>3.5?1.:0.;
    float nap=1.+(.129+.111*fleece)*fine+.249*frost.x+.174*ridges.y;
    float wrap=.217+.126*fleece;
    vec3 cloth=thread*nap*(1.21*cold+heat*max(.077,(dot(N,F)+wrap)/(1.+wrap)));
    float fuzz=pow(1.-facing,2.7);
    light=cloth+mix(vec3(.044,.009,.015),vec3(.059,.064,.071),fleece)*fuzz;
    light+=thread*vec3(.026,.018,.02)*(.73+.46*glow)*(1.-fleece);
  }else{
    float bark=.81+.34*fleck.b+.29*fine+.31*ridges.g;
    light=thread*bark*(cold+heat*max(.126,dot(N,F)));
  }
  gl_FragColor=vec4(max(vec3(0.),light),1.);
}`

type SnowLighting = Pick<SnowUniforms, 'uField' | 'uIce' | 'uIrradiance'>

export function createSnowman(snow: Partial<SnowLighting> = {}) {
  const { figure, limbs } = sculptSnowman()
  const group = new T.Group()
  group.name = 'Snowman · sea pebbles, willow and a drooping cap'
  const lean = { value: new T.Vector2() },
    ember = { value: new T.Vector4(-2.48, 0.76, 0, 0) }
  const hem = { value: new Float32Array(3 * 48) },
    dressed = { value: false }
  const grain = snow.uField ?? { value: surfaceTexture(128) }
  const uniforms = {
    ...T.UniformsUtils.clone(T.UniformsLib.lights),
    grain,
    ice: snow.uIce ?? { value: 1 },
    irradiance: snow.uIrradiance ?? { value: null },
    ember,
    glow: { value: 0 },
    lean,
    hem,
    dressed,
  }
  const material = new T.ShaderMaterial({
    name: 'Packed snow · fire, powdered ice and shaded wool',
    vertexColors: true,
    lights: true,
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms,
  })
  const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking })
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.lean = lean
    shader.vertexShader =
      hat +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        'vec3 transformed=fold(position,hood(position));',
      )
  }
  const body = new T.Mesh(figure, material),
    arms = new T.Mesh(limbs, material)
  body.name = 'Three snow rolls with a carrot, a charcoal smile and a felt cap'
  arms.name = 'Twigs pushed into the middle roll'
  for (const mesh of [body, arms]) {
    mesh.receiveShadow = mesh.castShadow = true
    mesh.customDepthMaterial = depth
    group.add(mesh)
  }

  function update(t: number, localWind: T.Vector3, emberLocal?: T.Vector4, glow = 0, scarf?: SnowmanScarf) {
    if (emberLocal) ember.value.copy(emberLocal)
    uniforms.glow.value = glow
    // A soft felt hinge with a 19 cm drop and a heavy pom-pom. Pressure
    // varies with speed squared. Hold the brim fixed on the head.
    const speed = Math.min(2.8, localWind.length())
    const gust = 0.91 + 0.122 * Math.sin(2.37 * t - 0.54) + 0.079 * Math.sin(t * Math.sqrt(9.81 / 0.19))
    const load = 0.024 * speed * gust
    lean.value.set(load * localWind.x, load * localWind.z).clampLength(0, 0.197)
    dressed.value = !!scarf
    if (scarf) {
      const p = scarf.cloth.geometry.attributes.position
      const rows = scarf.centre.length,
        cols = p.count / (2 * rows)
      for (let j = 0; j < 24; j++) {
        const span = j < 12 ? scarf.left : rows - 1 - scarf.right
        const step = Math.round(((span + 12) * (j % 12)) / 11)
        const row = j < 12 ? step : rows - 1 - step
        for (let edge = 0; edge < 2; edge++) {
          const k = cols * row + edge * (cols - 1)
          const start = (j * 2 + edge) * 3
          hem.value[start] = p.getX(k)
          hem.value[start + 1] = p.getY(k)
          hem.value[start + 2] = p.getZ(k)
        }
      }
    }
  }

  function dispose() {
    group.removeFromParent()
    group.clear()
    if (!snow.uField) grain.value.dispose()
    for (const item of [material, depth, figure, limbs]) item.dispose()
  }
  return { group, body, arms, update, dispose }
}
