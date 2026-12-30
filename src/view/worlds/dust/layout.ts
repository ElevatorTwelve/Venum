/* What stands where: floodlight masts and parked trucks, shared with the lamps, and the rock. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { randomSource } from '../../../util.ts'
import { facing, stand } from '../../modules.ts'
import { ground, noise, roads } from './ground.ts'
import { DIG, DRAGLINE, EXCAVATOR, portalAt } from './places.ts'

/** `share` is how much of a full mast's light it throws. */
export type Mast = { at: T.Matrix4; head: T.Vector3; toward: T.Vector3; share: number }

/** Floodlight masts at the road's edge, on the benches, alternating sides. */
export function masts(track: Track): Mast[] {
  const height = ground(track)
  const list: Mast[] = []
  const half = track.route.halfWidth
  const near = roads(track)
  /** Stand one; its lamps look toward -X of the module, and its head is read from the same. */
  const put = (at: T.Vector3, yaw: number, share: number) => {
    // Never in another road: a fork's mouth, or a branch running close below.
    let crosses = false
    near(at.x, at.z, 1.6, (_, _d, deck) => {
      if (deck > at.y - 2 && deck < at.y + 23) crosses = true
    })
    if (crosses) return
    const matrix = stand(at, yaw)
    const head = new T.Vector3(-0.6, 21.4, 0).applyMatrix4(matrix)
    const toward = new T.Vector3(-1, 0, 0).transformDirection(matrix)
    list.push({ at: matrix, head, toward, share })
  }
  const left = (forward: T.Vector3, side: number) => facing(forward) + (side < 0 ? Math.PI : 0)
  for (let d = 62, i = 0; d < track.length - 20; d += 74, i++) {
    // On the two upper legs they stand along the edge over the leg below.
    const edge = d > 690 && d < 990 ? -1 : d > 1170 && d < 1440 ? 1 : 0
    for (const side of edge ? [edge, -edge] : i % 2 ? [-1, 1] : [1, -1]) {
      const f = track.at(d)
      if (track.inGap(d) || f.up.y < 0.9) continue
      const at = f.point(side * (half + 4.4), 0)
      const floor = height(at.x, at.z)
      if (floor < f.pos.y - 6 || floor > f.pos.y + 1.5) continue
      at.y = floor - 0.2
      put(at, left(f.forward, side), 1)
      break
    }
  }
  for (const gap of track.gaps) {
    // A pair at each end of a jump, to frame the break from far up the road.
    for (const d of [gap.from - 5, gap.to + 7]) {
      const f = track.at(d, undefined, gap.branch)
      for (const side of [-1, 1]) put(f.point(side * (half + 3.4), -8), left(f.forward, side), 0.25)
    }
    // And two on the floor of the chasm, which light it from below.
    const f = track.at((gap.from + gap.to) / 2, undefined, gap.branch)
    for (const side of [-1, 1]) {
      const at = f.point(side * (half + 9), 0)
      at.y = height(at.x, at.z) - 9
      put(at, left(f.forward, side), 0.35)
    }
  }
  // The secret way: one inside its gate on the left wall, and a few more along it.
  const gate = portalAt(track)
  const fork = track.branches[gate.branch]
  for (let d = gate.d + 9, i = 0; d < fork.merge - 40; d += 150, i++) {
    const f = track.at(d, undefined, gate.branch)
    const side = i ? -fork.side : 1
    put(f.point(side * (fork.halfWidth + 1.9), -0.4), left(f.forward, side), 0.5)
  }
  return list
}

export type Truck = { at: T.Matrix4; lamps: T.Vector3; ahead: T.Vector3 }

/** Haul trucks left standing by the road, headlamps still burning. */
export function trucks(track: Track): Truck[] {
  const height = ground(track)
  const list: Truck[] = []
  const half = track.route.halfWidth
  for (const [d, side, turn] of [[36, -1, 0.5], [352, 1, 2.6], [905, -1, -0.6], [1690, 1, 0.4], [1985, -1, 2.3], [2980, 1, -2.4], [3325, 1, 0.7], [3590, 1, 2.8]]) {
    const f = track.at(d)
    const at = f.point(side * (half + 15), 0)
    const floor = height(at.x, at.z)
    if (Math.abs(floor - f.pos.y) > 5) continue
    at.y = floor
    const yaw = facing(f.forward) + turn
    const ahead = new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(-1)
    // The model's lamps are forward, -Z of the module.
    list.push({ at: stand(at, yaw), lamps: at.clone().addScaledVector(ahead, 8.2).setY(floor + 4.1), ahead })
  }
  return list
}

/** Footprint radius of each form of rock at scale 1 (its apron with it), and its height. */
const ROCKS = {
  Fin: [30, 40],
  Hoodoo: [20, 34],
  Blocks: [13, 10],
  Slab: [31, 28],
  Butte: [79, 69],
  Ridge: [89, 90],
  Cuesta: [92, 72],
  Escarpment: [359, 77],
  Talus: [6, 2],
} as const
export type RockName = keyof typeof ROCKS

