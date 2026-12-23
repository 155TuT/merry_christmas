import { DataTexture, FloatType, RGBAFormat, type Color, type Matrix4, type Vector3 } from 'three'
import type { Harbour } from '../harbour/index.ts'
import type { Christmas } from '../christmas/index.ts'

// Row 0 contains the bulb centres in world space and powers, row 1 the
// glass transmittances in linear RGB and squared globe radii. The lamp
// list is consumed per flake. Family bounds cull most of it at night.
export function snowLights(harbour: Pick<Harbour, 'cabin' | 'garland'>, fir: Christmas['fir']) {
  const eaves = harbour.garland.bulbs,
    tree = fir.lights.line.bulbs
  const count = eaves.length + tree.length
  const data = new Float32Array(8 * count)
  function write(i: number, p: Vector3, dye: Color, power: number, matrix: Matrix4, radius: number) {
    p.clone()
      .applyMatrix4(matrix)
      .toArray(data, 4 * i)
    data[4 * i + 3] = power
    dye.toArray(data, 4 * (i + count))
    data[4 * (i + count) + 3] = radius * radius
  }
  harbour.cabin.updateWorldMatrix(true, false)
  fir.group.updateWorldMatrix(true, false)
  eaves.forEach(({ position, color, power, radius }, i) =>
    write(i, position, color, power, harbour.cabin.matrixWorld, radius),
  )
  const treeRadius = 0.0084 * fir.group.matrixWorld.getMaxScaleOnAxis()
  tree.forEach(({ p, colour, gain }, i) =>
    write(i + eaves.length, p, colour, gain, fir.group.matrixWorld, treeRadius),
  )
  const map = new DataTexture(data, count, 2, RGBAFormat, FloatType)
  map.name = 'Sources illuminating airborne crystals'
  map.needsUpdate = true
  return { map, eaves: eaves.length, count }
}

export const snowfallLight = /* glsl */ `
uniform sampler2D uBulbs;
uniform int uEaveCount,uBulbCount;
uniform float uLamp,uEaves,uYule,uGlow;
uniform vec3 uWindow,uBough,uStar;
uniform mat4 uFirLocal;
uniform mat3 uFirBasis;
uniform vec4 uEmber;

// An aggregate both reflects incident light and forward-scatters rays
// from sources behind it. Limit the forward peak for a finite emitter.
float phaseIce(vec3 ray,vec3 eye) {
  float cosine=dot(eye,ray)*inversesqrt(.013+dot(ray,ray));
  return .63+.74*cosine/(1.57-cosine);
}

// The solid angle of the small spherical light, normalised by the
// projected area so the measured power falls as 1/r² at a distance.
// This keeps a blue or green bulb distinct from its warm neighbours
// when a flake is just a few centimetres away.
float glassSource(float distance2,float radius2) {
  float s=max(radius2,distance2);
  return 2./(s*(1.+sqrt(max(0.,1.-radius2/s))));
}

vec3 flakesAtLights(vec3 p,vec3 eye,vec3 house,float turn) {
  // Ambient moonlight and sky irradiance, modulated by slow tumbling.
  vec3 L=vec3(.324,.451,.542)+uGlow*vec3(.038,.077,.054);
  L*=.82+.18*turn;
  vec3 d=p-uEmber.xyz;
  float r2=dot(d,d);
  if(r2<39. && uEmber.w>0.) {
    float power=(1.-smoothstep(19.,39.,r2))/(.19+r2);
    L+=vec3(1.,.355,.091)*(uEmber.w*power*phaseIce(d,eye)*1.73);
  }

  // Six emitting panes and the angular cut-off of the side-wall reveal.
  d=p-uWindow;
  if(uLamp>0. && dot(d,d)<64. && house.x>3.39) {
    vec3 forward=vec3(.95630476,0.,.2923717);
    vec3 along=vec3(.2923717,0.,-.95630476);
    float flux=0.;
    for(int i=0;i<6;i++){
      vec3 r=d-along*((float(i%2)-.5)*.7555);
      r.y-=(float(i/2)-1.)*.4595;
      float s=dot(r,r),a=dot(r,forward)*inversesqrt(.04+s);
      float side=abs(dot(r,along))*inversesqrt(.04+s);
      float cone=.11+.89*smoothstep(.02,.52,a)*(1.-smoothstep(.52,.9,side));
      flux+=a*cone*phaseIce(r,eye)/(.28+s);
    }
    L+=vec3(2.1,1.23,.54)*flux*uLamp*(1.-smoothstep(33.,64.,dot(d,d)));
  }

  // Light coloured by the closest bulbs stays local to their run. A
  // flake crossing a red-blue pair changes hue as well as brightness.
  if(uEaves>0. && p.y>1.8 && p.y<10.5 && abs(house.x)<6.6 &&
     house.z> -14.8 && house.z<3.2) {
    vec3 flux=vec3(0.);
    for(int i=0;i<uEaveCount;i++) {
      vec4 source=texelFetch(uBulbs,ivec2(i,0),0);
      d=p-source.xyz;
      r2=dot(d,d);
      if(r2>6.25)continue;
      vec4 dye=texelFetch(uBulbs,ivec2(i,1),0);
      flux+=dye.rgb*(source.w*phaseIce(d,eye)*(1.-smoothstep(1.4,6.25,r2))*glassSource(r2,dye.w));
    }
    L+=flux*(.305*uEaves);
  }
  vec3 star=p-uStar;
  if(uYule>0. && dot(star.xz,star.xz)<13. && abs(star.y+1.7)<4.1) {
    vec3 flux=vec3(0.);
    for(int i=uEaveCount;i<uBulbCount;i++){
      vec4 source=texelFetch(uBulbs,ivec2(i,0),0);
      d=p-source.xyz;
      // The lamp centres are attached to animated needle sprays.
      // Leave room for their full sway envelope in the coarse test.
      if(dot(d,d)>4.41) continue;
      vec3 local=(uFirLocal*vec4(source.xyz,1.)).xyz;
      d-=uFirBasis*swayAt(local);
      r2=dot(d,d);
      if(r2>3.24)continue;
      float escape=smoothstep(-.16,1.,dot(source.xz-uBough.xz,d.xz)+.26);
      vec4 dye=texelFetch(uBulbs,ivec2(i,1),0);
      flux+=dye.rgb*(source.w*phaseIce(d,eye)*escape*(1.-smoothstep(.71,3.24,r2))*glassSource(r2,dye.w));
    }
    float paper=(1.-smoothstep(6.5,12.7,dot(star,star)))*phaseIce(star,eye)/(.21+dot(star,star));
    L+=uYule*(.095*flux+vec3(.57,.35,.144)*paper);
  }
  // Compress peaks as a triplet to preserve the dye colour near a bulb.
  return L/(1.+.23*max(0.,max(L.r,max(L.g,L.b))-1.3));
}
`
