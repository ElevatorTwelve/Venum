/*
 * The shape of the land: a mesa that climbs north in three terraces, one above each leg of the
 * switchbacks, cut into benches where the road runs, with a basin below and a block of high
 * ground that the secret slot goes through.
 */
import type { Track } from '../../../race/track.ts'
import { DIG, DRAGLINE, EXCAVATOR, type Giant } from './places.ts'

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const step = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
/** Smooth value noise, 0 to 1. */
export function noise(x: number, y = 0) {
  const ix = Math.floor(x),
    iy = Math.floor(y)
  const fx = step(0, 1, x - ix),
    fy = step(0, 1, y - iy)
  return lerp(lerp(hash(ix, iy), hash(ix + 1, iy), fx), lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), fx), fy)
}

export const BASIN = -10
/** The levels of the three terraces, each a little under its leg of road. */
export const terrace = [
  (x: number) => clamp(6 + (x - 29) * 0.045, 4, 20) - 2,
  (x: number) => clamp(44 - (x - 29) * 0.047, 28, 44) - 2,
  (x: number) => clamp(52 + (x - 29) * 0.047, 52, 68) - 2,
]
export const TOP = 95
/** The central block's height. */
export const BLOCK = 82
/** Where the risers between the terraces stand, northward in turn. */
export const risers = [
  (x: number) => -308 + 9 * (noise(x / 47, 1) - 0.5) + 5 * (noise(x / 13, 2) - 0.5),
  (x: number) => -433 + 9 * (noise(x / 53, 3) - 0.5) + 5 * (noise(x / 12, 4) - 0.5),
  (x: number) => -662 + 12 * (noise(x / 61, 5) - 0.5) + 6 * (noise(x / 15, 6) - 0.5),
]
/** The west face of the central block, along x, and its south face, along z. */
export const blockWest = (z: number) => 432 + 14 * (noise(z / 31, 7) - 0.5) + 5 * (noise(z / 9, 8) - 0.5)
export const blockSouth = (x: number) => -322 + 24 * (noise(x / 44, 9) - 0.5) + 8 * (noise(x / 11, 10) - 0.5)

function pad(h: number, x: number, z: number, giant: Giant) {
  const r = Math.hypot(x - giant.x, z - giant.z) + 26 * (noise(x / 38, z / 38) - 0.5)
  return lerp(h, giant.y, 1 - step(giant.pad, giant.pad + 9, r))
}

/** The land before the road is cut into it. */
export function land(x: number, z: number) {
  const [a, b, c] = risers.map(f => f(x))
  let h = lerp(terrace[0](x), BASIN, step(-175, -120, z + 30 * (noise(x / 70, 11) - 0.5)))
  h = lerp(h, terrace[1](x), 1 - step(a - 3, a + 3, z))
  h = lerp(h, terrace[2](x), 1 - step(b - 3, b + 3, z))
  h = lerp(h, TOP, 1 - step(c - 3, c + 3, z))
  // East of the legs: the central block, falling away to the south, and the far side of the descent.
  const east = step(-3, 3, x - blockWest(z))
  if (east > 0) {
    const block = x < 770 ? BLOCK + 12 * (noise(x / 90, z / 90) - 0.5) : 62 + 30 * (noise(x / 130, z / 130) - 0.3)
    const south = 1 - step(blockSouth(x) - 4, blockSouth(x) + 4, z)
    const fall = x > 700 ? Math.max(south, 1 - step(-330, 40, z)) : south
    const north = 1 - step(c - 3, c + 3, z)
    h = lerp(h, lerp(lerp(BASIN, block, fall), TOP + 4, north), east)
  }
  h = pad(h, x, z, EXCAVATOR)
  h = pad(h, x, z, DRAGLINE)
  const dug = Math.hypot(x - DIG.x, z - DIG.z) + 16 * (noise(x / 13, z / 13) - 0.5)
  h = Math.max(h, lerp(h, DIG.y, 1 - step(DIG.radius, DIG.radius + 7, dug)))
  // The rim of the whole basin, far off.
  const out = Math.max(step(520, 640, -x), step(880, 1000, -z), step(1150, 1300, x), step(560, 700, z))
  if (out > 0) h = Math.max(h, lerp(h, 70 + 90 * noise(x / 160, z / 160) * noise(x / 47, z / 47 + 3), out))
  return h + 2.4 * (noise(x / 23, z / 23) - 0.5) + 0.8 * (noise(x / 6, z / 6) - 0.5)
}

