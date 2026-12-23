import {
  Aperture,
  ArrowRight,
  Camera,
  CloudSnow,
  Compass,
  Flame,
  Gauge,
  Gem,
  Gift,
  Lamp,
  Layers,
  Lightbulb,
  Maximize,
  Minimize,
  Mountain,
  Music,
  Play,
  Rainbow,
  Route,
  Sailboat,
  Settings2,
  Square,
  Stars,
  TreePine,
  Waves,
  X,
  createElement,
  type IconNode,
} from 'lucide'
import { cabin, scarf, snowman } from '@lucide/lab'
import { layerKeys, viewKeys, type Controls, type Layer, type Settings, type Viewpoint } from '../controls.ts'
import { qualities } from '../load.ts'
import type { Channel, Track } from '../sound/preferences.ts'

type Caption = [string, IconNode]

const layers: Record<Layer, Caption> = {
  motion: ['动态画面', Play],
  snow: ['飘雪', CloudSnow],
  aurora: ['极光', Rainbow],
  stars: ['星空', Stars],
  window: ['窗灯', Lamp],
  festive: ['彩灯', Lightbulb],
  fire: ['篝火', Flame],
  ice: ['冰晶', Gem],
}

const views: Record<Viewpoint, Caption> = {
  home: ['全景', Compass],
  cabin: ['木屋', cabin],
  tree: ['圣诞树', TreePine],
  gifts: ['礼物', Gift],
  fire: ['篝火', Flame],
  snowman: ['雪人', snowman],
  scarf: ['围巾', scarf],
  harbour: ['栈桥', Sailboat],
  reef: ['海礁', Mountain],
}

function icon(node: IconNode) {
  return createElement(node, { 'aria-hidden': 'true', 'stroke-width': 1.6, width: 19, height: 19 })
}

function element<K extends keyof HTMLElementTagNameMap>(name: K, className = '', text = '') {
  const el = document.createElement(name)
  if (className) el.className = className
  if (text) el.textContent = text
  return el
}

function action(el: HTMLButtonElement, [text, image]: Caption, iconOnly = false) {
  if ((iconOnly ? el.title : el.textContent) === text) return
  el.replaceChildren(icon(image))
  if (!iconOnly) el.append(text)
  else {
    el.setAttribute('aria-label', text)
    el.title = text
  }
}

function switchButton([name, image]: Caption, toggle: () => void) {
  const button = element('button', 'switch')
  button.setAttribute('role', 'switch')
  button.setAttribute('aria-label', name)
  button.append(icon(image), element('span', 'label', name), element('span', 'track'))
  button.onclick = toggle
  return button
}

function volumeControl(channel: Channel, toggle: () => void, setLevel: (n: number) => void) {
  const song = channel === 'music'
  const title = song ? '背景音乐' : '环境音'
  const root = element('div', 'channel')
  const button = switchButton([title, song ? Music : Waves], toggle)
  button.id = channel + '-toggle'
  if (song) {
    const track = element('span', 'song', 'SMALL HAPPINESS')
    track.append(element('span', 'artist', '麗美'))
    button.querySelector('.label')!.after(track)
    button.setAttribute('aria-description', '麗美 · SMALL HAPPINESS')
  } else {
    button.setAttribute('aria-keyshortcuts', 'M')
  }
  const line = element('div', 'volume')
  const input = element('input')
  input.id = channel + '-volume'
  input.type = 'range'
  input.min = '0'
  input.max = '100'
  input.setAttribute('aria-label', title + '音量')
  const output = element('output')
  output.htmlFor.add(input.id)
  input.oninput = () => setLevel(input.valueAsNumber)
  line.append(input, output)
  const error = element('div', 'error', title + '暂时无法播放')
  error.setAttribute('role', 'status')
  error.hidden = true
  root.append(button, line, error)
  return {
    root,
    error,
    update(track: Track) {
      button.setAttribute('aria-checked', String(track.enabled))
      if (input.valueAsNumber !== track.volume) input.valueAsNumber = track.volume
      const percent = track.volume + '%'
      input.setAttribute('aria-valuetext', percent)
      input.style.setProperty('--level', percent)
      if (output.value !== percent) output.value = percent
    },
  }
}

