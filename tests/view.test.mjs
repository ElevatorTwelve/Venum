import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { THEMES as THEME_LIST } from '../src/race/catalog.ts'
import { freshProfile, liveryOf } from '../src/race/progress.ts'
import { Race } from '../src/race/race.ts'
import { dressShip, ledGeometry, seated, TRIM_PATHS } from '../src/view/livery.ts'
import { Exhausts } from '../src/view/exhaust.ts'
import { EXHAUST_STYLES } from '../src/view/vehicles.ts'
import { ShipSkin, skins } from '../src/view/damage.ts'
import { ROUTES, Track } from '../src/race/track.ts'
import { strip } from '../src/view/strip.ts'
import { Visibility } from '../src/view/visibility.ts'
import { Resolution } from '../src/view/device.ts'
import { CameraRig } from '../src/view/rig.ts'
import { THEMES, themeFor } from '../src/view/theme.ts'
import { flipRows, heightToNormal } from '../src/view/normals.ts'
import { buildWorld, context, counter, finite, headless, lightModel, noseFaults, solids, worldKit } from './headless.mjs'
import { checkEffects, checkPost } from './theme-shape.mjs'

test('every route builds its circuit and scenery from a theme', async t => {
  const { Circuit, scenery, assets } = await headless(t)
  assert.equal(themeFor('no such world'), THEMES.harbor)
  assert.equal(themeFor('toString'), THEMES.harbor)
  for (let id = 0; id < ROUTES.length; id++) {
    const scene = new T.Scene()
    const track = new Track(id)
    assert.ok(Object.hasOwn(THEMES, track.world), 'no theme for ' + track.world)
    const circuit = new Circuit(scene, track, assets)
    const clocks = scenery(scene, track, assets)
    circuit.animate(3.2)
    assert.ok(clocks.length)
    assert.ok(scene.fog instanceof T.FogExp2)
    assert.equal(circuit.floors.length, 1 + track.branches.length)
    finite(scene)
    // Bump maps are gone, and every patched material compiles from the standard chunks.
    const seen = new Set()
    scene.traverse(o => {
      const m = o.material
      if (!(m instanceof T.MeshStandardMaterial) || seen.has(m)) return
      seen.add(m)
      assert.equal(m.bumpMap, null)
      const shader = {
        uniforms: {},
        vertexShader: T.ShaderLib.standard.vertexShader,
        fragmentShader: T.ShaderLib.standard.fragmentShader,
      }
      m.onBeforeCompile(shader)
      for (const [name, uniform] of Object.entries(shader.uniforms))
        assert.ok(uniform && 'value' in uniform, name)
      if (shader.fragmentShader.includes('envPos'))
        assert.ok(shader.vertexShader.includes('envPos = '), 'a patch lost its vertex hook')
    })
  }
})

// Every solid stretch ahead of the camera and inside the fade range must be submitted.
function covers(camera, frustum, geometry, full, label) {
  const { index, drawRange } = geometry
  const drawn = new Set()
  for (let j = 0; j < Math.min(drawRange.count, index.count); j += 6) drawn.add(index.array[j])
  const vertex = new T.Vector3()
  for (let j = 0; j < full.length; j += 6) {
    if (drawn.has(full[j])) continue
    vertex.fromBufferAttribute(geometry.attributes.position, full[j])
    if (camera.position.distanceToSquared(vertex) > 580 ** 2) continue
    assert.equal(frustum.containsPoint(vertex), false, 'missing visible span ' + label)
  }
  return drawn.size
}

test('road culling retains visible pavement and rails through all routes and restores the shadow pass', () => {
  const mat = new T.MeshBasicMaterial()
  for (let id = 0; id < ROUTES.length; id++)
    for (const reverse of ROUTES[id].oneWay ? [false] : [false, true]) {
      const scene = new T.Scene()
      const track = new Track(id, reverse)
      const w = track.route.halfWidth
      const floor = strip(track, [-w, 0], [w, 0], mat, 24)
      const rail = strip(track, [w, -1.7], [w, 1.62], mat, 20)
      const decal = strip(track, [-3, 0.067], [3, 0.067], mat, 1, 10, 24)
      const side = track.branches.map((b, branch) => {
        const road = strip(track, [-b.halfWidth, 0], [b.halfWidth, 0], mat, 24, b.from, b.to, { branch })
        scene.add(road)
        return { road, full: road.geometry.index.array.slice() }
      })
      const full = floor.geometry.index.array.slice()
      const spans = full.length / 6
      // No pavement may bridge a gap.
      const points = floor.geometry.attributes.position
      const a = new T.Vector3(),
        b = new T.Vector3()
      for (const gap of track.gaps.filter(g => g.branch < 0)) {
        const middle = track.at((gap.from + gap.to) / 2).point(0)
        for (let j = 0; j < full.length; j += 6) {
          a.fromBufferAttribute(points, full[j])
          b.fromBufferAttribute(points, full[j] + 2)
          assert.ok(a.add(b).multiplyScalar(0.5).distanceTo(middle) > (gap.to - gap.from) * 0.3)
        }
      }
      const instances = new T.InstancedMesh(new T.BoxGeometry(), mat, 64)
      for (let k = 0; k < instances.count; k++) {
        const f = track.at((k * track.length) / 64)
        instances.setMatrixAt(k, new T.Matrix4().setPosition(f.point(w, 2)))
      }
      scene.add(floor, rail, decal, instances)
      scene.fog = new T.FogExp2(0, 0.0033)
      const visibility = new Visibility(scene)
      // Strips cut alike share one index: a road that rolls has a panelled deck.
      assert.equal(floor.geometry.index === rail.geometry.index, !track.route.rolls?.length)
      assert.notEqual(floor.geometry.index, decal.geometry.index)
      for (const { road } of side) assert.notEqual(floor.geometry.index, road.geometry.index)
      const camera = new T.PerspectiveCamera(68, 1, 0.12, 1740)
      const matrix = new T.Matrix4()
      let reduced = false
      const frustum = new T.Frustum()
      for (let i = 0; i < 120; i++) {
        const at = (track.length * i) / 120
        const frame = track.at(at)
        const lane = Math.cos(i * 0.4) * track.limit(0)
        frame.point(lane, 4.36, camera.position).addScaledVector(frame.forward, -10)
        camera.up.copy(frame.up)
        camera.lookAt(track.at(at + 32).point(lane * 0.82))
        camera.aspect = [16 / 9, 390 / 844, 21 / 9][i % 3]
        camera.updateProjectionMatrix()
        camera.updateMatrixWorld()
        frustum.setFromProjectionMatrix(
          matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        )
        visibility.update(camera, false, i % 2 === 1)
        const label = 'on track ' + id + ' at ' + i
        const drawn = covers(camera, frustum, floor.geometry, full, label)
        if (drawn < spans * 0.5) reduced = true
        if (floor.geometry.index === rail.geometry.index)
          assert.equal(floor.geometry.drawRange.count, rail.geometry.drawRange.count)
        // The road under the camera stays, unless the camera is over a gap.
        if (!track.inGap(at)) {
          const under = frame.point(0)
          let near = Infinity
          for (let j = 0; j < floor.geometry.drawRange.count; j += 6) {
            a.fromBufferAttribute(points, floor.geometry.index.array[j])
            b.fromBufferAttribute(points, floor.geometry.index.array[j] + 1)
            near = Math.min(near, a.add(b).multiplyScalar(0.5).distanceTo(under))
          }
          assert.ok(near < 4, 'no road under the camera ' + label)
        }
        for (const { road, full } of side) covers(camera, frustum, road.geometry, full, 'on a branch ' + label)
      }
      assert.ok(reduced)
      visibility.update(camera, true, true)
      assert.equal(instances.count, 64)
      for (const [mesh, index] of [[floor, full], ...side.map(s => [s.road, s.full])]) {
        assert.deepEqual(mesh.geometry.index.array, index)
        assert.equal(mesh.geometry.drawRange.count, index.length)
      }
    }
})

