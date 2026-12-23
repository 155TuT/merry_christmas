import * as THREE from 'three'
import { clamp, mix, smooth } from './field.ts'
import { photo } from './scene.ts'
import { firSite, hearthSite, snowmanSite } from './christmas/site.ts'
import { cameraPath, tourDuration, home, type Pose } from './tour.ts'

// Real points in the scene, so a narrow screen still aims at the same
// knot, stones or skerry as a wide one. The last number is optical zoom.
export const views = {
  cabin: [-8.82, 4.71, -21.65, 2.24],
  tree: [firSite.x + 0.14, firSite.y + 2.31, firSite.z + 0.28, 3.29],
  gifts: [-5.8, 3.92, -14.5, 3.84],
  fire: [hearthSite.x + 0.88, hearthSite.y + 0.77, hearthSite.z + 0.1, 3.24],
  snowman: [snowmanSite.x, snowmanSite.y + 0.95, snowmanSite.z, 5.58],
  scarf: [snowmanSite.x - 0.15, snowmanSite.y + 1.15, snowmanSite.z + 0.32, 8.08],
  harbour: [-0.37, 3.26, -29.7, 4.27],
  reef: [-276, 10.8, -341, 4.73],
}

// Interpolate the two fitted fields, so a near-square screen never
// switches abruptly between horizontal and vertical fit during a pan.
export type View = keyof typeof views
type Point = [number, number]

function lens(aspect: number, overview: number) {
  const base = Math.max(0.494, Math.min(1.46 / aspect, photo.height / (2 * photo.focal)))
  return mix(Math.max(base, 0.484 / aspect), Math.max(base, 0.633 / aspect), overview)
}

