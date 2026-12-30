/* Where the things that the scenery, the furniture, the mire and the lamps share stand. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { sane } from '../../layout.ts'
import type { SkipModule } from '../../lamps.ts'

/** The height of the mire: the lowest stretches of road ride ten metres over it. */
export const MIRE = -10
/**
 * The twin towers of the works: the same broken shape south and north of the course, so that
 * one of them stands ahead on most of the lap. `face` is the heading its split looks along,
 * `size` its scale. The south one is a silhouette against the moon, the north one is lit by it.
 */
export const TOWERS = [
  { name: 'Reactor', at: new T.Vector3(250, MIRE - 3, 700), size: 1.12, face: Math.atan2(80, -800) },
  { name: 'ReactorNorth', at: new T.Vector3(475, MIRE - 3, -850), size: 1.08, face: Math.atan2(-5, 750) },
]
/** Toward the moon: the one light. In the south-west, behind the south tower. */
export const MOON: [number, number, number] = [-0.42, 0.56, 0.714]

export type Vat = { at: T.Vector3; scale: number; d: number; side: -1 | 1; near: boolean }
export type Pour = { mouth: T.Vector3; foot: T.Vector3; base: T.Vector3; yaw: number; d: number; side: -1 | 1 }
export type Fall = Pick<Pour, 'mouth' | 'foot'>

/**
 * Where the rail is taken down to a low one, so that the mire shows: [from, to, side], in
 * metres of the lap. Low stretches and the outsides of bends.
 */
export const OPEN: [number, number, -1 | 1][] = [
  [52, 132, -1],
  [596, 712, 1],
  [1326, 1458, 1],
  [1852, 1996, 1],
  [2532, 2668, 1],
  [3132, 3326, -1],
  [3424, 3556, 1],
]

/** Which barrier modules give way to the low rail. */
export const opened: SkipModule = m =>
  m.branch < 0 && OPEN.some(([from, to, side]) => side === m.side && m.d + m.step / 2 > from && m.d + m.step / 2 < to)

/** Stretches of the lap, as shares of it, where the works close in on the road. */
export const CANYONS = [
  [0.018, 0.075],
  [0.185, 0.26],
  [0.43, 0.5],
  [0.615, 0.69],
  [0.845, 0.905],
]

/** Masts turned from the road, to wash one wall of each canyon with cold light. */
export function washes(track: Track) {
  return CANYONS.flatMap(([from], i) =>
    [34, 92].flatMap(into => {
      const d = from * track.length + into
      const side = (i % 2 ? 1 : -1) as -1 | 1
      const at = track.at(d).point(side * (track.route.halfWidth + 3.6), -0.6, new T.Vector3())
      return crowded(track, at, 2.6) || !sane(track, d, 8) ? [] : [{ d, side, at }]
    }),
  )
}

const flat = (v: { x: number; z: number }) => new T.Vector3(v.x, 0, v.z).normalize()

/** A place `aside` metres to the right of the road at `d`, level with the world. */
export function beside(track: Track, d: number, aside: number) {
  const f = track.at(d)
  const forward = flat(f.forward)
  const p = f.pos.clone()
  p.x -= forward.z * aside
  p.z += forward.x * aside
  return p
}

/** Whether any road passes within `radius` of a point, seen from above. */
export function crowded(track: Track, p: { x: number; z: number }, radius: number) {
  const near = (d: number, branch: number, half: number) => {
    const q = track.at(d, undefined, branch).pos
    return Math.hypot(q.x - p.x, q.z - p.z) < radius + half
  }
  for (let d = 0; d < track.length; d += 6) if (near(d, -1, track.route.halfWidth)) return true
  return track.branches.some((b, i) => {
    for (let d = b.from; d < b.to; d += 6) if (near(d, i, b.halfWidth)) return true
    return false
  })
}

const kept = new WeakMap<Track, ReturnType<typeof make>>()
/** The vats and the torn mains of the course, and the pools under and round them. */
export function works(track: Track) {
  let found = kept.get(track)
  if (!found) kept.set(track, (found = make(track)))
  return found
}