export function rocks(track: Track) {
  const height = ground(track)
  const near = roads(track)
  const random = randomSource(911)
  const lists = new Map<RockName, T.Matrix4[]>()
  const half = track.route.halfWidth
  /** Stand one, unless a road it would reach into passes through its height. */
  const put = (name: RockName, x: number, z: number, scale: number, yaw: number, sink = 0) => {
    const stretch = 0.7 + 0.65 * random()
    const [r, h] = ROCKS[name]
    const y = height(x, z) - sink
    let blocked = false
    near(x, z, r * scale * Math.max(1, stretch) + 3, (_, _d, deck) => {
      if (deck > y - 16 && deck < y + h * scale + 4) blocked = true
    })
    for (const giant of [EXCAVATOR, DRAGLINE]) if (Math.hypot(x - giant.x, z - giant.z) < giant.pad - 20) blocked = true
    if (blocked) return false
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(stand({ x, y, z }, yaw, scale, scale * stretch, scale * (0.75 + 0.5 * random())))
    return true
  }

  // Rubble along the foot of the cut walls.
  for (let d = 9; d < track.length; d += 13) {
    const f = track.at(d)
    if (track.inGap(d) || f.up.y < 0.9) continue
    for (const side of [-1, 1]) {
      const out = f.point(side * (half + 17), 0)
      if (height(out.x, out.z) < f.pos.y + 6 || random() < 0.25) continue
      const at = f.point(side * (half + 4.6), 0)
      const scale = 0.55 + random() * 0.45
      let list = lists.get('Talus')
      if (!list) lists.set('Talus', (list = []))
      list.push(stand({ x: at.x, y: f.point(side * half, 0).y - 1.5, z: at.z }, facing(f.forward) + (random() < 0.5 ? Math.PI : 0), scale))
    }
  }

  // Spoil fallen from the excavator's wheel.
  for (let i = 0; i < 14; i++) {
    const a = random() * 6.28,
      r = DIG.radius + 4 + random() * 22
    const x = DIG.x + Math.cos(a) * r,
      z = DIG.z + Math.sin(a) * r
    let list = lists.get('Talus')
    if (!list) lists.set('Talus', (list = []))
    list.push(stand({ x, y: height(x, z) - 0.8, z }, random() * 6.28, 1.4 + random() * 1.8))
  }

  // Pillars and blades at the outer edge of the benches: what rushes past.
  for (let d = 30; d < track.length; d += 41) {
    const f = track.at(d)
    if (track.inGap(d)) continue
    const side = random() < 0.5 ? -1 : 1
    const kind: RockName = (['Fin', 'Hoodoo', 'Blocks', 'Slab'] as const)[Math.floor(random() * 4)]
    const scale = 0.55 + random() * 0.6
    const out = half + 7 + ROCKS[kind][0] * scale + random() * 14
    const at = f.point(side * out, 0)
    const floor = height(at.x, at.z)
    if (floor > f.pos.y + 4 || floor < f.pos.y - 30) continue
    put(kind, at.x, at.z, scale, random() * 6.28, 0.6)
  }

  // Strewn over the basin and the mesa top.
  for (let i = 0, placed = 0; i < 2600 && placed < 210; i++) {
    const x = -620 + random() * 1750,
      z = -980 + random() * 1600
    const clump = noise(x / 120, z / 120)
    if (clump < 0.45) continue
    const roll = random()
    const kind: RockName = roll < 0.34 ? 'Blocks' : roll < 0.56 ? 'Fin' : roll < 0.76 ? 'Hoodoo' : roll < 0.92 ? 'Slab' : 'Butte'
    // Not on a step of the land, where half of it would hang in the air.
    if (Math.abs(height(x + 9, z) - height(x - 9, z)) > 6 || Math.abs(height(x, z + 9) - height(x, z - 9)) > 6) continue
    if (put(kind, x, z, kind === 'Butte' ? 0.6 + random() * 0.7 : 0.45 + random() * 0.95, random() * 6.28, 0.8)) placed++
  }

  // The horizon: walls and unlike masses in turn, set by hand round the basin so that no two
  // neighbours match, lower toward the slit.
  const HORIZON: [RockName, number, number, number, number][] = [
    // form, bearing (from +X toward +Z), radius, scale, turn
    ['Escarpment', 0.1, 1250, 1.1, -0.1],
    ['Ridge', 0.62, 1120, 1.5, 1.9],
    ['Butte', 0.95, 1350, 2.2, 0.4],
    ['Cuesta', 1.35, 1060, 1.5, 3.4],
    ['Escarpment', 1.85, 1300, 0.9, -1.85],
    ['Butte', 2.3, 1180, 1.3, 2.9],
    ['Ridge', 2.75, 1400, 0.9, 0.2],
    ['Cuesta', 3.15, 1350, 0.8, 1.1],
    ['Butte', 3.5, 1450, 0.8, 5.2],
    ['Escarpment', 3.95, 1380, 0.8, -3.95],
    ['Ridge', 4.35, 1150, 1.3, 1.2],
    ['Butte', 4.66, 1280, 1.9, 1.7],
    ['Escarpment', 5.1, 1320, 1.2, -5.1],
    ['Cuesta', 5.55, 1100, 1.4, 0.7],
    ['Ridge', 5.95, 1380, 1.6, 2.5],
  ]
  for (const [kind, a, radius, scale, turn] of HORIZON) put(kind, 260 + Math.cos(a) * radius, -240 + Math.sin(a) * radius, scale, turn, 4)
  return lists
}
