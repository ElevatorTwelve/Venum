/* Where things stand along the course: read by the scenery, the lamps and the tests. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'

/**
 * Where the drilling crown stands, metres from the grid along world X and Z: before the sun as
 * most of the course sees it, whichever way the race runs.
 */
export const CROWN = { x: 300, z: -1100, scale: 2.4 }

/**
 * The Horn, the second landmark: a black and white peak opposite the sun, in view where the crown
 * is behind the eye. World X and Z, metres to its summit and to the foot of a mean arête.
 */
export const HORN = { x: 800, z: 900, tall: 760, wide: 360 }

/**
 * A lake frozen black before the grid, which lays the crown's light back toward the field. Metres
 * from the grid along world X and Z, and its radius.
 */
export const LAKE = { x: 40, z: -230, r: 300 }

/** Where the scenery stood each outpost, for its lamps: its ground and the way its front faces. */
export const outposts = new WeakMap<Track, { at: T.Vector3; yaw: number }[]>()

/** The crown's foot, and the grid's frame. */
export function crownAt(track: Track) {
  const start = track.at(0)
  const ahead = new T.Vector3(start.forward.x, 0, start.forward.z).normalize()
  const at = new T.Vector3(start.pos.x + CROWN.x, start.pos.y - 34, start.pos.z + CROWN.z)
  return { at, ahead, start }
}

export type Kind = 'slot' | 'cliff' | 'blocks' | 'cut' | 'rim'
/**
 * The five canyons, as shares of the lap, each with its own job: a tall slot, a cliff on one
 * side, collapsed blocks, a cut through polished blue ice and a low broken rim.
 */
export const CANYONS: { from: number; to: number; kind: Kind; sides: (-1 | 1)[] }[] = [
  { from: 0.085, to: 0.168, kind: 'slot', sides: [-1, 1] },
  { from: 0.246, to: 0.318, kind: 'cliff', sides: [-1] },
  { from: 0.43, to: 0.525, kind: 'blocks', sides: [-1, 1] },
  { from: 0.655, to: 0.708, kind: 'cut', sides: [-1, 1] },
  { from: 0.878, to: 0.93, kind: 'rim', sides: [1] },
]
/** Where a crevasse runs under the road, as shares of the lap. */
export const CROSSINGS = [0.37, 0.585, 0.835]

export const inCanyon = (share: number, pad = 0) => CANYONS.some(c => share >= c.from - pad && share < c.to + pad)
export const inGallery = (galleries: [number, number, boolean][], share: number, pad = 0) =>
  galleries.some(([a, b]) => share >= a - pad && share < b + pad)

export type Flood = { d: number; side: -1 | 1 }
/**
 * Work lights stand in threes where there is work: at the gallery mouths and before each
 * crevasse. Between the groups the road is dark.
 */
export function floods(track: Track, galleries: [number, number, boolean][]) {
  const list: Flood[] = []
  const group = (from: number, side: -1 | 1) => {
    for (let i = 0; i < 3; i++) {
      const d = (from + i * 14 + track.length) % track.length
      if (track.at(d).up.y > 0.75) list.push({ d, side })
    }
  }
  for (const [i, [a, b]] of galleries.entries()) {
    group(a * track.length - 46, i % 2 ? 1 : -1)
    group(b * track.length + 14, i % 2 ? -1 : 1)
  }
  for (const [i, c] of CROSSINGS.entries()) group(c * track.length - 96, i % 2 ? -1 : 1)
  // Both sides of the grid, where the field comes to rest.
  group(track.length - 62, 1)
  group(track.length - 55, -1)
  return list
}
/** Metres from the centre line to a flood's mast. */
export const floodLane = (track: Track) => track.route.halfWidth + 2.8
/** Metres either side of a crossing where the bridge masts stand. */
export const PYLONS = 34
