/*
 * The crevasses the road bridges: two ragged walls with an overhanging snow lip, running out
 * across the sheet at an angle to the road, blue a little way down and black below.
 */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { fbm, noise, smooth } from './noise.ts'
import { CROSSINGS } from './places.ts'
import { pieces, TUBE, type Vertex } from './sweep.ts'
import type { Ice } from './terrain.ts'

/** Metres a crevasse runs to either side of the road. */
const RUN = 150
const STEP = 4

export type Slot = { x: number; z: number; half: number }[]

/** The centre line and half width of each crevasse. */
export function slots(track: Track): Slot[] {
  return CROSSINGS.map((share, n) => {
    const f = track.at(share * track.length)
    const angle = Math.atan2(f.right.z, f.right.x) + (n % 2 ? -0.82 : 0.82)
    const dx = Math.cos(angle),
      dz = Math.sin(angle)
    const line: Slot = []
    for (let s = -RUN; s <= RUN; s += STEP) {
      const wander = (fbm(s / 60, n * 7 + 1) - 0.5) * 26 * smooth(10, 50, Math.abs(s))
      const taper = smooth(RUN, RUN * 0.6, Math.abs(s))
      line.push({
        x: f.pos.x + dx * s - dz * wander,
        z: f.pos.z + dz * s + dx * wander,
        half: (19 + 6 * noise(s / 27, n)) * taper + 0.5,
      })
    }
    return line
  })
}

/** Places along both lips, every 16 m, for the survey lamps that mark an edge. */
export function lips(list: Slot[]) {
  const places: { x: number; z: number }[] = []
  for (const line of list)
    for (let i = 4; i < line.length - 4; i += 4) {
      const a = line[i - 1],
        b = line[i + 1],
        p = line[i]
      const length = Math.hypot(b.x - a.x, b.z - a.z) || 1
      for (const side of [-1, 1]) {
        const out = (p.half + 5) * side
        places.push({ x: p.x - ((b.z - a.z) / length) * out, z: p.z + ((b.x - a.x) / length) * out })
      }
    }
  return places
}

/** Whether a place on the ground falls within `margin` of a crevasse's edge. */
export function inSlot(list: Slot[], x: number, z: number, margin = 0) {
  return list.some(line => line.some(p => p.half > 1 && (p.x - x) ** 2 + (p.z - z) ** 2 < (p.half + margin) ** 2))
}

export function crevasses(scene: T.Object3D, list: Slot[], ice: Ice, material: T.Material, first = 0) {
  // Out from the middle of the slot, and down: rim, lip, under the lip and the fall of the wall.
  const profile: [number, number, number, number][] = [
    // metres beyond the edge, metres below the rim, value, light through (over 1, its own light)
    [19, -0.6, 0.8, 0],
    [9, 1.6, 0.9, 0],
    [7.6, 2.4, 0.72, 0.3],
    [5, 3.2, 1.05, 0],
    [0, 3.8, 1.1, 0.5],
    [-3, 1.8, 1, 1],
    [-1.4, -1.8, 0.75, 1.25],
    [1.6, -4.5, 0.55, 1.4],
    [0.2, -10, 0.5, 1.45],
    [-1.8, -17, 0.4, 1.3],
    [0.8, -24, 0.45, 1.7],
    [-2.6, -34, 0.5, 2.2],
    [-1, -52, 0.5, 2.8],
  ]
  for (const [k, line] of list.entries())
    for (const side of [-1, 1]) {
      const n = first + k
      const columns = line.map((p, i) => {
        const a = line[Math.max(0, i - 1)],
          b = line[Math.min(line.length - 1, i + 1)]
        const length = Math.hypot(b.x - a.x, b.z - a.z) || 1
        const nx = (-(b.z - a.z) / length) * side,
          nz = ((b.x - a.x) / length) * side
        const open = Math.min(1, p.half / 8)
        const rim = ice.height(p.x + nx * (p.half + 12), p.z + nz * (p.half + 12))
        // The walls have split in blocks: each stands out, sinks or rears up as one piece, with a
        // clean step to the next.
        const piece = Math.floor(i / 3 + noise(i * 0.23 + side, n * 3) * 1.6)
        const shift = (noise(piece * 7.7 + side * 2, n + 0.5) - 0.5) * 7
        const tip = (noise(piece * 3.1, i * 0.9 + n) - 0.5) * 3
        // Away from the road the lips heave up in broken blocks that stand over the deck.
        const heave = 4 + 19 * noise(piece * 5.3 + side * 9, n * 5) ** 2
        return profile.map(([out, down, value, thin], j): Vertex => {
          const ragged = j > 3 ? (noise(i * 0.55 + n * 9, j * 1.7 + side) - 0.5) * 4.5 + (noise(i * 0.19, j + side * 3) - 0.5) * 4 + shift * (j < 9 ? 1 : 0.4) : j ? shift : 0
          const x = p.x + nx * (p.half + out + ragged * open),
            z = p.z + nz * (p.half + out + ragged * open)
          let y = j < 2 ? ice.height(x, z) + 0.35 + down * open : rim + down * open + (noise(i * 0.7 + j * 3.1, n + side) - 0.5) * 2.4 * open
          // Near the road nothing of it stands above the trench the deck crosses.
          const road = ice.near(x, z)
          if (j > 0 && j < 9) y += (heave + tip * 2) * open * smooth(20, 34, road.away) * [0, 0.06, 0.62, 0.9, 1, 1, 0.9, 0.6, 0.25][j]
          if (road.away < 24) y = Math.min(y, road.ceiling + 1.5)
          // Two tubes down each wall, by depth under the rim.
          const tube: [number, number, number] = [TUBE + y - rim, TUBE - 6, TUBE - 19]
          return { x, y, z, tint: [value * 0.8, value * 0.92, value], thin: thin > 1 ? 1 + (thin - 1) * open : thin * open, tube }
        })
      })
      const near = Math.round(columns.length * 0.21),
        mid = columns.length >> 1
      pieces(scene, broken(columns, n * 2 + side), material, 200, 0.42)
      pieces(scene, columns.slice(0, mid - near + 1), material, 80, 0.42)
      pieces(scene, columns.slice(mid + near), material, 80, 0.42)
    }
}

