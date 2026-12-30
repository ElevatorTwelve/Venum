/*
 * The lava the pilot sees: channels perched on ledges at deck height outside the rails, where
 * the rail itself is open, sheets falling down rock, and the raised river in the gorge at the
 * boost gap. The lake is far below and the rails hide it; these are at eye level.
 */
import * as T from 'three'
import type { Mouth } from '../../layout.ts'
import { randomSource, wrap } from '../../../util.ts'
import type { Track } from '../../../race/track.ts'
import type { Clearance } from '../../layout.ts'

/**
 * A flow beside the main line, spilling down a bank toward the road: metres of road, the side,
 * how far off the rail, the height of its toe over the deck and how wide. A flat river at deck
 * height would be seen edge on; a slope shows its face.
 */
export type Channel = { from: number; to: number; side: -1 | 1; out: number; up: number; width: number }

export const CHANNELS: Channel[] = [
  { from: 1010, to: 1270, side: -1, out: 7, up: 1.7, width: 13 },
  { from: 1540, to: 1630, side: 1, out: 7, up: 1.5, width: 11 },
  { from: 1665, to: 1790, side: -1, out: 8, up: 1.7, width: 12 },
  { from: 1830, to: 2180, side: -1, out: 7, up: 1.7, width: 13 },
  { from: 2220, to: 2420, side: -1, out: 7, up: 1.9, width: 14 },
  { from: 2250, to: 2420, side: 1, out: 7, up: 1.5, width: 11 },
  { from: 2600, to: 2745, side: 1, out: 8, up: 1.5, width: 11 },
  { from: 2880, to: 2960, side: 1, out: 7, up: 1.5, width: 11 },
  { from: 2880, to: 3060, side: -1, out: 7, up: 1.7, width: 13 },
  { from: 3070, to: 3560, side: -1, out: 7, up: 1.7, width: 15 },
  { from: 3660, to: 3860, side: 1, out: 8, up: 1.5, width: 11 },
  { from: 3960, to: 4150, side: -1, out: 7, up: 1.7, width: 12 },
  { from: 4295, to: 4400, side: -1, out: 7, up: 1.7, width: 13 },
]
/** How far a flow climbs for each metre away from the road. */
const RISE = 0.66

/**
 * Where the rail is left open, so that the channel beside it shows: the channel's own stretch,
 * away from forks and the gap.
 */
export function openRails(track: Track): Mouth[] {
  // Never by a fork's noses, nor on the side a fork lies along.
  return CHANNELS.filter(c =>
    track.branches.every(fork => {
      const meets = (from: number, to: number) => c.from < to && c.to > from
      if (meets(fork.from - 20, fork.split + 50) || meets(fork.merge - 50, fork.to + 20)) return false
      return !meets(fork.from, fork.to) || c.side !== fork.side
    }),
  ).map(c => ({ side: c.side, from: c.from + 16, to: c.to - 16, branch: -1 }))
}

type Ring = [number, number][]

