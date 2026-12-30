/*
 * Where the megastructure stands about the course: what carries the deck, the pylons and rings
 * along it, and the wreckage round it. Scene and lamps read the same lists.
 */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { basis } from '../../assets.ts'
import { TO_HOLE } from './hole.ts'

export type Placed = { name: string; at: T.Matrix4 }

/** Metres between two pylons, which take the sides in turn. */
const EVERY = 92
/** Metres of the lap where a ring stands round the road, and which. */
const COLLARS: [number, string][] = [
  [300, 'CollarA'],
  [640, 'CollarB'],
  [1190, 'CollarA'],
  [1885, 'CollarA'],
  [1955, 'CollarB'],
  [2025, 'CollarA'],
  [2760, 'CollarB'],
  [3560, 'CollarA'],
  [4020, 'CollarB'],
  [4400, 'CollarA'],
]

/** Every road of the course, sampled: where nothing else may stand. */
function samples(track: Track, step = 10) {
  const list: { d: number; branch: number; pos: T.Vector3 }[] = []
  for (let d = 0; d < track.length; d += step) list.push({ d, branch: -1, pos: track.at(d).pos.clone() })
  for (const [branch, fork] of track.branches.entries())
    for (let d = fork.from; d < fork.to; d += step) list.push({ d, branch, pos: track.at(d, undefined, branch).pos.clone() })
  return list
}

/** Whether a mast at `foot` would stand in front of the hole for a ship coming up to it. */
function hides(track: Track, d: number, foot: T.Vector3) {
  const bearing = Math.atan2(TO_HOLE[0], -TO_HOLE[2])
  for (let back = 18; back <= 170; back += 12) {
    const eye = track.at((d - back + track.length) % track.length).pos
    const off = foot.clone().sub(eye)
    const turn = Math.atan2(off.x, -off.z) - bearing
    // The mast runs from the deck to 17 m: it crosses the disk's height only from near enough.
    const top = Math.atan2(off.y + 17 - 3, Math.hypot(off.x, off.z))
    if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.2 && top > 0.07) return true
  }
  return false
}

export function pylons(track: Track) {
  const list: { at: T.Matrix4; foot: T.Vector3; inward: T.Vector3; up: T.Vector3 }[] = []
  const road = samples(track)
  const width = track.route.halfWidth
  for (let d = 46, i = 0; d < track.length; d += EVERY, i++) {
    const f = track.at(d)
    if (f.up.y < 0.93 || [-16, 0, 16].some(a => track.inGap(d + a))) continue
    let side = i % 2 ? 1 : -1
    if (track.branches.some(b => b.side === side && d > b.from - 24 && d < b.to + 24)) continue
    let foot = f.point(side * (width + 4.2), 0)
    if (hides(track, d, foot)) {
      // The other side, or none.
      side = -side
      foot = f.point(side * (width + 4.2), 0)
      if (hides(track, d, foot)) continue
    }
    if (road.some(s => Math.abs(s.d - d) > 60 && s.pos.distanceTo(foot) < 24)) continue
    // The module reaches toward its -X, which is turned to face the road on either side.
    const at = basis(f, new T.Matrix4())
    if (side < 0) at.multiply(new T.Matrix4().makeRotationY(Math.PI))
    at.setPosition(foot)
    list.push({ at, foot, inward: f.right.clone().multiplyScalar(-side), up: f.up.clone() })
  }
  return list
}

export function collars(track: Track) {
  const road = samples(track)
  return COLLARS.flatMap(([d, name]) => {
    const f = track.at(d)
    const centre = f.point(0, 6)
    // The ring's steel must clear every other stretch of road.
    for (const s of road) {
      if (s.branch < 0 && Math.abs(s.d - d) < 40) continue
      const off = s.pos.clone().sub(centre)
      const along = off.dot(f.forward)
      const radial = off.addScaledVector(f.forward, -along).length()
      if (Math.abs(along) < 20 && radial > 8 && radial < 40) return []
    }
    return [{ name, d, frame: f, at: basis(f, new T.Matrix4()).setPosition(f.pos) }]
  })
}

/** Half extents and centre of each module, as the kit built it. */
export type Bounds = (name: string) => T.Box3

/**
 * The wreckage: placed by hand in kind, scattered by the seed in detail. A piece is kept only
 * where its own box stays clear of every road, and near ones only where they do not stand before
 * the hole.
 */
