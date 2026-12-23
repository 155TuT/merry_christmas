import test from 'node:test'
import assert from 'node:assert/strict'
import { preferences, defaults, musicGain, ambientGain } from '../src/sound/preferences.ts'

function browser(initial: string | null = null) {
  let value = initial
  const storage = {
    getItem: () => value,
    setItem: (_key: string, data: string) => {
      value = data
    },
  }
  return (search = '') => preferences(new URLSearchParams(search), () => storage)
}

test('switches and levels survive independent edits, including an enabled track at zero', () => {
  const open = browser()
  const first = open()
  assert.deepEqual(first.current, defaults)
  first.change('music', { volume: 37, enabled: false })
  first.change('ambient', { volume: 0 })
  assert.deepEqual(open().current, {
    music: { enabled: false, volume: 37 },
    ambient: { enabled: true, volume: 0 },
  })
  open().change('ambient', { enabled: false })
  open().change('music', { enabled: true })
  assert.deepEqual(open().current, {
    music: { enabled: true, volume: 37 },
    ambient: { enabled: false, volume: 0 },
  })
})

test('edits in another tab preserve the most recently saved fields', () => {
  const open = browser()
  const a = open(),
    b = open()
  a.change('music', { enabled: false, volume: 23 })
  b.change('ambient', { volume: 47 })
  b.change('music', { volume: 31 })
  assert.deepEqual(open().current, {
    music: { enabled: false, volume: 31 },
    ambient: { enabled: true, volume: 47 },
  })
})

test('a launch override does not overwrite the other saved values', () => {
  const open = browser()
  open().change('music', { enabled: false })
  const visit = open('?sound=0&music=1')
  assert.ok(visit.current.music.enabled && !visit.current.ambient.enabled)
  visit.change('ambient', { volume: 24 })
  const next = open().current
  assert.deepEqual(next.ambient, { enabled: true, volume: 24 })
  assert.equal(next.music.enabled, false)
})

test('invalid values and unavailable local storage are handled field by field', () => {
  assert.deepEqual(browser('oops')().current, defaults)
  assert.deepEqual(browser('{"music":{"volume":-1,"enabled":"false"},"ambient":{"volume":128}}')().current, {
    music: { enabled: true, volume: 0 },
    ambient: { enabled: true, volume: 100 },
  })
  const tab = preferences(new URLSearchParams(), () => {
    throw new Error('Storage disabled')
  })
  tab.change('music', { volume: 72 })
  assert.equal(tab.current.music.volume, 72)
})

test('the original mix is preserved at the defaults and both gains reach zero', () => {
  assert.equal(ambientGain(0), 0)
  assert.equal(musicGain(0), 0)
  assert.ok(Math.abs(musicGain(defaults.music.volume) - 0.16) < 1e-8)
  assert.equal(ambientGain(defaults.ambient.volume), 1.67)
})
