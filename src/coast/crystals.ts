// Only the uppermost layer of a powder bank contributes individually
// resolved glints. Below it repeated refraction gives a diffuse blue fill.
// A feature point and facet slope are fixed to each patch in world space.
// The response changes with the half direction, never with a frame seed.
export const crystalGLSL = /* glsl */ `
vec4 iceHash(vec2 p){
  vec4 q=fract(p.xyxy*vec4(.1031,.1021,.0973,.1099));
  q+=dot(q,q.wzxy+31.32);
  return fract((q.xxyz+q.yzzw)*q.zywx);
}
float microfacet(vec3 n,vec3 v,vec3 l,float focus) {
  vec3 h=normalize(l+v);
  float cosA=clamp(dot(n,h),0.,1.);
  return exp2((cosA-1.)*focus);
}
vec3 glints(vec2 uv,vec3 N,vec3 V,vec3 L,vec3 warm,vec3 direct,vec3 cold) {
  vec2 fx=dFdx(uv),fy=dFdy(uv);
  float det=fx.x*fy.y-fx.y*fy.x;
  float a=abs(det);
  if(a<1.e-9||a>.0065) return vec3(0.);
  // Project a physical patch back into the local pixel footprint. An
  // almost subpixel grain retains its integrated energy when zooming out.
  const float rate=12.8;
  vec2 id=floor(uv*rate);
  vec4 site=iceHash(id+81.2);
  vec2 offset=(fract(uv*rate)-.5-(site.xy-.5)*.65)/rate;
  vec2 px=vec2(offset.x*fy.y-offset.y*fy.x,offset.y*fx.x-offset.x*fx.y)/det;
  float sigma2=.247+min(.86,.000009/a);
  float footprint=exp(-.5*dot(px,px)/sigma2);
  footprint*=1.-smoothstep(.0009,.0065,a);
  vec4 shape=iceHash(id+vec2(-61.63,26.53));
  vec3 facet=normalize(N+vec3(site.z-.5,0.,site.w-.5)*1.52);
  float moonRay=microfacet(facet,V,L,441.);
  float redRay=microfacet(facet,V,warm,246.);
  // Nearby crystals vary in apparent area, even at the same tilt.
  float size=(.21+2.79*shape.z*shape.z*shape.z)*min(1.,.00104/(a+.00048));
  return footprint*size*(cold*moonRay+direct*redRay);
}
`