test('camera follows loops, rolls and forks without flipping', () => {
  const track = new Track(3)
  assert.ok(track.route.loops.length && track.route.rolls.length && track.branches.length)
  const step = 1 / 60
  for (const camera of ['Chase', 'Pod'])
    for (const branch of [-1, 0, 1]) {
      const rig = new CameraRig()
      const eye = new T.PerspectiveCamera()
      const p = {
        distance: 0,
        lane: 0,
        branch: -1,
        air: 0,
        falling: 0,
        speed: 95,
        steering: 0,
        lateral: 0,
        boosting: false,
        padTime: 0,
        impact: 0,
        hull: 0,
        style: 1,
      }
      const before = new T.Quaternion()
      const up = new T.Vector3()
      let worst = 0,
        lowest = 1
      const fork = track.branches[branch]
      for (; p.distance < track.length; p.distance += p.speed * step) {
        const on = !!fork && p.distance >= fork.split && p.distance < fork.merge
        const next = on ? branch : -1
        // Keep the world position across the lane remapping, as the flight model does.
        if (next !== p.branch) p.lane += (next < 0 ? 1 : -1) * track.offset(fork, p.distance)
        p.branch = next
        p.lane *= 0.97
        rig.update(eye, track, p, { camera, shake: 0 }, p.distance / p.speed, step)
        if (p.distance) worst = Math.max(worst, before.angleTo(eye.quaternion))
        before.copy(eye.quaternion)
        up.set(0, 1, 0).applyQuaternion(eye.quaternion)
        const road = track.at(p.distance, undefined, p.branch)
        lowest = Math.min(lowest, up.y)
        assert.ok(up.dot(road.up) > 0.45, camera + ' lost the road up at ' + Math.round(p.distance))
        assert.ok(eye.position.toArray().every(Number.isFinite))
      }
      assert.ok(worst < 0.1, camera + ' turned ' + worst.toFixed(3) + ' rad in one frame')
      if (branch < 0) assert.ok(lowest < -0.9, 'the camera never went upside down')
    }
})

test('automatic resolution responds to load without oscillating at the lower limit', t => {
  for (const [k, v] of Object.entries({ innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 2 })) {
    Object.defineProperty(globalThis, k, { value: v, configurable: true })
    t.after(() => delete globalThis[k])
  }
  const screen = new Resolution()
  const canvas = { width: 0, height: 0 }
  const renderer = {
    domElement: canvas,
    setSize(w, h) {
      canvas.width = w
      canvas.height = h
    },
  }
  assert.equal(screen.resize(renderer, 'Auto'), 'high')
  const initial = canvas.width
  for (let i = 0; i < 120; i++) screen.sample(0.1)
  assert.equal(screen.resize(renderer, 'Auto'), 'low')
  const low = canvas.width
  assert.ok(low < initial * 0.5)
  for (let i = 0; i < 120; i++) screen.sample(1 / 23)
  screen.resize(renderer, 'Auto')
  assert.equal(canvas.width, low)
  for (let i = 0; i < 240; i++) screen.sample(1 / 72)
  screen.resize(renderer, 'Auto')
  assert.ok(canvas.width > low && canvas.width < initial)
  assert.equal(screen.resize(renderer, 'High'), 'high')
  assert.ok(canvas.width > initial)
  assert.equal(screen.resize(renderer, 'Medium'), 'medium')
  assert.ok(canvas.width * canvas.height < 1.61e6)
  assert.equal(screen.resize(renderer, 'Low'), 'low')
  assert.ok(canvas.width * canvas.height < 522000)
})

test('every theme has complete surface and air settings', () => {
  for (const [world, theme] of Object.entries(THEMES)) checkEffects(theme, world)
})

