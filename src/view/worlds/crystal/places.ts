/* Where the fixed things of Prism Hollow stand: the breaches in the roof, and the heights of floor
 * and roof, which the scenery, the lamps and the shafts of daylight all have to agree on. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { sane, type Clearance } from '../../layout.ts'

/** Toward the daylight: the shafts, the key light and its shadows all run along this. */
export const AZIMUTH = 0.7
export const ELEVATION = 1.12
export const SUN = new T.Vector3(
  Math.sin(AZIMUTH) * Math.cos(ELEVATION),
  Math.sin(ELEVATION),
  -Math.cos(AZIMUTH) * Math.cos(ELEVATION),
)

export const FLOOR = -66
/** The outline of the cavern, [x0, x1, z0, z1]: floor and roof meet at its edge. */
export const AREA = [-520, 1380, -1220, 760] as const
/** The height at which a shaft stands over its breach's spot: the middle of a spire. */
export const AIM = 90

/**
 * A breach: the spot its shaft passes over at `AIM`, the radius of its hole and the strength of
 * the shaft. The great spire's, the broken stumps', and two that let pools of day on to the road.
 */
export const BREACHES: { x: number; z: number; radius: number; shaft: number; road?: [number, number, number] }[] = [
  { x: 170, z: -440, radius: 78, shaft: 0.42 },
  { x: 100, z: 326, radius: 30, shaft: 0.2 },
  // These two cross the road at its own height, and leave a pool of day on it.
  { x: 863, z: -80, radius: 20, shaft: 0.08, road: [840, 14.5, -51] },
  { x: 250, z: 182, radius: 17, shaft: 0.07, road: [222, 1.6, 215] },
]

/** Stretches of the lap, in metres, where rock walls close on the road: from, to, which sides. */
export const CANYONS: [number, number, (-1 | 1)[]][] = [
  // Where the spire lies to the right, only the left wall stands.
  [95, 330, [-1]],
  [600, 760, [1]],
  [1660, 1850, [-1, 1]],
  [2430, 2620, [1]],
  [3170, 3450, [-1, 1]],
  [3620, 3710, [-1]],
]
/** Natural bridges over the road. */
export const BRIDGES = [262, 642, 1745, 2350, 3255, 3395]

/** Where a work lamp stands off the deck to light the rock: along the walls and at the bridges. */
export function floods(track: Track) {
  const list: { d: number; side: -1 | 1; at: T.Vector3 }[] = []
  const add = (d: number, side: -1 | 1) => {
    if (!sane(track, d, 8) || track.at(d).up.y < 0.85) return
    list.push({ d, side, at: track.at(d).point(side * (track.route.halfWidth + 3.4), 0.3, new T.Vector3()) })
  }
  for (const [from, to, sides] of CANYONS)
    for (const side of sides) for (let d = from + 22 + (side > 0 ? 17 : 0); d < to - 8; d += 38) add(d, side)
  for (const d of BRIDGES) for (const side of [-1, 1] as const) add(d - 11, side)
  return list
}