function make(track: Track) {
  const half = track.route.halfWidth
  const vats: Vat[] = []
  // Open vats whose liquor stands at the deck's edge, only where the road runs low.
  for (const [d, side, scale] of [
    [132, -1, 1], [164, 1, 0.8], [1340, -1, 1.1], [1385, 1, 0.9], [1905, -1, 1.2], [2600, 1, 0.9],
    [3170, -1, 1], [3215, 1, 0.85], [3420, -1, 1.1], [3520, 1, 1],
    [38, 1, 0.9], [232, 1, 1], [712, 1, 1.15], [1462, 1, 1.1], [3334, -1, 1.15], [1290, 1, 0.8], [1800, 1, 1], [2090, -1, 0.9], [2680, -1, 1], [3040, -1, 0.9], [3630, -1, 0.9],
  ] as [number, -1 | 1, number][]) {
    const road = track.at(d).pos.y
    for (const out of [15, 24, 36, 52]) {
      const at = beside(track, d, side * (half + out))
      if (crowded(track, at, 12 * scale + 1.5)) continue
      at.y = Math.min(road + 2.4, 14) - 13.6 * scale
      vats.push({ at, scale, d, side, near: out < 30 })
      break
    }
  }
  const pours: Pour[] = []
  // A torn main every seventy metres or so, one side and then the other, clear of the first fork.
  for (let n = 0; 88 + n * 80 < track.length - 40; n++) {
    const d = 88 + n * 80,
      side = (n % 2 ? -1 : 1) as -1 | 1
    if (d > 470 && d < 620) continue
    const road = track.at(d).pos.y
    for (const out of [8, 13, 20, 32]) {
      const mouth = beside(track, d, side * (half + out))
      const back = beside(track, d, side * (half + out + 25))
      if (crowded(track, mouth, 8) || crowded(track, back, 4)) continue
      mouth.y = road + 8.5
      // A rope of it in front of a tower hides it as well as a wall would.
      if (hides(track, mouth.x, mouth.z, 7, mouth.y + 2)) continue
      const forward = flat(track.at(d).forward)
      const yaw = Math.atan2(-forward.x, -forward.z) + (side > 0 ? 0 : Math.PI)
      const toward = new T.Vector3(forward.z * side, 0, -forward.x * side)
      const foot = mouth.clone().addScaledVector(toward, 5.5)
      foot.y = MIRE
      pours.push({ mouth, foot, base: mouth.clone().setY(mouth.y - 12), yaw, d, side })
      break
    }
  }
  // Every vat brims over on the side the road sees.
  const spills = vats.map(v => {
    const toward = track.at(v.d).pos.clone().sub(v.at).setY(0).normalize()
    const mouth = v.at.clone().addScaledVector(toward, 10.2 * v.scale)
    mouth.y = v.at.y + 14.6 * v.scale
    return { mouth, foot: mouth.clone().addScaledVector(toward, 3.2).setY(MIRE) }
  })
  /** [x, z] where liquor runs in: the foot of each fall and the lip of each vat. */
  const inflows: [number, number][] = [
    ...pours.map(p => [p.foot.x, p.foot.z] as [number, number]),
    ...vats.map(v => [v.at.x + 12 * v.scale, v.at.z] as [number, number]),
  ]
  /** [x, z, radius] of every pool that glows. */
  const pools: [number, number, number][] = [
    ...pours.map(p => [p.foot.x, p.foot.z, 19] as [number, number, number]),
    ...vats.map(v => [v.at.x, v.at.z, 21 * v.scale] as [number, number, number]),
    ...TOWERS.map(t => [t.at.x, t.at.z, 150 * t.size] as [number, number, number]),
    [440, 630, 60],
    [50, 570, 75],
  ]
  // Lakes of it far out ahead, one side and the other: what the road looks at over its rails.
  for (let d = 0, i = 0; d < track.length; d += 75, i++)
    for (const [ahead, aside, r] of [[150, 45, 34], [260, 95, 48]]) {
      const f = track.at(d)
      const forward = flat(f.forward)
      const side = (i + (ahead > 200 ? 1 : 0)) % 2 ? 1 : -1
      const p = f.pos.clone().addScaledVector(forward, ahead)
      p.x -= forward.z * aside * side
      p.z += forward.x * aside * side
      pools.push([p.x, p.z, r])
    }
  // Broad pools out beyond each open rail, where the road looks as it comes to them.
  for (const [from, to, side] of OPEN)
    for (let d = from + 20; d < to + 110; d += 42) {
      const p = beside(track, d, side * (half + 34 + ((d / 42) % 2) * 20))
      pools.push([p.x, p.z, 25])
    }
  // Pools standing in the open along the low stretches, one side and then the other.
  for (let d = 40, i = 0; d < track.length; d += 74, i++) {
    const side = i % 2 ? 1 : -1
    const p = beside(track, d, side * (half + 30 + (i % 3) * 22))
    pools.push([p.x, p.z, 16 + (i % 4) * 5])
  }
  return { vats, pours, spills, pools, inflows }
}

