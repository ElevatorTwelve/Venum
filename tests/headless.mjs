// What lets the view run under node: canvases and the renderer stood in, a world built from
// its real models where it has any. Shared by the view tests and the per-world suite.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { freshProfile } from '../src/race/progress.ts'
import { Race } from '../src/race/race.ts'
import { HULLS } from '../src/race/catalog.ts'
import { ROUTES } from '../src/race/track.ts'

// The view draws its textures on canvases and bundles binary assets. Stand both in.
registerHooks({
  load(url, context, next) {
    if (!/\.(glb|png|webp)$/.test(url)) return next(url, context)
    return { format: 'module', source: 'export default ""', shortCircuit: true }
  },
})
export const pixels = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
export const context = new Proxy(
  {
    createImageData: pixels,
    getImageData: (_x, _y, w, h) => pixels(w, h),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  },
  { get: (target, key) => target[key] ?? (() => {}), set: () => true },
)

export async function headless(t) {
  globalThis.document = { createElement: () => ({ getContext: () => context }) }
  t.after(() => delete globalThis.document)
  const [{ Circuit }, { scenery }] = await Promise.all([
    import('../src/view/circuit.ts'),
    import('../src/view/scenery.ts'),
  ])
  const assets = {
    normal: new T.Texture(),
    roughness: new T.Texture(),
    model: () => new T.Group().add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial())),
    flare: () => new T.Sprite(),
  }
  return { Circuit, scenery, assets }
}

export const finite = scene =>
  scene.traverse(o => {
    if (!o.geometry) return
    const values = o.geometry.getAttribute('position').array
    assert.ok(values.every(Number.isFinite), 'bad vertex in ' + o.type)
    if (o.isInstancedMesh) assert.ok(o.instanceMatrix.array.every(Number.isFinite), 'bad instance')
  })

// A renderer that draws nothing and counts what three would have submitted.
export function counter() {
  const frustum = new T.Frustum()
  const matrix = new T.Matrix4()
  const renderer = {
    calls: 0,
    counting: null,
    domElement: { width: 1152, height: 648 },
    shadowMap: { enabled: false },
    extensions: { has: () => false },
    properties: { get: () => ({}) },
    setRenderTarget() {},
    getRenderTarget: () => null,
    getClearColor: c => c,
    getClearAlpha: () => 0,
    setClearColor() {},
    getContext: () => ({ getInternalformatParameter: () => null }),
    compile() {},
    /** What was handed over to be built, and under which settings. */
    built: [],
    async compileAsync(scene) {
      scene.traverse(o => {
        if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return
        renderer.built.push({ material: o.material, shadows: renderer.shadowMap.enabled })
      })
    },
    render(scene, camera) {
      if (scene !== renderer.counting) return
      scene.updateMatrixWorld()
      camera.updateMatrixWorld()
      // As a real renderer does, so that only the first frame draws everything for the atlas.
      scene.traverse(o => o.shadow && (o.shadow.needsUpdate = false))
      frustum.setFromProjectionMatrix(
        matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      )
      scene.traverseVisible(o => {
        if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return
        if (!o.layers.test(camera.layers)) return
        if (o.frustumCulled && !(o.isSprite ? frustum.intersectsSprite(o) : frustum.intersectsObject(o)))
          return
        const m = o.material
        renderer.calls += m.transparent && m.side === T.DoubleSide && !m.forceSinglePass ? 2 : 1
      })
    },
  }
  return renderer
}

/** A world's own models as its loader would hand them over, without their textures. */
const kits = new Map()
export function worldKit(key) {
  let kit = kits.get(key)
  if (!kit) {
    const file = `assets/worlds/${key}.glb`
    kits.set(
      key,
      (kit = !existsSync(file)
        ? Promise.resolve(new T.Group())
        : readFile(file).then(async bytes => {
            globalThis.self ??= globalThis
            const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
            const { scene } = await new GLTFLoader().parseAsync(data, '')
            scene.traverse(o => o.isMesh && (o.geometry.userData.shared = true))
            return scene
          })),
    )
  }
  return kit
}

/** A kit's modules in their light forms where they have them: the same walls, far fewer triangles. */
export const lightModel = kit => name =>
  kit.getObjectByName(name.replace(/(_far)?$/, '_far')) ?? kit.getObjectByName(name)

export async function buildWorld(t, track) {
  await headless(t)
  const kit = await worldKit(ROUTES[track].world)
  const { World } = await import('../src/view/world.ts')
  const glow = new T.Texture()
  const missing = new Set()
  const block = () => new T.Group().add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial()))
  const assets = {
    environment: new T.Texture(),
    normal: new T.Texture(),
    roughness: new T.Texture(),
    shadow: new T.Texture(),
    glow,
    // What the world asked for by name and did not find in its own kit.
    model: name => kit.getObjectByName(name) ?? (missing.add(name), block()),
    ship: block,
    flare: (color, width = 1, height = width) => {
      const sprite = new T.Sprite(new T.SpriteMaterial({ color, map: glow }))
      sprite.scale.set(width, height, 1)
      return sprite
    },
  }
  const race = new Race({ track, hull: 0, paint: 0, levels: [0, 0, 0, 0], laps: 2, difficulty: 1, seed: 2 })
  return { world: new World(assets, race), race, missing }
}

// Draw calls of one frame at twelve places round the lap. Glb models count as one mesh each
// here, so the figures are lower than in a browser, and move only when batching changes.
export async function draws(t, track, quality) {
  const { world, race } = await buildWorld(t, track)
  const renderer = counter()
  renderer.counting = world.scene
  const opts = { ...freshProfile().options, quality }
  let worst = 0
  for (let i = 0; i < 12; i++) {
    race.player.distance = (race.track.length * i) / 12
    race.player.speed = 95
    world.draw(renderer, 0.017, opts, quality === 'High')
    renderer.calls = 0
    world.draw(renderer, 0.017, opts, quality === 'High')
    worst = Math.max(worst, renderer.calls)
  }
  return { worst, world }
}

