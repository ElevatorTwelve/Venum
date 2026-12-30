/*
 * The Ember Rift, built from the kit in a rhythm: two slots that take the sky away and return it,
 * a half canyon over a drop, a chain of arches, and between them the open basin with the works on
 * their mesa in the middle of it, where the sun goes down.
 */
import * as T from 'three'
import { aimed, lamp } from '../../lights.ts'
import { facing, modules, stand } from '../../modules.ts'
import { flames, smoke } from './flames.ts'
import { FLARES, materialOf } from './kit.ts'
import type { SceneContext } from '../types.ts'

/** The slots: walls both sides, close and tall, ending abruptly. As shares of the lap. */
export const SLOTS: [number, number][] = [
  [0.092, 0.178],
  [0.69, 0.782],
]
/**
 * In each slot, a stretch with no wall on the side the sun stands on: it comes through and lays
 * one hard amber slant across the other wall.
 */
const BREACHES: [number, number][] = [
  [0.136, 0.158],
  [0.746, 0.768],
]
/** Over the ground, toward the sun. */
const SUNWARD = new T.Vector3(0.63, 0, -1).normalize()
/** One wall and a drop, the works across the gap. */
export const LEDGE: [number, number] = [0.292, 0.385]
/** Where the works' mesa stands: inside the loop, ahead of the grid beside the setting sun. */
export const REFINERY = { x: 140, z: -338, scale: 1.18 }
/** The chain of natural arches, and the lone one behind the grid. */
const ARCHES = [0.545, 0.58, 0.928]
const BELTS = [0.452, 0.645]
/** A wall's foot stands this far under the deck, and a plinth carries it down. */
const FOOT = 30

