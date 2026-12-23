import { type IUniform, DoubleSide, MeshStandardMaterial } from 'three'

import { Rail } from './railing.ts'
import { pontoonSite } from './layout.ts'

const { near, far } = pontoonSite
const pontoonLength = Math.hypot(far[0] - near[0], far[1] - near[1])
const pontoonPitch = pontoonLength / Math.ceil(pontoonLength / 0.197)

export const seamPitch = 0.31

export const Finish = {
  TIMBER: 0,
  OXIDE: 1,
  LIME: 2,
  OAK: 3,
  POWDER: 4,
  ROOF: 5,
  DRIFT: 5.25,
  HULL: 6,
  IRON: 7,
  ROOM: 8,
}

// Retain Three's physical light loop, inverse-square falloff and shadow maps.
// Pigments, the weathered layer and ambient bounce vary per face.
export function harbourMaterial(glow: IUniform<number>, lamp: IUniform<number>) {
  const material = new MeshStandardMaterial({
    side: DoubleSide,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
  })
  material.name = 'Rorbu · timber, steel and old snow'
  material.onBeforeCompile = (shader) => {
    shader.uniforms.harbourGlow = glow
    shader.uniforms.harbourLamp = lamp
    shader.vertexShader =
      `
      attribute float finish;
      varying vec3 vBoard, vHarbourWorld, vObjectPoint;
      varying float vDeckLevel;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vBoard = vec3(uv, finish);
      vHarbourWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vObjectPoint = transformed;
      vDeckLevel = 0.;
      vec2 berth = vec2(${(near[0] + far[0]) / 2}, ${((near[1] + far[1]) / 2).toFixed(4)});
      if (distance(modelMatrix[3].xz,berth)<.01 && position.y>.39 && position.y<.535 &&
          (normal.y>.9 || finish==4.))
        vDeckLevel = .42;
      else if (position.y>1.868 && position.y<2.02 && position.z< -7.51 &&
               (finish==4. || (normal.y>.9 && position.y<1.925)) &&
               (position.x>=3.23 || position.z< -11.98)) vDeckLevel = 1.90;
    `,
      )
    shader.fragmentShader =
      `
      uniform float harbourGlow, harbourLamp;
      varying vec3 vBoard, vHarbourWorld, vObjectPoint;
      varying float vDeckLevel;

      float lumberHash(vec2 p) {
        vec3 h = fract(p.xyx * vec3(0.1031, 0.11369, 0.13787));
        h += dot(h, h.yzx + 19.19);
        return fract((h.x + h.y) * h.z);
      }
      float lumberNoise(vec2 p) {
        vec2 f = fract(p), i = floor(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(lumberHash(i), lumberHash(i + vec2(1, 0)), f.x),
                   mix(lumberHash(i + vec2(0, 1)), lumberHash(i + vec2(1, 1)), f.x), f.y);
      }
      float grain(vec2 p) {
        float wave = lumberNoise(p * vec2(3.9, 0.79));
        p.x += wave * 0.024;
        float knot = lumberNoise(p * vec2(19., 2.4));
        float fibre = lumberNoise(p * vec2(114., 5.0));
        return 0.64 + 0.47 * knot + 0.20 * wave + 0.26 * (fibre - 0.5);
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        vec2 boardUV = vBoard.xy;
        float surfaceID = floor(vBoard.z + 0.5);
        vec3 valleyLight = vec3(0.0);
        float ice = 0.0;
        float ambientCover = 1.0;
        float wetness = 0.0;

        // Use the same coordinates for timber and the shallow edge of
        // each snow mesh so a passing swell cannot slide the wet line.
        bool deck = vDeckLevel > .1 && (surfaceID == .0 || surfaceID == 4.);
        bool cedar = surfaceID == ${Rail.CEDAR}.;
        float relief = 0.;
        if (deck) {
          vec2 p = vObjectPoint.xz;
          bool afloat = vDeckLevel < 1.;
          // The two runs of the L-shaped wharf end on separate boards.
          float pitch = afloat ? ${pontoonPitch} : p.x > 3.24 ? 7.77/41. : 3.30/18.;
          float row = (p.y + (afloat ? ${pontoonLength / 2} : 15.29)) / pitch;
          float seed = lumberHash(vec2(floor(row), afloat ? 3.71 : 8.3));
          float slot = afloat ? .0062 : .0048;
          float edge = abs(fract(row+.5)-.5)*pitch;
          float pixel = max(.001, fwidth(p.y)*.5);
          // Filter the recessed joints even where the far boards are
          // only one pixel across. Snow bridges them as it thickens.
          float seam = max(0.,min(edge+pixel,slot)-max(edge-pixel,-slot))/(2.*pixel);
          seam = mix(seam,2.*slot/pitch,smoothstep(.23,.52,pixel/pitch));
          float crisp = 1.-smoothstep(.025,.081,pixel);
          float damp = lumberNoise(p*vec2(1.7,3.1));
          float wind = lumberNoise(p*vec2(6.3,9.7)+.83*damp);
          float rind = lumberNoise(p*vec2(31.,28.)+1.3*wind);
          float dust = mix(.5,lumberNoise(p*97.),crisp);
          float ring = lumberNoise(vec2(p.x*2.7,p.y*39.+seed*7.1+.97*damp));
          float fibre = lumberNoise(vec2(p.x*7.,p.y*126.+1.7*ring));
          float wood = (.50+.53*seed+.39*ring+.22*(fibre-.5)*crisp)*(1.-.82*seam);
          float dampBand = smoothstep(.20,.76,.57*damp+.31*wind+.12*ring);
          vec3 pine = mix(vec3(.39,.209,.075),vec3(.287,.186,.095),.24+.65*seed);
          pine *= wood*(1.-.39*dampBand);
          // A damp board shows through the first millimetres of snow.
          // Let the granular edge break up before the thick layer closes.
          float h = vObjectPoint.y-vDeckLevel;
          float depth = h + .014*(wind-.5) + .014*(rind-.5) + .007*(dust-.5);
          float rime = .34*smoothstep(.58,.84,.45*wind+.34*rind+.21*dust) *
            (1.-smoothstep(.0,.051,edge));
          ice = surfaceID==4. ? smoothstep(-.005,.017,depth) : rime;
          float pile = smoothstep(.001,.048,depth);
          vec3 snow = vec3(.821,.848,.68)*(.59+.22*pile+.18*wind+.099*rind+.10*(dust-.5));
          diffuseColor.rgb = mix(pine,snow,ice);
          wetness = (1.-ice)*(.29+.61*dampBand);
          valleyLight = mix(vec3(.032,.022,.009),vec3(.020,.029,.016),ice)*
            (.65+.56*harbourGlow);
          valleyLight += vec3(.17,.19,.23)*ice*crisp*smoothstep(.87,.99,rind)*smoothstep(.51,.87,damp);
          if(!afloat) {
            float wall = max(p.x-3.31,-12.-p.y);
            vec2 pillar = abs(vec2(p.x-6.36,p.y+12.25));
            pillar.y = min(pillar.y,min(abs(p.y+9.42),abs(p.y+15.20)));
            float foot = length(max(pillar-.084,vec2(0.)));
            ambientCover = (.52+.48*smoothstep(-.06,.64,wall)) *
              (.35+.65*smoothstep(-.01,.24,foot));
          }
          relief = mix(.00085*(ring+.38*fibre)-.0019*seam,
            .004*wind+.0021*rind+.0011*dust,ice);
        } else if (cedar) {
          // Narrow bands of ice remain along the bevels beneath the caps.
          float h = vObjectPoint.y;
          float lap = smoothstep(6.448,6.457,vObjectPoint.x) + smoothstep(15.288,15.297,-vObjectPoint.z);
          float lip = min(abs(h-3.293),abs(h-2.643));
          float veil = lumberNoise(boardUV*vec2(22.,5.));
          float frost = lumberNoise(boardUV*vec2(112.,21.));
          ice = min(1.,lap)*(1.-smoothstep(.001,.019+.020*veil,lip)) *
            smoothstep(.21,.88,.65*veil+.35*frost);
          float joint = min(abs(h-3.219),abs(h-2.584));
          float socket = (1.-smoothstep(.065,.119,joint))*(1.-min(1.,lap));
          ambientCover = (.55+.45*smoothstep(1.77,2.22,h))*(1.-.34*socket);
          relief = .0017*(.73*veil+.53*frost);
        } else if (surfaceID < 4.0 || surfaceID == 6.0) {
          diffuseColor.rgb *= grain(boardUV);
          if (surfaceID == 1.0 || surfaceID == 2.0) {
            // Light from the village behind the camera clears the snow bank
            // at the top of the gable. The bottom course is heavily tarred.
            float face = smoothstep(-0.22, -0.02, vObjectPoint.z);
            float border = 3.27 - 0.052 * vObjectPoint.x + 0.07 * lumberNoise(vObjectPoint.xy);
            float heightLight = mix(smoothstep(1.72, 2.77, vObjectPoint.y),
                smoothstep(border - 0.16, border + 0.19, vObjectPoint.y), face);
            float footing = smoothstep(1.87, 2.53, vObjectPoint.y);
            float skyView = mix(0.54 + 0.46 * footing,
              (0.195 + 0.805 * heightLight) * (0.46 + 0.54 * footing), face);
            float eave = 7.51 - abs(vObjectPoint.x) * 0.708 - vObjectPoint.y;
            float shade = smoothstep(-0.093, 0.39, eave);
            if (surfaceID == 1.0) {
              // The reveal in a batten stays visible when its bevel projects
              // to less than one pixel. Integrate that occlusion over the pixel.
              float panel = face > 0.5 ? (vObjectPoint.x + 3.3) * (26. / 6.6)
                  : -vObjectPoint.z * (49. / 12.);
              if (abs(vObjectPoint.z + 8.2) < 0.592 && vObjectPoint.x > 3.0)
                panel = (vObjectPoint.z + 8.2) / 0.132 + 0.5;
              float edge = abs(fract(panel + 0.5) - 0.5);
              float aa = min(0.29, fwidth(panel)) * 0.44;
              float joint = 1.0 - smoothstep(0.027 - aa, 0.118 + aa, edge);
              ambientCover = skyView * (0.16 + 0.84 * shade) * (1.0 - 0.63 * joint);
              valleyLight = vec3(0.041, 0.032, 0.010) * (0.36 + 0.64 * heightLight);
              diffuseColor.rgb *= mix(0.63, 1.42, smoothstep(2.0, 7.4, vObjectPoint.y));
              diffuseColor.r *= mix(0.88, 1.0, smoothstep(4.25, 6.1, vObjectPoint.y));
              // Raised grain, run-off and patches of worn red oxide. The
              // long, fine streaks follow the actual axis of each board.
              vec2 uv = vec2(face > 0.5 ? vObjectPoint.x : -vObjectPoint.z, vObjectPoint.y);
              float yearly = lumberNoise(uv*vec2(6.,1.33)+5.9);
              float run = lumberNoise(uv*vec2(37.,2.06)+3.31*yearly);
              float flake = lumberNoise(uv*vec2(105.,36.)+run);
              float age = smoothstep(.658,.855,.25*yearly+.42*run+.33*flake);
              float wear = (1.-footing)*.49+.52*age+.078*run;
              diffuseColor.rgb *= .92+.16*run;
              diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.142,.063,.028)*shade,wear*.57);
              float drip = (1.-smoothstep(2.11,2.96+.22*yearly,uv.y))*(.43+.57*run);
              ambientCover *= 1.-.46*drip;
              float spill = 1.0 - smoothstep(0.68, 2.27, length(vObjectPoint - vec3(3.40, 4.14, -3.74)));
              valleyLight *= 1.0 - spill * (1.0 - harbourLamp) * 0.45;
            } else {
              ambientCover = mix(0.63, 1.0, skyView);
              valleyLight = vec3(0.31, 0.193, 0.134) * (0.12 + 0.88 * heightLight);
              if (abs(vObjectPoint.z + 3.74) < 0.99 && vObjectPoint.x > 3.11) {
                diffuseColor.rgb *= mix(vec3(0.44, 0.51, 0.60), vec3(0.50, 0.37, 0.23), harbourLamp);
                valleyLight *= 0.19 + 0.81 * harbourLamp;
              }
            }
          } else if (surfaceID == 6.0) {
            float waterline = 0.112 + 0.068 * abs(vObjectPoint.z)
                + 0.032 * lumberNoise(vec2(vObjectPoint.z * 8., vObjectPoint.y * 3.));
            wetness = 1.0 - smoothstep(waterline - 0.06, waterline + 0.03, vObjectPoint.y);
            diffuseColor.rgb *= mix(vec3(1.0), vec3(0.12, 0.18, 0.21), wetness);
            valleyLight = vec3(0.039, 0.021, 0.006) * (1.0 - wetness);
          } else if (surfaceID == 3.0) {
            // The bilge is sheltered by both strakes. The exposed upper
            // oars and rim see a progressively larger patch of the sky.
            ambientCover *= mix(.34,1.,smoothstep(.14,.91,vObjectPoint.y));
            valleyLight = vec3(0.034, 0.072, 0.083) * (0.71 + harbourGlow * 0.49);
          } else {
            wetness = 1.0 - smoothstep(-0.03, 0.43, vHarbourWorld.y);
            diffuseColor.rgb *= 1.0 - wetness * 0.69;
          }
        } else if (surfaceID == 4.0) {
          float crust = lumberNoise(boardUV * 8.3) * 0.5 + lumberNoise(boardUV * 25.0) * 0.5;
          diffuseColor.rgb *= vec3(1.0, 1.08, 0.91) * (0.56 + 0.84 * crust);
          float rim = smoothstep(.55,.71,vObjectPoint.y)*(1.-smoothstep(1.33,1.62,vObjectPoint.y));
          diffuseColor.rgb *= mix(.92,1.45,rim);
          valleyLight = vec3(0.004, 0.039, 0.018) * harbourGlow;
        } else if (surfaceID == 5.0) {
          // A continuous frost line softens the intersection between the
          // metal and deep drifts. The thinnest deposits hug the seams.
          float pan = boardUV.x / ${seamPitch};
          float dist = abs(fract(pan + .5) - .5);
          float aa = min(.27, fwidth(pan) * .5);
          float lap = 1. - smoothstep(.01 - aa, .095 + aa, dist);
          float weather = lumberNoise(boardUV * vec2(3.3, 1.4));
          float streak = lumberNoise(boardUV * vec2(32., 5.1));
          float wind = lumberNoise(boardUV * vec2(5.3, 14.6) + weather);
          float fleck = lumberNoise(boardUV * 68.);
          float powder = diffuseColor.r;
          float cover = powder + .34*(streak-.5) + .31*(wind-.5) + .24*(fleck-.5);
          bool raised = vBoard.z > 5.1;
          ice = raised ? mix(.56, 1., smoothstep(.37,.72,cover)) :
                         smoothstep(.155, .92, cover + .067 * lap);
          vec3 steel = vec3(.042,.056,.063) * (.64 + .34*streak + .24*weather) * (1. - .28*lap);
          vec3 frost = vec3(.78,.86,.846) * (.65 + .25*weather + .27*wind + .14*fleck);
          frost *= raised ? .52 + .49*powder : .67 + .28*powder;
          diffuseColor.rgb = mix(steel, frost, ice);
          wetness = smoothstep(.12, .86, weather * .62 + streak * .38);
          valleyLight = ice * (vec3(.054,.036,.014) + vec3(.002,.026,.018) * harbourGlow);
        }
        diffuseColor.rgb *= ambientCover;
      `,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `
        #include <metalnessmap_fragment>
        if (surfaceID == 5.0) {
          roughnessFactor = mix(.54 - .19 * wetness, .83, ice);
          metalnessFactor = (1.0 - ice) * 0.49;
        } else if (surfaceID == 7.0) {
          roughnessFactor = 0.51;
          metalnessFactor = 0.43;
        } else {
          roughnessFactor = mix(roughnessFactor, 0.29, wetness);
        }
      `,
        )

        .replace(
          '#include <normal_fragment_maps>',
          `
        #include <normal_fragment_maps>
        if (deck || cedar) {
          // Convert the relief in metres to a small physical normal
          // perturbation, using the actual projected board orientation.
          vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition);
          vec3 rx=cross(dy,normal), ry=cross(normal,dx);
          float det=dot(dx,rx);
          vec3 grad=rx*dFdx(relief)+ry*dFdy(relief);
          grad*=sign(det)/max(abs(det),1.e-8);
          normal=normalize(normal-grad/(1.+3.*length(grad)));
          if(cedar){
            float top = inverseTransformDirection(normal,viewMatrix).y;
            float wet = 1.-smoothstep(.18,.93,vHarbourWorld.y);
            wetness = max(wetness,.12+.73*wet);
            roughnessFactor = mix(.77,.33,wetness);
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.62,.73,.82),.59*ice);
            valleyLight = vec3(.021,.024,.027)*(.40+max(0.,top));
          }
        }
      `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        // The interior bulb is behind a recessed pane. It cannot shine
        // straight back onto the boards beside the window.
        if (surfaceID == 1.0 || surfaceID == 2.0) {
          float distanceToGlass = length(vObjectPoint - vec3(3.40, 4.14, -3.74));
          float blocked = 1.0 - smoothstep(0.82, 1.88, distanceToGlass);
          outgoingLight -= blocked * (reflectedLight.directDiffuse + reflectedLight.directSpecular)
            * (surfaceID == 1.0 ? 0.965 : 0.97);
        }
        outgoingLight += diffuseColor.rgb * valleyLight;
        if (surfaceID == 5.) {
          vec3 dir = normalize(vViewPosition);
          vec3 sky = inverseTransformDirection(reflect(-dir, normal), viewMatrix);
          float fresnel = .052 + .33 * pow(1.-clamp(dot(dir,normal),0.,1.), 4.);
          vec3 skyColor = vec3(.047,.087,.124) + vec3(.009,.061,.033) * harbourGlow;
          outgoingLight += skyColor * fresnel * smoothstep(-.12,.64,sky.y) *
            (.67 + .53 * wetness) * (1. - ice);
          // The sheet shields the return and the lower folds from the
          // room light. Preserve the cold key and a little reflected amber.
          vec3 direct = reflectedLight.directDiffuse + reflectedLight.directSpecular;
          float overWindow = 1. - smoothstep(.28, 2.7, length(vObjectPoint - vec3(3.80,5.08,-3.74)));
          outgoingLight -= .82 * overWindow * harbourLamp * max(vec3(0.), direct - direct.b);
          vec2 cell = boardUV * 34.;
          float seed = lumberHash(floor(cell));
          float grainSize = max(fwidth(cell.x), fwidth(cell.y));
          float facet = (1. - smoothstep(.055,.36,length(fract(cell)-.5))) *
            smoothstep(.981,.996,seed) * (1.-smoothstep(.43,1.63,grainSize));
          outgoingLight += vec3(.126,.159,.209) * ice * facet;
        }
        if (deck || cedar) {
          vec3 eye = normalize(vViewPosition);
          vec3 sky = inverseTransformDirection(reflect(-eye,normal),viewMatrix);
          float angle = 1.-clamp(dot(eye,normal),0.,1.);
          float film = (.021+.979*pow(angle,5.))*wetness*smoothstep(-.08,.36,sky.y);
          vec3 reflected = vec3(.046,.077,.112)+vec3(.004,.037,.021)*harbourGlow;
          outgoingLight += reflected*film*.36*ambientCover;
          if(cedar){
            float top = inverseTransformDirection(normal,viewMatrix).y;
            float rim = smoothstep(.14,.75,top)+.72*pow(angle,3.);
            outgoingLight+=vec3(.012,.019,.022)*rim*(.51+.64*harbourGlow)*ambientCover;
          }
          outgoingLight += vec3(.015,.021,.022)*ice*pow(angle,3.)*ambientCover;
        }
        if (surfaceID == 1.0) outgoingLight *= vec3(1.0, 0.95, 0.49);
        if (surfaceID == 6.0) {
          outgoingLight *= mix(vec3(0.63, 0.54, 0.30), vec3(0.16, 0.18, 0.13), wetness);
        }
        if (surfaceID == 8.0) {
          vec2 p = vObjectPoint.zy - vec2(-3.92, 4.12);
          float halo = 1.0 / (0.72 + dot(p, p));
          float drape = 0.62 + 0.257 * sin(p.x * 36.0 + p.y * 0.52)
                       + 0.116 * lumberNoise(p * vec2(87., 6.0));
          // The recessed sill and the lintel intercept more light at the
          // edges of the fabric. Keep a small hot core behind the pleats.
          drape *= 1.0 - 0.32 * smoothstep(0.32, 0.76, abs(p.y));
          vec3 ray = normalize(vHarbourWorld - cameraPosition);
          vec3 wall = vec3(0.956305, 0.0, 0.292372);
          // Project the fragment to the glazing, not to the curtain.
          // The cold margin remains registered to the sash as the view
          // changes. Tiny ice grains preferentially form along the sill.
          float hit = (3.342-vObjectPoint.x)/min(-.001,dot(ray,wall));
          vec2 glassUV = vObjectPoint.zy+vec2(3.74,-4.14)+hit*
              vec2(dot(ray,vec3(-.292372,0.,.956305)),ray.y);
          vec2 st = abs(glassUV);
          float dist = min(min(st.x-.042,.713-st.x),min(.67-st.y,abs(st.y-.221)-.0275));
          float lower = 1.-smoothstep(-.66,-.48,glassUV.y);
          float frost = .53*lumberNoise(glassUV*18.)+.31*lumberNoise(glassUV*42.)+
                        .16*lumberNoise(glassUV*124.);
          float deposit = 1.-smoothstep(-.008,.112,dist-.082*(frost-.48)-.079*lower);
          float fresnel = 0.04 + 0.96 * pow(1.0 - clamp(abs(dot(ray, wall)), 0.0, 1.0), 5.0);
          float reflectedSky = smoothstep(-0.31, 0.51, reflect(ray, wall).y);
          vec3 glass = vec3(0.0019, 0.0035, 0.005) * drape
              + fresnel * mix(vec3(0.032, 0.052, 0.066), vec3(0.11, 0.26, 0.205), reflectedSky);
          glass += vec3(.011,.023,.027)*deposit*frost;
          vec3 transmitted = diffuseColor.rgb*(.94+.79*halo)*drape*vec3(1.05,1.12,1.015);
          transmitted *= 1.-deposit*(.31+.45*frost);
          outgoingLight = glass + harbourLamp * (1.0 - fresnel) * transmitted;
        }
        #include <opaque_fragment>
      `,
        )
  }
  return material
}
