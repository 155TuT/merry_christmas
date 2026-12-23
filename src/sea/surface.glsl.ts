import { spectrum, swellGLSL, windGLSL, bandUV } from './waves.ts'

export const seaVertex = /* glsl */ `
uniform float uPhase[${spectrum.length}];
uniform vec2 uForward;
varying vec3 vWorld;
varying float vDepth;
void main(){
  vec2 p=cameraPosition.xz + uForward*position.z + vec2(-uForward.y,uForward.x)*position.x;
  float dist=length(p-cameraPosition.xz);
  float wave=0.;
  ${swellGLSL}
  vWorld=vec3(p.x,wave,p.y);
  vec4 mv=viewMatrix*vec4(vWorld,1.);
  vDepth=-mv.z;
  gl_Position=projectionMatrix*mv;
}`

export const seaFragment = /* glsl */ `
uniform float uPhase[${spectrum.length}],uRipple,uGlow,uGust;
uniform vec2 uDrift[5];
uniform vec2 uTexel,uNearFar;
uniform vec4 uKeel[3];
uniform vec3 uBeam;
uniform mat4 uVP, uMirrorVP;
uniform vec4 uInvDepth;
uniform sampler2D uShelf, uDepth, uReflection, uReflectDepth, uField;
uniform sampler2D uBed;
uniform float uSharpness;
varying vec3 vWorld;
varying float vDepth;
float sat(float x) { return clamp(x,0.,1.); }
float sq(float x) { return x*x; }

// The perpendicular and parallel terms diverge near Brewster's angle.
// Use the unpolarized dielectric solution for air to cold sea water.
float fresnel(float c) {
  const float ior=1.337;
  float ct=sqrt(1.-(1.-c*c)/(ior*ior));
  return .5*(sq((c-ior*ct)/(c+ior*ct))+sq((ior*c-ct)/(ior*c+ct)));
}

float eyeZ(vec2 uv) {
  float d=textureLod(uDepth,uv,0.).r;
  return uNearFar.x*uNearFar.y / mix(uNearFar.y,uNearFar.x,d);
}
vec2 mirrorUV(vec3 dir) {
  vec4 h=uMirrorVP*vec4(dir,0.);
  return h.xy/h.w*.5+.5;
}
vec3 mirrorColor(vec2 uv,float blur) {
  return textureLod(uReflection,clamp(uv,.001,.999),max(0.,blur+uSharpness)).rgb;
}
float mirrorZ(vec2 uv) {
  vec4 h=vec4(uv,textureLod(uReflectDepth,uv,0.).r,1.)*2.-1.;
  return 1./max(dot(h,uInvDepth),.00001);
}
// In the western inlet a low outcrop intercepts rays from the distant
// lamps. Resolve four visibility samples separately: interpolating z
// itself would put a false cliff between the rock and the open sky.
float skerryRay(vec2 uv,float d) {
  float z=mirrorZ(uv),ratio=1.-d/z;
  float bank=smoothstep(215.,264.,z)*(1.-smoothstep(771.,971.,z));
  return bank*smoothstep(-.13,-.03,ratio)*(1.-smoothstep(.015,.32,ratio));
}
float skerryContact(vec2 uv,float d) {
  vec2 size=vec2(textureSize(uReflectDepth,0));
  vec2 q=uv*size-.5,base=(floor(q)+.5)/size,f=fract(q);
  vec2 stepUV=1./size;
  float a=mix(skerryRay(base,d),skerryRay(base+vec2(stepUV.x,0.),d),f.x);
  float b=mix(skerryRay(base+vec2(0.,stepUV.y),d),skerryRay(base+stepUV,d),f.x);
  return mix(a,b,f.y);
}
float distanceToKeel(vec2 p, vec4 ends, float beam) {
  // The stems rake. A fit to the actual immersed cross-sections is
  // appreciably narrower than the gunwales, especially at the bow.
  vec2 v=(ends.zw-ends.xy)*.956;
  vec2 local=p-(ends.xy+ends.zw-v)*.5;
  float u=sat(dot(local,v)/dot(v,v));
  return length(local-v*u)-.368*beam*pow(4.*u*(1.-u),1.16);
}
float distToPier(vec2 p){
  vec2 v=uKeel[2].zw-uKeel[2].xy;
  vec2 delta=p-uKeel[2].xy;
  return length(delta-v*sat(dot(delta,v)/dot(v,v)))-.46*uBeam.z;
}

// Projected, rough dielectric reflection. Near silhouettes use their actual
// optical distance behind the plane. The unresolved slopes are integrated
// in the plane of incidence, with more visible facets facing the observer
// at grazing angles. This also widens the sources vertically in the water.
vec3 reflectSea(vec3 V, vec3 N, float ndv, float contact, float rough, float fog, out float shelter) {
  vec3 virtualRay=vWorld-cameraPosition*vec3(1.,-1.,1.);
  vec3 flatDir=normalize(virtualRay), r=reflect(-V,N);
  vec2 center=mirrorUV(flatDir), perturbed=mirrorUV(r);
  float z=mirrorZ(center);
  float surfaceDistance=(uMirrorVP*vec4(virtualRay,0.)).w;
  // A wave can reflect past the edge of a boat or bring a sliver of it
  // into view. Probe the new ray at the height of the gunwale first.
  // The final parallax uses the reflected depth at that intersection.
  if(surfaceDistance<76.) {
    float ratio=clamp(1.-surfaceDistance/z,.054,.132);
    float candidate=mirrorZ(center+(perturbed-center)*ratio);
    z=mix(candidate,z,smoothstep(57.,76.,surfaceDistance));
  }
  float distanceRatio=sat(1.-surfaceDistance/z);
  // Bound the extra depth taps to the projection of the three reefs.
  // The lower ledges subtend only a small fraction of the sky's warp.
  float skerry=0.;
  vec2 ledge=mix(center,perturbed,.074);
  if(vWorld.x<.46*vWorld.z && vWorld.x>1.26*vWorld.z && vWorld.z< -110. && vWorld.z> -713.)
    skerry=skerryContact(ledge,surfaceDistance);
  shelter=(1.-smoothstep(1.,10.,z-surfaceDistance))*(1.-smoothstep(55.,96.,z));
  shelter=max(shelter,.79*skerry);
  vec2 warp=(perturbed-center)*clamp(distanceRatio,.054,1.);
  vec2 c=center+warp;
  float nearWeight=1.-smoothstep(62.,138.,z);
  float hull=max(nearWeight,contact*.50);
  vec2 delta=mirrorUV(flatDir+vec3(0.,.10,0.))-center;
  float grazing=1.-smoothstep(.012,.224,ndv);
  vec2 axis=delta*mix(.21+rough*.96,.53+rough*.51,grazing);
  axis.x+=delta.y*.047*(rough-.6);
  float stretch=mix(.32,1.,distanceRatio);
  float mip=mix(.46,3.02,1.-hull);
  vec3 sharp=mirrorColor(c,mip);
  vec2 nearAxis=delta*(.039+.22*stretch)*clamp(distanceRatio,.055,1.);
  vec3 local=sharp*.50+mirrorColor(c-nearAxis,mip+.35)*.25+mirrorColor(c+nearAxis,mip+.35)*.25;
  vec2 axisOrigin=c+axis*(grazing*.99+.03);
  vec3 blur=mirrorColor(axisOrigin,3.3)*.19;
  blur+=mirrorColor(axisOrigin+axis*.44,3.45)*.19;
  blur+=mirrorColor(axisOrigin-axis*.44,3.45)*.18;
  blur+=mirrorColor(axisOrigin+axis*.94,3.85)*.15;
  blur+=mirrorColor(axisOrigin-axis*.94,3.85)*.13;
  blur+=mirrorColor(axisOrigin+axis*1.55,4.14)*.10;
  blur+=mirrorColor(axisOrigin+axis*2.36,4.60)*.06;
  float blurry=mix(.20+.49*rough,.91,grazing)*(1.-hull);
  vec3 col=mix(local,blur,blurry);
  if(skerry>0.) col=mix(col,mirrorColor(ledge,.4),skerry*.88);
  // The shore screens some of the light received from higher up the
  // sky. Narrow dark valleys should remain visible in its reflection.
  float exposed=smoothstep(.05,.30,col.g);
  vec3 veil=mix(vec3(.48,.56,.73),vec3(.92,.998,.946),exposed);
  float rim=smoothstep(.947,1.,grazing);
  return col*mix(veil,vec3(.77,.88,.95),fog*.73)+vec3(.004,.010,.010)*grazing
      +vec3(.007,.014,.008)*smoothstep(.56,.91,grazing)*(1.-.93*rim);
}

float waterDepth(vec2 p) {
  vec2 uv=(p+vec2(12.,48.))/vec2(44.8,32.);
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  return mix(12.*sq(textureLod(uBed,uv,0.).r),12.,smoothstep(.458,.5,edge));
}
vec3 transmittance(vec3 V, vec3 N, vec2 uv, float gap, float glow, float draft){
  vec3 deep=mix(vec3(.0009,.005,.008),vec3(.002,.011,.015),glow);
  if (gap>48. && draft>7.) return deep;
  vec3 ray=refract(-V,N,1./1.337);
  // Intersect the refracted ray with the shallow shelf. Two corrections
  // along its projected path keep the bent image on sloping seabed.
  float cosine=max(.52,-ray.y);
  float path=draft/cosine;
  for(int i=0;i<2;i++) {
    float h=waterDepth(vWorld.xz+ray.xz*path);
    path=mix(path,(h+vWorld.y)/cosine,.68);
  }
  path=max(.01,min(path,gap));
  vec4 q=uVP*vec4(vWorld+ray*path,1.);
  vec2 uv2=mix(uv,.5+.5*q.xy/q.w,smoothstep(.03,.52,gap));
  float z2=eyeZ(uv2);
  float valid=smoothstep(-.05,.12,z2-vDepth)*(1.-smoothstep(.27,1.2,abs(z2-q.w)));
  if(any(greaterThan(abs(uv2-.5),vec2(.496)))) valid=0.;
  vec3 sediment=vec3(.008,.015,.013)*(.43+.77*textureLod(uField,(vWorld.xz+ray.xz*path)*.09,1.6).r);
  vec3 bottom=mix(sediment,textureLod(uShelf,uv2,0.).rgb,valid);
  float travel=max(path,(z2-vDepth)*.54*valid);
  // Beer-Lambert attenuation and in-scattering, stronger red absorption.
  vec3 transmission=exp(-vec3(.53,.238,.195)*travel);
  return mix(deep,bottom,transmission);
}

float pathOfLight(vec3 V,vec3 N,vec3 light,float wind){
  vec3 L=normalize(light-vWorld);
  vec3 H=normalize(L+V);
  vec2 tilted=(H.xz-N.xz)/vec2(.064,.105);
  return exp(-dot(tilted,tilted)*.98)*(.22+.78*wind)*smoothstep(.99,1.,H.y);
}
void main(){
  vec2 uv=gl_FragCoord.xy*uTexel;
  vec2 p=vWorld.xz;
  vec2 dpdx=dFdx(p), dpdy=dFdy(p);
  // This sample measures the submerged path, never foreground coverage.
  // At a silhouette the pixel centre can be dry while a subsample is wet.
  float gap=eyeZ(uv)-vDepth;
  if(gap<=0.) gap=1.;
  vec3 V=normalize(cameraPosition-vWorld);
  float fog=smoothstep(55.,1050.,vDepth);
  float hullDist=min(distanceToKeel(p,uKeel[0],uBeam.x),distanceToKeel(p,uKeel[1],uBeam.y));
  float berth=min(hullDist,distToPier(p));
  float contact=1.-smoothstep(-.08,1.14,berth);
  vec2 slope=vec2(0.),swell=vec2(0.);
  ${windGLSL}
  // Sheltered patches at the quay and centimetre ripples at the waterline.
  vec3 breeze=texture2D(uField,${bandUV(0)}).rgb;
  vec3 wind=texture2D(uField,${bandUV(1)}).rgb;
  vec3 cap=texture2D(uField,${bandUV(2)}).rgb;
  vec3 cap2=texture2D(uField,${bandUV(3)}).rgb;
  // Long tilted, sheltered streaks break up reflections between gusts.
  vec3 patches=texture2D(uField,${bandUV(4)}).rgb;
  // In the lee of the spit, shorter waves decay faster than long swell.
  // This wind shadow is fixed to the bay, independent of viewing direction.
  vec2 delta=(p-vec2(48.,-85.))/vec2(66.,31.);
  float lee=exp(-dot(delta,delta))*(.81+.29*breeze.b);
  float ripples=(.18+.36*breeze.g+.22*wind.x+.47*patches.y)*(1.-.45*contact)*(1.-.41*lee);
  float reach=exp(-1.82*abs(berth));
  float ripple=sin(berth*18.-uRipple+cap.z)*reach;
  vec2 d=swell*(.13+.32*ripples)+ripples*uGust*(slope*.29 + (cap.rg-.5)*.022 + (cap2.gb-.5)*.014);
  d+=vec2(.009,.011)*ripple;
  d+=vec2(.014,.014)*(wind.rb-.5)+vec2(.008,.009)*(breeze.br-.5);
  d+=vec2(.013,.018)*(patches.rg-.5);
  float draft=max(.006,waterDepth(p)+vWorld.y);
  float tidal=1.-smoothstep(.04,.69,draft);
  d+=tidal*(cap.gb-.5)*.062;
  vec3 N=normalize(vec3(-d.x,1.,-d.y));
  float ndv=sat(dot(N,V));
  float shelter;
  vec3 refl=reflectSea(V,N,ndv,contact,ripples,fog,shelter);
  vec3 transmitted=transmittance(V,N,uv,gap,uGlow,draft);
  float F=fresnel(ndv);
  vec3 col=mix(transmitted*(1.-.91*shelter),refl,F);
  col*=1.-.78*contact;
  col*=1.-.38*shelter;
  col*=mix(.91,1.03,smoothstep(.16,.81,patches.b));
  col*=1.-.30*tidal;
  // A broken, very narrow highlight around rock and hull contacts.
  float meniscus=exp(-max(0.,gap)*6.4)+.37*reach*smoothstep(.32,.93,ripple);
  col+=vec3(.029,.062,.059)*meniscus*(.09+.91*cap2.g*cap.r);
  // A group of distant sodium lamps is below a pixel at the main viewpoint.
  // Integrate its specular glint separately to retain the narrow light path.
  if(p.x<0. && vDepth<1150.) {
    float glint=pathOfLight(V,N,vec3(-850.,7.1,-1450.),wind.x);
    glint+=.38*pathOfLight(V,N,vec3(-1028.,10.2,-1379.),wind.z);
    col+=vec3(.88,.43,.16)*glint*(.49+.30*(cap.r-.5))*(1.-smoothstep(.18,.72,shelter));
  }
  if(gap<.055) col=mix(textureLod(uShelf,uv,0.).rgb,col,smoothstep(0.,.055,gap));
  gl_FragColor=vec4(col,1.);
}`