/** Where ice broken from the lips stands: along both edges, clear of the deck. */
export function calves(list: Slot[], ice: Ice) {
  const stands: { x: number; y: number; z: number; yaw: number; size: number; far: boolean }[] = []
  for (const [n, line] of list.entries())
    for (let i = 2; i < line.length - 2; i += 2) {
      const a = line[i - 1],
        b = line[i + 1],
        p = line[i]
      const length = Math.hypot(b.x - a.x, b.z - a.z) || 1
      for (const side of [-1, 1]) {
        const k = i * 3 + side + n * 97
        if (p.half < 8 || noise(k * 0.77, n) < 0.56) continue
        const out = (p.half + 1 + 9 * noise(k * 0.31, 5)) * side
        const x = p.x - ((b.z - a.z) / length) * out,
          z = p.z + ((b.x - a.x) / length) * out
        const size = 0.5 + 1.1 * noise(k * 0.43, 9) ** 2
        const near = ice.near(x, z)
        if (near.away < 22 + 7 * size) continue
        stands.push({ x, y: ice.height(x, z) - 1.2 * size, z, yaw: noise(k, 3) * 6.28, size, far: near.away > 55 })
      }
    }
  return stands
}

/**
 * A vertex between every two, each way, along the middle of a slot, thrown out of line: no face
 * of ice near the road stays flat over more than a few metres.
 */
function broken(columns: Vertex[][], seed: number) {
  const half = (a: Vertex, b: Vertex): Vertex => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    z: (a.z + b.z) / 2,
    tint: [(a.tint[0] + b.tint[0]) / 2, (a.tint[1] + b.tint[1]) / 2, (a.tint[2] + b.tint[2]) / 2],
    thin: ((a.thin ?? 0) + (b.thin ?? 0)) / 2,
    tube: a.tube && b.tube && [(a.tube[0] + b.tube[0]) / 2, a.tube[1], a.tube[2]],
  })
  const near = Math.round(columns.length * 0.21),
    mid = columns.length >> 1
  const wide: Vertex[][] = []
  for (let i = mid - near; i <= mid + near; i++) {
    if (i > mid - near) wide.push(columns[i - 1].map((v, j) => half(v, columns[i][j])))
    wide.push(columns[i])
  }
  return wide.map((column, i) => {
    const full: Vertex[] = []
    for (const [j, v] of column.entries()) {
      if (j && j < 10) full.push(half(column[j - 1], v))
      full.push(v)
    }
    // The ends meet the coarse sweep and the first rows the ground: neither moves.
    const hold = Math.min(1, i / 4, (wide.length - 1 - i) / 4)
    return full.map((v, j) => {
      if (j < 1 || !hold) return v
      const jolt = (k: number) => (noise(i * 0.83 + k * 17 + seed * 5, j * 0.71 + k * 3) - 0.5) * 3.2 * hold
      return { ...v, x: v.x + jolt(0), y: v.y + jolt(1) * 0.7, z: v.z + jolt(2) }
    })
  })
}