test('normal maps are deterministic, unit length and lean away from rising ground', () => {
  const w = 32,
    h = 16
  const field = Float32Array.from({ length: w * h }, (_, i) => Math.sin(i * 12.9898) * 0.5 + 0.5)
  const map = heightToNormal(field, w, h, 3)
  assert.deepEqual(map, heightToNormal(field, w, h, 3))
  for (let i = 0; i < w * h; i++) {
    const length = Math.hypot(...[0, 1, 2].map(c => map[i * 4 + c] / 127.5 - 1))
    assert.ok(Math.abs(length - 1) < 0.02, 'length ' + length)
  }
  // Ramps rising along u and v tip the normal back along each.
  const ramp = axis => Float32Array.from({ length: 64 }, (_, i) => (axis ? i >> 3 : i % 8) / 8)
  for (const axis of [0, 1]) {
    const middle = heightToNormal(ramp(axis), 8, 8, 4).subarray((3 * 8 + 3) * 4)
    assert.ok(middle[axis] < 110)
    assert.ok(Math.abs(middle[1 - axis] - 128) <= 1)
  }
  assert.deepEqual(Array.from(flipRows([1, 2, 3, 4], 2, 2)), [3, 4, 1, 2])
})

async function shipModel(name) {
  const bytes = await readFile('assets/ships/' + name.toLowerCase() + '.glb')
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const { scene } = await new GLTFLoader().parseAsync(data, '')
  return scene.getObjectByName(name)
}
const finishes = ship => {
  const list = []
  ship.traverse(o => {
    if (o.isMesh) list.push([o.material.name, o.material.color.getHex(), o.material.roughness, o.material])
  })
  return list
}

test('a livery repaints only the ship it is fitted to and leaves stock parts alone', async () => {
  const model = await shipModel('Kestrel')
  const player = model.clone(),
    rival = model.clone()
  const before = finishes(rival)
  const profile = freshProfile()
  profile.liveries[0].theme = THEME_LIST.findIndex(t => t.key === 'vanta')
  dressShip(player, liveryOf(profile, 0))
  assert.deepEqual(finishes(rival), before)
  assert.ok(finishes(player).every(([, , , m], i) => m !== before[i][3]))
  const trim = finishes(player).find(([name]) => name === 'Alloy')[3]
  assert.ok(trim.isMeshPhysicalMaterial && trim.clearcoat === 1 && trim.roughness < 0.1)
  assert.ok(finishes(player).find(([name]) => name === 'Ceramic')[3].roughness > 0.9)

  // Factory with a single recoloured part.
  const tinted = model.clone()
  const factory = freshProfile()
  factory.liveries[0].parts[2] = 12
  dressShip(tinted, liveryOf(factory, 0))
  for (const [i, [name, color, , material]] of finishes(tinted).entries()) {
    if (name === 'Carbon') assert.notEqual(color, before[i][1])
    // Panels always follow the hull's paint, so they are never stock.
    else if (name !== 'Livery') assert.equal(material, before[i][3], name + ' is stock')
  }
})

