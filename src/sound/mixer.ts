import { createAmbient } from './ambient.ts'
import { ambientGain, musicGain, preferences, type Channel, type Track } from './preferences.ts'

export interface Playback {
  visible: boolean
  menuOpen: boolean
  paused: boolean
}

export function createMixer(
  media: HTMLAudioElement,
  params: URLSearchParams,
  initialStill: boolean,
  onError: (channel: Channel) => void,
) {
  const { current, change } = preferences(params)
  const ambient = createAmbient(() => onError('ambient'))
  let playback: Playback = { visible: false, menuOpen: false, paused: initialStill }
  let deferred = initialStill && params.get('music') !== '1'
  let wantsMusic = false
  let attempt = 0
  let blocked = false

  async function play() {
    const id = ++attempt
    blocked = false
    try {
      await media.play()
    } catch (error) {
      // A later pause may have deliberately cancelled a pending play().
      if (id !== attempt) return
      if (error instanceof DOMException && error.name === 'NotAllowedError') blocked = true
      else onError('music')
    }
  }

  function sync(state: Playback) {
    playback = state
    if (!state.paused) deferred = false
    const audible = state.visible && !state.menuOpen
    ambient.sync(audible && !state.paused && current.ambient.enabled, ambientGain(current.ambient.volume))
    media.volume = musicGain(current.music.volume)
    const next = audible && !deferred && current.music.enabled
    if (wantsMusic === next) return
    wantsMusic = next
    if (wantsMusic) void play()
    else {
      ++attempt
      blocked = false
      media.pause()
    }
  }

  return {
    current,
    sync,
    follow: ambient.follow,
    setFire: ambient.setFire,
    update(channel: Channel, edit: Partial<Track>) {
      change(channel, edit)
      if (channel === 'music' && edit.enabled === true) deferred = false
      sync(playback)
    },
    unlock() {
      if (blocked && wantsMusic) void play()
      ambient.unlock()
    },
    dispose() {
      sync({ ...playback, visible: false })
      ambient.dispose()
    },
  }
}
