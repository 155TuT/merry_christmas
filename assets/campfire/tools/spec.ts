import { Box3, Vector3 } from 'three'
import { writeFile } from 'node:fs/promises'
import { createCampfire, defaultSeed } from '../runtime/campfire.ts'

function profile(quality: 'balanced' | 'high') {
  const fire = createCampfire({ quality })
  const {
    parts: { logs, bed, flame, sparks, smoke },
    metrics,
    lights,
  } = fire
  const bounds = new Box3().setFromObject(bed, true).expandByObject(logs, true)
  const rounded = (v: Vector3) => v.toArray().map((x) => +x.toFixed(6))
  const { triangles, meshes, textures, logs: wood, bed: hearth } = metrics
  const snapshot = {
    solids: {
      min: rounded(bounds.min),
      max: rounded(bounds.max),
      size: rounded(bounds.getSize(new Vector3())),
      meshes,
      triangles,
    },
    wood,
    hearth,
    textures,
    flame: {
      steps: flame.material.defines.STEPS,
      fieldResolution: flame.material.uniforms.field.value.image.width,
      seamCount: flame.material.defines.SEAMS,
    },
    smokeSteps: smoke.material.defines.STEPS,
    pointSources: lights.length,
    sparkCapacity: sparks.geometry.attributes.head.count,
    pointShadowSizes: lights.filter((l) => l.castShadow).map((l) => l.shadow.mapSize.width),
  }
  fire.dispose()
  return snapshot
}

const spec = {
  version: 1,
  seed: defaultSeed,
  unit: 'm',
  up: '+Y',
  front: '+Z',
  origin: 'floor center',
  profiles: { high: profile('high'), balanced: profile('balanced') },
}
await writeFile(new URL('../design/spec.json', import.meta.url), JSON.stringify(spec, null, 2) + '\n')