test('hull damage drives one ship from clean to wrecked and back', async () => {
  const model = await shipModel('Mantis')
  const ship = model.clone(),
    other = model.clone()
  const skin = new ShipSkin(ship, 1),
    calm = new ShipSkin(other, 2)
  let last = -1
  for (let integrity = 100; integrity >= 0; integrity -= 5) {
    skin.update(integrity, 1)
    assert.ok(skin.uniforms.damage.value > last)
    last = skin.uniforms.damage.value
  }
  assert.equal(last, 1)
  assert.equal(calm.uniforms.damage.value, 0)
  // The uniform reaches the roughness of the compiled shader.
  const [, , , material] = finishes(ship)[0]
  const shader = { uniforms: {}, ...T.ShaderLib.standard }
  material.onBeforeCompile(shader)
  assert.equal(shader.uniforms.damage, skin.uniforms.damage)
  assert.match(shader.fragmentShader, /roughnessFactor=mix\(roughnessFactor,1\.,clamp\(damage/)
  skin.update(100, 2)
  assert.equal(skin.uniforms.damage.value, 0)
})

test('the hull mask swaps stripes between the two paint parts and survives a repaint', async t => {
  const model = await shipModel('Kestrel')
  const ship = model.clone()
  skins[0] = new T.Texture()
  t.after(() => (skins.length = 0))
  ship.traverse(o => {
    if (!o.isMesh) return
    o.material = o.material.clone()
    o.material.userData = { own: true, skin: 0 }
  })
  const profile = freshProfile()
  // Recolour the Hull part only: the stripes on the panels must follow it.
  profile.liveries[0].parts[0] = 12
  dressShip(ship, liveryOf(profile, 0))
  new ShipSkin(ship, 0)
  const of = name => finishes(ship).find(f => f[0] === name)[3]
  assert.equal(of('Livery').userData.stripe, of('Ceramic').color.getHex())
  assert.equal(of('Ceramic').userData.stripe, of('Livery').color.getHex())
  const shader = { uniforms: {}, ...T.ShaderLib.standard }
  of('Livery').onBeforeCompile(shader)
  assert.equal(shader.uniforms.maskMap.value, skins[0])
  assert.equal(shader.uniforms.stripe.value.getHex(), of('Ceramic').color.getHex())
  assert.match(shader.fragmentShader, /mix\(diffuse,stripe,mask\.r\)/)
  // Ink and wear come from the same mask.
  assert.match(shader.fragmentShader, /mask\.g/)
  assert.match(shader.fragmentShader, /worn=mask\.b/)
})

test('effect pools hold their size under a burst of events', async t => {
  globalThis.document = { createElement: () => ({ getContext: () => context }) }
  t.after(() => delete globalThis.document)
  const { Effects } = await import('../src/view/fx.ts')
  const scene = new T.Scene()
  const flare = () => new T.Sprite(new T.SpriteMaterial())
  const effects = new Effects(scene, { glow: new T.Texture(), flare })
  const race = new Race({ track: 0, hull: 0, paint: 0, levels: [0, 0, 0, 0], laps: 2, difficulty: 1, seed: 3 })
  const children = scene.children.length
  const kinds = ['rail', 'hit', 'tag', 'crash', 'blast', 'wreck', 'fall', 'nova', 'land', 'goo', 'block', 'gun']
  for (let i = 0; i < 200; i++)
    race.events.push({ kind: kinds[i % kinds.length], from: i % 8, to: (i + 1) % 8, value: 1 })
  for (let i = 0; i < 60; i++)
    race.goo.push({ at: i, lane: 0, branch: -1, radius: 4.5, life: 20 }),
      race.mines.push({ from: 1, at: i, lane: 0, branch: -1, life: 9 })
  for (const p of race.pilots) Object.assign(p, { integrity: 5, mired: true, power: 'speed' })
  for (let frame = 0; frame < 20; frame++) {
    effects.update(race, 1 / 60)
    race.events.length = 0
    for (const [name, [alive, capacity]] of Object.entries(effects.usage()))
      assert.ok(alive <= capacity, name + ' holds ' + alive + ' of ' + capacity)
  }
  assert.equal(scene.children.length, children)
  race.goo.length = race.mines.length = 0
  for (const p of race.pilots) Object.assign(p, { integrity: 100, mired: false, power: '' })
  for (let frame = 0; frame < 300; frame++) effects.update(race, 1 / 60)
  for (const [name, [alive]] of Object.entries(effects.usage())) assert.equal(alive, 0, name)
})

test('the gumdrop builds as a squat candy with its own materials', async () => {
  const { gumdrop } = await import('../src/view/gumdrop.ts')
  const uniforms = new ShipSkin(new T.Group(), 3).uniforms
  const candy = gumdrop('#ff2070', uniforms)
  const size = new T.Box3().setFromObject(candy).getSize(new T.Vector3())
  assert.ok(size.x > 2.8 && size.x < 3.7 && size.y > 1.8 && size.z < 4.6, size.toArray().join())
  assert.equal(candy.children.length, 3)
  assert.ok(candy.children[0].material.transparent)
  const shader = { uniforms: {}, ...T.ShaderLib.standard }
  candy.children[0].material.onBeforeCompile(shader)
  assert.match(shader.fragmentShader, /float crystal/)
})

test('camera knocks die away and respect the shake setting', () => {
  const track = new Track(0)
  const p = { distance: 50, lane: 0, branch: -1, air: 0, falling: 0, speed: 60, steering: 0, lateral: 0 }
  Object.assign(p, { boosting: false, padTime: 0, impact: 0, hull: 0, style: 1, mired: false })
  for (const camera of ['Chase', 'Pod']) {
    const run = (shake, knock) => {
      const rig = new CameraRig()
      const eye = new T.PerspectiveCamera()
      const step = () => rig.update(eye, track, p, { camera, shake }, 1, 1 / 60)
      step()
      if (knock) for (let i = 0; i < 40; i++) rig.jolt('crash')
      assert.ok(rig.shaking <= 1)
      let worst = 0
      const still = eye.position.clone()
      for (let i = 0; i < 12; i++) {
        step()
        worst = Math.max(worst, eye.position.distanceTo(still))
      }
      for (let i = 0; i < 180; i++) step()
      return { worst, rest: eye.position.distanceTo(still), shaking: rig.shaking }
    }
    const shaken = run(100, true)
    assert.ok(shaken.worst > 0.02 && shaken.worst < 1, camera + ' moved ' + shaken.worst)
    assert.ok(shaken.rest < 1e-6 && shaken.shaking === 0, camera + ' kept shaking')
    assert.equal(run(0, true).worst, 0)
    assert.equal(run(100, false).worst, 0)
  }
})

test('welded furniture is split into squares once it is heavy', async () => {
  const { weld } = await import('../src/view/instances.ts')
  const material = new T.MeshBasicMaterial()
  const still = new T.Scene()
  for (let i = 0; i < 300; i++) {
    const box = new T.Mesh(new T.BoxGeometry(), material)
    box.position.set((i % 30) * 100, 0, 0)
    still.add(box)
  }
  const scene = new T.Scene()
  weld(scene, still)
  assert.ok(scene.children.length > 3)
  for (const mesh of scene.children) {
    mesh.geometry.computeBoundingSphere()
    assert.ok(mesh.geometry.boundingSphere.radius < 290)
  }
})

test('the chase and pod cameras hold the ship in one place through loops, rolls and forks', () => {
  const at = new T.Vector3()
  for (const id of [3, 6, 7, 10, 11]) {
    const track = new Track(id)
    for (const camera of ['Chase', 'Pod'])
      for (let branch = -1; branch < track.branches.length; branch++) {
        const rig = new CameraRig()
        const eye = new T.PerspectiveCamera(60, 16 / 9)
        const p = { distance: 0, lane: 0, branch: -1, air: 0, falling: 0, speed: 95, steering: 0, lateral: 0 }
        Object.assign(p, { boosting: false, padTime: 0, impact: 0, hull: 0, style: 1 })
        const fork = track.branches[branch]
        for (; p.distance < track.length; p.distance += p.speed / 60) {
          const next = fork && p.distance >= fork.split && p.distance < fork.merge ? branch : -1
          if (next !== p.branch) p.lane += (next < 0 ? 1 : -1) * track.offset(fork, p.distance)
          p.branch = next
          p.lane *= 0.97
          const t = p.distance / p.speed
          rig.update(eye, track, p, { camera, shake: 0 }, t, 1 / 60)
          const f = track.at(p.distance, undefined, p.branch)
          // The ship's centre from behind, and its nose from the pod, which bobs with the camera.
          if (camera === 'Chase') f.point(p.lane, 1.46, at)
          else f.point(p.lane, 2.37 + Math.sin(t * 4.53 + 1) * 0.067 - 0.91, at).addScaledVector(f.forward, 2.5)
          at.project(eye)
          const where = `${track.world} ${camera} branch ${branch} at ${p.distance.toFixed(0)}: ${at.x.toFixed(2)}, ${at.y.toFixed(2)}`
          const [low, high] = camera === 'Chase' ? [-0.56, -0.36] : [-0.8, -0.64]
          assert.ok(at.y > low && at.y < high && Math.abs(at.x) < (camera === 'Chase' ? 0.2 : 0.15) && at.z < 1, where)
        }
      }
  }
})

test('a goo puddle keeps its colour and shape when its gumdrop has gone and more arrive', async t => {
  globalThis.document = { createElement: () => ({ getContext: () => context }) }
  t.after(() => delete globalThis.document)
  const { Effects } = await import('../src/view/fx.ts')
  const scene = new T.Scene()
  const effects = new Effects(scene, { glow: new T.Texture(), flare: () => new T.Sprite(new T.SpriteMaterial()) })
  const race = new Race({ track: 0, hull: 0, paint: 0, levels: [0, 0, 0, 0], laps: 2, difficulty: 1, seed: 3 })
  const [, a, b] = race.pilots
  Object.assign(race.player, { distance: 180 })
  const burst = p => {
    p.gum = true
    race.goo.push({ at: p.distance, lane: p.lane, branch: -1, radius: 4.5, life: 20 })
  }
  const puddleAt = goo => effects.puddles.find(p => p.of === goo).mesh
  a.distance = 200
  burst(a)
  effects.update(race, 1 / 60)
  const first = puddleAt(race.goo[0])
  const color = first.material.uniforms.color.value.getHex()
  const version = first.geometry.getAttribute('position').version
  a.distance = 320
  b.distance = 260
  burst(b)
  effects.update(race, 1 / 60)
  assert.equal(puddleAt(race.goo[0]), first)
  assert.equal(first.material.uniforms.color.value.getHex(), color)
  assert.notEqual(puddleAt(race.goo[1]).material.uniforms.color.value.getHex(), color)
  assert.equal(first.geometry.getAttribute('position').version, version)
  race.goo.shift()
  effects.update(race, 1 / 60)
  assert.equal(first.visible, false)
  assert.equal(effects.usage().puddles[0], 1)
})

test('the Brass theme fits rivets, pipes and gauges to the ship that wears it', async () => {
  const model = await shipModel('Kestrel')
  const ship = model.clone(),
    other = model.clone()
  const profile = freshProfile()
  profile.liveries[0].theme = THEME_LIST.findIndex(t => t.key === 'brass')
  const count = o => finishes(o).filter(([name]) => name.includes('itting')).length
  dressShip(ship, liveryOf(profile, 0))
  assert.equal(count(ship), 3)
  assert.equal(count(other), 0)
  finite(ship)
  const size = new T.Box3().setFromObject(ship).getSize(new T.Vector3())
  const bare = new T.Box3().setFromObject(other).getSize(new T.Vector3())
  assert.ok(size.x <= bare.x + 0.05 && size.z <= bare.z + 0.3, 'fittings stick out: ' + size.toArray())
})

/** A point against the main road beside it, found from a distance close by. */
function beside(track, point, d) {
  let f = track.at(d)
  for (let i = 0; i < 4; i++) {
    d += point.clone().sub(f.pos).dot(f.forward)
    f = track.at(d)
  }
  const offset = point.clone().sub(f.pos)
  return { lat: offset.dot(f.right), up: offset.dot(f.up), d }
}

test('forks leave both roads clear at the split and the merge, with no lip on the main deck', async t => {
  const { Circuit, assets } = await headless(t)
  const found = []
  for (let id = 3; id < ROUTES.length; id++) {
    const scene = new T.Scene()
    const track = new Track(id)
    const circuit = new Circuit(scene, track, assets)
    const cast = solids(scene)
    const width = track.route.halfWidth
    const reach = Math.max(...[0, 1, 2].map(hull => track.limit(hull)))
    for (const [branch, fork] of track.branches.entries()) {
      const span = fork.to - fork.from
      const roads = [
        [-1, reach, fork.from - 90, fork.from + 130],
        [-1, reach, fork.to - 130, fork.to + 60],
        [branch, Math.max(...[0, 1, 2].map(hull => track.limit(hull, branch))), fork.from, fork.from + 130],
        [branch, Math.max(...[0, 1, 2].map(hull => track.limit(hull, branch))), fork.to - 130, fork.to - 3],
      ]
      for (const [road, limit, from, to] of roads) {
        const start = Math.max(from, road < 0 ? 0 : fork.from)
        const end = Math.min(to, road < 0 ? track.length - 1 : fork.from + span - 1)
        for (let d = start; d < end; d += 3) {
          const f = track.at(d, undefined, road)
          const g = track.at(Math.min(d + 3, end), undefined, road)
          // What a route stands on the road on purpose. Short of the noses both roads are one.
          const here = o => o.branch === road || (road >= 0 && (d < fork.split || d >= fork.merge) && o.branch < 0)
          const meant =
            track.obstacles.some(o => here(o) && Math.abs(d - o.at) < 6) ||
            track.gaps.some(o => here(o) && d > o.from - 6 && d < o.to + 6)
          if (meant) continue
          const paths = []
          // Where a branch ship meets the main deck the rays run lower. Elsewhere the two triangles of a
          // twisting stretch of floor rise through anything lower than this.
          const meeting = road >= 0 ? d < fork.split || d >= fork.merge : d >= fork.from && d < fork.to
          for (const h of [meeting ? 0.4 : 0.8, 1.6, 2.4]) {
            for (let lane = -limit; lane <= limit + 0.01; lane += limit / 4)
              paths.push([f.point(lane, h), g.point(lane, h), lane, h])
            paths.push([f.point(-limit, h), f.point(limit, h), 'across', h])
          }
          for (const [p, q, lane, h] of paths) {
            const hit = cast(p, q)
            if (!hit) continue
            const w = beside(track, hit.point, d)
            hit.name += ` at lat ${w.lat.toFixed(1)} up ${w.up.toFixed(2)}`
            found.push(`${id} branch ${branch} road ${road} at ${(d - fork.from).toFixed(0)}/${span} lane ${lane === 'across' ? lane : lane.toFixed(1)} h ${h}: ${hit.name}`)
            break
          }
        }
      }
      // Where the branch floor lies over the main road it must not stand above it.
      const floor = circuit.floors[1 + branch].geometry
      const position = floor.getAttribute('position')
      const index = floor.index.array
      const [a, b, c] = [new T.Vector3(), new T.Vector3(), new T.Vector3()]
      let lip = 0
      for (let k = 0; k < index.length; k += 3) {
        a.fromBufferAttribute(position, index[k])
        b.fromBufferAttribute(position, index[k + 1])
        c.fromBufferAttribute(position, index[k + 2])
        for (const [u, v] of [[0.34, 0.33], [0.7, 0.15], [0.15, 0.7], [0.15, 0.15]]) {
          const point = a.clone().multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v)
          for (const near of [fork.from, fork.to]) {
            const at = beside(track, point, near)
            if (Math.abs(at.d - near) > 170 || point.distanceTo(track.at(at.d).pos) > 40) continue
            if (Math.abs(at.lat) < width - 0.1 && at.up < 3) lip = Math.max(lip, at.up)
          }
        }
      }
      if (lip > 0.08) found.push(`${id} branch ${branch}: floor stands ${lip.toFixed(2)} m proud`)
    }
  }
  assert.equal(found.length, 0, found.length + ' obstructions\n' + found.slice(0, 80).join('\n'))
})

// Worlds with rails of their own modules: the engine's placer must lay a fork out as it sweeps
// one. tests/worlds.test.mjs runs the same probe over every world as it is built.
test('module barriers follow every fork, and the divider starts at the nose', async t => {
  const { Circuit, assets } = await headless(t)
  const { barriers } = await import('../src/view/skins.ts')
  const { mouths } = await import('../src/view/layout.ts')
  const kit = await worldKit('harbor')
  const wrong = []
  for (let id = 0; id < ROUTES.length; id++) {
    const track = new Track(id)
    if (!track.branches.length) continue
    const floors = new Circuit(new T.Scene(), track, assets).floors
    const scene = new T.Scene()
    barriers(
      { scene, track, assets: { model: lightModel(kit) }, theme: THEMES.harbor, openings: mouths(track) },
      { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'hb_signs' },
    )
    wrong.push(...noseFaults(track, scene, floors))
    const cast = solids(scene)
    for (const [i, fork] of track.branches.entries())
      for (let d = fork.from + 2; d < fork.split - 8; d += 2) {
        const f = track.at(d)
        const [left, right] = track.bounds(0, d)
        if (cast(f.point(left + 0.2, 0.6), f.point(right - 0.2, 0.6)))
          wrong.push(`${id} branch ${i}: a rail in the carriageway at ${(d - fork.from).toFixed(0)}`)
      }
  }
  assert.equal(wrong.length, 0, wrong.length + ' places\n' + wrong.slice(0, 60).join('\n'))
})

// A renderer that keeps the books on render targets, for the high setting's passes.
function ledger() {
  const renderer = counter()
  const live = new Set()
  renderer.live = live
  renderer.extensions = { has: () => true }
  renderer.autoClear = true
  renderer.setRenderTarget = target => {
    if (!target || live.has(target)) return
    live.add(target)
    target.addEventListener('dispose', () => live.delete(target))
  }
  return renderer
}

test('the high setting renders every world, and leaving it frees what only it uses', async t => {
  for (let track = 0; track < ROUTES.length; track++) {
    const { world } = await buildWorld(t, track)
    const renderer = ledger()
    const draw = quality =>
      world.draw(renderer, 1 / 60, { ...freshProfile().options, quality }, quality === 'High')
    draw('Low')
    draw('Low')
    assert.equal(world.optics.allocated, false, 'Low allocated the post chain')
    assert.equal(world.cascades, undefined, 'Low allocated the shadow cascades')
    // Far rocks are captured by the first high frame and stay; count from after that.
    draw('High')
    draw('Low')
    const low = renderer.live.size
    let high
    for (let cycle = 0; cycle < 3; cycle++) {
      draw('High')
      draw('High')
      high ??= renderer.live.size
      assert.ok(renderer.live.size > low + 10, 'the passes did not run on track ' + track)
      assert.equal(renderer.live.size, high, 'targets grew on track ' + track)
      draw('Low')
      assert.equal(renderer.live.size, low, 'targets left behind on track ' + track)
    }
    draw('High')
    world.dispose()
    assert.equal(renderer.live.size, 0, 'targets outlive the world on track ' + track)
  }
})

test('a lamp is listed in exactly the grid cells its light reaches', async () => {
  const { bin, touches, lamp, CELL, CELLS, PER_CELL } = await import('../src/view/lights.ts')
  const out = new Uint8Array(CELLS * CELLS * PER_CELL)
  const fill = new Uint8Array(CELLS * CELLS)
  const lights = [
    lamp({ x: 100, y: 3, z: 100 }, 0xffffff, 1, 11),
    lamp({ x: 250, y: 3, z: 60 }, 0xffffff, 1, 6, { x: 330, y: 9, z: 140 }),
    lamp({ x: -40, y: 0, z: 8 }, 0xffffff, 1, 5),
  ]
  bin(lights, lights.length, 0, 0, out, fill)
  // Brute force: is any sample of the cell within reach of the segment?
  const near = (l, x0, z0) => {
    for (let i = 0; i <= 160; i++) {
      const x = l.x + (l.ex * i) / 160,
        z = l.z + (l.ez * i) / 160
      const dx = Math.max(x0 - x, 0, x - x0 - CELL),
        dz = Math.max(z0 - z, 0, z - z0 - CELL)
      if (Math.hypot(dx, dz) <= l.reach) return true
    }
    return false
  }
  for (let j = 0; j < CELLS; j++)
    for (let i = 0; i < CELLS; i++) {
      const list = out.subarray((j * CELLS + i) * PER_CELL, (j * CELLS + i + 1) * PER_CELL)
      lights.forEach((l, k) => {
        const listed = list.includes(k + 1)
        assert.equal(listed, near(l, i * CELL, j * CELL), `light ${k} in cell ${i},${j}`)
        assert.equal(listed, touches(l, i * CELL, j * CELL, CELL))
      })
    }
  // A crowded cell stops at its size, keeping the first come.
  const crowd = Array.from({ length: PER_CELL + 9 }, () => lamp({ x: 4, y: 0, z: 4 }, 0xffffff, 1, 2))
  bin(crowd, crowd.length, 0, 0, out, fill)
  assert.deepEqual(Array.from(out.subarray(0, PER_CELL)), crowd.slice(0, PER_CELL).map((_, i) => i + 1))
  assert.equal(out[PER_CELL], 0)
})

test('the light list is bounded, keeps this frame\'s flashes and prefers what is near', async () => {
  const { LightGrid, lamp, MAX_LIGHTS, gridUniforms } = await import('../src/view/lights.ts')
  const grid = new LightGrid()
  for (let i = 0; i < 900; i++) grid.add(lamp({ x: i % 30, y: 2, z: -i }, 0xffffff, 1, 6))
  grid.begin()
  grid.flash(new T.Vector3(0, 1, -700), new T.Color(1, 0, 0), 5, 8)
  const n = grid.update(new T.Vector3(), new T.Vector3(0, 0, -1), 1)
  assert.equal(n, MAX_LIGHTS)
  const data = gridUniforms.gridLights.value.image.data
  assert.equal(data[2], -700)
  // The nearest fixed lamp comes right after the flash.
  assert.ok(Math.abs(data[12 + 2]) < 40, 'first listed lamp at ' + data[12 + 2])
  grid.off()
  assert.equal(gridUniforms.gridFrame.value[2], 0)
})

test('the shadow cascades hold the whole of their slices of the view', async () => {
  const { fit, SPLITS } = await import('../src/view/cascades.ts')
  const eye = new T.PerspectiveCamera(70, 21 / 9, 0.12, 1740)
  const light = new T.OrthographicCamera()
  const sun = new T.Vector3(0.68, 0.82, -1).normalize()
  for (let turn = 0; turn < 12; turn++) {
    eye.position.set(turn * 31, 9, turn * -17)
    eye.rotation.set(0.2 - turn * 0.05, turn * 0.55, turn * 0.07)
    eye.updateMatrixWorld()
    let near = eye.near
    for (const far of SPLITS) {
      fit(eye, near, far, sun, light)
      const tan = Math.tan(T.MathUtils.degToRad(eye.fov / 2))
      for (const d of [near, far])
        for (const x of [-1, 1])
          for (const y of [-1, 1]) {
            const point = new T.Vector3(x * d * tan * eye.aspect, y * d * tan, -d)
              .applyMatrix4(eye.matrixWorld)
              .project(light)
            assert.ok(Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) <= 1.001, 'corner out')
          }
      near = far * 0.85
    }
  }
})

