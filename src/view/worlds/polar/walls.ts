/*
 * Glacier walls, each canyon one unbroken sweep along the road with a character of its own.
 */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import type { Clearance } from '../../layout.ts'
import { fbm, noise, ridged, smooth } from './noise.ts'
import { CANYONS, type Kind } from './places.ts'
import { pieces, TUBE, type Vertex } from './sweep.ts'

type Shape = {
  /** Metres from the edge of the road to the foot of the face. */
  gap: number
  /** Crest over the deck at metres `s` along the canyon. */
  crest: (s: number, seed: number) => number
  /** Depth of the fluted columns, and of the broken blocks. */
  flute: number
  blocks: number
  /** How far the face leans away per metre of height; negative hangs over the road. */
  lean: number
  /** Tint of the recesses. */
  blue: [number, number, number]
  /** How much black rock breaks through, 0 to 1. */
  rock: number
  /** Metres over the deck of the tubes frozen into the face; 0 is no second one. */
  tubes: [number, number]
  /** Metres from its start over which the crest climbs, 38 unless set. */
  rise?: number
}

/** The canyons with their tubes, for the lamps that carry their light on to the road. */
export const tubes = () => CANYONS.map(c => ({ ...c, gap: SHAPES[c.kind].gap, tubes: SHAPES[c.kind].tubes }))