export function cameraRig(
  canvas: HTMLCanvasElement,
  camera: THREE.PerspectiveCamera,
  redraw: () => void,
  openMenu: () => void,
  onChange: () => void,
  onGesture: () => void,
) {
  const aim: Pose = { ...home },
    current: Pose = { ...aim },
    pointers = new Map<number, Point>()
  let moved = true,
    fireFocus = false
  let playing: { begin: number; path: ReturnType<typeof cameraPath> } | null = null
  function stopTour() {
    if (!playing) return
    playing = null
    onChange()
  }
  function startTour(t: number) {
    fireFocus = false
    playing = { begin: t, path: cameraPath(current) }
    onChange()
    redraw()
  }
  function look(yaw: number, pitch: number, zoom = aim.zoom) {
    stopTour()
    fireFocus = false
    aim.zoom = clamp(zoom, 0.9 * home.zoom, 9)
    const reach = clamp((aim.zoom - 1) / 1.12)
    const pan = 0.36 + 0.45 * reach
    aim.yaw = clamp(yaw, -pan, pan)
    aim.pitch = clamp(pitch, -0.34 - 0.208 * reach, 0.35 + 0.105 * reach)
    moved = true
    redraw()
  }
  function reset() {
    look(home.yaw, home.pitch, home.zoom)
  }
  function focus(name: string) {
    if (!Object.hasOwn(views, name)) return false
    const [x, y, z, zoom] = views[name as View]
    let yaw = 0,
      pitch = 0
    // Solve for the eye that results from turning, not the initial one.
    for (let i = 0; i < 8; i++) {
      const dx = 4 * Math.sin(yaw) - x,
        dz = 1.1 * (Math.cos(yaw) - 1) - z
      pitch = Math.atan2(y - 7.8 + 1.7 * Math.sin(pitch), Math.hypot(dx, dz)) - photo.pitch
      yaw = Math.atan2(dx, dz)
    }
    look(yaw, pitch, zoom)
    fireFocus = name === 'fire'
    return true
  }
  function step(dt: number, snap = false, time?: number) {
    const touring = playing !== null && time !== undefined
    if (!moved && !snap && !touring) return false
    const aspect = Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight)
    // At the fire stop the outstretched hand subtends tan(angle) = .172
    // from the optical axis. Retaining .196 (including breathing room)
    // also leaves the stones in shot without shifting the focus point.
    const fit = Math.min(1, (aspect * lens(aspect, 0)) / (0.196 * views.fire[3]))
    if (fireFocus) aim.zoom = views.fire[3] * fit
    if (playing && time !== undefined) {
      const progress = time - playing.begin
      Object.assign(aim, playing.path(progress))
      // Lead the pan on narrow screens. Ease in and out with zero slope
      // at the ends of the shot, in the same log-zoom space as the path.
      const pair = smooth(31, 36, progress) * smooth(42, 38, progress)
      aim.yaw -= 0.055 * pair * smooth(1.27, 1, aspect)
      aim.zoom *= fit ** pair
      if (progress >= tourDuration) stopTour()
      snap = true
    }
    const a = snap ? 1 : 1 - Math.exp(-dt * 11.8)
    moved = false
    for (const name of ['yaw', 'pitch', 'zoom'] as const) {
      current[name] = mix(current[name], aim[name], a)
      if (Math.abs(current[name] - aim[name]) < 0.00008) current[name] = aim[name]
      else moved = true
    }
    // Preserve the requested roofline and room on the right on wide
    // displays. Ease away from the left crop on tablets. Focused close-ups
    // remain locked to their exact 3D subjects on every aspect ratio.
    const overview = smooth(2, home.zoom, current.zoom)
    const portrait = clamp((1.144 - aspect) / 0.625) * overview
    const narrow = clamp((1.76 - aspect) / 0.52) ** 1.44 * overview
    const yaw = current.yaw + narrow * 0.168 + portrait * 0.039
    const pitch = current.pitch + photo.pitch + portrait * 0.156
    camera.aspect = aspect
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(lens(aspect, overview) / current.zoom))
    // A short physical traverse introduces parallax without displacing
    // the viewer off the bank. Optical zoom never moves the near plane.
    camera.position.set(4 * Math.sin(yaw), 7.8 - 1.7 * Math.sin(current.pitch), 1.1 * (Math.cos(yaw) - 1))
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    camera.updateProjectionMatrix()
    return true
  }
  const xy = (e: PointerEvent): Point => [e.clientX, e.clientY]
  function measure(): [number, number, number] {
    const [a, b] = pointers.values()
    return !b ? [...a, 0] : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1])]
  }
  let lastUp = 0,
    tap: Point | null = null,
    timer = 0
  const isTap = (e: PointerEvent) => tap !== null && Math.hypot(e.clientX - tap[0], e.clientY - tap[1]) < 7
  // A keyboard-opened dialog may interrupt a pinch or a pending single tap.
  function cancelGesture() {
    clearTimeout(timer)
    lastUp = 0
    tap = null
    for (const id of pointers.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    pointers.clear()
    document.body.classList.remove('dragging')
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pointers.size >= 2) return
    clearTimeout(timer)
    pointers.set(e.pointerId, xy(e))
    tap = pointers.size === 1 ? xy(e) : null
    canvas.setPointerCapture(e.pointerId)
    document.body.classList.add('dragging')
  })
  canvas.addEventListener('pointermove', (e) => {
    // A slightly unsteady tap still opens the menu without taking over a tour.
    if (!pointers.has(e.pointerId) || isTap(e)) return
    tap = null
    const [ox, oy, os] = measure()
    pointers.set(e.pointerId, xy(e))
    const [nx, ny, ns] = measure()
    const scale = THREE.MathUtils.degToRad(camera.fov) / canvas.clientHeight
    look(aim.yaw + (nx - ox) * scale, aim.pitch + (ny - oy) * scale, os > 4 ? (aim.zoom * ns) / os : aim.zoom)
  })
  function release(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return
    if (!pointers.size) document.body.classList.remove('dragging')
    if (e.type === 'pointerup' && isTap(e)) {
      if (lastUp && e.timeStamp - lastUp < 315) {
        lastUp = 0
        onGesture()
        reset()
      } else {
        lastUp = e.timeStamp
        timer = window.setTimeout(openMenu, 315)
      }
    } else {
      lastUp = 0
      // Wait until a drag or pinch is unambiguous. Unlocking on pointerdown
      // would play a fragment of the track before a single tap opens the menu.
      if (e.type === 'pointerup') onGesture()
    }
    tap = null
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(event, release)
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) return
      e.preventDefault()
      look(
        aim.yaw,
        aim.pitch,
        aim.zoom * Math.exp(-clamp(e.deltaY * (e.deltaMode ? 18 : 1), -210, 210) * 0.00135),
      )
    },
    { passive: false },
  )
  canvas.addEventListener('dblclick', () => {
    clearTimeout(timer)
    lastUp = 0
    reset()
  })
  const keys: Record<string, [number, number, number?]> = {
    ArrowLeft: [0.035, 0],
    ArrowRight: [-0.035, 0],
    ArrowDown: [0, -0.035],
    ArrowUp: [0, 0.035],
    Equal: [0, 0, 1.12],
    Minus: [0, 0, 1 / 1.12],
  }
  function key(code: string) {
    if (code === 'KeyR' || code === 'Home') reset()
    else if (keys[code]) {
      const [x, y, z = 1] = keys[code]
      look(aim.yaw + x / aim.zoom, aim.pitch + y / aim.zoom, aim.zoom * z)
    } else return false
    return true
  }
  step(0, true)
  return {
    step,
    look,
    focus,
    reset,
    key,
    current,
    startTour,
    stopTour,
    cancelGesture,
    get touring() {
      return !!playing
    },
    get moving() {
      return moved
    },
  }
}
