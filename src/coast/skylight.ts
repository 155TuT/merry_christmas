import * as THREE from 'three'
import type { createMountains } from '../mountains/index.ts'

export type Skylight = ReturnType<typeof createSkylight>

// A fixed viewing sector above the fjord, independent of the visitor's
// direction of view. Skipping the foreground avoids lighting feedback.
// Projected solid angle: dω = dx dy / |(x,y,-1)|³.
export function createSkylight(
  sky: { group: THREE.Group },
  mountains: Pick<ReturnType<typeof createMountains>, 'group' | 'setQuality'>,
  type: THREE.TextureDataType,
) {
  const skyLayer = 2
  sky.group.traverse((obj) => obj.layers.enable(skyLayer))
  mountains.group.traverse((obj) => obj.layers.enable(skyLayer))
  const probe = new THREE.PerspectiveCamera(60, 2, 0.5, 16000)
  probe.position.set(-2, 3, -29)
  probe.layers.set(skyLayer)
  probe.projectionMatrix.makePerspective(-0.88, 0.88, 0.82, 0, 0.5, 16000)
  probe.projectionMatrixInverse.copy(probe.projectionMatrix).invert()
  const radiance = new THREE.WebGLRenderTarget(256, 128, {
    type,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  })
  radiance.texture.name = 'Horizon and aurora illumination'
  const irradiance = new THREE.WebGLRenderTarget(24, 24, { type, depthBuffer: false })
  irradiance.texture.name = 'Snow diffuse irradiance by slope'
  const layer = new THREE.Scene()
  const camera = new THREE.Camera()
  const material = new THREE.ShaderMaterial({
    name: 'Integrate upper sky',
    depthTest: false,
    depthWrite: false,
    uniforms: { sky: { value: radiance.texture } },
    vertexShader: `
      varying vec2 slant;
      void main() {
        slant=position.xy;
        gl_Position=vec4(slant,0.,1.);
      }`,
    fragmentShader: `
      varying vec2 slant;
      uniform sampler2D sky;
      void main(){
        vec3 n=normalize(vec3(slant.x,sqrt(max(.001,1.-dot(slant,slant))),slant.y));
        vec3 flux=vec3(0.);
        for(int j=0;j<12;j++) for(int i=0;i<24;i++) {
          vec2 uv=(vec2(float(i),float(j))+.5)/vec2(24.,12.);
          vec3 v=vec3(3.52*(uv.x-.5),1.64*uv.y,-1.);
          float inv=inversesqrt(dot(v,v));
          float lambert=max(0.,dot(v,n)*inv);
          float weight=inv*inv*inv*(.89*lambert+.11*max(v.y*inv,.0));
          flux+=textureLod(sky,uv,3.28).rgb*weight;
        }
        gl_FragColor=vec4(flux*(3.52*1.64/(24.*12.*3.14159265)),1.);
      }`,
  })
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  sheet.frustumCulled = false
  layer.add(sheet)
  function refresh(renderer: THREE.WebGLRenderer, world: THREE.Scene, level: number) {
    const previous = renderer.shadowMap.needsUpdate
    renderer.shadowMap.needsUpdate = false
    mountains.setQuality(0)
    renderer.setRenderTarget(radiance)
    renderer.render(world, probe)
    mountains.setQuality(level)
    renderer.setRenderTarget(irradiance)
    renderer.render(layer, camera)
    renderer.shadowMap.needsUpdate = previous
  }
  return { refresh, irradiance, radiance }
}