export function wreckage(track: Track, random: () => number, bounds: Bounds, center: T.Vector3) {
  const road = samples(track, 12)
  const eyes = samples(track, 90)
  const hole = new T.Vector3(...TO_HOLE)
  const placed: Placed[] = []
  const taken: { at: T.Vector3; r: number }[] = []
  const inverse = new T.Matrix4(),
    local = new T.Vector3()

  const put = (name: string, pos: T.Vector3, turn: T.Euler, scale: number, margin = 20) => {
    const box = bounds(name)
    const at = new T.Matrix4().compose(pos, new T.Quaternion().setFromEuler(turn), new T.Vector3(scale, scale, scale))
    const radius = (box.getSize(local).length() / 2) * scale
    const middle = box.getCenter(new T.Vector3()).applyMatrix4(at)
    inverse.copy(at).invert()
    const near = box.clone().expandByScalar(margin / scale)
    if (road.some(s => near.containsPoint(local.copy(s.pos).applyMatrix4(inverse)))) return false
    if (taken.some(t => t.at.distanceTo(middle) < (t.r + radius) * 0.55)) return false
    const before = eyes.some(e => {
      const off = local.subVectors(middle, e.pos)
      const far = off.length()
      if (far > 900 || radius / far < 0.07) return false
      // Nothing large in the band of sky the disk lies across, or hanging just over it.
      const bearing = Math.atan2(off.x * hole.z - off.z * hole.x, off.x * hole.x + off.z * hole.z)
      const rise = Math.asin(off.y / far)
      return Math.abs(bearing) < 0.34 && rise > 0.02 && rise < 0.62
    })
    if (before) return false
    placed.push({ name, at })
    taken.push({ at: middle, r: radius })
    return true
  }
  const span = (a: number, b: number) => a + random() * (b - a)

  const flatRight = (d: number) => {
    const f = track.at(d)
    return new T.Vector3(f.right.x, 0, f.right.z).normalize()
  }
  /** A piece set where it is meant to be, whatever stands near it. */
  const set = (name: string, pos: T.Vector3, turn: T.Euler, scale: number) => {
    const at = new T.Matrix4().compose(pos, new T.Quaternion().setFromEuler(turn), new T.Vector3(scale, scale, scale))
    placed.push({ name, at })
    const box = bounds(name)
    taken.push({ at: box.getCenter(new T.Vector3()).applyMatrix4(at), r: (box.getSize(local).length() / 2) * scale })
  }
  /**
   * The turn that lays a section's length along (x, z), rolled so that its outer skin, or with
   * `open` its decks, face `toward`.
   */
  const along = (x: number, z: number, pitch = 0, roll = 0) => new T.Euler(pitch, Math.atan2(-z, x), roll, 'YXZ')

  // The parent ring: five great arcs round the course that overlap into one broken circle, tilted
  // so that it passes under the hole.
  const toward = Math.atan2(hole.x, -hole.z)
  const RING = 1440
  for (const [i, [share, name]] of ([
    [0.02, 'ArcA'], [0.14, 'ArcB'], [0.27, 'ArcA'], [0.47, 'ArcA'], [0.6, 'ArcB'], [0.73, 'ArcA'], [0.9, 'ArcB'],
  ] as [number, string][]).entries()) {
    const a = share * Math.PI * 2
    const off = Math.cos(a - toward)
    const pos = new T.Vector3(center.x + Math.sin(a) * RING, 60 - off * 300 + Math.sin(a * 3) * 50, center.z - Math.cos(a) * RING)
    // The arc bends round the course, its open side toward it.
    set(name, pos, along(Math.cos(a), Math.sin(a), (i % 2 ? 0.09 : -0.07), Math.sin(a * 2) * 0.12), 1.6)
  }

  // The away half has the key in its face: immense cuts stand close there. One crosses high over
  // the road on the run south. On the last leg one stands to the left, its armour full in the
  // light, and one to the right between road and hole, which shades the deck.
  const over = track.at(2790)
  const across = flatRight(2790)
  set('ArcB', over.pos.clone().add(new T.Vector3(0, 86, 0)), along(across.x, across.z, 0, 0.1), 0.8)
  set('HullA', track.at(4110).pos.clone().add(new T.Vector3(0, 24, 92)), along(-1, -0.04, 0, -0.06), 1.3)
  for (const [d, t, scale, name] of [
    [4140, 190, 0.9, 'HullA'],
    [4290, 175, 0.8, 'HullA'],
  ] as [number, number, number, string][]) {
    // Toward the hole from the road, so that its shadow is laid across the deck.
    const spot = track.at(d).pos.clone().addScaledVector(hole, t)
    set(name, spot.setY(track.at(d).pos.y + 26), along(-1, 0.06, 0, 0), scale)
  }

  // Under and beside the deck: the course stands on what is left.
  for (let d = 90, i = 0; d < track.length; d += 210, i++) {
    const f = track.at(d)
    const flat = flatRight(d)
    const name = ['HullB', 'GirderA', 'HullC', 'HullA', 'GirderB'][i % 5]
    for (let tries = 0; tries < 8; tries++) {
      const pos = f.pos.clone().addScaledVector(flat, (tries % 2 ? -1 : 1) * (i % 2 ? 1 : -1) * span(50, 150))
      pos.y -= span(48, 100)
      if (put(name, pos, along(f.forward.x, f.forward.z + span(-0.4, 0.4), span(-0.2, 0.2), span(-0.35, 0.35)), span(0.8, 1.1), 10)) break
    }
  }
  // The middle distance: a few long cuts, level enough to read as parts of one thing.
  for (let d = 260, i = 0; d < track.length; d += 470, i++) {
    const f = track.at(d)
    const flat = flatRight(d)
    for (let tries = 0; tries < 10; tries++) {
      const pos = f.pos.clone().addScaledVector(flat, (tries % 2 ? -1 : 1) * span(220, 420))
      pos.y += span(-50, 120)
      if (put(i % 2 ? 'ArcB' : 'HullA', pos, along(f.forward.x + span(-0.5, 0.5), f.forward.z, span(-0.15, 0.15), span(-0.3, 0.3)), span(0.8, 1.15), 40)) break
    }
  }
  // Spires rooted deep under the course, standing up past the deck.
  for (let d = 110; d < track.length; d += 560) {
    const f = track.at(d)
    const flat = flatRight(d)
    for (let tries = 0; tries < 6; tries++) {
      const pos = f.pos.clone().addScaledVector(flat, (random() < 0.5 ? -1 : 1) * span(48, 95))
      pos.y -= span(30, 70)
      if (put('Spire', pos, new T.Euler(span(-0.12, 0.12), span(0, 6), span(-0.12, 0.12)), span(0.6, 1), 12)) break
    }
  }
  return placed
}

