// Polar Crown's own expectations: its kit keeps the contract written in worlds/polar/kit.ts.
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
const box = root => new Box3().setFromObject(root)

/** Width and height of a WebP file, from whichever of its three headers it has. */
function webpSize(b) {
  assert.equal(b.toString('ascii', 0, 4), 'RIFF')
  const kind = b.toString('ascii', 12, 16)
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8L') return [1 + (b.readUInt16LE(21) & 0x3fff), 1 + ((b.readUInt32LE(21) >> 14) & 0x3fff)]
  return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
}

test('the surface sets, deck maps and light atlas have their sizes', async () => {
  const expected = { mask: 1024, grime: 1024, frost_normal: 1024, lights: 1024 }
  for (const [set, px] of [['ice', 2048], ['deck', 2048], ['snow', 1024], ['steel', 1024], ['rock', 1024]]) {
    expected[`${set}_base`] = expected[`${set}_normal`] = px
    expected[`${set}_orm`] = px / 2
  }
  const files = await readdir('assets/tex/polar')
  assert.deepEqual(files.map(f => f.replace('.webp', '')).sort(), Object.keys(expected).sort())
  for (const [name, px] of Object.entries(expected))
    assert.deepEqual(webpSize(await readFile(`assets/tex/polar/${name}.webp`)), [px, px], name)
})

test('Polar Crown holds exactly the modules its loader documents', async () => {
  const scene = await load('assets/worlds/polar.glb')
  const documented = []
  for (const [, name, far] of (await readFile('src/view/worlds/polar/kit.ts', 'utf8')).matchAll(
    /^ \*   (\w+)(?: \(\+(far)\))?\s+[\d.]+ x [\d.]+ x [\d.]+/gm,
  )) {
    documented.push(name)
    if (far) documented.push(name + '_far')
  }
  assert.deepEqual(scene.children.map(o => o.name).sort(), documented.sort())
  const shared = ['po_ice', 'po_snow', 'po_steel', 'po_lights']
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
  // The crown is the tallest thing by far.
  assert.ok(box(scene.getObjectByName('Derrick')).max.y > 240)
})

test('nothing of the gate, the bridge masts or the tunnel ribs hangs into the road', async () => {
  const scene = await load('assets/worlds/polar.glb')
  const ray = new Raycaster()
  const blocked = (name, half, low, high) => {
    const module = scene.getObjectByName(name)
    module.traverse(o => o.isMesh && (o.material.side = DoubleSide))
    for (let x = -half; x <= half; x += 1)
      for (let y = low; y <= high; y += 0.5) {
        ray.set(new Vector3(x, y, 200), new Vector3(0, 0, -1))
        if (ray.intersectObject(module, true).length) return [x, y]
      }
  }
  assert.equal(blocked('StartGate', 13, 0.5, 8), undefined)
  assert.equal(blocked('GalleryRib', 13, 0.5, 9), undefined)
})

test('the swept walls, tunnels and crevasses keep clear of the road, either way round', async () => {
  const [{ Track }, { groundLevel }, { walls }, { vault }, { slots, crevasses }, { Ice }, three] = await Promise.all([
    import('../../src/race/track.ts'),
    import('../../src/view/layout.ts'),
    import('../../src/view/worlds/polar/walls.ts'),
    import('../../src/view/worlds/polar/vault.ts'),
    import('../../src/view/worlds/polar/crevasse.ts'),
    import('../../src/view/worlds/polar/terrain.ts'),
    import('three'),
  ])
  const { theme } = await import('../../src/view/worlds/polar/theme.ts')
  for (const reverse of [false, true]) {
    const track = new Track(2, reverse)
    const frames = Array.from({ length: Math.ceil(track.length / 2) }, (_, i) => track.at(i * 2).pos.clone()).map(
      (pos, i) => ({ pos, f: { ...track.at(i * 2), right: track.at(i * 2).right.clone(), up: track.at(i * 2).up.clone() } }),
    )
    /** The first vertex that stands within the road's clear box, if any. */
    const fouls = (scene, low, high) => {
      const v = new three.Vector3()
      scene.updateMatrixWorld(true)
      const meshes = []
      scene.traverse(o => o.isMesh && meshes.push(o))
      for (const mesh of meshes) {
        const p = mesh.geometry.getAttribute('position')
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld)
          let best = Infinity,
            at
          for (const frame of frames) {
            const d = v.distanceToSquared(frame.pos)
            if (d < best) [best, at] = [d, frame]
          }
          v.sub(at.pos)
          const lateral = v.dot(at.f.right),
            height = v.dot(at.f.up)
          if (Math.abs(lateral) <= 13 && height > low && height < high) return [lateral, height]
        }
      }
    }
    const material = new three.MeshBasicMaterial()
    const rock = new three.Group()
    walls(rock, track, { hits: () => false }, material)
    for (const [a, b] of theme.galleries) vault(rock, track, a * track.length, b * track.length, material)
    assert.equal(fouls(rock, -1, 9), undefined, 'walls and tunnels, reverse ' + reverse)
    const deep = new three.Group()
    crevasses(deep, slots(track), new Ice(track, groundLevel(track)), material)
    assert.equal(fouls(deep, -1.5, 9), undefined, 'crevasses, reverse ' + reverse)
  }
})
