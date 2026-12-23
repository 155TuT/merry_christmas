import * as THREE from 'three'
import type { Skylight } from './skylight.ts'
import { crystalGLSL } from './crystals.ts'
import { rolls } from '../christmas/snowman-form.ts'
import { firSite, hearthSite, snowmanSite } from '../christmas/site.ts'

const vertexShader = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
attribute vec2 climate;
attribute vec3 horizon;
attribute vec2 cover;
attribute vec3 festivalLight;
varying vec3 vFestival;
varying vec2 vCover;
varying vec3 vHorizon;
varying vec2 vClimate;
varying vec3 vNormalW,vWorld;
void main() {
  vClimate=climate;
  vCover=cover;
  vFestival=festivalLight;
  vHorizon=horizon;
  vNormalW=normal;
  vec3 transformedNormal=normalMatrix*normal;
  vec4 worldPosition=modelMatrix*vec4(position,1.);
  vWorld=worldPosition.xyz;
  vec4 mvPosition=viewMatrix*worldPosition;
  gl_Position=projectionMatrix*mvPosition;
  #include <shadowmap_vertex>
}`

const fragmentShader = /* glsl */ `
#include <common>
#include <packing>
uniform bool receiveShadow;
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform sampler2D uField,uIrradiance,uSky;
uniform float uLamp;
uniform vec3 uWindow;
uniform vec4 uEmber;
uniform vec3 uBowl,uBough,uFigure;
uniform sampler2D uStoneTop,uShingle,uContact;
uniform float uPatchSize;
uniform float uYule,uIce;
varying vec3 vFestival;
varying vec2 vCover;
varying vec3 vHorizon;
varying vec2 vClimate;
varying vec3 vNormalW,vWorld;
float gauss(float d){return exp(-d*d);}
${crystalGLSL}

// A low extended light passing over an uneven stone rim. The horizon
// comes from the actual scan of the assembled fire pit in its local frame.
float bowlShade(vec3 p,float r) {
  vec2 ray=p.xz-uBowl.xz;
  float theta=atan(ray.x,ray.y)/6.283185307+.5;
  float limit=textureLod(uStoneTop,vec2(theta,.5),0.).r*.26+uBowl.y;
  float reach=clamp(${(0.45 * hearthSite.scale).toFixed(5)}/max(.01,r),0.,1.);
  float altitude=mix(uEmber.y,p.y,reach);
  float radius=.041+.322*(1.-reach);
  return .16+.84*smoothstep(-radius,radius,altitude-limit);
}
// Project the two lower snow rolls on the bank from the moving
// luminous centre. At the snowman's foot the silhouette is tight;
// farther down the bank the penumbra grows with the angular flame size.
float fireVisibility(vec3 p,vec3 H) {
  if(p.x<uFigure.x-.52) return 1.;
  vec3 q=p-uFigure;
  float shade=0.;
  ${rolls
    .slice(0, 2)
    .map(
      ({ y, rx, ry, rz }) => `
  {
    vec3 origin=q-vec3(0.,${y.toFixed(4)},0.);
    const vec3 shape=vec3(1.,${(rx / ry).toFixed(4)},${(rx / rz).toFixed(4)});
    vec3 path=H*shape;
    float t=clamp(-dot(origin*shape,path)/max(.001,dot(path,path)),0.,1.);
    float miss=length(origin*shape+t*path)-${rx.toFixed(4)};
    float halfWidth=.028+.45*t;
    shade=max(shade,1.-smoothstep(-halfWidth,halfWidth,miss));
  }`,
    )
    .join('')}
  return 1.-.94*shade;
}
float specularIce(vec3 N, vec3 L, vec3 V, float rough) {
  vec3 H=normalize(L+V);
  float nh=saturate(dot(H,N)), lh=saturate(dot(H,L));
  float d=rough*rough/(PI*pow2(1.+nh*nh*(rough*rough-1.)));
  float F=.018+.982*pow(1.-lh,5.);
  return d*F/(.36+3.64*saturate(dot(V,N)));
}