test('every theme has complete parameters for the post chain', () => {
  for (const [world, theme] of Object.entries(THEMES)) checkPost(theme, world)
})

test('the reduced motion choice loads, and saves from before it stay as they were', async () => {
  const { readProfile } = await import('../src/race/progress.ts')
  const profile = freshProfile()
  assert.equal(readProfile(JSON.stringify(profile)).options.reduceMotion, undefined)
  profile.options.reduceMotion = true
  assert.equal(readProfile(JSON.stringify(profile)).options.reduceMotion, true)
})

test('Auto drops the post chain on a machine that cannot keep up, and High never does', async t => {
  const { world } = await buildWorld(t, 0)
  const renderer = ledger()
  const run = (quality, dt) => {
    for (let i = 0; i < 4; i++) world.draw(renderer, dt, { ...freshProfile().options, quality }, true)
    return world.optics.allocated
  }
  assert.equal(run('Auto', 1 / 60), true)
  assert.equal(run('Auto', 0.3), false)
  assert.equal(run('Auto', 1 / 60), false)
  assert.equal(run('High', 0.3), true)
  world.dispose()
})

test('partial strips lie on the deck, and no lit strip is left without a normal', async t => {
  const { Circuit, assets } = await headless(t)
  const flat = new T.MeshBasicMaterial({ side: T.DoubleSide })
  const sunk = []
  for (let id = 0; id < ROUTES.length; id++) {
    const track = new Track(id)
    const scene = new T.Scene()
    new Circuit(scene, track, assets)
    scene.traverse(o => {
      if (!o.isMesh || !o.material.isMeshStandardMaterial || o.isInstancedMesh) return
      const normal = o.geometry.getAttribute('normal')
      for (let i = 0; i < normal.count; i++)
        assert.ok(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) > 0.5, `${track.world}: a zero normal`)
    })
    let under = 0,
      total = 0
    for (const zone of track.zones) {
      const { branch, from, to } = zone
      const fork = track.branches[branch]
      const w = fork ? fork.halfWidth : track.route.halfWidth
      const deck = strip(track, [-w, 0], [w, 0], flat, 24, fork?.from ?? 0, fork?.to ?? track.length, { branch })
      const lane = v => Math.max(-w + 0.12, Math.min(w - 0.12, v))
      const sheet = strip(track, [lane(zone.lane0), 0.045], [lane(zone.lane1), 0.045], flat, 30, from, to, { branch })
      const { position, normal } = sheet.geometry.attributes
      const index = sheet.geometry.index.array
      const ray = new T.Raycaster()
      ray.far = 2
      for (let k = 0; k < index.length; k += 3) {
        const [a, b, c] = [0, 1, 2].map(v => new T.Vector3().fromBufferAttribute(position, index[k + v]))
        const point = a.add(b).add(c).divideScalar(3)
        const up = new T.Vector3().fromBufferAttribute(normal, index[k])
        ray.set(point.addScaledVector(up, 1), up.clone().negate())
        const hit = ray.intersectObject(deck)[0]
        if (!hit) continue
        total++
        if (hit.distance < 1.01) under++
      }
    }
    // Where a roll folds the road over itself the ray finds a neighbouring stretch.
    if (under > total * 0.03) sunk.push(`${track.world}: ${under} of ${total}`)
  }
  assert.deepEqual(sunk, [])
})