/**
 * A natural bridge of ice left over the deck: a lip curled up from one wall of the crevasse and
 * down into the other, along the crevasse's own slant. Its underside holds the blue of the deep.
 * Never lower than 9 m over the road.
 */
export function arch(scene: T.Object3D, track: Track, line: Slot, share: number, material: T.Material, seed: number) {
  const f = track.at(share * track.length + 5)
  const mid = line.length >> 1
  const a = line[mid - 1],
    b = line[mid + 1]
  const length = Math.hypot(b.x - a.x, b.z - a.z) || 1
  const dx = (b.x - a.x) / length,
    dz = (b.z - a.z) / length
  const STEPS = 30,
    ROUND = 12
  // The road as it passes beneath, bends and banks and all.
  const road = Array.from({ length: 41 }, (_, i) => track.at(share * track.length + (i - 20) * 3))
  /** The least height a point of the bridge may have, by where it stands over the road. */
  const floor = (x: number, z: number) => {
    let low = -Infinity
    for (const r of road) {
      const away = Math.hypot(r.pos.x - x, r.pos.z - z)
      if (away > 17) continue
      const lat = Math.max(-13, Math.min(13, (x - r.pos.x) * r.right.x + (z - r.pos.z) * r.right.z))
      low = Math.max(low, r.pos.y + r.right.y * lat + 9.5)
    }
    return low
  }
  const under_: T.Vector3[] = []
  const columns: Vertex[][] = []
  for (let i = 0; i <= STEPS; i++) {
    const u = (i / STEPS) * 2 - 1
    const s = u * 33
    const foot = u ** 6
    const rise = f.pos.y - 18 + 34 * (1 - Math.min(1, foot)) ** 0.55
    // Thin over the middle, heavy at the roots, and ragged all along.
    const tall = 2 + 3.4 * u ** 4 + 1.6 * noise(i * 0.45 + seed, 2)
    const deep = 3 + 3 * u ** 4 + 2.2 * noise(i * 0.3 - seed, 7)
    const column: Vertex[] = []
    for (let j = 0; j <= ROUND; j++) {
      const turn = ((j % ROUND) / ROUND) * Math.PI * 2
      const jag = 0.68 + 0.7 * noise(i * 0.63 + seed * 3, (j % ROUND) * 1.37) + (i % 3 === 0 ? 0.12 : 0)
      const up = Math.sin(turn),
        out = Math.cos(turn)
      // Flatter below, so that nothing sags toward the road.
      const y = rise + up * tall * (up > 0 ? jag * 1.25 : 0.55 + 0.25 * jag)
      const off = out * deep * jag + (noise(i * 0.2, seed) - 0.5) * 5
      const under = up < -0.25
      const value = under ? 0.8 : 1.05
      const x = f.pos.x + dx * s - dz * off,
        z = f.pos.z + dz * s + dx * off
      column.push({
        x,
        y: Math.max(y, floor(x, z)),
        z,
        tint: [value * (under ? 0.55 : 0.82), value * (under ? 0.8 : 0.92), value],
        thin: under ? 1.22 : up < 0.3 ? 0.8 : 0.2,
        // A tube frozen along the underside: by metres round the section from its lowest point.
        tube: [TUBE + (j - (ROUND * 3) / 4) * 1.7, TUBE, 0],
      })
    }
    columns.push(column)
    // Where icicles can hang: the lowest of the underside over the middle of the span.
    if (i % 4 === 1 && Math.abs(u) < 0.5) under_.push(column.reduce((low, v) => (v.y < low.y ? new T.Vector3(v.x, v.y, v.z) : low), new T.Vector3(0, Infinity, 0)))
  }
  pieces(scene, columns, material, 200, 0.5)
  return { hang: under_, yaw: Math.atan2(dx, dz) }
}

/** The rail modules left out where a crevasse passes under the road. */
export const gaps = (track: Track, cracks = slots(track)) => (m: { d: number; step: number; side: number; branch: number }) => {
  if (m.branch >= 0) return false
  const p = track.at(m.d + m.step / 2).point(m.side * track.route.halfWidth, 0)
  return inSlot(cracks, p.x, p.z, -1)
}
