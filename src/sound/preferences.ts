export type Channel = 'music' | 'ambient'
export type Track = { enabled: boolean; volume: number }
export type Preferences = Record<Channel, Track>

export const defaults: Preferences = {
  music: { enabled: true, volume: 40 },
  ambient: { enabled: true, volume: 80 },
}
const key = 'jul-ved-fjorden:audio:v1'
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>

function readTrack(value: unknown, fallback: Track): Track {
  if (!value || typeof value !== 'object') return { ...fallback }
  const { enabled, volume } = value as Partial<Track>
  return {
    enabled: typeof enabled === 'boolean' ? enabled : fallback.enabled,
    volume:
      typeof volume === 'number' && Number.isFinite(volume)
        ? Math.max(0, Math.min(100, Math.round(volume)))
        : fallback.volume,
  }
}

function readSaved(getStorage: () => StoragePort): Preferences {
  let saved: Partial<Preferences> | null = null
  try {
    saved = JSON.parse(getStorage().getItem(key) ?? 'null')
  } catch {
    // Private windows and file URLs may deny even the storage accessor.
  }
  return {
    music: readTrack(saved?.music, defaults.music),
    ambient: readTrack(saved?.ambient, defaults.ambient),
  }
}

export function preferences(params: URLSearchParams, getStorage: () => StoragePort = () => localStorage) {
  const current = readSaved(getStorage)
  // A URL can request a silent launch without rewriting the next visit.
  if (params.has('sound')) current.music.enabled = current.ambient.enabled = params.get('sound') !== '0'
  if (params.has('music')) current.music.enabled = params.get('music') !== '0'

  function change(channel: Channel, edit: Partial<Track>) {
    current[channel] = readTrack(edit, current[channel])
    // Merge only this edit with the latest settings, even if another tab
    // changed a different field after this scene was opened.
    const persistent = readSaved(getStorage)
    persistent[channel] = readTrack(edit, persistent[channel])
    try {
      getStorage().setItem(key, JSON.stringify(persistent))
    } catch {
      // Keep the in-memory controls usable if writes are blocked.
    }
  }
  return { current, change }
}

// Preserve the original mix at the default detents with finer quiet steps.
export const musicGain = (percent: number) => (percent / 100) ** 2
export const ambientGain = (percent: number) => 1.67 * (percent / defaults.ambient.volume) ** 2