export function scene(world: SceneContext) {
  const { scene, assets, track, random, sites, level, clear, center, lamps } = world
  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }
  const width = track.route.halfWidth
  const up = new T.Vector3(0, 1, 0)
  const flat = (v: T.Vector3) => new T.Vector3(v.x, 0, v.z).normalize()
  const course = track.frames.filter((_, i) => i % 6 === 0)
  const nearest = (x: number, z: number) => {
    let best = Infinity,
      at = course[0]
    for (const f of course) {
      const d = (f.pos.x - x) ** 2 + (f.pos.z - z) ** 2
      if (d < best) {
        best = d
        at = f
      }
    }
    return { away: Math.sqrt(best), at }
  }
  /** Whether a point of the plain lies inside the loop of the course. */
  const inside = (x: number, z: number) => {
    let odd = false
    for (let i = 0, j = course.length - 1; i < course.length; j = i++) {
      const a = course[i].pos,
        b = course[j].pos
      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) odd = !odd
    }
    return odd
  }
  const flare: [number, number, number, number][] = []

  // The works, their face turned back to the grid.
  const toGrid = Math.atan2(-REFINERY.x, -REFINERY.z)
  const works = stand({ x: REFINERY.x, y: level, z: REFINERY.z }, toGrid, REFINERY.scale)
  for (const name of ['RefineryMesa', 'Refinery', 'Furnace']) put(name, works)
  for (const [i, tip] of FLARES.entries()) {
    const at = new T.Vector3(...tip).applyMatrix4(works)
    flare.push([at.x, at.y + 0.5, at.z, [34, 24, 18, 14][i]])
  }
  for (const [angle, radius, turn] of [
    [2.25, 92, 1.2],
    [1.2, 90, 2.9],
  ]) {
    const at = new T.Vector3(Math.cos(angle) * radius, 34, Math.sin(angle) * radius).applyMatrix4(works)
    put('Crawler', stand(at, turn, 1.3))
  }

  /*
   * Outstations of the same works, on their own tables, where the road runs away from the great
   * one: two of them stand beyond the mouths of the slots. [share of the lap, metres on, size]
   */
  const outstations: [number, number][] = []
  for (const [share, reach, size] of [
    [0.132, 340, 0.8],
    [0.405, 330, 0.55],
    [0.738, 340, 0.8],
    [0.815, 330, 0.55],
  ]) {
    const f = track.at(share * track.length)
    const ahead = flat(f.forward)
    const at = f.pos.clone().addScaledVector(ahead, reach)
    for (let n = 0; n < 14 && clear.hits(at.x, at.z, 90 * size + 20); n++) at.addScaledVector(ahead, 30)
    if (clear.hits(at.x, at.z, 90 * size + 20)) continue
    const top = f.pos.y + 6
    const yaw = facing(f.forward)
    put('Mesa', stand({ x: at.x, y: level - 2, z: at.z }, yaw, size * 1.1, (top - level + 2) / 96, size * 1.1))
    // Seen at a distance and only so: the light form, which is the whole silhouette.
    put('Furnace_far', stand({ x: at.x, y: top - 98 * size, z: at.z }, yaw, size))
    flare.push([at.x, top + 178 * size - 18, at.z, 20 * size + 5])
    outstations.push([at.x, at.z])
  }

  /** Ground the works keep. */
  const sacred = (x: number, z: number, radius: number) => Math.hypot(x - REFINERY.x, z - REFINERY.z) < 170 + radius
  const taken: [number, number, number][] = []
  const WALLS = ['WallA', 'WallB', 'WallC']
  let turn = 0
  /**
   * One wall at `s` metres on `side`, its face `gap` metres off the road's edge or as close
   * beyond it as clears every road. `tall` scales what stands over the deck.
   */
  const wall = (s: number, side: number, gap: number, tall: number, lean: number, behind = false) => {
    const f = track.at(s)
    const along = flat(f.forward),
      right = new T.Vector3(-along.z, 0, along.x)
    let lane = width + gap
    const fouls = () => {
      for (let z = -27; z <= 27; z += 9) {
        // The lean carries the face in over the road by as much as its foot stands below it.
        const p = f.pos.clone().addScaledVector(along, z).addScaledVector(right, side * (lane - 2.2 - FOOT * tall * lean))
        if (clear.hits(p.x, p.z, 0.6, f.pos.y - 9, f.pos.y + 60)) return true
        // And its back, which runs to 27 m behind the face.
        for (const [deep, spare] of [
          [12, 2],
          [24, 3],
        ]) {
          const q = f.pos.clone().addScaledVector(along, z).addScaledVector(right, side * (lane + deep))
          if (clear.hits(q.x, q.z, spare)) return true
        }
      }
      return false
    }
    for (let n = 0; n < 12 && fouls(); n++) lane += 2
    if (fouls()) return
    const at = f.pos.clone().addScaledVector(right, side * lane)
    if (sacred(at.x, at.z, 0)) return
    const yaw = facing(f.forward) + (side < 0 ? Math.PI : 0)
    // A rank seen only through the joints of the one before it is drawn light.
    const name = WALLS[(turn++ * 2 + Math.floor(random() * 2)) % 3] + (behind ? '_far' : '')
    const pivot = f.pos.y - FOOT
    const m = stand({ x: at.x, y: pivot, z: at.z }, yaw, 1, tall, 0.96 + random() * 0.1)
    // Leaning in over the road, about the line of its own foot.
    m.multiply(new T.Matrix4().makeRotationZ(lean))
    put(name, m)
    put('Plinth', stand({ x: at.x, y: level - 3, z: at.z }, yaw, 1, (pivot - level + 4) / 41, 1.1))
    taken.push([at.x + right.x * side * 14, at.z + right.z * side * 14, 28])
  }

  // Nothing may stand between a breach and the sun.
  for (const [a, b] of BREACHES) {
    const f = track.at(((a + b) / 2) * track.length)
    for (const out of [45, 90, 150, 220]) {
      const p = f.pos.clone().addScaledVector(SUNWARD, out)
      taken.push([p.x, p.z, 35])
    }
  }
  for (const [n, [a, b]] of SLOTS.entries()) {
    const from = a * track.length,
      to = b * track.length
    for (let s = from + 24; s < to - 10; s += 37) {
      // The last blocks before the mouth stand tallest, so that the slot ends like a door.
      const last = s > to - 80
      for (const side of [-1, 1]) {
        const f = track.at(s + side * 6)
        const sunny = Math.sign(f.right.x * SUNWARD.x + f.right.z * SUNWARD.z) === side
        const [c, e] = BREACHES[n]
        // A wall is 52 m long: none may reach into the breach.
        if (sunny && s + side * 6 > c * track.length - 22 && s + side * 6 < e * track.length + 22) continue
        wall(s + side * 6, side, 3 + random() * 2.5, last ? 1.3 : 0.92 + random() * 0.3, 0.055 + random() * 0.03)
        // A second rank closes what the joints of the first leave open to the sky.
        if (random() < 0.5) wall(s + 18, side, 24 + random() * 8, 1.15 + random() * 0.3, 0, true)
      }
    }
    // Blocks jammed overhead, which throw their bars of shadow across the road.
    for (const share of n ? [0.3, 0.68] : [0.42, 0.74]) {
      const f = track.at(from + (to - from) * share)
      put('Chock', stand({ x: f.pos.x, y: f.pos.y + 27 + random() * 12, z: f.pos.z }, facing(f.forward), 0.86, 1, 1))
    }
  }
  // The ledge: a wall on the side away from the works.
  for (let s = LEDGE[0] * track.length; s < LEDGE[1] * track.length; s += 39) {
    const f = track.at(s)
    const toWorks = (REFINERY.x - f.pos.x) * f.right.x + (REFINERY.z - f.pos.z) * f.right.z
    wall(s, toWorks > 0 ? -1 : 1, 4 + random() * 3, 0.7 + random() * 0.35, 0.03)
  }

  // Free rock in the open. Inside the loop it keeps below the deck, so that the works are seen.
  const free = (x: number, z: number, radius: number) =>
    !sacred(x, z, radius) && outstations.every(([a, b]) => (a - x) ** 2 + (b - z) ** 2 > (radius + 70) ** 2) && taken.every(([a, b, r]) => (a - x) ** 2 + (b - z) ** 2 > (r + radius) ** 2 * 0.7)
  for (const { x, z } of sites) {
    const { away, at } = nearest(x, z)
    const low = inside(x, z)
    const pick = random(),
      yaw = random() * 6.28
    if (away > 500 && random() < 0.6) continue
    if (away < 210) {
      const [name, high, radius] = pick < 0.3 ? ['Butte', 100, 56] : pick < 0.55 ? ['Spire', 62, 28] : pick < 0.8 ? ['Fin', 68, 40] : ['Mesa', 96, 88]
      const size = name === 'Mesa' ? 0.35 + random() * 0.2 : 0.6 + random() * 0.5
      const reach = (radius as number) * size
      if (!free(x, z, reach * 0.7) || clear.hits(x, z, reach + 3)) continue
      let top = at.pos.y + 4 + random() * 30 + (random() < 0.2 ? 36 : 0)
      if (low) top = Math.min(top - 24, at.pos.y - 12)
      const tall = Math.min(1.7, (top - level) / (high as number))
      if (tall < 0.3 || (low && random() < 0.35)) continue
      put(name as string, stand({ x, y: level - 2, z }, yaw, size, tall, size))
      taken.push([x, z, reach * 0.7])
    } else {
      const size = 0.5 + random() * 0.6
      if (low || !free(x, z, 90 * size) || clear.hits(x, z, 100 * size)) continue
      const tall = (75 + random() ** 1.6 * 130) / 96
      put(pick < 0.75 ? 'Mesa' : 'Butte', stand({ x, y: level - 2, z }, yaw, size, tall, size))
      taken.push([x, z, 80 * size])
    }
  }
  // Scree and fallen blocks on the valley floor, under the deck.
  for (let s = 30; s < track.length; s += 26) {
    const f = track.at(s)
    for (const side of [-1, 1]) {
      if (random() < 0.4) continue
      const lane = side * (width + 8 + random() * 55)
      const x = f.pos.x + f.right.x * lane,
        z = f.pos.z + f.right.z * lane
      if (clear.hits(x, z, 10, -Infinity, level + 20)) continue
      const size = 1 + random() ** 2 * 3
      put(random() < 0.65 ? 'Boulder' : 'Rubble', stand({ x, y: level - 1, z }, random() * 6.28, size, size * (0.6 + random() * 0.7), size))
    }
  }

  // Far mesa country in two rings, broken and low toward the sun so that it sets behind them.
  const sunward = Math.atan2(-1, 0.63)
  for (const [ring, count, far, scale] of [
    [0, 22, 850, 1],
    [1, 20, 1150, 1.7],
  ]) {
    for (let i = 0; i < count; i++) {
      const angle = ((i + 0.5 * ring) / count) * Math.PI * 2
      const off = Math.abs(Math.atan2(Math.sin(angle - sunward), Math.cos(angle - sunward)))
      const out = far + random() * 160
      const x = center.x + Math.cos(angle) * out,
        z = center.z + Math.sin(angle) * out
      if (clear.hits(x, z, 220) || outstations.some(([a, b]) => Math.hypot(a - x, b - z) < 260)) continue
      const tall = (off < 0.25 ? 0.5 : 0.8 + random() * 0.8) * (ring ? 1.3 : 1)
      put('Ridge', stand({ x, y: level - 6, z }, -angle, scale, tall, scale))
    }
  }

  // Natural bridges the road threads.
  for (const [i, share] of ARCHES.entries()) {
    const f = track.at(share * track.length)
    const tall = Math.max(1, (f.pos.y - level) / 82)
    put('Arch', stand(f.pos, facing(f.forward) + (i === 1 ? Math.PI : 0), 1.02 + i * 0.05, tall * (1 + (i % 2) * 0.12), 1.1))
  }
  /** A leg from the valley floor up to `top`. */
  const trestle = (at: T.Vector3, yaw: number, wide: number) => {
    const high = (at.y - level + 1) / 10
    if (high > 0.3 && !clear.hits(at.x, at.z, 2.5 * wide, -Infinity, at.y - 1))
      put('Trestle', stand({ x: at.x, y: level - 1, z: at.z }, yaw, wide, high, wide))
  }
  // Belt bridges that carry ore across the course, and on toward the works.
  for (const share of BELTS) {
    const f = track.at(share * track.length)
    const yaw = facing(f.forward) + Math.PI / 2
    const at = f.pos.clone().addScaledVector(up, 17)
    const right = flat(f.right)
    const toWorks = Math.sign((REFINERY.x - at.x) * right.x + (REFINERY.z - at.z) * right.z) || 1
    for (let i = 0; i < 4; i++) {
      put('Conveyor', stand(at.clone().addScaledVector(right, toWorks * 48 * i), yaw))
      trestle(at.clone().addScaledVector(right, toWorks * (48 * i + 22)), yaw, 1)
    }
    trestle(at.clone().addScaledVector(right, -toWorks * 21), yaw, 1)
  }

  // The pipeline that follows the course wherever it runs open.
  const walled = (s: number) => [...SLOTS, LEDGE].some(([a, b]) => s >= a * track.length - 30 && s < b * track.length + 30)
  for (let s = 0, i = 0; s + 12 < track.length; s += 12, i++) {
    if (walled(s)) continue
    const side = Math.floor(s / 620) % 2 ? 1 : -1
    const from = track.at(s).point(side * (width + 9), -6.5),
      to = track.at(s + 12).point(side * (width + 9), -6.5)
    const way = to.clone().sub(from)
    const length = way.length()
    way.divideScalar(length)
    const right = new T.Vector3().crossVectors(way, up).normalize()
    const top = new T.Vector3().crossVectors(right, way)
    const mid = from.clone().add(to).multiplyScalar(0.5)
    if (clear.hits(mid.x, mid.z, 3, mid.y - 2, mid.y + 7)) continue
    put('Pipeline', new T.Matrix4().makeBasis(right, top, way.clone().negate()).setPosition(mid).scale(new T.Vector3(1, 1, length / 12)))
    if (i % 3 === 0) trestle(from, facing(way), 0.8)
  }

  // A few floodlight masts beside the open stretches, and a lamp on every one.
  for (let s = 150, i = 0; s < track.length; s += 410, i++) {
    const side = i % 2 ? 1 : -1
    const f = track.at(s)
    const at = f.point(side * (width + 4.5), -3)
    if (walled(s) || clear.hits(at.x, at.z, 2, at.y - 3, at.y + 24)) continue
    const yaw = facing(f.forward) + (side < 0 ? Math.PI : 0)
    put('Mast', stand(at, yaw))
    trestle(at, yaw, 0.6)
    const head = f.point(side * (width + 3.2), 18.6)
    const down = f.point(0, 0).sub(head).normalize()
    const flood = aimed(lamp(head, 0xffc890, 80, 36), down.x, down.y, down.z, 0.62)
    // No wall of haze for a lens that passes through the cone, and no stepped edge across the sky.
    flood.soft = flood.eased = true
    lamps?.add(flood)
  }

  // Lone flares out in the valley.
  for (const [share, lane] of [
    [0.04, -95],
    [0.335, 120],
    [0.6, -130],
    [0.83, -90],
    [0.02, 150],
  ]) {
    const f = track.at(share * track.length)
    const right = flat(f.right)
    const at = f.pos.clone().addScaledVector(right, lane)
    if (clear.hits(at.x, at.z, 24) || sacred(at.x, at.z, 0)) continue
    const tall = (f.pos.y - level + 16) / 46
    put('FlareStack', stand({ x: at.x, y: level - 2, z: at.z }, 0, 1.2, tall, 1.2))
    flare.push([at.x, level - 1.5 + 46 * tall, at.z, 8])
  }
  for (const [x, y, z, size] of flare) {
    // Lights the burner's collar and what stands under it; aimed down, so no ball hangs in the air.
    const under = aimed(lamp({ x, y: y + size * 0.3, z }, 0xff6a14, size * size * 1.2, Math.min(70, size * 4)), 0, -1, 0, 0.1)
    under.soft = true
    // Little of it shows in the air: a flare's glow is its flame.
    under.glow = 0.2
    lamps?.add(under)
  }
  scene.add(flames(flare), ...smoke(flare.filter(f => f[3] > 12)))

  // Raise it all.
  for (const [name, list] of lists) {
    // Cliffs keep their full form well past the road; the light form is closed and blocked like it.
    const far =
      name === 'Rubble' || name === 'Ridge' || name === 'Chock' || name.endsWith('_far')
        ? undefined
        : name.startsWith('Wall') ? 190
        : name === 'Plinth' ? 300 : name.startsWith('Refinery') || name === 'Furnace' ? 900 : name === 'Mesa' || name === 'Butte' ? 420 : name === 'Crawler' || name === 'Boulder' ? 120 : 240
    const made = modules(scene, assets, name, list, { far, within: name === 'Rubble' ? 140 : undefined })
    for (const mesh of made) {
      // What stands near the road casts into the near cascades, which the sun's beams test: a
      // wall left out of them lets lit dust be drawn in front of its own shadow.
      const casts = ['Chock', 'Arch', 'Trestle', 'Conveyor', 'Pipeline'].includes(name)
      if (!casts) mesh.userData.atlasOnly = true
    }
  }
  // The rock casts through its light forms, set a little inside itself: the sun's beams are cut
  // by them without the full meshes being drawn into the near shadow maps again.
  const hidden = new T.MeshBasicMaterial()
  const free_ = ['Mesa', 'Butte', 'Fin', 'Spire', 'Plinth']
  for (const [name, list] of lists) {
    const isWall = name.startsWith('Wall') && !name.endsWith('_far')
    if (!isWall && !free_.includes(name)) continue
    // A wall steps back from its face; a free mass draws in toward its own axis.
    const shrink = isWall ? new T.Matrix4().makeTranslation(5.5, -1.5, 0) : new T.Matrix4().makeScale(0.88, 0.97, 0.88)
    const inner = list.map(m => m.clone().multiply(shrink))
    assets.model(name + '_far').traverse(o => {
      if (!(o instanceof T.Mesh)) return
      const mesh = new T.InstancedMesh(o.geometry, hidden, inner.length)
      inner.forEach((m, i) => mesh.setMatrixAt(i, m))
      mesh.userData.shadowOnly = true
      scene.add(mesh)
    })
  }

  // The valley floor: sand in long swells.
  const floor = new T.PlaneGeometry(5200, 5200, 130, 130).rotateX(-Math.PI / 2)
  const points = floor.attributes.position
  const tint = new Float32Array(points.count * 3)
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i) + center.x,
      z = points.getZ(i) + center.z
    const swell = Math.sin(x * 0.023 + 2 * Math.sin(z * 0.011)) * Math.sin(z * 0.019 + Math.sin(x * 0.007))
    // A dry river winds through the basin, dark with varnished stones.
    const river = Math.abs(x - 260 - 150 * Math.sin(z * 0.008) - 40 * Math.sin(z * 0.027))
    const bed = T.MathUtils.smoothstep(river, 16, 44)
    points.setXYZ(i, x, level + 4 * swell - 1.5 - (1 - bed) * 3, z)
    tint.fill((0.55 + 0.3 * swell) * (0.45 + 0.55 * bed), i * 3, i * 3 + 3)
  }
  floor.setAttribute('color', new T.BufferAttribute(tint, 3))
  floor.computeVertexNormals()
  const ground = new T.Mesh(floor, materialOf(assets.model('SandstoneSample')))
  ground.userData.atlasOnly = true
  scene.add(ground)
}
