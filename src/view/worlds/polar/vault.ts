/*
 * The ice tunnels: a melt-scalloped vault swept along the road, a slot in its roof with a thick
 * rounded lip for the sky to come through, a snow-crusted shell outside and broken mouths.
 */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { noise } from './noise.ts'
import { pieces, TUBE, type Vertex } from './sweep.ts'

/** The inner ellipse: half width and height over the deck. Scallops only ever cut further out. */
export const BORE = { a: 16.5, b: 17.2 }
/** The roof slot, as angles from the right foot over to the left. */
export const SLOT = [0.6 * Math.PI, 0.73 * Math.PI]

const bare = (v: Vertex): Vertex => ({ ...v, tube: undefined })

/** Concave melt cups 3 to 5 m across, 0 on their rims. */
function scallop(s: number, arc: number) {
  let best = 9
  const u = s / 3.6,
    v = arc / 3.6
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      const x = Math.floor(u) + i,
        y = Math.floor(v) + j
      const d = Math.hypot(u - x - noise(x * 7.31, y * 3.17), v - y - noise(x * 2.11, y * 9.73))
      best = Math.min(best, d)
    }
  return Math.max(0, 1 - (best / 0.9) ** 2)
}

export function vault(scene: T.Object3D, track: Track, from: number, to: number, material: T.Material) {
  const count = Math.ceil((to - from) / 1.4)
  const columns: Record<'right' | 'left' | 'rightOut' | 'leftOut', Vertex[][]> = { right: [], left: [], rightOut: [], leftOut: [] }
  const mouths: Vertex[][][] = [[], []]
  for (let i = 0; i <= count; i++) {
    const s = from + ((to - from) * i) / count
    const f = track.at(s)
    const flat = new T.Vector3(f.right.x, 0, f.right.z).normalize()
    const place = (theta: number, out: number, tint: [number, number, number], thin: number): Vertex => {
      const x = Math.cos(theta) * (BORE.a + out),
        y = Math.sin(theta) * (BORE.b + out) - (theta < 0.02 || theta > Math.PI - 0.02 ? 3 : 0)
      // The ice about each rib holds its ring's light: the ribs stand every 12 m from 6 m in.
      return { x: f.pos.x + flat.x * x, y: f.pos.y + y, z: f.pos.z + flat.z * x, tint, thin, tube: [TUBE + s - from - 6, 12, -1] }
    }
    /** How much the mouth flares here. */
    const end = Math.max(0, 1 - Math.min(s - from, to - s) / 9)
    for (const [key, a, b, steps] of [
      ['right', 0, SLOT[0], 22],
      ['left', SLOT[1], Math.PI, 11],
    ] as const) {
      const inner: Vertex[] = [],
        outer: Vertex[] = []
      for (let j = 0; j <= steps; j++) {
        const theta = a + ((b - a) * j) / steps
        const cup = scallop(s, theta * 17)
        const lip = Math.max(0, 1 - (Math.min(Math.abs(theta - SLOT[0]), Math.abs(theta - SLOT[1])) * 17) / 3.5)
        const low = 0.55 + 0.45 * Math.min(1, Math.sin(theta) * 2)
        const value = (0.3 + 0.12 * noise(s / 17, theta * 3)) * low + 0.35 * lip
        // Each cup holds its own shade, so that the scallops read by eye.
        const hollow = value * (1.25 - 0.6 * cup)
        inner.push(place(theta, cup * 2.2 * (1 - lip), [hollow * 0.84, hollow * 0.96, hollow * 1.08], lip * 0.9 + cup * cup * 0.7))
        const lump = 2.5 + 3.5 * noise(s / 9, theta * 4 + 3) + 1.5 * noise(s / 3, theta * 11) + end * (3 + 5 * noise(theta * 7, s))
        outer.push(place(theta, lip > 0.6 ? 1.9 : lump, [0.3, 0.38, 0.48], lip * 0.5))
      }
      columns[key].push(inner)
      columns[`${key}Out`].push(outer)
    }
    // The broken face of each mouth, from the bore out to the shell.
    if (i === 0 || i === count) {
      const at = i ? 1 : 0
      const inner = [...columns.right[columns.right.length - 1], ...columns.left[columns.left.length - 1]]
      const outer = [...columns.rightOut[columns.rightOut.length - 1], ...columns.leftOut[columns.leftOut.length - 1]]
      const middle = inner.map((v, j) => {
        const o = outer[j]
        const jut = (at ? 1 : -1) * (1 + 2.5 * noise(j * 0.7, at))
        return {
          x: (v.x + o.x) / 2 + f.forward.x * jut,
          y: (v.y + o.y) / 2 + f.forward.y * jut,
          z: (v.z + o.z) / 2 + f.forward.z * jut,
          tint: [0.42, 0.56, 0.68] as [number, number, number],
          thin: 0.55,
        }
      })
      // No ring's light on the broken face: between a vertex that holds it and one that does not,
      // it would band.
      mouths[at] = [inner.map(bare), middle, outer]
    }
  }
  for (const list of Object.values(columns)) pieces(scene, list, material, 90)
  for (const mouth of mouths) pieces(scene, mouth, material, 4)
  // The lip: inner and outer skins closed along both sides of the slot.
  for (const [inner, outer, row] of [
    [columns.right, columns.rightOut, columns.right[0].length - 1],
    [columns.left, columns.leftOut, 0],
  ] as const) {
    const lip = inner.map((c, i) => {
      const a = c[row],
        b = outer[i][row]
      const f = track.at(from + ((to - from) * i) / count)
      const way = row ? 1 : -1
      // Rounded out into the slot.
      const bulge = 0.7 + noise(i * 0.31, row)
      const mid: Vertex = {
        x: (a.x + b.x) / 2 - f.right.x * way * 0.5 * bulge,
        y: (a.y + b.y) / 2 + bulge * 0.4,
        z: (a.z + b.z) / 2 - f.right.z * way * 0.5 * bulge,
        tint: [0.55, 0.72, 0.85],
        thin: 1,
      }
      return [bare(a), mid, b]
    })
    pieces(scene, lip, material, 180)
  }
}
