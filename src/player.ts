import { cameraRig } from './camera.ts'
import { clamp } from './field.ts'
import { createGPUTimer, FrameBudget, qualities, resolution, type Quality } from './load.ts'
import { createWorld } from './scene.ts'
import type { Layer, Viewpoint } from './controls.ts'
import type { Vector3 } from 'three'

interface Hooks {
  changed: () => void
  openMenu: () => void
  onGesture: () => void
  follow: (t: number, yaw: number, position: Vector3) => void
  failed: (error: unknown) => void
}

// The menu and the visibility of the document suspend the clock. Neither
// changes the user's motion setting, the active tour, or the lens target.
export function createPlayer(
  canvas: HTMLCanvasElement,
  status: HTMLElement,
  params: URLSearchParams,
  still: boolean,
  hooks: Hooks,
) {
  const world = createWorld(canvas)
  const { camera, renderer, groups } = world
  const { christmas, sky, snowfall } = groups
  const rig = cameraRig(canvas, camera, redraw, hooks.openMenu, hooks.changed, hooks.onGesture)
  let budget = new FrameBudget(params.get('quality'))
  let nextQuality: Quality | undefined
  let timer = createGPUTimer(world.gl)
  let gpuTime: number | null = null
  let time = clamp(Number(params.get('t')) || 0, 0, 86400)
  let previous = 0,
    request = 0
  let ready = false,
    covered = false,
    lost = false
  let sizeDirty = true,
    changed = true
  const layers: Record<Layer, boolean> = {
    motion: !still,
    snow: params.get('snow') !== '0',
    aurora: params.get('aurora') !== '0',
    stars: params.get('stars') !== '0',
    window: params.get('lamp') !== '0',
    festive: params.get('festive') !== '0',
    fire: params.get('fire') !== '0',
    ice: params.get('ice') !== '0',
  }
  const apply: Record<Layer, (on: boolean) => void> = {
    motion: () => {
      previous = 0
    },
    snow: (on) => {
      snowfall.group.visible = on
    },
    aurora: (on) => {
      sky.layers.aurora.visible = on
    },
    stars: (on) => {
      sky.layers.stars.visible = on
    },
    window: world.setLamp,
    festive: christmas.setFestive,
    fire: christmas.setFire,
    ice: christmas.setIce,
  }
  for (const key of Object.keys(layers) as Layer[]) if (!layers[key]) apply[key](false)

  function redraw() {
    if (!request && !document.hidden && !lost && (!covered || sizeDirty)) {
      request = requestAnimationFrame(frame)
    }
  }
  function invalidate() {
    cancelAnimationFrame(request)
    request = previous = 0
    changed = true
    hooks.changed()
    redraw()
  }
  function resize() {
    sizeDirty = true
    gpuTime = null
    budget.restart()
    previous = 0
    redraw()
  }
  function applyQuality() {
    if (!nextQuality) return
    budget = new FrameBudget(nextQuality)
    nextQuality = undefined
    sizeDirty = true
    gpuTime = null
  }
  function applySize() {
    const dims = resolution(
      canvas.clientWidth,
      canvas.clientHeight,
      devicePixelRatio,
      budget.level,
      world.maxDimension,
    )
    world.resize(...dims, budget.level)
    if (sizeDirty && camera.aspect !== canvas.clientWidth / canvas.clientHeight) rig.step(0, true)
    sizeDirty = false
    changed = true
  }
  function frame(now: number) {
    request = 0
    if (document.hidden || lost || (covered && !sizeDirty)) return
    if (!covered) applyQuality()
    const elapsed = previous ? now - previous : 0
    const dt = Math.min(0.1, elapsed * 0.001)
    const playing = layers.motion && !covered
    if (playing) time += dt
    previous = now
    try {
      if (sizeDirty || (playing && budget.sample(elapsed, gpuTime))) applySize()
      const moving = !covered && rig.step(elapsed ? dt : 0.016, false, time)
      hooks.follow(time, camera.rotation.y, camera.position)
      timer.begin()
      try {
        world.render(time, changed || !playing, moving)
      } finally {
        gpuTime = timer.end()
      }
    } catch (error) {
      lost = true
      hooks.changed()
      hooks.failed(error)
      return
    }
    changed = false
    if (playing || (!covered && rig.moving)) redraw()
    else previous = 0
    if (!ready) {
      ready = true
      status.hidden = true
      canvas.dataset.ready = 'true'
      hooks.changed()
    }
  }

  function photo() {
    if (lost || !ready) return
    // Render the selected quality even if the dialog still holds the clock.
    applyQuality()
    if (sizeDirty) applySize()
    world.render(time, true)
    const filename = 'jul-ved-fjorden-' + time.toFixed(2) + 's.png'
    canvas.toBlob((blob) => {
      if (!blob) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 2000)
    })
  }

  addEventListener('resize', resize)
  document.addEventListener('visibilitychange', invalidate)
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    lost = true
    ready = false
    canvas.removeAttribute('data-ready')
    status.hidden = false
    status.textContent = '图形设备正在恢复…'
    invalidate()
  })
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false
    renderer.setClearColor(0x000000, 0)
    timer = createGPUTimer(world.gl)
    budget.recover()
    resize()
  })

  const view = params.get('view')
  if (view && rig.focus(view)) rig.step(0, true)
  resize()
  return {
    layers,
    photo,
    move: rig.key,
    get visible() {
      return ready && !document.hidden && !lost
    },
    get touring() {
      return rig.touring
    },
    get quality(): Quality {
      return nextQuality ?? (budget.auto ? 'auto' : qualities[budget.level])
    },
    cover(value: boolean) {
      covered = value
      if (covered) rig.cancelGesture()
      invalidate()
    },
    toggle(key: Layer) {
      layers[key] = !layers[key]
      apply[key](layers[key])
      invalidate()
    },
    setQuality(level: Quality) {
      nextQuality = level
      redraw()
    },
    look(view: Viewpoint) {
      if (view === 'home') rig.reset()
      else rig.focus(view)
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) rig.step(0, true)
    },
    tour() {
      if (rig.touring) rig.stopTour()
      else {
        layers.motion = true
        rig.startTour(time)
      }
      invalidate()
    },
  }
}
