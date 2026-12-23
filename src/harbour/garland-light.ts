import type { DataTexture, IUniform, Material } from 'three'
import { Rail } from './railing.ts'

interface EaveLighting {
  drive: IUniform<number>
  sources: DataTexture
  viewport: IUniform<number>
  frontLampCount: number
  sideLampCount: number
  gable: number
  sideStart: number
  sideLength: number
}

export const Trim = { LEAF: 9, BERRY: 10, GLASS: 11, STEM: 12 }

// Specialize the batched building only. A shader shared with the boats
// would mistake their object-space coordinates for a section of the gable.
export function illuminatedJoinery(source: Material, params: EaveLighting) {
  if (!('isMeshStandardMaterial' in source && source.isMeshStandardMaterial)) return source
  const { drive, sources, viewport, frontLampCount, sideLampCount, gable, sideStart, sideLength } = params
  const shell = source.clone()
  shell.name = 'Rorbu · weathered gallery and holly under the eaves'
  shell.customProgramCacheKey = () => source.customProgramCacheKey() + '-holly'
  shell.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer)
    shader.uniforms.eaveSources = { value: sources }
    shader.uniforms.eavePower = drive
    shader.uniforms.eaveHeight = viewport
    shader.vertexShader =
      `
      varying vec3 joineryNormal, joineryView;
      varying vec2 lampFootprint;
      uniform highp sampler2D eaveSources;
      uniform float eaveHeight;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        lampFootprint=vec2(1.);
        if(finish==${Trim.GLASS}. && eaveHeight>0.) {
          int id=int(uv.x+.5);
          vec3 centre=texelFetch(eaveSources,ivec2(id,0),0).xyz;
          float radius=texelFetch(eaveSources,ivec2(id,1),0).a;
          float depth=-(modelViewMatrix*vec4(centre,1.)).z;
          float pixels=.5*eaveHeight*projectionMatrix[1][1]*radius/max(.1,depth);
          // Keep the emitting area on the sampling grid and compensate
          // for the larger projected solid angle in the fragment shader.
          float scale=clamp(1.33/max(.05,pixels),1.,3.);
          transformed=centre+scale*(transformed-centre);
          lampFootprint=vec2(1./(scale*scale),smoothstep(1.05,1.75,pixels));
        }
        joineryNormal = normal;
        joineryView = transpose(mat3(modelMatrix))
          * (cameraPosition - (modelMatrix * vec4(transformed,1.)).xyz);
    `,
      )
    shader.fragmentShader =
      `
      varying vec3 joineryNormal, joineryView;
      varying vec2 lampFootprint;
      uniform highp sampler2D eaveSources;
      uniform float eavePower;

      // Cut the illuminance off smoothly before a lamp leaves the local
      // neighbourhood. A nearby side wall can see lamps on both runs.
      vec3 spillAt(vec3 p, vec3 n, vec3 v, vec3 paint, int first,int count,float u) {
        int middle=int(floor(u*float(count)));
        vec3 radiance=vec3(0.);
        for(int j=-5;j<=5;j++) {
          int k=middle+j;
          if(k<0 || k>=count) continue;
          vec4 source=texelFetch(eaveSources,ivec2(first+k,0),0);
          vec3 d=source.xyz-p;
          float d2=dot(d,d);
          if(d2>1.47) continue;
          vec3 dye=texelFetch(eaveSources,ivec2(first+k,1),0).rgb;
          vec3 l=d*inversesqrt(max(.00001,d2));
          float diffuse=max(0.,dot(l,n));
          float spec=pow(max(0.,dot(normalize(l+v),n)),28.);
          float attenuation=(1.-smoothstep(.51,1.47,d2))*source.w/(.012+d2);
          radiance+=dye*attenuation*(paint*(.18+.82*diffuse)+.059*spec*diffuse);
        }
        return radiance;
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        if (surfaceID == ${Rail.CEDAR}.) {
          // Cedar silvers and splits along the sapwood. The ends below
          // the splash zone retain a dark, water-saturated finish.
          float vein=lumberNoise(boardUV*vec2(13.,1.56));
          float fibre=lumberNoise(boardUV*vec2(115.,4.1)+vec2(1.92*vein,.26*vein));
          float cut=lumberNoise(boardUV*vec2(455.,12.));
          float bled=smoothstep(.52,.88,.49*vein+.26*fibre+.25*cut);
          float checks=1.-smoothstep(.09,.31,.55*fibre+.31*cut+.14*vein);
          float end=1.-smoothstep(.08,.62+vein*.33,vHarbourWorld.y);
          float age=grain(boardUV)*(.59+.48*fibre+.26*vein+.19*cut);
          vec3 wood=mix(diffuseColor.rgb,vec3(.46,.38,.29),bled*.85);
          diffuseColor.rgb=wood*age*(1.-.64*checks)*(1.-.85*end);
          wetness=end;
        } else if(surfaceID == ${Rail.SNOW}.) {
          float crystals=lumberNoise(boardUV*86.7);
          float bank=lumberNoise(boardUV*vec2(12.,9.1));
          diffuseColor.rgb*=vec3(.96,1.05,.86)*(.79+.31*bank+.26*crystals);
          roughnessFactor=.78;
        } else if(surfaceID == ${Rail.HEMP}.) {
          float lay=.5+.5*cos(6.283185*(boardUV.x*3.+boardUV.y*41.));
          float weave=lumberNoise(boardUV*vec2(96.,149.));
          diffuseColor.rgb*=.57+.45*lay+.28*weave;
        } else if(surfaceID == ${Trim.LEAF}.) {
          float spine=1.-smoothstep(.009,.094,abs(boardUV.x));
          float line=fract((boardUV.y-.16*abs(boardUV.x))*5.);
          float vein=smoothstep(.935,.996,line);
          diffuseColor.rgb*=.87+.44*spine+.25*vein+.15*lumberNoise(boardUV*21.);
          roughnessFactor=.42;
        } else if(surfaceID == ${Trim.BERRY}.) {
          roughnessFactor=.34;
        } else if(surfaceID == ${Trim.GLASS}.) {
          roughnessFactor=.21;
        }
      `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        vec3 facingNormal=normalize(joineryNormal)*(gl_FrontFacing?1.:-1.);
        vec3 viewDirLocal=normalize(joineryView);
        float cosine=clamp(dot(facingNormal,viewDirLocal),0.,1.);
        if(surfaceID==${Trim.GLASS}.) {
          int index=int(floor(vBoard.x+.5));
          float watts=texelFetch(eaveSources,ivec2(index,0),0).a;
          vec3 dye=texelFetch(eaveSources,ivec2(index,1),0).rgb;
          float filament=pow(cosine,3.4);
          // Integrate a tiny emitter over a tapered disc. Its mean
          // radiance matches the resolved glass, so distant bulbs do
          // not pulse when the camera crosses a pixel boundary.
          vec3 offset=vObjectPoint-texelFetch(eaveSources,ivec2(index,0),0).xyz;
          float radius=texelFetch(eaveSources,ivec2(index,1),0).a;
          float r2=max(0.,dot(offset,offset)-pow2(dot(offset,viewDirLocal)))*lampFootprint.x/(radius*radius);
          float area=max(0.,1.-.92*r2);
          float lens=.07+5.6*area*area;
          float lit=eavePower*watts*mix(lens,.78+3.61*filament,lampFootprint.y)*lampFootprint.x;
          vec3 trans=mix(dye,vec3(1.,.76,.54),filament*.042);
          outgoingLight=outgoingLight*.57+trans*lit;
        } else if(surfaceID!=8.&&surfaceID!=5.&&eavePower>0.&&vObjectPoint.y>3.37) {
          vec3 p=vObjectPoint, reflected=vec3(0.);
          vec3 paint=diffuseColor.rgb+.009;
          if(p.z>-.94)
            reflected+=spillAt(p,facingNormal,viewDirLocal,paint,0,${frontLampCount},
              .5+p.x/${(2 * gable).toFixed(5)});
          if(p.x>2.56)
            reflected+=spillAt(p,facingNormal,viewDirLocal,paint,${frontLampCount},${sideLampCount},
              (${sideStart.toFixed(5)}-p.z)/${sideLength.toFixed(5)});
          outgoingLight+=eavePower*reflected*.027;
        }
        if(surfaceID==${Rail.CEDAR}. || surfaceID==${Rail.HEMP}.) {
          outgoingLight+=diffuseColor.rgb*vec3(.029,.032,.023)*(.72+.31*harbourGlow);
        } else if(surfaceID==${Rail.SNOW}.) {
          float flake=smoothstep(.87,.962,lumberNoise(floor(boardUV*90.)));
          float edge=pow(1.-cosine,3.);
          outgoingLight+=vec3(.005,.028,.011)*harbourGlow
            +vec3(.022,.037,.043)*edge*(.43+.57*flake);
        } else if(surfaceID==${Trim.LEAF}.) {
          outgoingLight+=diffuseColor.rgb*vec3(.075,.172,.068);
        } else if(surfaceID==${Trim.BERRY}.) {
          outgoingLight+=diffuseColor.rgb*vec3(.12,.041,.017);
        }
        #include <opaque_fragment>
      `,
        )
  }
  return shell
}