const sights = new WeakMap<Track, { eye: T.Vector3; way: number }[]>()

/**
 * Whether something of radius `r` reaching up to `top` at (x, z) would stand between the road
 * and a tower: from a chase eye at forty places of the lap, inside the lines to each tower that
 * lies ahead of it.
 */
export function hides(track: Track, x: number, z: number, r: number, top: number) {
  let eyes = sights.get(track)
  if (!eyes)
    sights.set(
      track,
      (eyes = Array.from({ length: 40 }, (_, i) => {
        const d = (i / 40) * track.length + 22
        const f = track.at(d)
        const way = track.at(d + 14).pos.clone().sub(f.pos).normalize()
        return { eye: f.pos.clone().addScaledVector(f.forward, -6.4).addScaledVector(f.up, 3.5), way: Math.atan2(way.x, way.z) }
      })),
    )
  return eyes.some(({ eye, way }) =>
    TOWERS.some(({ at, size }) => {
      const dx = at.x - eye.x,
        dz = at.z - eye.z,
        far = Math.hypot(dx, dz)
      const off = Math.atan2(dx, dz) - way
      if (far < 110 || Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > 0.66) return false
      const along = ((x - eye.x) * dx + (z - eye.z) * dz) / far
      if (along < 4 || along > far - 90) return false
      const aside = Math.abs((x - eye.x) * dz - (z - eye.z) * dx) / far
      // The upper two thirds of the tower, and two thirds of its width, are to stay clear.
      if (aside > r + (48 * size * along) / far) return false
      return (top - eye.y) / along > (0.34 * (at.y + 250 * size - eye.y)) / far
    }),
  )
}

/** Where each of a batch of caissons meets the mire. */
export function footings(shafts: T.Matrix4[]) {
  return shafts.map(m => {
    const at = new T.Vector3(),
      size = new T.Vector3()
    m.decompose(at, new T.Quaternion(), size)
    return { x: at.x, z: at.z, r: 5.2 * size.x, kind: 0 as const }
  })
}

/** Work lamps on masts off the deck's edge, clear of the forks. */
export function masts(track: Track) {
  const list: { d: number; side: -1 | 1; at: T.Vector3 }[] = []
  const half = track.route.halfWidth
  for (let d = 118, i = 0; d < track.length - 60; d += 122, i++) {
    if (!sane(track, d, 8) || track.inGap(d)) continue
    if (track.branches.some(b => d > b.from - 20 && d < b.to + 20)) continue
    const side = i % 2 ? 1 : -1
    const at = track.at(d).point(side * (half + 3.6), -0.6, new T.Vector3())
    // Not where the road bends back into it.
    if (!crowded(track, at, 2.6)) list.push({ d, side, at })
  }
  return list
}

/** Where a rack of mains crosses over the road. */
export function bridges(track: Track) {
  return [96, 700, 1120, 2330, 2440, 3060, 3560].filter(
    d => sane(track, d, 10) && !track.inGap(d) && !track.branches.some(b => d > b.from - 30 && d < b.to + 30),
  )
}

/** The centres of the cage rings round the corkscrew, 29 m apart. */
export function rings(track: Track) {
  return (track.route.rolls ?? []).flatMap(({ from, to }) => {
    const count = Math.floor((to - from - 10) / 29)
    const start = (from + to - (count - 1) * 29) / 2
    return Array.from({ length: count }, (_, i) => start + i * 29)
  })
}
