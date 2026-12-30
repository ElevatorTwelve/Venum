// What every world module owes the engine. It runs over the whole registry, so a new or
// rebuilt world is held to it without this file changing. A world's own tests are in
// tests/worlds/<key>.test.mjs.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { freshProfile } from '../src/race/progress.ts'
import { Race } from '../src/race/race.ts'
import { reversible, ROUTES, Track } from '../src/race/track.ts'
import { Cinematic, CINE_LIMIT, duration } from '../src/view/director.ts'
import { WORLDS } from '../src/view/worlds/index.ts'
import { buildWorld, counter, draws, headless, lightModel, noseFaults, worldKit } from './headless.mjs'
import { checkTheme, checkUnculled } from './theme-shape.mjs'

test('there is one registered world for every route', () => {
  assert.deepEqual(Object.keys(WORLDS).sort(), ROUTES.map(r => r.world).sort())
  for (const [key, world] of Object.entries(WORLDS)) assert.equal(world.key, key)
})

/** Video memory of a WebP with mipmaps, from its header. */
async function mapBytes(file) {
  const b = await readFile(file)
  const kind = b.toString('ascii', 12, 16)
  const [w, h] =
    kind === 'VP8 '
      ? [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
      : kind === 'VP8L'
        ? [1 + (b.readUInt16LE(21) & 0x3fff), 1 + ((b.readUInt32LE(21) >> 14) & 0x3fff)]
        : [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
  return (w * h * 4 * 4) / 3
}

const shared = async () => {
  const bytes = await readFile('assets/kit.glb')
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  return (await new GLTFLoader().parseAsync(data, '')).scene.children.map(o => o.name)
}

for (const [key, module] of Object.entries(WORLDS)) {
  const track = ROUTES.findIndex(r => r.world === key)

  test(key + ': the module is complete', () => {
    const { theme, budget, shots, scenery } = module
    assert.equal(typeof scenery, 'function')
    for (const field of ['high', 'low', 'textureMB']) assert.ok(budget[field] > 0, 'budget.' + field)
    checkTheme(theme, key)
    assert.ok(shots.length)
  })

  test(key + ': the cinematic keeps its limits and resolves on its track', () => {
    const { shots } = module
    assert.ok(shots.length >= 3 && shots.length <= 5, 'shots ' + shots.length)
    for (const shot of shots) assert.ok(shot.secs >= 3 && shot.secs <= 5, 'shot of ' + shot.secs)
    assert.ok(duration(shots) <= CINE_LIMIT + 1e-9, 'runs ' + duration(shots))
    assert.equal(shots.at(-1).to, 'race', 'ends on the grid')
    assert.ok(shots.slice(0, -1).every(s => s.to !== 'race'))
    for (const reverse of reversible(track) ? [false, true] : [false]) {
      const cine = new Cinematic(
        new Race({ track, reverse, hull: 0, paint: 0, levels: [0, 0, 0, 0], laps: 2, difficulty: 1, seed: 2 }),
      )
      for (let t = 0; t <= cine.total; t += 0.25) {
        cine.t = t
        const pose = cine.sample({ camera: 'Chase' }, 16 / 9, 0)
        assert.ok([...pose.position.toArray(), ...pose.quaternion.toArray(), pose.fov].every(Number.isFinite))
      }
    }
  })

  test(key + ': its files, kit names and memory agree with the module', async t => {
    const glb = `assets/worlds/${key}.glb`,
      tex = `assets/tex/${key}`
    const files = existsSync(tex) ? (await readdir(tex)).map(f => `${tex}/${f}`) : []
    assert.equal(!!module.models, existsSync(glb) || files.length > 0, 'models() and assets/ go together')
    let bytes = 0
    for (const file of files) bytes += await mapBytes(file)
    assert.ok(bytes <= module.budget.textureMB * 1048576, `textures take ${(bytes / 1048576).toFixed(0)} MB`)
    let packed = existsSync(glb) ? (await stat(glb)).size : 0
    for (const file of files) packed += (await stat(file)).size
    assert.ok(packed * 1.34 < 80 * 1048576, 'the chunk is too large for the repository')
    const { world, missing } = await buildWorld(t, track)
    if (module.models) {
      const core = await shared()
      assert.deepEqual([...missing].filter(n => !core.includes(n)), [], 'names in neither kit')
    }
    world.dispose()
  })

  const forked = new Track(track).branches.length
  test(key + ': through both noses its rails stand where ships are stopped', { skip: !forked }, async t => {
    const { Circuit, assets } = await headless(t)
    const kit = await worldKit(key)
    const block = assets.model
    const scene = new T.Scene()
    const own = new Track(track)
    const light = lightModel(kit)
    const circuit = new Circuit(scene, own, { ...assets, model: name => light(name) ?? block() })
    const wrong = noseFaults(own, scene, circuit.floors)
    assert.equal(wrong.length, 0, wrong.length + ' places\n' + wrong.slice(0, 60).join('\n'))
    // Not a failure: a world's obstacle may be drawn loose, but its author should know.
    for (const note of circuit.notes) t.diagnostic('WARNING ' + key + ': ' + note)
  })

  test(key + ': its own obstacles match their collision radius', async t => {
    const { world } = await buildWorld(t, track)
    for (const note of world.track.notes) t.diagnostic('WARNING ' + key + ': ' + note)
    world.dispose()
  })

  test(key + ': builds, draws within its budget and releases what it made', async t => {
    for (const quality of ['High', 'Low']) {
      const { worst, world } = await draws(t, track, quality)
      const made = new Set()
      const freed = new Set()
      world.scene.traverse(o => {
        if (!(o.isMesh || o.isLine || o.isPoints)) return
        if (o.geometry && !o.geometry.userData.shared) made.add(o.geometry)
        for (const m of [o.material].flat()) {
          if (m.userData.shared) continue
          made.add(m)
          for (const v of Object.values(m)) if (v?.isTexture && !v.userData.shared && !v.isRenderTargetTexture) made.add(v)
        }
      })
      for (const r of made) r.addEventListener('dispose', () => freed.add(r))
      if (process.env.VENUM_BUDGET) console.log(key, quality, worst)
      assert.ok(worst <= module.budget[quality.toLowerCase()], `${quality}: ${worst} draw calls`)
      world.dispose()
      assert.equal(world.scene.children.length, 0)
      assert.equal(made.size - freed.size, 0, 'left undisposed')
    }
  })

  test(key + ': nothing escapes frustum culling without a reason', async t => {
    const { world } = await buildWorld(t, track)
    const inScene = (scene, keep) => {
      const list = []
      scene.traverse(o => keep(o) && list.push(o))
      return list
    }
    checkUnculled(world.scene, 'on track ' + track)
    for (const mesh of inScene(world.scene, o => o.isMesh && !o.isInstancedMesh && o.frustumCulled)) {
      const g = mesh.geometry
      g.computeBoundingSphere()
      assert.ok(Number.isFinite(g.boundingSphere.radius), 'unbounded mesh on track ' + track)
      const table = g.userData.sections
      if (!table) continue
      // Each section of the merged strips is culled by its own sphere: short stretches of road.
      const box = new T.Box3()
      const v = new T.Vector3()
      const at = g.attributes.position
      const source = world.visibility.roads
        .find(road => road.strips[0] === g)
        .sections.map(s => s.sphere.radius)
      assert.equal(source.length, table.length)
      for (const radius of source) assert.ok(radius > 0 && radius < 90, 'section of radius ' + radius)
      box.setFromBufferAttribute(at)
      assert.ok(box.getSize(v).length() < 1e5)
    }
    world.dispose()
  })

// Everything in view and within the cull distance is drawn, unless real geometry hides it,
// from every eye the same marks serve: where they were made from, and others within the
// slack around it. A world without occluders may leave nothing out.
  test(key + ': culling is conservative', async t => {
    const { world, race } = await buildWorld(t, track)
    const { visibility } = world
    const solid = visibility.batches.filter(b => b.mesh.userData.occluders)
    // The occluding modules, every material of them, with every instance in place.
    const walls = visibility.batches.filter(b => b.mesh.userData.solid).map(b => {
      const mesh = new T.InstancedMesh(b.mesh.geometry, new T.MeshBasicMaterial({ side: T.DoubleSide }), b.bounds.length)
      mesh.instanceMatrix.array.set(b.original)
      mesh.updateMatrixWorld()
      mesh.computeBoundingSphere()
      return mesh
    })
    const renderer = counter()
    const opts = { ...freshProfile().options, quality: 'High' }
    const ray = new T.Raycaster()
    const vertex = new T.Vector3(),
      way = new T.Vector3()
    const m = new T.Matrix4()
    const frustum = new T.Frustum()
    let hidden = 0,
      rays = 0
    for (let i = 0; i < 12; i++) {
      race.player.distance = (race.track.length * (i + 0.3)) / 12
      // Twice: the first frame of a world draws everything for the shadow atlas.
      world.draw(renderer, 1, opts, true)
      world.draw(renderer, 1, opts, true)
      const camera = world.camera
      const eye = camera.position.clone()
      visibility.update(camera, false, false)
      frustum.setFromProjectionMatrix(
        m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      )
      const gone = []
      for (const batch of visibility.batches) {
        const points = batch.mesh.geometry.attributes.position
        batch.bounds.forEach((bound, k) => {
          // In view: one of its own corners is, within the cull distance.
          if (batch.state[k] || !frustum.intersectsSphere(bound)) return
          m.fromArray(batch.original, k * 16)
          // A kit module has a near and a far form; each answers for its own distances.
          const band = batch.mesh.userData.band
          if (band) {
            const d = Math.hypot(m.elements[12] - eye.x, m.elements[14] - eye.z)
            if (d < band[0] || d >= band[1]) return
          }
          let seen = false
          for (let v = 0; v < points.count && !seen; v++) {
            vertex.fromBufferAttribute(points, v).applyMatrix4(m)
            const depth = -way.copy(vertex).applyMatrix4(camera.matrixWorldInverse).z
            seen = depth < visibility.limit && frustum.containsPoint(vertex)
          }
          const marked = visibility.horizons[0]?.targets[batch.ids[k]].hidden
          assert.ok(!seen || marked, `track ${track}, stop ${i}: ${k} left out with nothing to hide it`)
          if (seen) gone.push([batch, k])
        })
      }
      hidden += gone.length
      if (!walls.length) continue
      const slack = visibility.horizons[0].horizon.slack
      const eyes = [eye, eye.clone().add(new T.Vector3(2.5, 1.8, -2.5).setLength(slack * 0.99))]
      // Every hidden instance: a spread of its corners, and its highest, which shows first.
      for (const [batch, k] of gone) {
        const points = batch.mesh.geometry.attributes.position
        m.fromArray(batch.original, k * 16)
        let top = 0
        for (let v = 1; v < points.count; v++) if (points.getY(v) > points.getY(top)) top = v
        const picks = [top]
        for (let v = 0; v < points.count; v += Math.ceil(points.count / 5)) picks.push(v)
        for (const v of picks) {
          vertex.fromBufferAttribute(points, v).applyMatrix4(m)
          if (vertex.y < world.scene.userData.floor + 0.5 || !frustum.containsPoint(vertex)) continue
          for (const from of eyes) {
            const length = way.subVectors(vertex, from).length()
            ray.set(from, way.divideScalar(length))
            ray.far = length - 0.01
            rays++
            assert.ok(
              walls.some(w => ray.intersectObject(w).length),
              `track ${track}, stop ${i}: instance ${k} is hidden but in sight`,
            )
          }
        }
      }
    }
    if (walls.length) assert.ok(hidden > 100 && rays > 100, 'hid ' + hidden + ' over ' + rays + ' rays')
    world.dispose()
  })

  test(key + ': every material is built before the countdown, for every quality tier', async t => {
    const { world, race } = await buildWorld(t, track)
    const renderer = counter()
    renderer.counting = world.scene
    renderer.extensions = { has: () => true }
    await world.prepare(renderer, true)
    const built = new Set(renderer.built.map(b => b.material))
    for (const shadows of [true, false])
      assert.ok(renderer.built.some(b => b.shadows === shadows), 'one quality setting only')
    // A race full of everything, seen from both cameras on both settings, brings nothing new.
    const kinds = ['rail', 'hit', 'tag', 'crash', 'blast', 'wreck', 'fall', 'nova', 'land', 'goo', 'block', 'gun']
    for (const [i, kind] of kinds.entries()) race.events.push({ kind, from: i % 8, to: (i + 1) % 8, value: 1 })
    race.goo.push({ at: 20, lane: 0, branch: -1, radius: 4.5, life: 20 })
    race.mines.push({ from: 1, at: 30, lane: 0, branch: -1, life: 9 })
    race.beams.push({ from: 0, to: 2, age: 0 })
    for (const camera of ['Chase', 'Pod'])
      for (const quality of ['High', 'Medium', 'Low']) {
        const opts = { ...freshProfile().options, camera, quality }
        world.draw(renderer, 0.017, opts, quality.toLowerCase())
        world.scene.traverse(o => {
          if (o.material) assert.ok(built.has(o.material), `track ${track}: ${o.type} ${o.material.type} not built`)
        })
      }
    world.dispose()
  })
}
