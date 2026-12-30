// Neon Harbor's own expectations: its kit keeps the contract written in worlds/harbor/kit.ts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { Box3, DoubleSide, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

async function load(file) {
  const bytes = await readFile(file)
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  return (await new GLTFLoader().parseAsync(data, '')).scene
}

const meshes = root => {
  const list = []
  root.traverse(o => o.isMesh && list.push(o))
  return list
}
const triangles = root => meshes(root).reduce((n, m) => n + m.geometry.index.count / 3, 0)
const size = root => new Box3().setFromObject(root).getSize(new Vector3())

/** Width and height of a WebP file, from whichever of its three headers it has. */
function webpSize(b) {
  assert.equal(b.toString('ascii', 0, 4), 'RIFF')
  assert.equal(b.toString('ascii', 8, 12), 'WEBP')
  const kind = b.toString('ascii', 12, 16)
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8L') return [1 + (b.readUInt16LE(21) & 0x3fff), 1 + ((b.readUInt32LE(21) >> 14) & 0x3fff)]
  return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
}

test('the facade atlases and the sign atlas have their sizes', async () => {
  const expected = { signs: 2048 }
  for (const facade of ['a', 'b', 'c'])
    for (const map of ['base', 'normal', 'orm', 'emissive']) expected[`facade_${facade}_${map}`] = 1024
  const files = await readdir('assets/tex/harbor')
  assert.deepEqual(files.map(f => f.replace('.webp', '')).sort(), Object.keys(expected).sort())
  for (const [name, px] of Object.entries(expected))
    assert.deepEqual(webpSize(await readFile(`assets/tex/harbor/${name}.webp`)), [px, px], name)
})

test('Neon Harbor holds exactly the modules its loader documents', async () => {
  const scene = await load('assets/worlds/harbor.glb')
  const documented = []
  for (const [, name, far] of (await readFile('src/view/worlds/harbor/kit.ts', 'utf8')).matchAll(
    /^ \*   (\w+)(?: \(\+(far)\))?\s+[\d.]+ x [\d.]+ x [\d.]+/gm,
  )) {
    documented.push(name)
    if (far) documented.push(name + '_far')
  }
  assert.deepEqual(scene.children.map(o => o.name).sort(), documented.sort())
  const shared = ['hb_concrete', 'hb_metal', 'hb_facade_a', 'hb_facade_b', 'hb_facade_c', 'hb_signs']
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
  // The rail is repeated hundreds of times, and the gate clears the road.
  assert.ok(triangles(scene.getObjectByName('Barrier')) < 2500)
  const gate = size(scene.getObjectByName('StartGate'))
  assert.ok(gate.x > 28 && gate.x < 34 && gate.y > 11)
})

test('windows are thin slivers, sparsely lit and mostly cold', async () => {
  const { bay, floor, atlases } = JSON.parse(await readFile('assets/worlds/harbor.json', 'utf8'))
  assert.ok(bay <= 1.2 && floor <= 3)
  assert.equal(Object.keys(atlases).length, 3)
  for (const [name, a] of Object.entries(atlases)) {
    assert.ok(a.panes >= 4 && a.panes <= 6, name + ' panes')
    assert.ok(a.pane_metres[0] <= 0.3 && a.pane_metres[1] < floor, name + ' pane size')
    assert.ok(a.lit >= 0.05 && a.lit <= 0.08, name + ' lit ' + a.lit)
    assert.ok(a.warm >= 0.1 && a.warm <= 0.25, name + ' amber ' + a.warm)
    assert.ok(a.level < 0.55, name + ' brightness')
  }
})

test('towers grow by whole storeys, and every module of a stack exists', async () => {
  const scene = await load('assets/worlds/harbor.glb')
  const source = await readFile('src/view/worlds/harbor/kit.ts', 'utf8')
  const table = source.slice(source.indexOf('const STACKS'), source.indexOf('export type StackKind'))
  const families = [...table.matchAll(/base: '(\w+)', from: (\d+), tiers: \[([^\]]+)\], crown: '(\w+)', top: ([\d.]+)/g)]
  assert.equal(families.length, 5)
  for (const [, base, from, tiers, crown, top] of families) {
    assert.equal(Number(from) % 3, 0, base)
    for (const tier of tiers.match(/\w+/g)) {
      const s = size(scene.getObjectByName(tier))
      assert.ok(Math.abs(s.y - 24) < 0.3, tier + ' is eight storeys, ' + s.y)
    }
    assert.ok(Math.abs(size(scene.getObjectByName(base)).y - Number(from)) < 1.5, base)
    assert.ok(Math.abs(size(scene.getObjectByName(crown)).y - Number(top)) < 0.5, crown)
    // Five blocks make forty storeys and more.
    assert.ok((Number(from) + 5 * 24) / 3 >= 40)
  }
})

test('nothing of the monument or the gallery hangs into the road', async () => {
  const scene = await load('assets/worlds/harbor.glb')
  const ray = new Raycaster()
  const blocked = (name, half, low, high) => {
    const module = scene.getObjectByName(name)
    module.traverse(o => o.isMesh && (o.material.side = DoubleSide))
    for (let x = -half; x <= half; x += 1)
      for (let y = low; y <= high; y += 1) {
        ray.set(new Vector3(x, y, 200), new Vector3(0, 0, -1))
        if (ray.intersectObject(module, true).length) return [x, y]
      }
  }
  assert.equal(blocked('Monument', 18, 0.5, 14), undefined)
  assert.equal(blocked('GalleryBay', 13, 0.5, 9), undefined)
  assert.equal(blocked('GalleryEnd', 13, 0.5, 9), undefined)
})
