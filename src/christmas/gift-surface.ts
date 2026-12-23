import * as T from 'three'
import { firSite } from './site.ts'

export const F = Object.freeze({
  board: 0,
  iron: 1,
  linen: 2,
  stars: 3,
  plaid: 4,
  dot: 5,
  spruce: 6,
  satin: 7,
  gold: 8,
  snow: 9,
  tag: 10,
})

// One draw for all slats, joinery, papers and curved silk loops. UVs retain
// their dimensions in metres so bigger packages have more pattern repeats.
export function parcelMaterial(yule: T.IUniform<number>, shade: T.DataTexture) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.82 })
  m.name = 'Pine, brass, screen-printed paper and silk'
  m.onBeforeCompile = (shader) => {
    shader.uniforms.yule = yule
    shader.uniforms.lids = { value: shade }
    shader.vertexShader =
      `
      attribute float finish;
      attribute vec4 support;
      varying vec4 vSupport;
      varying vec3 vSurface,vPositionW;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vSurface=vec3(uv,finish);
      vSupport=support;
      vPositionW=(modelMatrix*vec4(position,1.)).xyz;
    `,
      )
    shader.fragmentShader =
      `
      uniform float yule;
      uniform sampler2D lids;
      varying vec4 vSupport;
      varying vec3 vSurface,vPositionW;
      float woodHash(vec2 p) {
        vec3 h=fract(p.xyx*vec3(.13876,.12177,.10137));
        h+=dot(h,h.yzx+31.32);
        return fract((h.x+h.z)*h.y);
      }
      float woodNoise(vec2 p) {
        vec2 k=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(woodHash(k),woodHash(k+vec2(1.,0.)),f.x),
                   mix(woodHash(k+vec2(0.,1.)),woodHash(k+1.),f.x),f.y);
      }
      float inset(float x,float d,float aa){return 1.-smoothstep(d-aa,d+aa,abs(x));}
      float motif(vec2 p,float id) {
        float size=id<3.5?.113:id<4.5?.094:id<5.5?.061:.081;
        vec2 u=p/size;
        vec2 fw=fwidth(u);
        float aa=clamp(max(fw.x,fw.y)*.48,.005,.48);
        if(id<3.5||id>5.5) u.x+=.5*mod(floor(u.y),2.);
        vec2 q=fract(u)-.5;
        float ink;
        if(id<3.5) {
          float angle=atan(q.x,q.y);
          float r=length(q);
          float ray=abs(cos(angle*4.));
          ink=inset(r,.075+.212*ray*ray*ray*ray,aa);
          ink+=inset(length(abs(q)-.386),.033,aa);
        } else if(id<4.5) {
          float weave=.48*inset(q.x,.172,aa)+.35*inset(q.y,.15,aa);
          ink=weave+.58*inset(q.x-.29,.036,aa)+.58*inset(q.y+.32,.033,aa);
        } else if(id<5.5) ink=inset(length(q),.115,aa);
        else {
          float v=(q.y+.2)*.92;
          ink=inset(q.x,.24-v*.38-.088*fract(v*6.),aa)*inset(q.y,.253,aa);
          ink=max(ink,inset(q.x,.046,aa)*inset(q.y+.278,.088,aa));
        }
        return clamp(ink,0.,1.)*(1.-smoothstep(.18,.49,aa));
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        vec2 p=vSurface.xy;
        float f=vSurface.z;
        float sheen=.83,alloy=0.;
        if(f<.5) {
          p.x+=.008*woodNoise(p*vec2(16.,2.))+.004*sin(p.y*9.2);
          float ring=woodNoise(p*vec2(82.,3.7));
          float fibre=woodNoise(p*vec2(470.,17.2));
          float joint=1.-smoothstep(0.,.05,abs(p.x-.031));
          float stain=woodNoise(p*vec2(12.,2.34));
          diffuseColor.rgb*=.278+.47*ring+.39*stain+.36*fibre+.04*joint;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.232,.184),.12*ring);
          sheen=.79+.09*fibre;
        } else if(f<1.5) {alloy=.67;sheen=.5;}
        else if(f<6.5) {
          float emboss=woodNoise(p*320.);
          float ink=f>2.5?motif(p,f):0.;
          vec3 printTone=f>5.5?vec3(.135,.24,.146):vec3(.99,.754,.393);
          if(f>3.5&&f<4.5) printTone=vec3(.047,.026,.027);
          diffuseColor.rgb=mix(diffuseColor.rgb,printTone,(.62+.24*emboss)*ink);
          diffuseColor.rgb*=.957+.09*emboss;
          sheen=.574-.216*ink;
        } else if(f<8.5) {
          sheen=.239+.054*sin(p.x*960.);
          alloy=f>7.5?.33:.023;
          float silk=woodNoise(p*vec2(585.,15.3));
          diffuseColor.rgb*=.916+.157*silk;
        } else if(f<9.5) {
          diffuseColor.rgb*=.89+.22*woodNoise(p*127.);
        } else {
          // A small red woodcut star, printed on fibrous kraft paper.
          vec2 q=p-vec2(.0,-.041);
          float theta=atan(q.x,q.y);
          float ink=inset(length(q),.012+.008*cos(theta*5.),.003);
          diffuseColor.rgb*=mix(vec3(1.),vec3(.47,.041,.014),ink)*(.86+.28*woodNoise(p*590.));
        }
      `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        roughnessFactor=sheen;
      `,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `
        #include <metalnessmap_fragment>
        metalnessFactor=alloy;
      `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        // Snow bounce, coloured by the filament strings at the eaves
        // and at the tips of the lower whorls of the fir.
        float reach=distance(vPositionW.xz,vec2(${firSite.x},${firSite.z}));
        float bough=exp(-.465*max(0.,reach-.76));
        float gable=smoothstep(16.8,20.1,-vPositionW.z);
        vec3 source=vec3(${firSite.x},${firSite.y + 1.32},${firSite.z})-vPositionW;
        float lit=max(.01,dot(normal,normalize((viewMatrix*vec4(source,0.)).xyz)));
        vec3 eye=normalize(vViewPosition);
        vec3 bisector=normalize(eye+normalize((viewMatrix*vec4(source,0.)).xyz));
        vec3 fill=vec3(.94,.49,.206)*yule*(.157*gable+.81*bough)*(.315+.93*lit);
        outgoingLight+=diffuseColor.rgb*(fill+vec3(.044,.057,.069));
        if(f>6.5&&f<8.5) {
          outgoingLight+=(diffuseColor.rgb+.12)*(
             pow(1.-saturate(dot(normal,eye)),3.)*(.142+.149*yule)+
             .57*bough*yule*pow(saturate(dot(normal,bisector)),24.));
        }
        float appear=texture2D(lids,vSupport.xy).r;
        float rest=.62+.38*smoothstep(-.003,.062,vSupport.z);
        float lid=1.-smoothstep(.004,.041,vSupport.w);
        outgoingLight*=rest*mix(1.,appear,lid);
        if(f>1.5&&f<6.5) outgoingLight*=1.-.20*exp(-abs(vSupport.w-.054)*192.);
        #include <opaque_fragment>
      `,
        )
  }
  return m
}
