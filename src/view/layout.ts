/* Where road is, where it opens into a fork, and where something can stand without hitting it. */
import * as T from 'three'
import { Frame, NOSE, type Track } from '../race/track.ts'
import { clamp, wrap } from '../util.ts'

export const GROUND = -64

export function trackBounds(track: Track) {
  const box = new T.Box3()
  for (const f of track.frames) box.expandByPoint(f.pos)
  for (const b of track.branches) for (const f of b.frames) box.expandByPoint(f.pos)
  return box
}

/** The ground plane stays below the deepest dive. */
export const groundLevel = (track: Track) => Math.min(GROUND, Math.floor(trackBounds(track).min.y) - 24)

export type Mouth = {
  side: -1 | 1
  from: number
  to: number
  branch: number
}

const offset = new T.Vector3()

/**
 * The stretches of main-line rail that a fork passes through: its own side from either end of
 * the fork to the divider nose there, and wherever else it crosses a rail near deck height. The
 * split and merge of each fork come first.
 */
export function mouths(track: Track): Mouth[] {
  const list: Mouth[] = []
  const width = track.route.halfWidth
  const main = new Frame()
  for (const [branch, fork] of track.branches.entries()) {
    const { side } = fork
    list.push({ side, branch, from: fork.from, to: fork.split }, { side, branch, from: fork.merge, to: fork.to })
    // A branch that has taken its own shape may still cross the main road.
    for (const rail of [-1, 1] as const) {
      let open: Mouth | undefined
      for (let d = fork.from + fork.peel; d <= fork.to - fork.peel; d += 1) {
        const f = track.at(d, undefined, branch)
        let m = d
        for (let i = 0; i < 3; i++) m += offset.subVectors(f.pos, track.at(m, main).pos).dot(main.forward)
        offset.subVectors(f.pos, track.at(m, main).pos)
        const lat = offset.dot(main.right) * rail,
          up = offset.dot(main.up)
        if (Math.abs(lat - width) < fork.halfWidth && up > -3.2 && up < 5) {
          open ??= { side: rail, branch, from: m, to: m }
          open.to = m
        } else if (open) {
          list.push(open)
          open = undefined
        }
      }
      if (open) list.push(open)
    }
  }
  return list
}

/** Height of the main rail as a share of full: it tapers to a low end wherever it starts or stops. */
export function taper(track: Track, list: Mouth[], d: number, side: number) {
  const u = wrap(d, track.length)
  let k = 1
  for (const m of list) {
    if (m.side !== side) continue
    const fork = track.branches[m.branch]
    // At the branch ends the rail runs straight on into the branch's own.
    if (m.from !== fork.from && u < m.from) k = Math.min(k, (m.from - u) / 14)
    if (m.to !== fork.to && u > m.to) k = Math.min(k, (u - m.to) / 14)
  }
  return clamp(k, 0.12, 1)
}

/** Pull what stands above the deck of frame `f` down to share `k` of its height. */
export function lower(point: T.Vector3, f: Frame, k: number) {
  const height = offset.subVectors(point, f.pos).dot(f.up)
  if (height > 0) point.addScaledVector(f.up, -height * (1 - k))
}

/** How wide the paved tip between the two roads is still drawn, past the nose. */
const TIP = NOSE + 2.5

/**
 * Fit a branch's strips to the main road. Near either end the two are one surface: the main deck
 * draws its own width, the branch floor only what lies beyond it, and the rails that would stand
 * in the carriageway are left out. The inner rail starts low at the nose.
 */