const SHAPES: Record<Kind, Shape> = {
  slot: { gap: 9, crest: (s, k) => 34 + 34 * noise(s / 57, k) + 9 * noise(s / 13, k + 7), flute: 5.5, blocks: 2.4, lean: 0.06, blue: [0.5, 0.66, 0.95], tubes: [2.4, 14], rock: 0.6, rise: 150 },
  cliff: { gap: 12, crest: (s, k) => 46 + 24 * noise(s / 83, k) + 6 * noise(s / 11, k + 7), flute: 7, blocks: 2, lean: 0.12, blue: [0.5, 0.66, 0.95], tubes: [3, 19], rock: 0.8 },
  blocks: { gap: 11, crest: (s, k) => 6 + 26 * Math.floor(noise(s / 17, k) * 4) / 3 + 3 * noise(s / 6, k + 7), flute: 2, blocks: 7, lean: 0.3, blue: [0.5, 0.66, 0.95], tubes: [2.2, 0], rock: 0.9 },
  cut: { gap: 8.5, crest: (s, k) => 25 + 5 * noise(s / 120, k), flute: 1.4, blocks: 0.6, lean: -0.04, blue: [0.5, 0.66, 0.95], tubes: [5, 13], rock: 0 },
  rim: { gap: 10, crest: (s, k) => 7 + 17 * ridged(s / 23, k) ** 2 + 5 * noise(s / 7, k + 7), flute: 3.5, blocks: 3.5, lean: 0.35, blue: [0.5, 0.66, 0.95], tubes: [2.6, 0], rock: 0.7 },
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const DOWN = 22
const ROWS = 30
/** Metres between the columns of a face, near enough the size of its smallest break. */
const COLUMN = 1.3

/** Flat steps with short sharp risers: faces that broke off whole, not rounded lumps. */
const terrace = (n: number) => Math.floor(n) + smooth(0.72, 1, n - Math.floor(n))

/** One side of one canyon, as columns a metre apart. */
function face(track: Track, clear: Clearance, from: number, to: number, kind: Kind, side: -1 | 1, seed: number) {
  const shape = SHAPES[kind]
  const length = to - from
  const count = Math.ceil(length / COLUMN)
  const width = track.route.halfWidth
  const at = new T.Vector3()
  /** How far each column must stand back so that no road passes through it. */
  const back = Array.from({ length: count + 1 }, (_, i) => {
    const f = track.at(from + (i / count) * length)
    const right = new T.Vector3(f.right.x, 0, f.right.z).normalize()
    let push = 0
    const fouls = () => {
      for (const deep of [-4, 6, 16]) {
        at.copy(f.pos).addScaledVector(right, side * (width + shape.gap + push + deep))
        if (clear.hits(at.x, at.z, 1.5, f.pos.y - 14, f.pos.y + 60)) return true
      }
      return false
    }
    while (push < 36 && fouls()) push += 3
    return push
  })
  const span = Math.round(12 / COLUMN)
  const near = (i: number) => Math.max(...back.slice(Math.max(0, i - span), i + span + 1))
  const reach = back.map((_, i) => near(i))
  const stands = reach.map((_, i) => {
    const part = reach.slice(Math.max(0, i - span / 2), i + span / 2 + 1)
    return part.reduce((a, b) => a + b, 0) / part.length
  })

  const columns: Vertex[][] = []
  // One overhang and one collapsed bay a canyon, at their own places.
  const hang = length * (0.28 + 0.2 * noise(seed, 3)),
    fall = length * (0.66 + 0.12 * noise(seed, 9))
  for (let i = 0; i <= count; i++) {
    const s = (i / count) * length
    const f = track.at(from + s)
    const right = new T.Vector3(f.right.x, 0, f.right.z).normalize().multiplyScalar(side)
    // The ends sink into the ground and draw away: there is never a cut face to see.
    const taper = smooth(0, shape.rise ?? 38, s) * smooth(0, 38, length - s)
    const bay = 1 - 0.72 * Math.max(0, 1 - ((s - fall) / 16) ** 2)
    const crest = Math.max(0.5, shape.crest(s, seed) * bay * taper)
    const lane = width + shape.gap + stands[i] + 2.5 * (fbm(s / 41, seed + 4) - 0.5) + (1 - taper) ** 2 * 16
    const over = Math.max(0, 1 - ((s - hang) / 24) ** 2) * (kind === 'slot' || kind === 'cliff' ? 1 : 0.3)
    const column: Vertex[] = []
    const point = (out: number, up: number, tint: [number, number, number], thin = 0) => {
      column.push({
        x: f.pos.x + right.x * (lane + out),
        y: f.pos.y + up,
        z: f.pos.z + right.z * (lane + out),
        tint,
        thin,
        tube: [TUBE + up, TUBE + shape.tubes[0], shape.tubes[1] ? TUBE + shape.tubes[1] : 0],
      })
    }
    let last = 0
    for (let j = 0; j <= ROWS; j++) {
      // Rows crowd where the road can see them.
      const t = j / ROWS
      const z = j === 0 ? -DOWN : mix(-3, crest, ((j - 1) / (ROWS - 1)) ** 1.25)
      const high = Math.max(0, z) / Math.max(crest, 8)
      // Deep flutes, finer ones on them, plates that have fallen away and the grain of the face.
      const flute = ridged(s / 8.5 + noise(z / 30, seed) * 0.8, seed + z / 46) ** 2
      const rib = ridged(s / 2.7 + noise(z / 9, seed + 5) * 1.6, seed + z / 17)
      const plate = terrace(noise(s / 5.5 + seed + z / 17, z / 6.5) * 4) / 4 - 0.5
      const chip = terrace(noise(s / 2.4 - seed, z / 2.2 + s / 9) * 3) / 3 - 0.5
      const grain = noise(s / 1.3 + seed, z / 1.3) - 0.5
      const step = (z / 13 + noise(s / 30, seed + 2) * 1.7 + 10) % 1
      const shelf = smooth(0.45, 0.85, step) * smooth(1, 0.85, step)
      // Black rock in ribs that climb the face, and a ragged footing of it at the road.
      const stone = shape.rock * Math.max(
        smooth(0.56, 0.68, noise(s / 31 + seed * 3, z / 55) + 0.22 * (noise(s / 7, z / 8 + seed) - 0.5)),
        smooth(2.5, -1, z - 7 * noise(s / 13, seed + 8)),
      )
      let out =
        -shape.flute * flute - 1.1 * rib - shape.blocks * plate - 1.5 * chip - 0.5 * grain + 2.2 * shelf +
        shape.lean * Math.max(0, z) - over * 6 * smooth(0.45, 0.95, high) - stone * (1.6 + 2 * chip + plate) * (1 - 0.6 * high)
      // Nothing comes nearer than the rail's back.
      out = Math.max(out, -lane + width + 4.5)
      last = out
      // Dark in the foot, paler to the crest, clear blue deep in the flutes.
      const value = (0.55 + 0.45 * smooth(0, 1, high)) * (0.75 + 0.5 * noise(s / 29 + 7, z / 19 + seed))
      const hollow = Math.max(0, 1 - flute * 2.2) * (1 - stone)
      const tint: [number, number, number] = [
        value * mix(1, shape.blue[0], hollow),
        value * mix(1, shape.blue[1], hollow),
        value * mix(1, shape.blue[2], hollow),
      ]
      point(out, z, tint, stone > 0.05 ? -stone * taper : taper * (smooth(0.82, 1, t) * 0.9 + rib ** 4 * 0.4 * high))
    }
    // The lip of packed snow, the shelf behind it and the blind back.
    point(last - 0.9, crest + 0.7, [0.7, 0.78, 0.86], taper)
    point(last + 1.5, crest + 1.9, [0.62, 0.68, 0.76], 0.4 * taper)
    point(last + 8 + 6 * noise(s / 15, seed), crest * 0.94, [0.5, 0.56, 0.64])
    point(last + 16, crest * 0.55, [0.3, 0.36, 0.44])
    point(last + 26, -DOWN, [0.16, 0.2, 0.26])
    columns.push(column)
  }
  return columns
}

/** Every canyon's walls. */
export function walls(scene: T.Object3D, track: Track, clear: Clearance, material: T.Material) {
  for (const [i, canyon] of CANYONS.entries())
    for (const side of canyon.sides) {
      const columns = face(track, clear, canyon.from * track.length, canyon.to * track.length, canyon.kind, side, 11 + i * 17 + side * 5)
      pieces(scene, columns, material, 100, 1.15, 138)
    }
}
