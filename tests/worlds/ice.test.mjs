// Glass Tide's own expectations: its kit keeps the contract written in worlds/ice/kit.ts, and
// the ice shell built from the track never comes up through a road.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3, DoubleSide, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Track } from '../../src/race/track.ts'
import { channelRibs } from '../../src/view/worlds/ice/places.ts'
import { iceSurface } from '../../src/view/worlds/ice/terrain.ts'

async function load() {
  globalThis.self ??= globalThis
  const bytes = await readFile('assets/worlds/ice.glb')
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  return (await new GLTFLoader().parseAsync(data, '')).scene
}

const meshes = root => {
  const list = []
  root.traverse(o => o.isMesh && list.push(o))
  return list
}
const triangles = root => meshes(root).reduce((n, m) => n + m.geometry.index.count / 3, 0)

test('Glass Tide holds exactly the modules its loader documents', async () => {
  const scene = await load()
  const documented = []
  for (const [, name, far] of (await readFile('src/view/worlds/ice/kit.ts', 'utf8')).matchAll(
    /^ \*   (\w+)(?: \(\+(far)\))?\s+[\d.]+ x [\d.]+ x [\d.]+/gm,
  )) {
    documented.push(name)
    if (far) documented.push(name + '_far')
  }
  documented.push('Maps')
  assert.deepEqual(scene.children.map(o => o.name).sort(), documented.sort())
  const shared = ['ic_ice', 'ic_snow', 'ic_metal', 'ic_signs']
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
  assert.ok(triangles(scene.getObjectByName('Barrier')) <= 2500)
})

test('nothing of the gate, the channel ribs or the under-deck structure hangs into a road', async () => {
  const scene = await load()
  const ray = new Raycaster()
  const blocked = (name, half, low, high) => {
    const module = scene.getObjectByName(name)
    module.traverse(o => o.isMesh && (o.material.side = DoubleSide))
    for (let x = -half; x <= half; x += 0.5)
      for (let y = low; y <= high; y += 0.5) {
        ray.set(new Vector3(x, y, 50), new Vector3(0, 0, -1))
        if (ray.intersectObject(module, true).length) return [x, y]
      }
  }
  // The gate's road is 14 m to a side; the channel's 4.5 m.
  assert.equal(blocked('StartGate', 14, 0.5, 8), undefined)
  assert.equal(blocked('ChannelRib', 4.7, 0.3, 5), undefined)
  // The under-deck structure stays in the 2 m beneath the deck's underside.
  assert.ok(new Box3().setFromObject(scene.getObjectByName('Underdeck')).max.y <= 0.02)
})

test('the ice shell stays under every road, forks and jumps included', () => {
  const track = new Track(4)
  const surface = iceSurface(track)
  const at = new Vector3()
  for (const [branch, frames, half] of [
    [-1, track.frames, track.route.halfWidth],
    ...track.branches.map((b, i) => [i, b.frames, b.halfWidth]),
  ])
    for (let i = 0; i < frames.length; i += 5) {
      const f = frames[i]
      for (const lane of [-half - 0.8, -half / 2, 0, half / 2, half + 0.8]) {
        f.point(lane, 0, at)
        const h = surface(at.x, at.z).height
        assert.ok(h < at.y - 0.9, `road ${branch} at ${i}, lane ${lane}: ice ${h.toFixed(1)} under deck ${at.y.toFixed(1)}`)
      }
    }
})

test('the channel has its frames and none reaches the main road', () => {
  const track = new Track(4)
  const ribs = channelRibs(track)
  assert.ok(ribs.length >= 10)
  for (const { d, branch } of ribs) {
    const f = track.at(d, undefined, branch)
    for (const m of track.frames)
      if (Math.hypot(m.pos.x - f.pos.x, m.pos.z - f.pos.z) < track.route.halfWidth + 6)
        assert.ok(m.pos.y - f.pos.y > 9 || m.pos.y - f.pos.y < -4, 'rib at ' + d)
  }
})
