import { keyboard, type Controls } from './controls.ts'
import { createPlayer } from './player.ts'
import { createMixer } from './sound/mixer.ts'
import { createMenu } from './ui/menu.ts'

const canvas = document.querySelector<HTMLCanvasElement>('#fjord')!
const status = document.querySelector<HTMLElement>('#status')!
const dialog = document.querySelector<HTMLDialogElement>('#menu')!
const media = document.querySelector<HTMLAudioElement>('#music')!

function failed(error: unknown) {
  status.hidden = false
  status.textContent = '暂时无法绘制海湾。请确认浏览器已启用 WebGL 2 和硬件加速。'
  console.error(error)
}

function start() {
  const params = new URLSearchParams(location.search)
  const still = params.has('still')
    ? params.get('still') !== '0'
    : matchMedia('(prefers-reduced-motion: reduce)').matches
  const mixer = createMixer(media, params, still, (channel) => menu.audioError(channel))
  const player = createPlayer(canvas, status, params, still, {
    changed: sync,
    openMenu: () => showMenu(true),
    onGesture: mixer.unlock,
    follow: mixer.follow,
    failed,
  })
  const controls: Controls = {
    menu: showMenu,
    audio(channel, edit) {
      mixer.update(channel, edit)
      refresh()
    },
    toggle: player.toggle,
    quality(value) {
      player.setQuality(value)
      refresh()
    },
    tour() {
      player.tour()
      showMenu(false)
    },
    look(view) {
      player.look(view)
      showMenu(false)
    },
    photo: player.photo,
    fullscreen() {
      if (!document.fullscreenEnabled) return
      const next = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen()
      void next.catch(refresh)
    },
  }
  const menu = createMenu(dialog, controls)

  function refresh() {
    menu.refresh({
      layers: player.layers,
      quality: player.quality,
      audio: mixer.current,
      touring: player.touring,
    })
  }
  function sync() {
    mixer.setFire(player.layers.fire)
    mixer.sync({ visible: player.visible, menuOpen: dialog.open, paused: !player.layers.motion })
    refresh()
  }
  function showMenu(open: boolean) {
    if (dialog.open === open) return
    if (open) dialog.showModal()
    else {
      dialog.close()
      canvas.focus({ preventScroll: true })
    }
    player.cover(open)
  }

  addEventListener('keydown', (e) => {
    keyboard(e, dialog.open, controls, player.move, mixer.current)
    if (!dialog.open) mixer.unlock()
  })
  document.addEventListener('fullscreenchange', refresh)
  addEventListener('pagehide', (event) => {
    mixer.sync({ visible: false, menuOpen: dialog.open, paused: !player.layers.motion })
    if (!event.persisted) mixer.dispose()
  })
  addEventListener('pageshow', (e) => {
    if (e.persisted) sync()
  })
  refresh()
  if (params.get('tour') === '1' && !still) player.tour()
}

try {
  start()
} catch (error) {
  failed(error)
}