/** The triangles of everything solid in a scene, bucketed on the ground plane. */
export function solids(scene, keep = () => true) {
  const cells = new Map()
  const CELL = 8
  const add = (a, b, c, name) => {
    const box = new T.Box3().setFromPoints([a, b, c])
    for (let i = Math.floor(box.min.x / CELL); i <= Math.floor(box.max.x / CELL); i++)
      for (let j = Math.floor(box.min.z / CELL); j <= Math.floor(box.max.z / CELL); j++) {
        const key = i + ':' + j
        if (!cells.has(key)) cells.set(key, [])
        cells.get(key).push({ a, b, c, name })
      }
  }
  const matrix = new T.Matrix4()
  scene.updateMatrixWorld(true)
  scene.traverse(o => {
    // Decals, glows and curtains are flown through.
    if (!o.isMesh || o.material.transparent || o.material.userData.flat) return
    const position = o.geometry.getAttribute('position')
    const index = o.geometry.index?.array
    const count = index?.length ?? position.count
    for (let n = 0; n < (o.isInstancedMesh ? o.count : 1); n++) {
      if (o.isInstancedMesh) o.getMatrixAt(n, matrix)
      else matrix.identity()
      matrix.premultiply(o.matrixWorld)
      // A kit's modules run to millions of triangles round a lap: only the wanted are unpacked.
      if (o.isInstancedMesh && !keep(matrix)) continue
      for (let k = 0; k < count; k += 3) {
        const [a, b, c] = [0, 1, 2].map(v =>
          new T.Vector3().fromBufferAttribute(position, index ? index[k + v] : k + v).applyMatrix4(matrix),
        )
        add(a, b, c, o.geometry.type + ' #' + o.material.color?.getHexString())
      }
    }
  })
  const ray = new T.Ray()
  const hit = new T.Vector3()
  /** What the straight path from p to q runs into. */
  return (p, q) => {
    ray.origin.copy(p)
    ray.direction.subVectors(q, p)
    const length = ray.direction.length()
    ray.direction.divideScalar(length)
    for (let i = Math.floor(Math.min(p.x, q.x) / CELL); i <= Math.floor(Math.max(p.x, q.x) / CELL); i++)
      for (let j = Math.floor(Math.min(p.z, q.z) / CELL); j <= Math.floor(Math.max(p.z, q.z) / CELL); j++)
        for (const s of cells.get(i + ':' + j) ?? [])
          if (ray.intersectTriangle(s.a, s.b, s.c, false, hit) && hit.distanceTo(p) <= length)
            return { name: s.name, point: hit.clone() }
  }
}

/**
 * Through both noses of every fork: the places where the rails do not stand at the limits the
 * simulation stops ships at, or where the floor is missing under a lane.
 */
export function noseFaults(track, scene, roads) {
  const wrong = []
  const span = HULLS[0].span / 2
  const id = track.id
  const near = track.branches.flatMap((fork, i) =>
    [
      [-1, fork.from, fork.split],
      [i, fork.split, fork.split + 60],
      [i, fork.merge - 60, fork.merge],
      [-1, fork.merge, fork.to],
    ].flatMap(([road, from, to]) => {
      const list = []
      for (let d = from; d <= to; d += 8) list.push(track.at(Math.min(d, to - 0.01), undefined, road).pos.clone())
      return list
    }),
  )
  const at = new T.Vector3()
  const cast = solids(scene, m => near.some(p => p.distanceToSquared(at.setFromMatrixPosition(m)) < 35 ** 2))
  const floors = new T.Group()
  for (const floor of roads) floors.add(floor.clone())
  floors.updateMatrixWorld(true)
  const down = new T.Raycaster()
  for (const [i, fork] of track.branches.entries()) {
    // Every road a ship can be on here: the widened main road, then the branch past its nose.
    const stretches = [
      [-1, fork.from + 2, fork.split],
      [i, fork.split, fork.split + 60],
      [i, fork.merge - 60, fork.merge],
      [-1, fork.merge, fork.to - 2],
    ]
    for (const [road, from, to] of stretches) {
      for (let d = from; d < to; d += 2) {
        const f = track.at(d, undefined, road)
        const [left, right] = track.bounds(0, d, road)
        const where = `${id} branch ${i} road ${road} at ${(d - fork.from).toFixed(0)}`
        // Floor under every lane, a hover height below.
        for (let k = 0; k <= 8; k++) {
          const lane = left + ((right - left) * k) / 8
          down.set(f.point(lane, 1.46), f.up.clone().negate())
          const hit = down.intersectObject(floors)[0]
          // Flat quads across a bend in the road run a little under or over the true surface.
          if (!hit || Math.abs(hit.distance - 1.46) > 0.35)
            wrong.push(`${where}: lane ${lane.toFixed(1)} floor at ${hit?.distance.toFixed(2)}`)
        }
        // Rails a hull's half width past the limit, except beside the low tips at the noses.
        for (const [bound, dir] of [
          [left, -1],
          [right, 1],
        ]) {
          const tip = Math.min(Math.abs(d - fork.split), Math.abs(d - fork.merge)) < 24
          if (tip) continue
          const edge = bound + dir * (span + 0.05)
          const reached = [0.3, 0.6, 0.9, 1.2].some(h =>
            cast(f.point(edge - dir * 0.3, h), f.point(edge + dir * 0.6, h)),
          )
          if (!reached) wrong.push(`${where}: no rail at the limit ${bound.toFixed(1)}`)
        }
      }
    }
  }
  return wrong
}
