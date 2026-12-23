import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { FrameBudget, resolution } from '../src/load.ts'
import { cameraPath, home, tourDuration } from '../src/tour.ts'
import { spectrum } from '../src/sea/waves.ts'
import { downwind, driftAt, windAt } from '../src/weather/wind.ts'

test('tours start from the current lens and finish on the same wide shot', () => {
  const start = { yaw: 0.2, pitch: -0.1, zoom: 3.7 }
  const path = cameraPath(start)
  for (const [t, expected] of [
    [0, start],
    [tourDuration, home],
  ] as const) {
    const pose = path(t)
    for (const k of ['pitch', 'yaw', 'zoom'] as const) {
      assert.ok(Math.abs(pose[k] - expected[k]) < 1e-8)
    }
  }
})

test('automatic quality recovers after load, while user-selected detail holds', () => {
  const auto = new FrameBudget('auto')
  const fixed = new FrameBudget('high')
  for (let i = 0; i < 240; ++i) {
    auto.sample(35, 26)
    fixed.sample(35, 26)
  }
  assert.equal(auto.level, 0)
  assert.equal(fixed.level, 2)
  for (let i = 0; i < 1100; ++i) auto.sample(12, 6)
  assert.equal(auto.level, 2)
  const [w, h] = resolution(3840, 2160, 2, auto.level)
  assert.ok(w * h <= 5.35e6 && Math.abs(w / h - 16 / 9) < 0.001)
})

test('surface waves travel downwind and the snow trajectory integrates gust velocity', () => {
  for (const { kx, kz } of spectrum) assert.ok(kx * downwind.x + kz * downwind.z > 0)
  for (const t of [0, 2.4, 110, 3600]) {
    const step = 0.001
    const a = driftAt(t - step, new Vector3()),
      b = driftAt(t + step, new Vector3())
    assert.ok(
      b
        .sub(a)
        .divideScalar(2 * step)
        .distanceTo(windAt(t, new Vector3())) < 1e-5,
    )
  }
})
