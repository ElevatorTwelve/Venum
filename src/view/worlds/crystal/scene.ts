/*
 * A cavern under an alien world. Columns from floor to roof in three depths, canyon walls that
 * close on the road and open again on to the spires, natural bridges over it, the mine's works,
 * and the crystal, used in few places and large.
 */
import * as T from 'three'
import { facing, modules, stand } from '../../modules.ts'
import { sane } from '../../layout.ts'
import type { SceneContext } from '../types.ts'
import { cavern } from './cavern.ts'
import { AREA, BREACHES, BRIDGES, CANYONS, clusters, floods, floorAt, mouth, roofAt, SPIRE } from './places.ts'

/** Working platforms: metres of road, side, metres out, and whether a derrick stands on it. */
const WORKS: [number, -1 | 1, number, boolean][] = [
  [330, -1, 42, true],
  [880, -1, 34, false],
  [1180, 1, 50, true],
  [1980, 1, 46, true],
  [2660, 1, 36, false],
  [3010, 1, 52, true],
  [3520, 1, 38, true],
]

export function scene(world: SceneContext) {
  const { scene, assets, track, random, clear } = world
  cavern(world)
  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }
  const at = (x: number, y: number, z: number, yaw = 0, sx = 1, sy = sx, sz = sx) =>
    stand({ x, y, z }, yaw, sx, sy, sz)
  /** Ground taken by something large. */
  const taken: [number, number, number][] = []
  const open = (x: number, z: number, r: number) => taken.every(([a, b, s]) => (a - x) ** 2 + (b - z) ** 2 > (r + s) ** 2)
  /** A column of rock under `top`, from the floor: what everything above the floor sits on. */
  const column = (x: number, z: number, top: number, wide: number, yaw: number) => {
    const foot = floorAt(x, z) - 8
    if (top - foot < 6) return
    const tall = (top - foot) / 112
    put(random() < 0.5 ? 'PillarA' : 'PillarB', at(x, foot + 6 * tall, z, yaw, wide, tall, wide))
  }

  put('Heart', at(SPIRE.x, floorAt(SPIRE.x, SPIRE.z) - 4, SPIRE.z, SPIRE.turn, SPIRE.scale))
  taken.push([SPIRE.x, SPIRE.z, 90 * SPIRE.scale])
  // A spire that broke, where the second shaft falls, and a fallen prism out in the dark.
  const broken = mouth(BREACHES[1], -52)
  put('Stumps', at(broken.x, floorAt(broken.x, broken.z) - 1, broken.z, 1.1))
  taken.push([broken.x, broken.z, 44])
  put('Prone', at(655, floorAt(655, -185) - 2, -185, 2.3))
  taken.push([655, -185, 75])
  for (const c of clusters(track, clear)) {
    put(c.name, at(c.at.x, c.at.y, c.at.z, c.yaw, c.scale))
    column(c.at.x, c.at.z, c.at.y + 1, 0.4 * c.scale, c.yaw)
    taken.push([c.at.x, c.at.z, 18 * c.scale])
  }

  // Canyons.
  let n = 0
  for (const [from, to, sides] of CANYONS)
    for (const side of sides)
      for (let d = from + 30; d < to; d += 56, n++) {
        const f = track.at(d)
        if (f.up.y < 0.75) continue
        const along = new T.Vector3(f.forward.x, 0, f.forward.z).normalize()
        const right = new T.Vector3(-along.z, 0, along.x)
        let lane = track.route.halfWidth + 10 + random() * 4
        const fouls = () => {
          for (let z = -36; z <= 36; z += 6)
            for (const deep of [-3, 6, 16]) {
              const p = f.pos.clone().addScaledVector(along, z).addScaledVector(right, side * (lane + deep))
              if (clear.hits(p.x, p.z, 4, f.pos.y - 40, f.pos.y + 45)) return true
            }
          return false
        }
        for (let i = 0; i < 3 && fouls(); i++) lane += 4
        if (fouls()) continue
        const p = f.pos.clone().addScaledVector(right, side * lane)
        const yaw = facing(f.forward) + (side < 0 ? Math.PI : 0)
        const name = ['WallA', 'WallB', 'WallC'][n % 3]
        const high = 0.75 + random() * 0.55
        put(name, at(p.x, f.pos.y - 2 + random() * 3, p.z, yaw, 1, high, 1))
        // And a second tier carries it down into the dark.
        const low = p.clone().addScaledVector(right, side * 7)
        put(['WallC', 'WallA', 'WallB'][n % 3], at(low.x, f.pos.y - 48, low.z, yaw, 1.15, 1.1, 1.05))
        for (const z of [-20, 0, 20])
          taken.push([p.x + along.x * z + right.x * side * 10, p.z + along.z * z + right.z * side * 10, 14])
      }

  for (const [i, d] of BRIDGES.entries()) {
    if (!sane(track, d, 12)) continue
    const f = track.at(d)
    const yaw = facing(f.forward)
    put(i % 2 ? 'ArchB' : 'ArchA', at(f.pos.x, f.pos.y, f.pos.z, yaw))
    const right = new T.Vector3(f.right.x, 0, f.right.z).normalize()
    for (const side of [-1, 1]) {
      const p = f.pos.clone().addScaledVector(right, side * 30)
      if (clear.hits(p.x, p.z, 12, -Infinity, f.pos.y - 8)) continue
      column(p.x, p.z, f.pos.y - 14, 0.36, i * 2 + side)
      taken.push([p.x, p.z, 16])
    }
  }

  for (const [d, side, out, derrick] of WORKS) {
    const f = track.at(d)
    const right = new T.Vector3(-f.forward.z, 0, f.forward.x).normalize()
    const p = f.pos.clone().addScaledVector(right, side * out)
    p.y -= 5
    if (clear.hits(p.x, p.z, 18, -Infinity, p.y + 50) || !open(p.x, p.z, 10)) continue
    const yaw = facing(f.forward) + (side < 0 ? -1 : 1) * (Math.PI / 2)
    put('MineDeck', at(p.x, p.y, p.z, yaw))
    column(p.x, p.z, p.y - 20, 0.42, yaw)
    if (derrick) put('Derrick', at(p.x + right.x * side * 3, p.y, p.z + right.z * side * 3, yaw + d, 0.9))
    taken.push([p.x, p.z, 20])
  }

  for (const f of floods(track)) put('WallFlood', at(f.at.x, f.at.y, f.at.z, facing(track.at(f.d).forward) + (f.side > 0 ? 0 : Math.PI)))

  /** Where the road looks at the spire: nothing is stood in that line. */
  const sights: T.Vector3[] = []
  for (let i = 0; i < 60; i++) {
    const f = track.at((i / 60) * track.length)
    const to = new T.Vector3(SPIRE.x - f.pos.x, 0, SPIRE.z - f.pos.z).normalize()
    if (to.x * f.forward.x + to.z * f.forward.z > 0.5) sights.push(f.pos)
  }
  const blocks = (x: number, z: number, r: number) =>
    sights.some(from => {
      const dx = SPIRE.x - from.x,
        dz = SPIRE.z - from.z
      const long = Math.hypot(dx, dz)
      const along = ((x - from.x) * dx + (z - from.z) * dz) / long
      return along > 0 && along < long && Math.abs((x - from.x) * dz - (z - from.z) * dx) / long < r * 1.7 + 24
    })

  // Columns from floor to roof, few and massive, two or three grown together: never near a road,
  // never in a shaft, never before the spire.
  const [x0, x1, z0, z1] = AREA
  const lit = (x: number, z: number, r: number) =>
    BREACHES.some(b => {
      for (let y = -40; y <= 220; y += 65) {
        const m = mouth(b, y)
        if (Math.hypot(m.x - x, m.z - z) < b.radius + r) return true
      }
      return false
    })
  for (let gx = x0 + 90; gx < x1 - 90; gx += 215)
    for (let gz = z0 + 90; gz < z1 - 90; gz += 215) {
      const cx = gx + (random() - 0.5) * 140,
        cz = gz + (random() - 0.5) * 140
      const fused = 1 + Math.floor(random() * 3)
      let wide = 0.9 + random() * 0.9
      for (let i = 0; i < fused; i++, wide *= 0.68) {
        const turn = random() * 6.28
        const x = cx + Math.cos(turn) * i * 30,
          z = cz + Math.sin(turn) * i * 30
        const r = 30 * wide
        if (Math.hypot(SPIRE.x - x, SPIRE.z - z) < 250 || lit(x, z, r) || blocks(x, z, r) || !open(x, z, r * 0.4) || clear.hits(x, z, r + 14)) continue
        column(x, z, roofAt(x, z) + 16, wide, turn)
        taken.push([x, z, r * 0.4])
      }
    }

  // Stalagmites and fallen rock on the floor.
  for (let gx = x0 + 30; gx < x1 - 30; gx += 66)
    for (let gz = z0 + 30; gz < z1 - 30; gz += 66) {
      const x = gx + (random() - 0.5) * 56,
        z = gz + (random() - 0.5) * 56
      const pick = random()
      const s = 0.6 + random() * random() * 2
      const floor = floorAt(x, z)
      if (pick > 0.5 || !open(x, z, 10 * s)) continue
      const name = pick < 0.18 ? (random() < 0.5 ? 'SpikeA' : 'SpikeB') : 'RubbleA'
      const tall = name.startsWith('Spike') ? s * (0.7 + random() * 0.5) : s * 0.8
      if (!clear.hits(x, z, 14 * s, -Infinity, floor + 40 * tall + 8)) put(name, at(x, floor - 2, z, random() * 6.28, s, tall, s))
    }

  // Dripstone hangs in a few great curtains, long in the middle.
  for (let n = 0, made = 0; n < 90 && made < 16; n++) {
    const cx = 420 + (random() - 0.5) * 1100,
      cz = -170 + (random() - 0.5) * 1100
    if (lit(cx, cz, 60) || clear.hits(cx, cz, 70, 90)) continue
    made++
    const along = random() * 6.28
    for (let i = -3; i <= 3; i++) {
      const x = cx + Math.cos(along) * i * 11 + (random() - 0.5) * 9,
        z = cz + Math.sin(along) * i * 11 + (random() - 0.5) * 9
      const long = (2.6 - Math.abs(i) * 0.5) * (0.8 + random() * 0.5)
      const s = 1.5 - Math.abs(i) * 0.18
      // Rooted above the highest roof over its footprint, or a root would hang in the air.
      let top = roofAt(x, z)
      for (const [ox, oz] of [[-9, 0], [9, 0], [0, -9], [0, 9]]) top = Math.max(top, roofAt(x + ox * s, z + oz * s))
      const m = at(x, top + 8, z, random() * 6.28, s, long, s)
      m.multiply(new T.Matrix4().makeRotationX(Math.PI))
      put('DripA', m)
    }
  }

  // Small clumps on ledges just past the rail: the near sparks of the accent.
  for (let d = 80; d < track.length; d += 91) {
    if (!sane(track, d, 10)) continue
    const f = track.at(d)
    const side = Math.floor(d / 91) % 2 ? 1 : -1
    const p = f.point(side * (track.route.halfWidth + 8), -1.6, new T.Vector3())
    if (clear.hits(p.x, p.z, 4, p.y - 30, p.y + 8)) continue
    put('Shards', at(p.x, p.y, p.z, d, 1.2 + (d % 3) * 0.3))
    column(p.x, p.z, p.y - 0.6, 0.11, d)
  }

  const far: Record<string, number> = { Heart: 1100, Stumps: 320, Prone: 320, ClusterA: 220, ClusterB: 220, ClusterC: 220, Derrick: 240, ArchA: 260, ArchB: 260 }
  for (const [name, list] of lists) {
    const reach = far[name] ?? (/^Wall[ABC]/.test(name) ? 210 : /^Pillar/.test(name) ? 280 : /^Spike|^Drip|^Rubble/.test(name) ? 170 : undefined)
    const made = modules(scene, assets, name, list, { far: reach })
    // Scenery stays out of the near shadow cascades: the cached atlas has it.
    for (const mesh of made) mesh.userData.atlasOnly = true
  }
}
