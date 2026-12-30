import * as T from 'three'
import { Frame, type Track } from '../race/track.ts'
import { mouths } from './layout.ts'

export const CIRCUIT_STRIP = 'Full circuit strip'
type XY = [number, number]
export type Shape = {
  /** -1 (default) is the main line, otherwise an index into track.branches. */
  branch?: number
  /**
   * Move the two points of a cross section. Making them equal closes the strip there; true
   * leaves out the stretches to either side of it.
   */
  fit?: (d: number, frame: Frame, a: T.Vector3, b: T.Vector3) => unknown
}

const cache = new WeakMap<Track, number[]>()
/** Distances where a gap or a fork mouth needs an exact cross section. */
function cuts(track: Track) {
  let list = cache.get(track)
  if (!list) {
    const edges = [...mouths(track), ...track.gaps.filter(g => g.branch < 0)]
    cache.set(track, (list = edges.flatMap(e => [e.from, e.to])))
  }
  return list
}

/** Cross-section distances of a whole road: the deck's, and every other full strip's. */
function whole(track: Track, branch: number) {
  const fork = track.branches[branch]
  const start = fork ? fork.from : 0,
    end = fork ? fork.to : track.length
  const length = fork ? (end - start) / fork.rate : end - start
  const segments = Math.ceil(length / 3.5)
  const list = Array.from({ length: segments + 1 }, (_, i) => start + (i / segments) * (end - start))
  const extra = fork
    ? track.gaps.filter(g => g.branch === branch).flatMap(g => [g.from, g.to])
    : cuts(track)
  // A tight corkscrew twists too fast for the usual spacing: the flat quads would ride up into it.
  const rolls = fork ? [] : (track.route.rolls ?? [])
  for (const r of rolls.filter(r => r.to - r.from < 200 * Math.abs(r.turns)))
    for (let d = r.from; d < r.to; d += 1.75) list.push(d)
  // A pair of sections 2 cm apart, so that openings and gaps end square.
  for (const d of extra) if (d > start && d < end) list.push(d - 0.01, d + 0.01)
  return list.sort((a, b) => a - b)
}

/** Widest quad that a road which rolls is swept with, metres. */
const PANEL = 2
/**
 * Quads across a flat strip `wide` metres wide. In a roll the two edges of a stretch are not in
 * one plane: a single quad from edge to edge sits half a metre off the surface flown, and its
 * two triangles face opposite ways, which shades the deck in pleats. Narrow panels follow the
 * twist. Only the main line has rolls, and only a strip wider than three panels needs them.
 */
function columns(track: Track, branch: number, wide: number) {
  return branch < 0 && track.route.rolls?.length && wide > 3 * PANEL ? Math.ceil(wide / PANEL) : 1
}

/**
 * Those of a strip from `start` to `end`. A shorter one stands on the road's own, with its two
 * ends: sections of its own would cut chords the deck does not, and it would dip under it.
 */
function stations(track: Track, start: number, end: number, branch: number) {
  const road = whole(track, branch)
  // A strip may run over the lap's end, as the finish line does.
  const laps = branch < 0 ? [-track.length, 0, track.length] : [0]
  const inside = laps.flatMap(lap => road.map(d => d + lap).filter(d => d > start + 0.02 && d < end - 0.02))
  return [start, ...inside, end]
}

type Corner = { lane: number; t: number; at: T.Vector3; up: T.Vector3 }

/** What of a polygon lies on one side of a lane: `sign` 1 keeps what is at or above `lane`. */
function cut(polygon: Corner[], lane: number, sign: number) {
  const kept: Corner[] = []
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]
    const u = (a.lane - lane) * sign,
      v = (b.lane - lane) * sign
    if (u >= 0) kept.push(a)
    if (u * v < 0) {
      const k = u / (u - v)
      kept.push({ lane, t: a.t + (b.t - a.t) * k, at: a.at.clone().lerp(b.at, k), up: a.up.clone().lerp(b.up, k) })
    }
  })
  return kept
}

/**
 * A flat strip shorter than the road, cut out of the deck's own two triangles to each stretch.
 * A narrow quad of its own would take another chord across a twisting deck and sink into it.
 */