test('no gate but the grid stands in a gallery', async () => {
  const { gateStations } = await import('../src/view/lamps.ts')
  for (let id = 0; id < ROUTES.length; id++) {
    const track = new Track(id)
    const theme = THEMES[track.world]
    for (const { i, d } of gateStations(track, theme))
      for (const [from, to] of theme.galleries)
        assert.ok(!i || d < from * track.length || d > to * track.length, `${track.world}: gate ${i}`)
  }
  assert.equal(gateStations(new Track(0), THEMES.harbor).length, 3)
})

test('a road that rolls is swept in panels that keep to the surface flown', () => {
  const mat = new T.MeshBasicMaterial()
  assert.equal(strip(new Track(0), [-13, 0], [13, 0], mat, 24).geometry.userData.columns, 1)
  const track = new Track(11)
  const w = track.route.halfWidth
  const { geometry } = strip(track, [-w, 0], [w, 0], mat, 24)
  const cols = geometry.userData.columns
  assert.ok(cols >= 12)
  const { position, normal } = geometry.attributes
  const index = geometry.index.array
  const f = track.at(0)
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3()
  for (const roll of track.route.rolls) {
    // Sections are numbered along the road: find each by its own centre, near the roll.
    let d = roll.from
    for (let i = 0; i < index.length; i += 6) {
      // The middle of a quad's diagonal against the frame's cross section at that distance.
      a.fromBufferAttribute(position, index[i + 1])
      b.fromBufferAttribute(position, index[i + 2])
      const mid = a.add(b).multiplyScalar(0.5)
      if (mid.distanceTo(track.at(d, f).pos) > w) continue
      for (let k = 0; k < 4; k++) d += c.copy(mid).sub(track.at(d, f).pos).dot(f.forward)
      if (d > roll.to) break
      const off = c.copy(mid).sub(track.at(d, f).pos).dot(f.up)
      assert.ok(Math.abs(off) < 0.08, `deck ${off.toFixed(2)} m off at ${d.toFixed(0)}`)
      // The normal is the surface's own at that lane, not an average of two tilted faces.
      const lane = c.copy(mid).sub(f.pos).dot(f.right)
      const along = track.at(d + 0.5).point(lane).sub(track.at(d - 0.5).point(lane))
      const own = f.right.clone().cross(along).normalize()
      b.fromBufferAttribute(normal, index[i + 2])
      assert.ok(b.angleTo(own) < 0.2, `normal ${b.angleTo(own).toFixed(2)} off at ${d.toFixed(0)}`)
    }
    assert.ok(d > roll.from + 100, 'the roll was not walked')
  }
})

