import * as THREE from 'three'
import { createSky } from './sky/index.ts'
import { createMountains } from './mountains/index.ts'
import { createSea } from './sea/index.ts'
import { surfaceTexture } from './field.ts'
import { createOptics } from './optics.ts'
import { createHarbour } from './harbour/index.ts'
import { createCoast } from './coast/index.ts'
import { createSkylight } from './coast/skylight.ts'
import { coverageSamples } from './load.ts'
import { createChristmas } from './christmas/index.ts'
import { createSnowfall } from './weather/snowfall.ts'

export const photo = {
  width: 1264,
  height: 841,
  focal: 835,
  horizon: 490,
  fov: THREE.MathUtils.radToDeg(2 * Math.atan(420.5 / 835)),
  pitch: Math.atan(69.5 / 835),
}

export function createView() {
  const camera = new THREE.PerspectiveCamera(photo.fov, photo.width / photo.height, 0.18, 16000)
  camera.position.set(0, 7.8, 0)
  camera.rotation.set(photo.pitch, 0, 0, 'YXZ')
  camera.updateMatrixWorld()
  return camera
}

export function createWorld(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    powerPreference: 'high-performance',
    alpha: false,
    antialias: false,
  })
  renderer.setClearColor(0x000000, 0)
  renderer.info.autoReset = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const camera = createView()
  const scene = new THREE.Scene()
  const sky = createSky()
  const mountains = createMountains()
  const field = surfaceTexture()
  const harbour = createHarbour()
  const gl = renderer.getContext() as WebGL2RenderingContext
  const maxDimension = Math.min(
    renderer.capabilities.maxTextureSize,
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    ...gl.getParameter(gl.MAX_VIEWPORT_DIMS),
  )
  const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
  const type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType
  const skylight = createSkylight(sky, mountains, type)
  const coast = createCoast(field, harbour.windowPosition, skylight)
  const christmas = createChristmas(coast, harbour)
  const snowfall = createSnowfall({ coast, harbour, christmas })
  const groups = { sky, mountains, harbour, coast, christmas, snowfall }
  for (const part of Object.values(groups)) scene.add(part.group)
  const hemi = new THREE.HemisphereLight(0x95bbdd, 0x827b81, 0.78)
  const sun = new THREE.DirectionalLight(0xb3ccff, 0.75)
  sun.target.position.set(-5, 1, -29)
  sun.position.set(-35, 45, -18).add(sun.target.position)
  sun.castShadow = true
  sun.shadow.camera.layers.enable(3)
  Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 22, bottom: -22, near: 16, far: 95 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.normalBias = 0.022
  sun.shadow.bias = -0.00023
  sun.shadow.radius = 3.2
  const lamp = new THREE.PointLight(0xffb35f, 2.6, 6.2, 2)
  lamp.position.set(-6.04, 4.18, -24.36)
  scene.add(sun, sun.target, hemi, lamp)

  const supported = (format: number): Int32Array | null =>
    gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES)
  const sampleCounts = coverageSamples(
    supported(hdr ? gl.RGBA16F : gl.SRGB8_ALPHA8),
    supported(gl.DEPTH_COMPONENT24),
  )
  const base = new THREE.WebGLRenderTarget(8, 8, {
    type,
    resolveDepthBuffer: false,
    storeMultisampledDepthBuffer: false,
  })
  base.texture.name = 'Fjord with resolved water coverage'
  const sea = createSea({ type, field, floats: harbour.floats, bed: coast.bed })
  const shelfLayer = 1,
    waterLayer = 3 // Layer 2 is reserved for skylight.
  const shelfCamera = new THREE.PerspectiveCamera()
  coast.shelf.layers.set(shelfLayer)
  for (const obj of [coast.rocks, ...harbour.floats.map((f) => f.mesh), hemi, sun, lamp]) {
    obj.layers.enable(shelfLayer)
  }
  sea.mesh.layers.set(waterLayer)
  camera.layers.enable(waterLayer)
  scene.add(sea.mesh)
  const optics = createOptics(base, type)
  // Preserve dark gradients if no float attachments are available. sRGB8
  // attachments encode after linear blending and decode on sampling. Plain
  // linear RGBA8 quantizes the dim edges of each auroral ray to black.
  if (!hdr)
    for (const pass of [base, sea.target, sea.mirror.target, skylight.radiance, skylight.irradiance]) {
      pass.texture.colorSpace = THREE.SRGBColorSpace
    }
  let level = -1,
    frame = 0,
    lastSky = -Infinity,
    primed = false
  canvas.addEventListener('webglcontextrestored', () => {
    primed = false
  })
  function resize(w: number, h: number, quality: number) {
    const samples = sampleCounts[quality]
    if (base.samples !== samples) {
      base.dispose()
      base.samples = samples
    }
    if (level !== quality) {
      for (const part of Object.values(groups)) part.setQuality(quality)
    }
    level = quality
    renderer.setSize(w, h, false)
    base.setSize(w, h)
    sea.resize(w, h, level)
    optics.resize(w, h)
    if (!primed) {
      // Submit all material links together to the driver. Leaving the
      // offscreen target bound matches the colour space of the live pass.
      const previous = renderer.getRenderTarget()
      try {
        renderer.setRenderTarget(base)
        renderer.compile(scene, camera)
        primed = true
      } finally {
        renderer.setRenderTarget(previous)
      }
    }
    renderer.shadowMap.needsUpdate = true
    frame = 0
  }
  function render(t: number, still = false, moving = false) {
    renderer.info.reset()
    sky.update(t)
    const glow = sky.layers.aurora.visible ? sky.getGlow() : 0
    hemi.intensity = 0.78 + (glow - 0.65) * 0.31
    for (const part of Object.values(groups)) if (part !== sky) part.update(t, glow)
    camera.updateMatrixWorld()
    if (still || frame === 0 || Math.abs(t - lastSky) > [0.35, 0.18, 0.098][level]) {
      skylight.refresh(renderer, scene, level)
      lastSky = t
    }
    // Refresh shadows with the full set of casters on layer zero, before
    // the selective underwater pass. The mirror never sees the sea mesh.
    const shadows = still || frame % [12, 6, 3][level] === 0
    renderer.shadowMap.needsUpdate = shadows
    if (moving || shadows || frame % [3, 2, 1][level] === 0) sea.mirror.reflect(renderer, scene, camera)
    shelfCamera.copy(camera, false)
    shelfCamera.layers.set(shelfLayer)
    renderer.setRenderTarget(sea.target)
    renderer.render(scene, shelfCamera)
    sea.update(camera, t, glow)
    renderer.setRenderTarget(base)
    christmas.beforeMain(renderer, camera, frame === 0)
    renderer.render(scene, camera)
    optics.render(renderer)
    frame++
  }
  function setLamp(on: boolean) {
    lamp.intensity = on ? 2.6 : 0
    harbour.setLamp(on)
    coast.setLamp(on)
  }
  return {
    scene,
    renderer,
    gl,
    camera,
    sun,
    lamp,
    groups,
    base,
    sea,
    skylight,
    resize,
    render,
    hdr,
    setLamp,
    maxDimension,
  }
}