function laid(track: Track, list: number[], left: XY, right: XY, repeats: number, start: number, end: number, branch: number) {
  const fork = track.branches[branch]
  const reach = Math.max(fork ? fork.halfWidth : track.route.halfWidth, Math.abs(left[0]), Math.abs(right[0]))
  const [low, high] = [Math.min(left[0], right[0]), Math.max(left[0], right[0])]
  const height = left[1]
  const points: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    indices: number[] = []
  const f = new Frame()
  // The deck's own panels, the outer two drawn on to the strip's reach.
  const half = fork ? fork.halfWidth : track.route.halfWidth
  const panels = columns(track, branch, 2 * half)
  const lanes = Array.from({ length: panels + 1 }, (_, i) =>
    i === 0 ? -reach : i === panels ? reach : -half + (i / panels) * 2 * half,
  )
  const edges = (d: number) => {
    track.at(fork ? Math.min(d, fork.to - 0.01) : d, f, branch)
    const t = ((d - start) / (end - start)) * repeats
    return lanes.map(lane => ({ lane, t, at: f.point(lane, 0), up: f.up.clone() }))
  }
  let before = edges(list[0])
  for (let i = 1; i < list.length; i++) {
    const after = edges(list[i])
    const behind = before
    before = after
    if (track.inGap((list[i - 1] + list[i]) / 2, branch)) continue
    for (let panel = 0; panel < panels; panel++) {
      const [a, b] = [behind[panel], behind[panel + 1]],
        [c, d] = [after[panel], after[panel + 1]]
      // The deck's triangles, wound as its own are.
      for (const triangle of [
        [a, b, c],
        [c, b, d],
      ]) {
        const piece = cut(cut(triangle, low, 1), high, -1)
        const first = points.length / 3
        for (const corner of piece) {
          const up = corner.up.clone().normalize()
          points.push(...corner.at.clone().addScaledVector(up, height).toArray())
          normals.push(up.x, up.y, up.z)
          uvs.push((corner.lane - left[0]) / (right[0] - left[0]), corner.t)
        }
        for (let k = 2; k < piece.length; k++) indices.push(first, first + k - 1, first + k)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  g.setIndex(indices)
  return g
}

/**
 * Normals of a panelled road from the surface itself: across the cross section, by the way from
 * the section behind to the one ahead. Averaged face normals stay saw-toothed where it twists.
 */
function faceTwist(g: T.BufferGeometry, row: number) {
  const position = g.getAttribute('position'),
    normal = g.getAttribute('normal')
  const across = new T.Vector3(),
    along = new T.Vector3(),
    q = new T.Vector3()
  for (let i = 0; i < position.count; i++) {
    const left = i - (i % row)
    across.fromBufferAttribute(position, left + row - 1).sub(q.fromBufferAttribute(position, left))
    along.fromBufferAttribute(position, Math.min(i + row, position.count - row + (i % row)))
    along.sub(q.fromBufferAttribute(position, Math.max(i - row, i % row)))
    across.cross(along).normalize()
    normal.setXYZ(i, across.x, across.y, across.z)
  }
}

/** Sweep a cross section along the exact curve used for hit testing. */
export function strip(
  track: Track,
  left: XY,
  right: XY,
  material: T.Material,
  repeat: number,
  start = 0,
  end = track.length,
  shape: Shape = {},
) {
  const branch = shape.branch ?? -1
  const fork = track.branches[branch]
  const list = stations(track, start, end, branch)
  const points: number[] = [],
    uvs: number[] = [],
    indices: number[] = []
  const f = new Frame()
  const a = new T.Vector3(),
    b = new T.Vector3()
  const scale = fork ? 1 / fork.rate : 1
  let dropped = false
  const repeats = Math.max(1, Math.round(((end - start) * scale) / repeat))
  const full = fork ? start === fork.from && end === fork.to : start === 0 && end === track.length
  // Flat on the deck and narrower than it or shorter: laid on its triangles.
  if (!full && !shape.fit && left[1] === right[1] && left[0] !== right[0])
    return new T.Mesh(laid(track, list, left, right, repeats, start, end, branch), material)
  const cols = left[1] === right[1] ? columns(track, branch, Math.abs(right[0] - left[0])) : 1
  const row = cols + 1
  const p = new T.Vector3()
  for (let i = 0; i < list.length; i++) {
    const d = list[i]
    // A fork's range is half open. Stay on its own frames at the far end.
    track.at(fork ? Math.min(d, fork.to - 0.01) : d, f, branch)
    f.point(left[0], left[1], a)
    f.point(right[0], right[1], b)
    const skip = shape.fit?.(d, f, a, b) === true
    const t = ((d - start) / (end - start)) * repeats
    for (let c = 0; c <= cols; c++) {
      p.lerpVectors(a, b, c / cols)
      points.push(p.x, p.y, p.z)
      uvs.push(c / cols, t)
    }
    // A stretch left out keeps its place in the index, which the culling shares between strips.
    if (i && !track.inGap((list[i - 1] + d) / 2, branch))
      for (let c = 0; c < cols; c++) {
        const k = i * row + c
        if (skip || dropped) indices.push(k, k, k, k, k, k)
        else indices.push(k - row, k - row + 1, k, k, k - row + 1, k + 1)
      }
    dropped = skip
  }
  const g = new T.BufferGeometry()
  if (full) {
    g.name = CIRCUIT_STRIP
    // Strips share an index only where they are cut alike.
    g.userData.road = cols > 1 ? `${branch}x${cols}` : branch
  }
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  g.setIndex(indices)
  g.userData.columns = cols
  g.computeVertexNormals()
  // A cross section closed to nothing, as at a fork's mouth, leaves vertices with no face of
  // any size, and so no normal: a lit material turns that into NaN, which bloom spreads.
  const normal = g.getAttribute('normal')
  if (cols > 1) faceTwist(g, row)
  for (let i = 0; i < normal.count; i++) {
    if (Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) > 0.5) continue
    const up = track.at(Math.min(list[Math.floor(i / row)], fork ? fork.to - 0.01 : Infinity), f, branch).up
    normal.setXYZ(i, up.x, up.y, up.z)
  }
  return new T.Mesh(g, material)
}
