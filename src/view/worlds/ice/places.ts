/*
 * Where things stand on Glass Tide, worked out from the track alone, so that the scenery, the
 * furniture and the lamps agree on every position.
 */
import * as T from 'three'
import { Frame, type Track } from '../../../race/track.ts'

/** The gas giant: its direction from anywhere on the course. The one light comes from here. */
export const PLANET = new T.Vector3(0.6, 0.4, -1).normalize()
/** The cryo-harvester stands in its melt pool, ahead of the grid and under the planet. */
export const POOL = { x: 128, z: -640, radius: 80, level: -40 }
/** The liquid ocean, seen at the bottom of the deepest cracks. */
export const OCEAN = -57

/** Stretches of the lap, as shares of it, where ice walls close on the course. */
export const CANYONS = [
  [0.175, 0.232],
  [0.455, 0.54],
  [0.635, 0.69],
  [0.9, 0.955],
]

/**
 * The open water under a jump. The crevasse is as long as the break at the deck and opens to
 * either side of it like a V, so that the water shows from the road; the water itself stands a
 * ship's dive below the deck, not at the ocean's depth.
 */
export type Basin = {
  x: number
  z: number
  /** Along the road, and across it, in the ground plane. */
  ax: number
  az: number
  half: number
  /** How much wider it gets away from the deck, and how far it runs to either side. */
  open: number
  reach: number
  deck: number
  water: number
}

export function basins(track: Track): Basin[] {
  return track.gaps.map(g => {
    const f = track.at((g.from + g.to) / 2)
    const along = Math.hypot(f.forward.x, f.forward.z)
    const deep = g.need > 0
    const deck = Math.min(track.at(g.from - 2).pos.y, track.at(g.to + 2).pos.y)
    return {
      x: f.pos.x,
      z: f.pos.z,
      ax: f.forward.x / along,
      az: f.forward.z / along,
      half: (g.to - g.from) / 2,
      open: deep ? 52 : 28,
      reach: deep ? 165 : 105,
      deck,
      water: deck - (deep ? 17 : 14),
    }
  })
}

/** True where something standing at (x, z) would hide a crevasse from the road. */
export function overBasin(list: Basin[], x: number, z: number, margin = 0) {
  return list.some(b => {
    const along = (x - b.x) * b.ax + (z - b.z) * b.az
    const across = (x - b.x) * -b.az + (z - b.z) * b.ax
    return Math.abs(across) < b.reach + margin && Math.abs(along) < b.half + b.open + 55 + margin
  })
}

/** Half the crevasse's length along the road, `across` metres from the deck's middle. */
export function basinHalf(b: Basin, across: number) {
  const a = Math.abs(across)
  const t = (from: number, to: number) => {
    const u = Math.min(1, Math.max(0, (a - from) / (to - from)))
    return u * u * (3 - 2 * u)
  }
  return (b.half + b.open * t(15, 30)) * (1 - t(b.reach * 0.62, b.reach))
}

/** Where the ocean's light comes through a canyon wall, as shares of the lap. */
export const CLEFTS = [0.2, 0.497, 0.915]
/** The relay's pylons, out from the harvester across the western headings. */
export const PYLONS: [number, number][] = [
  [-70, -520],
  [-175, -285],
  [-165, -20],
  [-150, 250],
]

export type Spot = { d: number; side: -1 | 1; branch: number }

/** Distance in the ground plane from (x, z) to the nearest road centre, and the road there. */
export function nearest(track: Track, x: number, z: number) {
  let best = Infinity,
    at = track.frames[0],
    width = track.route.halfWidth
  const look = (frames: Frame[], half: number) => {
    for (let i = 0; i < frames.length; i += 4) {
      const f = frames[i]
      const d = (f.pos.x - x) ** 2 + (f.pos.z - z) ** 2
      if (d < best) {
        best = d
        at = f
        width = half
      }
    }
  }
  look(track.frames, track.route.halfWidth)
  for (const b of track.branches) look(b.frames, b.halfWidth)
  return { away: Math.sqrt(best) - width, at }
}

