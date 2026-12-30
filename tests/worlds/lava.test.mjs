// Cinder Halo's own expectations: its kit keeps the contract written in worlds/lava/kit.ts,
// and nothing it places reaches into the road.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { InstancedMesh, Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { buildWorld, worldKit } from '../headless.mjs'

async function load(file) {
  const bytes = await readFile(file)
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  globalThis.self ??= globalThis
  return (await new GLTFLoader().parseAsync(data, '')).scene
}

const triangles = root => {
  let n = 0
  root.traverse(o => o.isMesh && (n += o.geometry.index.count / 3))
  return n
}

/** Width and height of a WebP file, from whichever of its three headers it has. */
function webpSize(b) {
  const kind = b.toString('ascii', 12, 16)
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8L') return [1 + (b.readUInt16LE(21) & 0x3fff), 1 + ((b.readUInt32LE(21) >> 14) & 0x3fff)]
  return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
}

test('the maps have their sizes, and the atlas is where the kit looks for it', async () => {
  const expected = {
    basalt_base: 1024, basalt_normal: 2048, basalt_orm: 1024,
    deck_base: 2048, deck_normal: 2048, deck_orm: 1024,
    shield_base: 1024, shield_normal: 1024, shield_orm: 1024,
    crust: 2048, glow: 1024, slick: 1024,
  }
  const files = await readdir('assets/tex/lava')
  assert.deepEqual(files.map(f => f.replace('.webp', '')).sort(), Object.keys(expected).sort())
  for (const [name, px] of Object.entries(expected))
    assert.deepEqual(webpSize(await readFile(`assets/tex/lava/${name}.webp`)), [px, px], name)
  const { atlas } = JSON.parse(await readFile('assets/worlds/lava.json', 'utf8'))
  assert.ok(atlas.chevron && atlas.molten)
})

test('Cinder Halo holds exactly the modules its loader documents', async () => {
  const scene = await load('assets/worlds/lava.glb')
  const documented = []
  const source = await readFile('src/view/worlds/lava/kit.ts', 'utf8')
  for (const [, names, far] of source.matchAll(/^ \*   (\w+(?:, \w+)*)(?: \(\+(far)\))?\s+[\d.]+ x [\d.]+ x [\d.]+/gm))
    for (const name of names.split(', ')) {
      documented.push(name)
      if (far) documented.push(name + '_far')
    }
  assert.deepEqual(scene.children.map(o => o.name).sort(), documented.sort())
  const shared = ['ls_basalt', 'ls_shield', 'ls_metal', 'ls_glow']
  for (const module of scene.children) {
    module.traverse(o => {
      if (!o.isMesh) return
      assert.ok(shared.includes(o.material.name), module.name + ' uses ' + o.material.name)
      for (const attribute of ['position', 'normal', 'uv', 'color'])
        assert.ok(o.geometry.getAttribute(attribute), module.name + ' ' + attribute)
    })
    const n = triangles(module)
    assert.ok(n > 0 && n <= 30000, module.name + ' ' + n)
    const far = scene.getObjectByName(module.name + '_far')
    if (far) assert.ok(triangles(far) < n / 2, module.name + ' far level')
  }
  assert.ok(triangles(scene.getObjectByName('Barrier')) < 2500)
})

test('nothing placed on Cinder Halo reaches into the road, on either road', async t => {
  const { world, race } = await buildWorld(t, 3)
  const { track } = race
  const ours = new Map()
  for (const module of (await worldKit('lava')).children)
    module.traverse(o => o.isMesh && ours.set(o.geometry, module.name))
  // Road samples in a grid, so that each vertex is checked against the road beside it.
  const cells = new Map()
  const key = p => `${Math.floor(p.x / 24)},${Math.floor(p.z / 24)}`
  const add = (d, branch, half) => {
    const f = track.at(d, undefined, branch)
    if (track.inGap(d, branch)) return
    const k = key(f.pos)
    if (!cells.has(k)) cells.set(k, [])
    cells.get(k).push({ f, half })
  }
  for (let d = 0; d < track.length; d += 2) add(d, -1, track.route.halfWidth)
  track.branches.forEach((b, i) => {
    for (let d = b.from; d < b.to; d += 2) add(d, i, b.halfWidth)
  })
  const bad = new Map()
  const v = new Vector3(),
    way = new Vector3(),
    m = new Matrix4()
  world.scene.updateMatrixWorld()
  world.scene.traverse(o => {
    if (!(o instanceof InstancedMesh)) return
    const name = ours.get(o.geometry)
    // Barriers and kerbs stand on the road's edge by design; a boulder is the obstacle itself.
    if (!name || /^(Barrier|Kerb|Boulder)/.test(name)) return
    const points = o.geometry.getAttribute('position')
    const all = world.visibility.batches.find(b => b.mesh === o)
    const count = all ? all.original.length / 16 : o.count
    for (let i = 0; i < count; i++) {
      if (all) m.fromArray(all.original, i * 16)
      else o.getMatrixAt(i, m)
      for (let j = 0; j < points.count; j++) {
        v.fromBufferAttribute(points, j).applyMatrix4(m)
        for (let dx = -1; dx <= 1; dx++)
          for (let dz = -1; dz <= 1; dz++)
            for (const { f, half } of cells.get(key(way.set(v.x + dx * 24, 0, v.z + dz * 24))) ?? []) {
              way.subVectors(v, f.pos)
              if (Math.abs(way.dot(f.forward)) > 1.2) continue
              const lane = Math.abs(way.dot(f.right)),
                up = way.dot(f.up)
              if (lane < half - 0.2 && up > 0.6 && up < 7.5) bad.set(name, [Math.round(v.x), Math.round(v.y), Math.round(v.z)])
            }
      }
    }
  })
  assert.deepEqual([...bad], [])
  world.dispose()
})