function makeTabs(dialog: HTMLDialogElement) {
  const strip = dialog.querySelector<HTMLElement>('[role=tablist]')!
  const definitions = [
    ['general', '常规', Settings2],
    ['layers', '场景', Layers],
    ['views', '镜头', Aperture],
  ] as const
  const tabs = definitions.map(([id, text, image], index) => {
    const panel = dialog.querySelector<HTMLElement>('#' + id)!
    const tab = element('button')
    tab.setAttribute('role', 'tab')
    tab.id = 'tab-' + id
    tab.setAttribute('aria-controls', id)
    tab.append(icon(image), text)
    tab.onclick = () => select(index)
    tab.onkeydown = (e) => {
      const count = definitions.length
      const keys: Record<string, number> = {
        ArrowRight: (index + 1) % count,
        ArrowLeft: (index + count - 1) % count,
        Home: 0,
        End: count - 1,
      }
      if (keys[e.key] === undefined) return
      e.preventDefault()
      select(keys[e.key])
      tabs[keys[e.key]].tab.focus()
    }
    strip.append(tab)
    return { tab, panel }
  })
  function select(active: number) {
    tabs.forEach(({ tab, panel }, index) => {
      tab.tabIndex = active === index ? 0 : -1
      tab.setAttribute('aria-selected', String(active === index))
      panel.hidden = active !== index
    })
  }
  select(0)
}

export function createMenu(dialog: HTMLDialogElement, controls: Controls) {
  const get = (id: string) => dialog.querySelector<HTMLElement>('#' + id)!
  const button = (id: string, onClick: () => void) => {
    const el = dialog.querySelector<HTMLButtonElement>('#' + id)!
    el.onclick = onClick
    return el
  }
  const close = () => controls.menu(false)
  action(button('close', close), ['关闭菜单', X], true)
  action(button('photo', controls.photo), ['保存画面', Camera], true)
  const full = button('fullscreen', controls.fullscreen)
  const tour = button('tour', controls.tour)
  const back = button('return', close)
  makeTabs(dialog)

  const audio = (channel: Channel) =>
    volumeControl(
      channel,
      () => controls.audio(channel, { enabled: !values[channel] }),
      (volume) => controls.audio(channel, { volume }),
    )
  const values = { music: false, ambient: false }
  const channels = { music: audio('music'), ambient: audio('ambient') }
  get('audio').append(channels.music.root, channels.ambient.root)

  const quality = get('quality')
  const name = element('span', 'label', '画质')
  const options = element('div', 'choices')
  quality.append(icon(Gauge), name, options)
  const radios = (['auto', ...qualities] as const).map((q, i) => {
    const radio = element('input')
    radio.type = 'radio'
    radio.name = 'quality'
    radio.value = q
    radio.onchange = () => controls.quality(q)
    const label = element('label')
    label.append(radio, element('span', '', ['自动', '流畅', '均衡', '精细'][i]))
    options.append(label)
    return radio
  })

  const switches = Object.values(layerKeys).map((key) => {
    const el = switchButton(layers[key], () => controls.toggle(key))
    get('layers').append(el)
    return { key, el }
  })
  for (const view of Object.values(viewKeys)) {
    const el = element('button')
    action(el, views[view])
    el.onclick = () => controls.look(view)
    get('views').append(el)
  }

  function refresh(settings: Settings) {
    for (const channel of ['music', 'ambient'] as const) {
      values[channel] = settings.audio[channel].enabled
      channels[channel].update(settings.audio[channel])
    }
    for (const radio of radios) radio.checked = radio.value === settings.quality
    for (const { key, el } of switches) el.setAttribute('aria-checked', String(settings.layers[key]))
    full.hidden = !document.fullscreenEnabled
    action(full, document.fullscreenElement ? ['退出全屏', Minimize] : ['全屏', Maximize], true)
    action(tour, settings.touring ? ['结束巡游', Square] : ['自动巡游', Route])
    action(back, settings.layers.motion ? ['继续', Play] : ['返回', ArrowRight])
  }
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault()
    close()
  })
  let outside = false
  const isOutside = (event: MouseEvent) => {
    const r = dialog.getBoundingClientRect()
    return (
      event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom
    )
  }
  dialog.addEventListener('pointerdown', (e) => {
    outside = isOutside(e)
  })
  dialog.addEventListener('click', (e) => {
    if (outside && e.target === dialog && isOutside(e)) close()
    outside = false
  })
  return {
    refresh,
    audioError(channel: Channel) {
      channels[channel].error.hidden = false
    },
  }
}