// Projected solid angle of a diffuse window, including a broad penumbra
// from the reveal. A small multi-directional term approximates the warm
// spill from the surrounding clapboard.
vec3 lamplight(vec3 N,vec3 V,float grains) {
  if(abs(vWorld.x-uWindow.x)>10. || abs(vWorld.z-uWindow.z)>10.) return vec3(0.);
  const vec3 forward=vec3(.95630476,0.,.2923717);
  const vec3 along=vec3(.2923717,0.,-.95630476);
  float sum=0.;
  for(int i=0;i<6;i++) {
    // Solid angle of each sash opening. Window normals and light travel
    // directions are in world space, so light never leaks behind the wall.
    vec3 pane=uWindow+along*(float(i%2)-.5)*.7555;
    pane.y+=(float(i/2)-1.)*.4595;
    vec3 delta=pane-vWorld;
    vec3 W=normalize(delta);
    float exitCos=max(0.,dot(-W,forward));
    float sideways=dot(W,along);
    float reveal=smoothstep(.005,.54,exitCos)*(1.-smoothstep(.48,.89,abs(sideways)));
    float scale=(.047*smoothstep(.0,.22,exitCos)+.953*reveal*(.17+.83*exitCos))/(dot(delta,delta)+.25);
    float skyline=(i%2==0)?vHorizon.x:vHorizon.y;
    float area=smoothstep(-.245,.245,pane.y-skyline);
    scale*=.16+.84*area;
    float face=max(0.,dot(N,W));
    float diffuse=.29+.71*face;
    float shine=specularIce(N,W,V,.33);
    float glint=grains*pow(saturate(dot(N,normalize(W+V))),19.);
    sum+=scale*(diffuse+shine*face+glint*.52);
  }
  vec3 delta=uWindow-vWorld;
  vec3 bounce=vec3(.047,.030,.017)*exp(-dot(delta,delta)/17.)*smoothstep(-.16,.62,-dot(delta,forward));
  return vec3(6.29,3.94,2.08)*(sum/6.)+bounce;
}