/** The two ends of the rail torn out before the secret way's mouth: their place and facing. */
export function stubs(track: Track) {
  return track.branches
    .filter(b => b.secret)
    .flatMap(fork =>
      [33, 2].map(back => {
        const f = track.at(fork.from - back)
        const at = basis(f, new T.Matrix4())
        if (fork.side < 0) at.multiply(new T.Matrix4().makeRotationY(Math.PI))
        const foot = f.point(fork.side * (track.route.halfWidth + 1), 0)
        return { at: at.setPosition(foot), lamp: foot.clone().addScaledVector(f.up, 2.6) }
      }),
    )
}

/** The structure under the deck, 8 m at a time, on every road. */
export function keels(track: Track) {
  const list: T.Matrix4[] = []
  const road = samples(track, 8)
  const lay = (from: number, to: number, branch: number) => {
    const half = branch < 0 ? track.route.halfWidth : track.branches[branch].halfWidth
    for (let d = from + 4; d < to - 4; d += 8) {
      if (track.inGap(d - 4, branch) || track.inGap(d + 4, branch)) continue
      const f = track.at(d, undefined, branch)
      // Not where it would come through another road below.
      const under = f.point(0, -5)
      if (road.some(s => (s.branch !== branch || Math.abs(s.d - d) > 40) && s.pos.distanceTo(under) < 17)) continue
      // Where the road twists, the deck turns under a straight piece's ends: it is hung lower.
      const twist = track.at(d - 4, undefined, branch).up.angleTo(track.at(d + 4, undefined, branch).up)
      const at = basis(f, new T.Matrix4()).scale(new T.Vector3(half / 12.4, 1, 1))
      list.push(at.setPosition(f.point(0, -Math.min(2.2, twist * 16))))
    }
  }
  lay(0, track.length, -1)
  for (const [branch, fork] of track.branches.entries()) lay(fork.from + 30, fork.to - 30, branch)
  return list
}