test('trim is laid only where the hull carries it from end to end', async () => {
  const plate = (from, to) =>
    new T.PlaneGeometry(2, to - from).rotateX(-Math.PI / 2).translate(0, 0, (from + to) / 2)
  const at = (z, y = 0) => new T.Vector3(0.3, y, z)
  assert.ok(seated([plate(0, 1)], at(0.1), at(0.9)))
  // A gap between two plates, a step down, and an end past the hull.
  assert.ok(!seated([plate(0, 0.4), plate(0.6, 1)], at(0.3), at(0.7)))
  assert.ok(!seated([plate(0, 0.5), plate(0.5, 1).translate(0, -0.3, 0)], at(0.3), at(0.7, -0.3)))
  assert.ok(!seated([plate(0, 1)], at(0.8), at(1.2)))
  // A seam near a rim needs hull to both sides.
  const rim = [plate(0, 1).translate(-0.66, 0, 0)]
  assert.ok(seated(rim, at(0.1), at(0.9)))
  assert.ok(!seated(rim, at(0.1), at(0.9), 0.07))
  // On the real hulls, the middle of every LED bar is just over the metal.
  for (const [hull, name] of ['Kestrel', 'Mantis', 'Stratos'].entries()) {
    const model = await shipModel(name)
    const hullMeshes = []
    model.getObjectByName(name + '_L1').traverse(o => o.isMesh && hullMeshes.push(o.geometry))
    const bars = ledGeometry(hull, model).attributes.position
    for (let i = 0; i < bars.count; i += 24) {
      const centre = new T.Vector3()
      for (let k = 0; k < 24; k++) centre.add(new T.Vector3().fromBufferAttribute(bars, i + k))
      centre.divideScalar(24).y -= 0.025
      assert.ok(seated(hullMeshes, centre, centre), `${name}: a bar in the air at ${centre.toArray()}`)
    }
  }
})