const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const value = (x: number, z: number) => {
  const i = Math.floor(x),
    k = Math.floor(z)
  const u = (x - i) * (x - i) * (3 - 2 * (x - i)),
    v = (z - k) * (z - k) * (3 - 2 * (z - k))
  const a = hash(i, k),
    b = hash(i + 1, k),
    c = hash(i, k + 1),
    d = hash(i + 1, k + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
export const fbm = (x: number, z: number) =>
  value(x, z) * 0.57 + value(x * 2.13 + 7, z * 2.13) * 0.29 + value(x * 4.4, z * 4.4 + 3) * 0.14
/** Sharp crests: the fold of the noise about its middle. */
const ridge = (x: number, z: number) => 1 - Math.abs(fbm(x, z) - 0.5) * 3.2

/** 0 in the middle of the cavern, 1 at its edge, where floor and roof close on each other. */
const edge = (x: number, z: number) => {
  const [x0, x1, z0, z1] = AREA
  const inside = Math.min(x - x0, x1 - x, z - z0, z1 - z)
  const k = Math.min(1, Math.max(0, 1 - (inside + (fbm(x / 90, z / 90) - 0.5) * 120) / 260))
  return k * k
}

export function floorAt(x: number, z: number) {
  const broken = Math.max(0, ridge(x / 70, z / 70)) * 16 + (fbm(x / 23, z / 23) - 0.5) * 8
  const rough = broken + fbm(x / 240, z / 240) * 22 - 11
  // Bedded rock: it stands in ledges, each with a short steep face.
  const beds = rough / 7,
    low = Math.floor(beds),
    face = Math.min(1, Math.max(0, (beds - low - 0.68) / 0.32))
  return FLOOR + (low + face * face * (3 - 2 * face)) * 7 + (fbm(x / 9, z / 9) - 0.5) * 2 + edge(x, z) * 150
}

/** Where a breach's shaft is at height `y`: it passes over the breach's spot at `AIM`. */
export function mouth(breach: { x: number; z: number }, y = 225) {
  return new T.Vector3(breach.x, AIM, breach.z).addScaledVector(SUN, (y - AIM) / SUN.y)
}

export function roofAt(x: number, z: number) {
  const high =
    228 + (fbm(x / 130, z / 130) - 0.5) * 70 - Math.max(0, ridge(x / 55 + 9, z / 55)) * 26 - (fbm(x / 21, z / 21) - 0.5) * 16
  return high - edge(x, z) * 250
}

/** A breach's ragged outline: 0 outside a hole `share` of its radius wide, 1 at its middle. */
export function breached(x: number, z: number, share = 1) {
  let most = 0
  for (const b of BREACHES) {
    const m = mouth(b)
    const r = b.radius * share * (0.75 + fbm(x / 17, z / 17) * 0.55)
    most = Math.max(most, 1 - Math.hypot(x - m.x, z - m.z) / r)
  }
  return most
}

/** The one great spire. Nothing else in the cavern is a fifth of its size. */
export const SPIRE = { x: 170, z: -440, scale: 1.32, turn: 0.4 }

/**
 * The clusters beside the course: metres of road, side, metres out from its centre, height over
 * the deck, module and size. Used sparingly and large.
 */
const CLUSTERS: [number, -1 | 1, number, number, string, number][] = [
  [150, -1, 52, -6, 'ClusterC', 1],
  [420, 1, 40, -10, 'ClusterA', 0.9],
  [700, -1, 36, -4, 'ClusterB', 0.9],
  [905, 1, 46, -8, 'ClusterC', 0.9],
  [1215, -1, 52, -12, 'ClusterA', 1.2],
  [1640, 1, 34, -6, 'ClusterB', 1],
  [1890, -1, 58, -12, 'ClusterC', 1.15],
  [2160, 1, 38, -6, 'ClusterA', 0.9],
  [2500, 1, 44, -10, 'ClusterB', 1.2],
  [2740, -1, 40, -8, 'ClusterC', 0.9],
  [2850, 1, 34, -14, 'ClusterA', 0.8],
  [3060, -1, 48, -8, 'ClusterB', 1.1],
  [3330, 1, 56, -10, 'ClusterC', 1.1],
  [3600, -1, 42, -8, 'ClusterA', 1],
  [20, 1, 44, -10, 'ClusterB', 0.9],
  [1100, 1, 40, -8, 'ClusterB', 0.8],
  [2300, -1, 40, -8, 'ClusterA', 0.8],
  [3480, -1, 36, -6, 'ClusterB', 0.8],
]

export function clusters(track: Track, clear: Clearance) {
  return CLUSTERS.flatMap(([d, side, out, up, name, scale]) => {
    const f = track.at(d)
    const right = new T.Vector3(-f.forward.z, 0, f.forward.x).normalize()
    // Out until it stands clear of every road.
    for (let n = 0; n < 6; n++) {
      const at = f.pos.clone().addScaledVector(right, side * (out + n * 8))
      at.y += up
      if (!clear.hits(at.x, at.z, 19 * scale + 5, -Infinity, at.y + 50 * scale))
        return [{ at, name, scale, yaw: d * 1.7 }]
    }
    return []
  })
}

/** Where a mine lamp stands beside the road. */
export function masts(track: Track, clear: Clearance) {
  const list: { d: number; side: -1 | 1; at: T.Vector3 }[] = []
  let i = 0
  for (let d = 34; d < track.length - 30; d += 58) {
    const side = i++ % 2 ? 1 : -1
    if (!sane(track, d, 14)) continue
    const f = track.at(d)
    if (f.up.y < 0.85) continue
    const at = f.point(side * (track.route.halfWidth + 3.6), 0, new T.Vector3())
    if (clear.hits(at.x, at.z, 1.5, at.y - 24, at.y - 1)) continue
    list.push({ d, side, at })
  }
  return list
}

/** Metres between the saddles of the loop. */
const RIB = 14

export function loopRibs(track: Track) {
  return (track.route.loops ?? []).flatMap(({ from, to }) => {
    const count = Math.floor((to - from) / RIB)
    return Array.from({ length: count }, (_, i) => from + (i + 0.5) * ((to - from) / count))
  })
}