/** A skin over cross sections given as (lateral, height) pairs at points along a line. */
function skin(rings: { at: T.Vector3; out: T.Vector3; section: Ring; along: number }[], flip: boolean) {
  const n = rings[0].section.length
  const position: number[] = [],
    uv: number[] = [],
    color: number[] = [],
    index: number[] = []
  const p = new T.Vector3()
  for (const [i, ring] of rings.entries()) {
    let run = 0
    ring.section.forEach(([x, y], k) => {
      if (k) run += Math.hypot(x - ring.section[k - 1][0], y - ring.section[k - 1][1])
      p.copy(ring.at).addScaledVector(ring.out, x)
      position.push(p.x, ring.at.y + y, p.z)
      uv.push(run / 8, ring.along / 8)
      color.push(0.8, 0.8, 0.8)
    })
    if (!i) continue
    for (let k = 0; k < n - 1; k++) {
      const a = (i - 1) * n + k,
        b = i * n + k
      if (flip) index.push(a, a + 1, b, b, a + 1, b + 1)
      else index.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

export type Fall = { top: T.Vector3; foot: T.Vector3; width: number; across: T.Vector3 }

/**
 * Build the channels: rock ledges with the river in them. Returns where each pours off its
 * downstream end, and the points along it for light and embers.
 */
export function channels(
  scene: T.Scene,
  track: Track,
  clear: Clearance,
  rock: T.Material,
  lava: T.Material,
  lake: number,
) {
  const random = randomSource(131)
  const w = track.route.halfWidth
  const falls: Fall[] = []
  const lights: T.Vector3[] = []
  for (const c of CHANNELS) {
    let rocks: Parameters<typeof skin>[0] = [],
      river: Parameters<typeof skin>[0] = []
    const end = () => {
      if (rocks.length > 2) {
        scene.add(new T.Mesh(skin(rocks, c.side > 0), rock), new T.Mesh(skin(river, c.side > 0), lava))
        const last = river.at(-1)!
        const lip = last.at.clone().addScaledVector(last.out, c.width / 2)
        lip.y += (c.width / 2) * RISE
        const ahead = lip.clone().sub(river.at(-2)!.at.clone().addScaledVector(river.at(-2)!.out, c.width / 2))
        ahead.y = 0
        ahead.normalize()
        falls.push({
          top: lip,
          foot: lip.clone().addScaledVector(ahead, 6).setY(lake),
          width: c.width * 0.6,
          across: last.out,
        })
      }
      rocks = []
      river = []
    }
    for (let d = c.from, i = 0; d <= c.to; d += 7, i++) {
      const f = track.at(wrap(d, track.length))
      const out = new T.Vector3(f.right.x, 0, f.right.z).normalize().multiplyScalar(c.side)
      const inner = f.pos.clone().addScaledVector(out, w + c.out)
      inner.y = f.pos.y + c.up
      const middle = inner.clone().addScaledVector(out, c.width / 2)
      if (f.up.y < 0.7 || clear.hits(middle.x, middle.z, c.width / 2 + 3, lake, inner.y + 10)) {
        end()
        continue
      }
      const j = () => (random() - 0.5) * 1.6
      const drop = lake - inner.y - 3
      const wide = c.width
      rocks.push({
        at: inner,
        out,
        along: d,
        section: [
          [-1 + j(), drop],
          [j() * 1.6, drop * 0.45],
          [j(), -2.2 + j()],
          [0.2 + j() * 0.3, -0.1 + Math.abs(j()) * 0.4],
          [1.2 + j() * 0.4, -0.35],
          [wide - 1.2 + j() * 0.4, (wide - 2.4) * RISE - 0.35],
          [wide + 0.6, wide * RISE + Math.abs(j()) * 1.4],
          [wide + 2.6 + j(), wide * RISE + 1.6 + j() * 3],
          [wide + 5 + j() * 2, wide * RISE - 5 + j()],
          [wide + 9 + j() * 3, drop],
        ],
      })
      river.push({
        at: inner,
        out,
        along: d,
        section: [
          [0.6, 0],
          [wide / 2, (wide / 2 - 0.6) * RISE + 0.15],
          [wide - 0.6, (wide - 1.2) * RISE],
        ],
      })
      // U across for the river, V along it in metres.
      if (i % 3 === 1) lights.push(middle.clone().setY(inner.y + c.width * 0.5 * RISE + 2))
    }
    end()
  }
  // The river's own coordinates: across as 0..1, along in metres.
  scene.traverse(o => {
    if (!(o instanceof T.Mesh) || o.material !== lava || o.userData.laid) return
    o.userData.laid = true
    const uv = o.geometry.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (i % 3) / 2, uv.getY(i) * 8)
  })
  return { falls, lights }
}

/** A sheet from `top` to `foot`, bulging as it drops. */
export function sheet({ top, foot, width, across }: Fall, lava: T.Material) {
  const COLS = 4,
    ROWS = 14
  const position: number[] = [],
    uv: number[] = [],
    index: number[] = []
  const way = foot.clone().sub(top)
  const out = new T.Vector3(way.x, 0, way.z)
  const height = Math.max(1, -way.y)
  const p = new T.Vector3()
  for (let r = 0; r <= ROWS; r++) {
    const t = r / ROWS
    for (let c = 0; c <= COLS; c++) {
      const u = c / COLS
      // Quick to leave the lip, then straight down, spreading as it goes.
      p.copy(top)
        .addScaledVector(out, Math.sqrt(t))
        .addScaledVector(across, (u - 0.5) * width * (0.45 + 0.9 * t))
      p.y -= height * t
      position.push(p.x, p.y, p.z)
      uv.push(u, t * height)
      if (r && c) {
        const a = (r - 1) * (COLS + 1) + c - 1,
          b = r * (COLS + 1) + c - 1
        index.push(a, b, a + 1, b, b + 1, a + 1)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  g.computeBoundingSphere()
  return new T.Mesh(g, lava)
}

/**
 * The gorge at the boost gap: a river of its own, raised far above the lake, running the length
 * of the break between two walls.
 */
export function gorge(scene: T.Scene, track: Track, lava: T.Material, from: number, to: number, wide: number, y: number) {
  const rings: Parameters<typeof skin>[0] = []
  for (let d = from; d <= to + 0.1; d += 7) {
    const f = track.at(d)
    const out = new T.Vector3(f.right.x, 0, f.right.z).normalize()
    const section: Ring = [0, 1, 2, 3, 4].map(i => [(i / 4 - 0.5) * wide, 0])
    rings.push({ at: f.pos.clone().setY(y), out, along: d, section })
  }
  const geometry = skin(rings, false)
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (i % 5) / 4, uv.getY(i) * 8)
  scene.add(new T.Mesh(geometry, lava))
}