export function overlap(track: Track, branch: number) {
  const fork = track.branches[branch]
  const { side, halfWidth } = fork
  const width = track.route.halfWidth
  /** Metres by which the branch's inner edge stands off the main edge, on a peel. */
  const room = (d: number) => {
    const u = wrap(d, track.length)
    if (u > fork.from + fork.peel && u < fork.to - fork.peel) return Infinity
    return track.offset(fork, d) * side - halfWidth - width
  }
  /** Share of its full height a branch's rail stands at: 0 where it is left out. */
  const height = (dir: number, d: number) => {
    if (dir === side) return 1
    const gap = room(d)
    if (gap < NOSE - 0.01) return 0
    return gap > NOSE + 5 ? 1 : clamp(0.12 + (gap - NOSE) / 5, 0.12, 1)
  }
  return {
    height,
    /** The floor starts at the main edge, not at its own, until the two roads are well apart. */
    floor(d: number, f: Frame, a: T.Vector3, b: T.Vector3) {
      const gap = room(d)
      if (gap > TIP) return
      // Points come left then right, so the inner one is `a` on a fork to the right.
      const inner = side > 0 ? a : b
      const lane = offset.subVectors(inner, f.pos).dot(f.right)
      // From the branch centre back to the main edge. Nothing yet if that leaves no width.
      inner.addScaledVector(f.right, side * Math.min(-gap - halfWidth, halfWidth) - lane)
    },
    /** True where the rail is to be left out. The inner one rises from a low tip at the nose. */
    rail: (dir: number) => (d: number, f: Frame, a: T.Vector3, b: T.Vector3) => {
      const k = height(dir, d)
      if (!k) return true
      if (k < 1) {
        lower(a, f, k)
        lower(b, f, k)
      }
      return false
    },
    /** The floor paves the whole wedge, so no separate piece is needed between the edges. */
    gore: () => true,
  }
}

export function inMouth(track: Track, list: Mouth[], d: number, side: number) {
  const u = wrap(d, track.length)
  return list.some(m => m.side === side && u >= m.from && u <= m.to)
}

/** Fixed furniture belongs where the road is level enough, solid and has no fork beside it. */
export function sane(track: Track, d: number, margin = 6) {
  if (track.at(d).up.y < 0.66) return false
  for (const offset of [-margin, 0, margin]) if (track.inGap(d + offset)) return false
  return !track.branches.some(b => track.within({ from: b.from - margin, to: b.to + margin }, d))
}

type Sample = { x: number; y: number; z: number; width: number }
const CELL = 40

/** A grid of road samples, main line and branches, for keeping structures clear of them. */
export class Clearance {
  private cells = new Map<number, Sample[]>()
  private widest = 0

  constructor(track: Track) {
    const add = (f: Frame, width: number) => {
      const key = this.key(Math.floor(f.pos.x / CELL), Math.floor(f.pos.z / CELL))
      let list = this.cells.get(key)
      if (!list) this.cells.set(key, (list = []))
      list.push({ x: f.pos.x, y: f.pos.y, z: f.pos.z, width })
      this.widest = Math.max(this.widest, width)
    }
    track.frames.forEach((f, i) => i % 2 || add(f, track.route.halfWidth))
    for (const b of track.branches) b.frames.forEach((f, i) => i % 2 || add(f, b.halfWidth))
  }

  private key(x: number, z: number) {
    return (x + 512) * 1024 + z + 512
  }

  /** Whether any road passes within `radius` of (x, z) at a height between y0 and y1. */
  hits(x: number, z: number, radius: number, y0 = -Infinity, y1 = Infinity) {
    const span = radius + this.widest
    for (let i = Math.floor((x - span) / CELL); i <= Math.floor((x + span) / CELL); i++)
      for (let j = Math.floor((z - span) / CELL); j <= Math.floor((z + span) / CELL); j++)
        for (const s of this.cells.get(this.key(i, j)) ?? [])
          if (s.y > y0 && s.y < y1 && (s.x - x) ** 2 + (s.z - z) ** 2 < (radius + s.width) ** 2) return true
    return false
  }

  /** A column from the ground up to `top` that passes through no road. */
  pier(top: T.Vector3, width: number) {
    return !this.hits(top.x, top.z, width * 0.7, -Infinity, top.y + 2)
  }
}