void main() {
  vec3 p=vWorld;
  vec3 V=normalize(cameraPosition-p);
  vec3 L=normalize(vec3(-35.,45.,-18.));
  vec2 st=vec2(p.x+.37*p.z,p.z-.16*p.x);
  vec3 crust=texture2D(uField,st*vec2(.057,.145)).rgb-.5;
  vec4 grain=texture2D(uField,st*.38);
  vec3 powder=texture2D(uField,st*.77).rgb-.5;
  vec3 graded=texture2D(uField,st*vec2(.007,.014)).rgb-.5;
  float wall=vClimate.x, hollow=vClimate.y;
  float windShape=.72*crust.x+.31*graded.x;
  float snow=smoothstep(.28,.77,p.y+.24*windShape+.16*powder.b);
  snow*=smoothstep(.48,.83,vNormalW.y+.22*windShape);
  float ripple=mix(.25,.095,snow);
  vec2 fine=(crust.rg+1.12*(grain.gb-.5)+.94*powder.gb)*ripple;
  vec3 N=normalize(vNormalW+vec3(fine.x,0.,fine.y));
  float shadow=getShadowMask();
  float face=max(0.,dot(N,L));
  float facing=saturate(dot(N,V));
  float blueHorizon=saturate(.38+.68*N.y+.28*N.z);
  // Powder snow scatters light across the terminator. Keep that fill blue
  // while the top layer picks up the green, moving curtain above the bay.
  float skyView=.22+.78*smoothstep(-.25,3.4,wall);
  float visibility=clamp(1.-.45*hollow,.38,1.11);
  vec3 flux=texture2D(uIrradiance,N.xz*.5+.5).rgb;
  // Diffusion between grains redistributes part of the hemispheric
  // irradiance. Leave fine slope changes in the direct and glint terms.
  vec3 scattered=texture2D(uIrradiance,vec2(.5)).rgb;
  vec3 indirect=vec3(.0086,.005,.0338)*blueHorizon;
  indirect+=mix(flux,scattered,.31)*vec3(2.79,3.86,3.08)*(.64+.36*shadow);
  indirect*=mix(.41,1.,skyView)*(1.-.74*vHorizon.z);
  vec3 moon=vec3(.064,.113,.143)*(.32+.68*face);
  moon*=mix(.12,1.,shadow);
  float ice=specularIce(N,L,V,.32)*face*shadow;
  float frost=pow(saturate(1.-facing),4.)*(.48+.52*N.y);
  vec3 col=indirect+moon+vec3(.19,.24,.26)*ice+vec3(.044,.057,.072)*frost;
  vec4 flake=textureLod(uField,st*.089,.0);
  float crystal=smoothstep(.78,.978,flake.a+.08*powder.x);
  vec3 R=reflect(-V,normalize(N+vec3(flake.r-.5,0.,flake.g-.5)*.35));
  vec2 lookup=R.xy/max(.13,-R.z)/vec2(3.52,1.64)+vec2(.5,0.);
  vec3 sky=textureLod(uSky,lookup,1.75).rgb;
  float glint=crystal*smoothstep(.03,.38,-R.z)*smoothstep(.02,.15,R.y);
  col+=sky*(.007+.061*glint)*(.42+.58*shadow);
  vec4 rime=texture2D(uField,st*.17);
  float powderBed=pow(saturate(rime.a),3.0)-.172;
  col*=1.016+.042*windShape+.047*(grain.z-.5)+.051*powder.x+.055*graded.y+.085*(flake.a-.5)+.22*powderBed;
  float shelter=smoothstep(.68,2.65,wall)*.52+.48;
  float occluded=smoothstep(-1.,.7,(p.z+21.89)*.9563-(p.x+10.745)*.29237)*gauss((p.x+10.8)/5.4)*gauss((p.z+20.9)/3.6);
  col*=mix(vec3(1.),vec3(.34,.43,.69),occluded);
  col*=mix(shelter,1.,shadow*.52);
  vec3 windowFlux=uLamp*lamplight(N,V,crystal)*(.95+.13*grain.r+.11*powder.z);
  col+=windowFlux;
  // Faint reflected light from the red wall and houses up the road.
  col+=vec3(.030,.011,.003)*gauss(wall/1.3)*skyView;
  col+=vec3(.063,.027,.009)*gauss((p.x+18.)/5.1)*gauss((p.z+26.)/3.4);
  col*=mix(visibility,1.,.31)*(.60+.40*smoothstep(-.052,.37,wall));
  vec3 H=uEmber.xyz-p;
  float r=length(p.xz-uBowl.xz);
  vec2 shingle=texture2D(uShingle,(p.xz-uBowl.xz)/uPatchSize+.5).rg;
  col*=shingle.x;
  float hot=0.;
  if(r<8.5){
    float nv=max(0.,dot(N,normalize(H)));
    float scattering=(.25+.75*nv)*bowlShade(p,r);
    hot=(.03+.93*scattering)*uEmber.w/(dot(H,H)+.14)*(1.-smoothstep(6.7,8.5,r))*shingle.y*fireVisibility(p,H);
  }
  vec3 fireFlux=vec3(1.,.402,.127)*hot;
  vec3 G=uBough-p;
  float starFalloff=1./(1.+.55*dot(G.xz,G.xz));
  vec3 local=(vec3(.047,.025,.009)*starFalloff+vFestival)*uYule;
  col+=fireFlux+local;
  float contact=vCover.x*texture2D(uContact,(p.xz+vec2(14.5,23.))/12.).r;
  col*=contact;
  bool fireNear=hot>windowFlux.r;
  vec3 warm=normalize(fireNear?H:uWindow-p);
  vec3 direct=fireNear?fireFlux:windowFlux;
  if(local.r>direct.r) {
    warm=normalize(G-vec3(0.,2.15,0.));
    direct=local;
  }
  vec3 frostlight=vec3(.61,.79,1.07)*(.15+.85*shadow)*(.41+.59*face);
  vec3 spark=glints(st,normalize(vNormalW),V,L,warm,min(vec3(1.61),direct*4.2),frostlight);
  col+=contact*spark*uIce;
  // The sintered rim holds meltwater. Inside the uneven cut, mineral
  // grains, black charcoal and residual islands of ice break up the soil.
  if(r<2.81) {
    float edge=vCover.y+.192*crust.g+.073*powder.x+.131*windShape+.052*(flake.a-.5);
    float wet=1.-smoothstep(.025,.414,edge);
    float soil=1.-smoothstep(-.086,.062,edge);
    vec3 grit=textureLod(uField,st*.517,0.).rgb;
    float pits=clamp(.56*crust.b+.61*grain.x+.31*(grit.y-.5),0.,1.);
    // The drainage channels lie only millimetres below saturated gravel.
    // The water surface levels out between stones. Crests stay diffuse.
    float height=p.y-uBowl.y;
    float basin=height+.021*crust.g+.033*windShape+.012*powder.b+.006*(grit.r-.5);
    float pool=(1.-smoothstep(-.003,.009,basin))*smoothstep(.83,.991,r);
    float water=wet*max(pool,.13+.56*smoothstep(.187,.587,pits+.17*powder.z));
    vec3 mineral=mix(vec3(.039,.035,.032),vec3(.215,.175,.139),pits);
    mineral*=.58+.62*grit.x+.76*(flake.a-.5);
    float soot=1.-smoothstep(.694,1.147,r+.12*powder.y+.24*crust.g);
    vec3 bed=mineral*mix(1.,.27,soot)*(1.-.59*water);
    bed*=vec3(.145,.209,.255)*shingle.x+fireFlux*1.82;
    col=mix(col*(1.-wet*(.103+.25*water)),bed,soil);
    vec3 film=normalize(N+vec3(grit.x-.5,0.,grit.z-.5)*.42);
    vec3 surface=normalize(mix(film,vec3(crust.x*.071,1.,crust.y*.071),pool*.92));
    vec3 ref=reflect(-V,surface);
    float fresnel=.021+.979*pow(1.-saturate(dot(surface,V)),5.);
    float sheen=specularIce(surface,normalize(H),V,mix(.214,.093,pool));
    vec3 overcast=textureLod(uSky,ref.xy/max(.13,-ref.z)/vec2(3.52,1.64)+vec2(.5,0.),1.6).rgb;
    // The wall of snow cuts off the low sky. The extended flame can
    // still be seen from channels that clear the intervening stone.
    float skyOpen=smoothstep(.087,.426,ref.y);
    vec3 reflected=overcast*.142*skyOpen+vec3(.023,.037,.048);
    float dist=max(0.,dot(H.xz,ref.xz)/max(.04,dot(ref.xz,ref.xz)));
    float miss=length(H.xz-ref.xz*dist);
    float plume=gauss(miss/.33)*gauss((ref.y*dist-H.y*.77)/.483);
    float flame=plume*(.22+.78*water)*(.4+2.34*fresnel)*uEmber.w*bowlShade(p,r);
    col+=water*(.18+.82*soil)*(min(1.53,sheen)*fireFlux*2.18+reflected*fresnel*shingle.x
        +vec3(1.41,.51,.095)*flame*shingle.y);
  }
  vec3 stone=vec3(.013,.022,.023)*(.56+crust.g+grain.r*.58);
  stone*=.39+.61*shadow;
  stone*=.42+.58*smoothstep(-.23,.58,p.y);
  vec3 light=mix(stone,col,snow);
  gl_FragColor=vec4(light,1.);
}`

export type SnowUniforms = ReturnType<typeof snowUniforms>

function snowUniforms(field: THREE.Texture, windowPosition: THREE.Vector3, skylight: Skylight) {
  const terrainMap = (): THREE.IUniform<THREE.DataTexture | null> => ({ value: null })
  return {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
    uField: { value: field },
    uWindow: { value: windowPosition },
    uLamp: { value: 1 },
    uFigure: { value: new THREE.Vector3(snowmanSite.x, snowmanSite.y, snowmanSite.z) },
    uBowl: { value: new THREE.Vector3(hearthSite.x, hearthSite.y, hearthSite.z) },
    uBough: { value: new THREE.Vector3(firSite.x, firSite.y + 2.36 * firSite.scale, firSite.z) },
    uEmber: { value: new THREE.Vector4(hearthSite.x, hearthSite.y + 0.72, hearthSite.z, 0) },
    uStoneTop: terrainMap(),
    uShingle: terrainMap(),
    uContact: terrainMap(),
    uPatchSize: { value: 1 },
    uYule: { value: 1 },
    uIce: { value: 1 },
    uIrradiance: { value: skylight.irradiance.texture },
    uSky: { value: skylight.radiance.texture },
  }
}

export function snowMaterial(field: THREE.Texture, windowPosition: THREE.Vector3, skylight: Skylight) {
  const material = new THREE.ShaderMaterial({
    name: 'Coastal snow · diffuse, ice and snow shadow',
    lights: true,
    vertexShader,
    fragmentShader,
  })
  return Object.assign(material, { uniforms: snowUniforms(field, windowPosition, skylight) })
}
