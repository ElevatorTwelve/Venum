import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { Box3, Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HULLS, PARTS } from '../src/race/catalog.ts'
import { Track } from '../src/race/track.ts'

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

test('each racer has three levels of detail inside its collision dimensions', async () => {
  const scene = new Group()
  for (const hull of HULLS) scene.add(...(await load(`assets/ships/${hull.name.toLowerCase()}.glb`)).children)
  const budgets = [
    [60000, 200000],
    [10000, 45000],
    [2000, 6000],
  ]
  for (const [index, hull] of HULLS.entries()) {
    const ship = scene.getObjectByName(hull.name)
    assert.ok(ship, hull.name)
    const full = size(ship.getObjectByName(hull.name + '_L0'))
    assert.ok(full.x <= hull.span && hull.span - full.x < 0.025, hull.name + ' span ' + full.x)
    assert.ok(Math.abs(full.z - 6.4) < 0.15, hull.name + ' length ' + full.z)
    for (const [lod, [least, most]] of budgets.entries()) {
      const name = `${hull.name}_L${lod}`
      const level = ship.getObjectByName(name)
      assert.ok(level, name)
      const s = size(level)
      assert.ok(s.x <= hull.span && s.x > hull.span - 0.15 && Math.abs(s.z - 6.4) < 0.25, name + ' ' + s.toArray())
      const n = triangles(level)
      assert.ok(n >= least && n <= most, name + ' has ' + n + ' triangles')
      const materials = new Set()
      for (const { geometry, material } of meshes(level)) {
        const count = geometry.getAttribute('position').count
        for (const attribute of ['normal', 'uv', 'color'])
          assert.equal(geometry.getAttribute(attribute)?.count, count, name + ' ' + attribute)
        const uv = geometry.getAttribute('uv')
        for (let i = 0; i < uv.count; i++) {
          assert.ok(uv.getX(i) >= -0.001 && uv.getX(i) <= 1.001, name + ' u')
          assert.ok(uv.getY(i) >= -0.001 && uv.getY(i) <= 1.001, name + ' v')
        }
        assert.ok(material.isMeshStandardMaterial)
        materials.add(material.name)
      }
      // Every recolourable part is there to be recoloured.
      for (const part of PARTS)
        assert.ok(
          part.materials.some(m => materials.has(m)),
          name + ' needs ' + part.name,
        )
    }
    for (const id of [0, 1, 2]) {
      const track = new Track(id)
      assert.ok(track.limit(index) + full.x * 0.5 < track.route.halfWidth)
    }
  }
})

/** Width and height of a WebP file, from whichever of its three headers it has. */
function webpSize(b) {
  assert.equal(b.toString('ascii', 0, 4), 'RIFF')
  assert.equal(b.toString('ascii', 8, 12), 'WEBP')
  const kind = b.toString('ascii', 12, 16)
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8L') return [1 + (b.readUInt16LE(21) & 0x3fff), 1 + ((b.readUInt32LE(21) >> 14) & 0x3fff)]
  return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
}

test('the baked texture sets and surface sets have the expected sizes', async () => {
  const expected = {}
  for (const [ship, px] of [
    ['kestrel', 4096],
    ['mantis', 4096],
    ['stratos', 4096],
  ])
    for (const map of ['base', 'normal', 'orm', 'mask']) expected[`${ship}_${map}`] = px
  for (const [set, px] of [
    ['surf_road', 2048],
    ['surf_concrete', 2048],
    ['surf_painted', 2048],
    ['surf_brushed', 1024],
    ['surf_carbon', 1024],
  ])
    for (const map of ['base', 'normal', 'orm']) expected[`${set}_${map}`] = px
  for (const name of ['surf_grime', 'surf_droplets_normal', 'surf_puddle']) expected[name] = 1024
  // Each world's folder is checked by its own tests.
  const files = (await readdir('assets/tex')).filter(f => f.endsWith('.webp'))
  assert.deepEqual(files.map(f => f.slice(0, -5)).sort(), Object.keys(expected).sort())
  for (const [name, px] of Object.entries(expected))
    assert.deepEqual(webpSize(await readFile(`assets/tex/${name}.webp`)), [px, px], name)
})

test('the Kestrel carries its number on both flanks, the tail deck and both fins', async () => {
  // Written by the bake from the texels that were actually printed into the mask.
  const { number, texels, texels_per_metre: density } = JSON.parse(await readFile('assets/ships/kestrel.json', 'utf8'))
  assert.equal(number, '07')
  const area = part => (texels[part] ?? 0) / density ** 2
  for (const flank of ['panel071', 'panel07-1']) assert.ok(area(flank) > 0.08, flank + ' ' + area(flank))
  assert.ok(area('taildeck') > 0.15, 'tail deck ' + area('taildeck'))
  for (const fin of ['fin1.panel', 'fin-1.panel']) assert.ok(area(fin) > 0.06, fin + ' ' + area(fin))
})

test('track furniture, packed surface and local fonts have the expected format', async () => {
  const scene = await load('assets/kit.glb')
  for (const name of ['Beacon', 'Stack', 'Gantry', 'Spine']) assert.ok(scene.getObjectByName(name), name)
  const png = await readFile('assets/surface.png')
  assert.equal(png.toString('ascii', 1, 4), 'PNG')
  assert.equal(png.readUInt32BE(16), 512)
  assert.equal(png.readUInt32BE(20), 512)
  for (const font of ['barlow-bold-italic', 'barlow-condensed', 'play', 'play-bold']) {
    const file = await readFile('assets/' + font + '.woff2')
    assert.equal(file.toString('ascii', 0, 4), 'wOF2')
  }
})