/** A cross section of a road: its centre, and its right-hand direction, which carries the bank. */
type Sample = { x: number; y: number; z: number; half: number; rx: number; rz: number; wide: number; rise: number }
const BUCKET = 40

/** The roads of a track as points, hashed by where they are. */
export function roads(track: Track) {
  const cells = new Map<string, Sample[]>()
  const add = (s: Sample) => {
    const key = Math.floor(s.x / BUCKET) + ',' + Math.floor(s.z / BUCKET)
    const list = cells.get(key)
    if (list) list.push(s)
    else cells.set(key, [s])
  }
  const lay = (from: number, to: number, branch: number, half: number) => {
    for (let d = from; d < to; d += 3) {
      // Under a jump there is no road: the gorge is left open.
      if (track.inGap(d, branch)) continue
      const { pos, right } = track.at(d, undefined, branch)
      // `wide` is how much of a metre across the deck shows from above.
      const wide = Math.max(0.2, Math.hypot(right.x, right.z))
      add({ x: pos.x, y: pos.y, z: pos.z, half, rx: right.x / wide, rz: right.z / wide, wide, rise: right.y })
    }
  }
  lay(0, track.length, -1, track.route.halfWidth)
  track.branches.forEach((b, i) => lay(b.from, b.to - 0.01, i, b.halfWidth))
  /**
   * Every cross section within `reach` of a point: `d` is the distance to it (0 on the deck) and
   * `y` the height of the deck there, or of its nearer edge for a point beside it.
   */
  return (x: number, z: number, reach: number, visit: (s: Sample, d: number, y: number) => void) => {
    const n = Math.ceil((reach + 16) / BUCKET)
    const cx = Math.floor(x / BUCKET),
      cz = Math.floor(z / BUCKET)
    for (let i = cx - n; i <= cx + n; i++)
      for (let k = cz - n; k <= cz + n; k++)
        for (const s of cells.get(i + ',' + k) ?? []) {
          const dx = x - s.x,
            dz = z - s.z
          const across = dx * s.rx + dz * s.rz,
            along = dz * s.rx - dx * s.rz
          const edge = s.half * s.wide
          const d = Math.hypot(along, Math.max(0, Math.abs(across) - edge))
          if (d < reach) visit(s, d, s.y + (s.rise * clamp(across, -edge, edge)) / s.wide)
        }
  }
}

const BENCH = 4.4
/** Metres the bench lies under the deck. */
const UNDER = 1.3

export type Gorge = { x: number; z: number; floor: number }

/** The chasms under the jumps. */
export function gorges(track: Track): Gorge[] {
  return track.gaps.map(gap => {
    const { pos } = track.at((gap.from + gap.to) / 2, undefined, gap.branch)
    return { x: pos.x, z: pos.z, floor: pos.y - 38 }
  })
}

/** How far into a chasm a place is, 0 to 1. */
export function inGorge(g: Gorge, x: number, z: number) {
  const across = Math.abs(z - g.z) + 10 * (noise(x / 17, z / 17) - 0.5)
  return (1 - step(24, 34, across)) * (1 - step(90, 150, Math.abs(x - g.x)))
}

/** The land's height with the benches of the road cut and filled into it. */
export function ground(track: Track) {
  const near = roads(track)
  const chasms = gorges(track)
  return (x: number, z: number) => {
    let base = land(x, z)
    for (const g of chasms) {
      const chasm = inGorge(g, x, z)
      if (chasm > 0) base = lerp(base, Math.min(base, g.floor), chasm)
    }
    let low = -Infinity,
      high = Infinity,
      clear = Infinity
    near(x, z, 72, (_, d, deck) => {
      clear = Math.min(clear, d)
      low = Math.max(low, deck - UNDER - Math.max(0, d - 5) * 2.6)
      high = Math.min(high, deck - UNDER + Math.max(0, d - 10) * 4.5)
    })
    const h = Math.min(Math.max(base, low), high)
    // Away from the road the slopes are worked in benches, as a strip mine leaves them.
    const q = h / BENCH,
      at = Math.floor(q)
    return lerp(h, (at + step(0.55, 0.95, q - at)) * BENCH, step(9, 15, clear))
  }
}
