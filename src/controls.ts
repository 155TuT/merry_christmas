import type { View } from './camera.ts'
import type { Quality } from './load.ts'
import type { Channel, Preferences, Track } from './sound/preferences.ts'

export const layerKeys = {
  Space: 'motion',
  KeyN: 'snow',
  KeyA: 'aurora',
  KeyS: 'stars',
  KeyL: 'window',
  KeyD: 'festive',
  KeyC: 'fire',
  KeyI: 'ice',
} as const

export const viewKeys = {
  KeyR: 'home',
  KeyK: 'cabin',
  KeyT: 'tree',
  KeyG: 'gifts',
  KeyB: 'fire',
  KeyX: 'snowman',
  KeyW: 'scarf',
  KeyJ: 'harbour',
  KeyV: 'reef',
} as const satisfies Record<string, View | 'home'>

export type Layer = (typeof layerKeys)[keyof typeof layerKeys]
export type Viewpoint = (typeof viewKeys)[keyof typeof viewKeys]

export interface Settings {
  layers: Record<Layer, boolean>
  quality: Quality
  audio: Preferences
  touring: boolean
}

export interface Controls {
  toggle: (layer: Layer) => void
  look: (view: Viewpoint) => void
  tour: () => void
  quality: (quality: Quality) => void
  audio: (channel: Channel, edit: Partial<Track>) => void
  fullscreen: () => void
  photo: () => void
  menu: (open: boolean) => void
}

const shortcuts: Record<string, Layer> = layerKeys
const views: Record<string, Viewpoint> = viewKeys
const presets: Record<string, Quality> = {
  Digit0: 'auto',
  Digit1: 'low',
  Digit2: 'medium',
  Digit3: 'high',
}

export function keyboard(
  event: KeyboardEvent,
  menuOpen: boolean,
  controls: Controls,
  move: (code: string) => boolean,
  audio: Preferences,
) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
  const code = event.code
  const menuKey = code === 'Escape' || code === 'KeyH' || code === 'Slash'
  if (menuKey) {
    event.preventDefault()
    if (!event.repeat) controls.menu(!menuOpen)
    return
  }
  if (code === 'KeyM') {
    if (!event.repeat) controls.audio('ambient', { enabled: !audio.ambient.enabled })
    return
  }
  // Native dialog, range, radio and tab keyboard interaction takes precedence.
  if (menuOpen) return
  if (!views[code] && move(code)) {
    event.preventDefault()
    return
  }
  if (event.repeat) return
  if (shortcuts[code]) controls.toggle(shortcuts[code])
  else if (views[code]) controls.look(views[code])
  else if (presets[code]) controls.quality(presets[code])
  else if (code === 'KeyO') controls.tour()
  else if (code === 'KeyF') controls.fullscreen()
  else if (code === 'KeyP') controls.photo()
  else return
  event.preventDefault()
}