test('a hull without its own burner draws the common flame', () => {
  const scene = new T.Scene()
  const exhausts = new Exhausts(scene)
  const flame = { color: new T.Color(0x0a6bff), heat: 1, detail: true, tail: 0, width: 1 }
  exhausts.begin(0)
  exhausts.jet(new T.Matrix4(), flame)
  exhausts.jet(new T.Matrix4(), { ...flame, style: { core: 2, ring: 0.5, hot: 0xff0000 } })
  const { hot, look } = scene.children.find(o => o.geometry.getAttribute('look')).geometry.attributes
  const read = (a, n) => [...a.array.slice(n * a.itemSize, (n + 1) * a.itemSize)].map(v => +v.toFixed(3))
  assert.deepEqual([read(hot, 0), read(look, 0)], [[0.75, 1, 1.05], [1, 0]])
  assert.deepEqual([read(hot, 1), read(look, 1)], [[1, 0, 0], [2, 0.5]])
  // Only the Stratos has its own: the Kestrel and the Mantis keep the common one.
  assert.deepEqual(Object.keys(EXHAUST_STYLES), ['2'])
})

test('only the Mantis has trim lines of its own, and they reach its blades and nacelles', async () => {
  assert.deepEqual(Object.keys(TRIM_PATHS), ['1'])
  const bars = ledGeometry(1, await shipModel('Mantis')).attributes.position
  // A blade's outboard edge and a nacelle's, on each side.
  for (const [x, z] of [[2.08, -0.8], [1.35, 1.5]])
    for (const side of [-1, 1]) {
      let near = Infinity
      for (let i = 0; i < bars.count; i++)
        near = Math.min(near, Math.hypot(bars.getX(i) - side * x, bars.getZ(i) - z))
      assert.ok(near < 0.1, `no trim by ${side * x}, ${z}`)
    }
})
