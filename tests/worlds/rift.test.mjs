// Ember Rift's own expectations: its kit keeps the contract written in worlds/rift/kit.ts, and
// nothing it stands beside the course reaches into the road.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Race } from '../../src/race/race.ts'
import { Cinematic } from '../../src/view/director.ts'
import { buildWorld } from '../headless.mjs'

async function load() {
  const bytes = await readFile('assets/worlds/rift.glb')
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  globalThis.self ??= globalThis
  return (await new GLTFLoader().parseAsync(data, '')).scene
}
const meshes = root => {
  const list = []
  root.traverse(o => o.isMesh && list.push(o))
  return list
}
const triangles = root => meshes(root).reduce((n, m) => n + m.geometry.index.count / 3, 0)

test('the kit holds exactly the modules its loader documents, within their budgets', async () => {
  const scene = await load()
  const documented = []
  for (const [, name, far] of (await readFile('src/view/worlds/rift/kit.ts', 'utf8')).matchAll(
    /^ \*   (\w+)(?: \(\+(far)\))?\s+[\d.]+ x [\d.]+ x [\d.]+/gm,
  )) {
    documented.push(name)
    if (far) documented.push(name + '_far')
  }
  assert.deepEqual(scene.children.map(o => o.name).sort(), documented.sort())
  const shared = ['er_rock', 'er_steel', 'er_concrete', 'er_lit']
  for (const module of scene.children) {
    for (const { geometry, material } of meshes(module)) {
      assert.ok(shared.includes(material.name), module.name + ' uses ' + material.name)
      for (const attribute of ['position', 'normal', 'uv', 'color'])
        assert.ok(geometry.getAttribute(attribute), module.name + ' ' + attribute)
    }
    const n = triangles(module)
    assert.ok(n > 0 && n <= 30000, module.name + ' ' + n)
    const far = scene.getObjectByName(module.name + '_far')
    if (far) assert.ok(triangles(far) < n / 2, module.name + ' far level')
  }
  assert.ok(triangles(scene.getObjectByName('Barrier')) < 2500)
})

test('the flames stand on the refinery stacks', async () => {
  const scene = await load()
  const source = await readFile('src/view/worlds/rift/kit.ts', 'utf8')
  const list = source.slice(source.indexOf('export const FLARES'), source.indexOf('/** Metres of rock'))
  const tips = [...list.matchAll(/\[(-?\d+), (\d+), (-?\d+)\]/g)].map(m => m.slice(1).map(Number))
  assert.equal(tips.length, 4)
  const points = ['Refinery', 'Furnace'].flatMap(name => meshes(scene.getObjectByName(name))).flatMap(m => {
    const at = m.geometry.getAttribute('position')
    return Array.from({ length: at.count }, (_, i) => new T.Vector3().fromBufferAttribute(at, i))
  })
  for (const [x, y, z] of tips) {
    const collar = points.filter(p => Math.hypot(p.x - x, p.z - z) < 6)
    assert.ok(Math.abs(Math.max(...collar.map(p => p.y)) - y) < 1.5, `no stack under ${x}, ${y}, ${z}`)
  }
})

test('the textures have their sizes', async () => {
  const files = (await readdir('assets/tex/rift')).sort()
  assert.deepEqual(files, ['deck_base', 'deck_normal', 'deck_orm', 'dust', 'grain_base', 'grain_normal', 'lit', 'sand_base', 'sand_normal', 'strata_base', 'strata_normal'].map(f => f + '.webp'))
})

test('nothing of the kit or the scenery reaches into the road', async t => {
  const { world, race } = await buildWorld(t, 1)
  const { track } = race
  const CELL = 24
  const cells = new Map()
  for (let d = 0; d < track.length; d += 2) {
    const f = track.at(d)
    const pos = f.pos.clone(),
      right = f.right.clone(),
      up = f.up.clone(),
      forward = f.forward.clone()
    const key = `${Math.floor(pos.x / CELL)},${Math.floor(pos.z / CELL)}`
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push({ pos, right, up, forward, d })
  }
  const offset = new T.Vector3()
  const inside = p => {
    const i = Math.floor(p.x / CELL),
      j = Math.floor(p.z / CELL)
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const f of cells.get(`${a},${b}`) ?? []) {
          offset.subVectors(p, f.pos)
          const up = offset.dot(f.up)
          if (up > 0.6 && up < 8 && Math.abs(offset.dot(f.forward)) < 1 && Math.abs(offset.dot(f.right)) < track.route.halfWidth - 1)
            return f.d
        }
  }
  const found = []
  const m = new T.Matrix4(),
    v = new T.Vector3()
  world.scene.updateMatrixWorld()
  let tested = 0
  for (const { mesh, original, bounds } of world.visibility.batches) {
    const points = mesh.geometry.attributes.position
    for (let i = 0; i < bounds.length; i++) {
      m.fromArray(original, i * 16)
      tested++
      for (let k = 0; k < points.count; k++) {
        const d = inside(v.fromBufferAttribute(points, k).applyMatrix4(m))
        if (d === undefined) continue
        found.push(`${mesh.material.name} at ${d} m (${points.count} points)`)
        break
      }
    }
  }
  assert.ok(tested > 300, 'instances ' + tested)
  assert.deepEqual(found.slice(0, 8), [])
  world.dispose()
})

test('the first shot shows the field rolling up', () => {
  const race = new Race({ track: 1, reverse: false, hull: 0, paint: 0, levels: [0, 0, 0, 0], laps: 2, difficulty: 1, seed: 2 })
  const cine = new Cinematic(race)
  const camera = new T.PerspectiveCamera(60, 16 / 9, 0.4, 3200)
  const at = new T.Vector3()
  let seen = 0
  for (let i = 0; i < 40; i++) {
    cine.t = (cine.shots[0].secs * (i + 0.5)) / 40
    cine.frame(camera, { camera: 'Chase' }, 0)
    seen += cine.ships.some(s => {
      race.track.at(s.distance).point(s.lane, 1.46, at)
      at.project(camera)
      return Math.abs(at.x) < 0.95 && Math.abs(at.y) < 0.95 && at.z > -1 && at.z < 1
    })
  }
  assert.ok(seen / 40 >= 0.4, 'opens on an empty road: ' + seen / 40)
})