/** True where a point beside one road would stand in the carriageway of another. */
export function fouls(track: Track, point: T.Vector3, own: number, margin: number) {
  const offset = new T.Vector3()
  // Measured in each road's own plane, so that a banked deck is held clear to its edges.
  const check = (frames: Frame[], half: number, branch: number) => {
    if (branch === own) return false
    for (let i = 0; i < frames.length; i += 2) {
      const f = frames[i]
      offset.subVectors(point, f.pos)
      if (offset.lengthSq() > (half + margin + 4) ** 2) continue
      if (
        Math.abs(offset.dot(f.forward)) < 3 &&
        Math.abs(offset.dot(f.right)) < half + margin &&
        Math.abs(offset.dot(f.up)) < 3.5
      )
        return true
    }
    return false
  }
  if (check(track.frames, track.route.halfWidth, -1)) return true
  return track.branches.some((b, i) => check(b.frames, b.halfWidth, i))
}

/**
 * Work lights beside the main line, alternating sides, clear of jumps, forks and other roads.
 * `lane` is how far out the mast stands: further where a bank would lean the road into it.
 */
export function workLights(track: Track): (Spot & { lane: number })[] {
  const list: (Spot & { lane: number })[] = []
  const at = new T.Vector3()
  for (let d = 70, i = 0; d < track.length - 30; d += 104, i++) {
    const side = i % 2 ? 1 : -1
    const f = track.at(d)
    if (f.up.y < 0.75 || [-25, 0, 25].some(o => track.inGap(d + o))) continue
    if (track.branches.some(b => d > b.from - 30 && d < b.to + 30)) continue
    f.point(side * (track.route.halfWidth + 2.1), 0, at)
    if (fouls(track, at, -1, 3)) continue
    const lane = track.route.halfWidth + 2.1 + Math.max(0, -side * f.right.y) * 10
    list.push({ d, side, branch: -1, lane })
  }
  return list
}

/** Frames of the service channel along the secret branch. `low` where the deck passes overhead. */
export function channelRibs(track: Track) {
  const ribs: { d: number; branch: number }[] = []
  for (const [branch, fork] of track.branches.entries()) {
    if (!fork.secret) continue
    for (let d = fork.from + 100; d < fork.to - 100; d += 26) {
      const f = track.at(d, undefined, branch)
      // No rib where another road is level with its beam, or would be struck by it.
      const blocked = track.frames.some(
        (m, i) =>
          !(i % 2) &&
          (m.pos.x - f.pos.x) ** 2 + (m.pos.z - f.pos.z) ** 2 < (track.route.halfWidth + 7) ** 2 &&
          m.pos.y - f.pos.y > -4 &&
          m.pos.y - f.pos.y < 11.2,
      )
      if (!blocked) ribs.push({ d, branch })
    }
  }
  return ribs
}

/** Metres of the main line with a secret channel passing under the deck. */
export function crossings(track: Track) {
  const list: number[] = []
  const branches = track.branches.filter(b => b.secret)
  for (let d = 0; d < track.length; d += 12) {
    const f = track.at(d)
    const over = branches.some(b =>
      b.frames.some(
        g => (g.pos.x - f.pos.x) ** 2 + (g.pos.z - f.pos.z) ** 2 < (track.route.halfWidth + 3) ** 2 && f.pos.y - g.pos.y > 6.5,
      ),
    )
    if (over) list.push(d)
  }
  return list
}

/** The survey posts at the two ends of every slick sheet, on the side that has the rail. */
export function slickPosts(track: Track): Spot[] {
  const width = track.route.halfWidth
  return track.zones
    .filter(z => z.kind === 'slick')
    .flatMap(z => {
      const side = z.lane0 + z.lane1 < 0 ? -1 : 1
      return [z.from, (z.from + z.to) / 2, z.to].map(d => ({ d, side: side as -1 | 1, branch: z.branch, width }))
    })
}
