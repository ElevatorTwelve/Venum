/*
 * The great forms of the shell, built as stacks of broken plates: canyon walls, the faces of the
 * crevasses, pressure ridges and the range on the horizon. Every plate tilts the same way, is
 * thick, has a crushed chamfer along its top edge and snow only on what faces up, so that each
 * form reads as layered ice with a lit side and a dark one. Each station stands on the ground it
 * was given, so nothing floats.
 */
import * as T from 'three'
import { randomSource } from '../../../util.ts'

/** A place along a form: where its face stands, which way it looks, and how high it rises. */
export type Station = {
  x: number
  z: number
  outX: number
  outZ: number
  foot: number
  top: number
  /** How far the back sheet runs out on its way to the ground, 26 m unless a road passes behind. */
  back?: number
}

export type Plates = {
  /** Thickness of a layer and length of a plate, metres. */
  thick: number
  length: number
  /** How far the plates reach back, how ragged the face is, and how much each layer steps back. */
  depth: number
  ledge: number
  setback: number
  /** Light from below, 0..1 at height `y` above the station's foot. */
  glow?: (y: number, station: Station) => number
  /** How much light the form's faces hold, 1 as the walls by the road. */
  tone?: number
  /** A sheet from the top back down to the ground behind. */
  back?: boolean
}

/** The one dip every plate on the moon shares. */
const DIP = Math.tan((9 * Math.PI) / 180)

/** Light on the far side of the planet, for the low setting's vertex colours. */
const SUN = new T.Vector3(0.68, 0.42, -1).normalize()

export class Forms {
  private position: number[] = []
  private normal: number[] = []
  private ground: number[] = []
  private color: number[] = []
  private random = randomSource(4711)

  private triangle(points: T.Vector3[], snow: number, glows: number[], shade: number[]) {
    const [a, b, c] = points
    const n = new T.Vector3().subVectors(b, a).cross(new T.Vector3().subVectors(c, a))
    if (n.lengthSq() < 1e-6) return
    n.normalize()
    const lit = 0.28 + 0.85 * Math.max(0, n.dot(SUN))
    points.forEach((p, i) => {
      this.position.push(p.x, p.y, p.z)
      this.normal.push(n.x, n.y, n.z)
      const g = glows[i]
      this.ground.push(snow, g, shade[i])
      const k = lit * shade[i] * (0.6 + 0.5 * snow)
      this.color.push(0.25 * k + 0.047 + g * g * 0.005, 0.3 * k + 0.058 + g * g * 0.12, 0.37 * k + 0.075 + g * g * 0.16)
    })
  }

  /** Two triangles over a b c d, going round counter-clockwise seen from outside. */
  private quad(p: T.Vector3[], snow: number, g: number[], shade: number[]) {
    this.triangle([p[0], p[1], p[2]], snow, [g[0], g[1], g[2]], [shade[0], shade[1], shade[2]])
    this.triangle([p[0], p[2], p[3]], snow, [g[0], g[2], g[3]], [shade[0], shade[2], shade[3]])
  }

  /** Stack plates along a run of stations, listed so that the face looks `out` on their right. */
  add(run: Station[], spec: Plates) {
    if (run.length < 2) return
    const { random } = this
    const at: number[] = [0]
    for (let i = 1; i < run.length; i++)
      at.push(at[i - 1] + Math.hypot(run[i].x - run[i - 1].x, run[i].z - run[i - 1].z))
    const total = at[at.length - 1]
    /** The station interpolated `s` metres along the run. */
    const sample = (s: number): Station => {
      let i = 1
      while (i < run.length - 1 && at[i] < s) i++
      const t = Math.min(1, Math.max(0, (s - at[i - 1]) / Math.max(1e-6, at[i] - at[i - 1])))
      const a = run[i - 1],
        b = run[i]
      const mix = (k: Exclude<keyof Station, 'back'>) => a[k] + (b[k] - a[k]) * t
      const out = Math.hypot(mix('outX'), mix('outZ')) || 1
      return { x: mix('x'), z: mix('z'), outX: mix('outX') / out, outZ: mix('outZ') / out, foot: mix('foot'), top: mix('top') }
    }
    // Which way round the run goes decides the winding.
    const a = run[0],
      b = run[1]
    const flip = (b.x - a.x) * a.outZ - (b.z - a.z) * a.outX < 0
    const quad = (p: T.Vector3[], snow: number, g: number[], shade: number[]) =>
      flip
        ? this.quad([p[3], p[2], p[1], p[0]], snow, [g[3], g[2], g[1], g[0]], [shade[3], shade[2], shade[1], shade[0]])
        : this.quad(p, snow, g, shade)

    let highest = 0
    for (const s of run) highest = Math.max(highest, s.top - s.foot)
    const tone = spec.tone ?? 1
    // Layers of uneven thickness, so that no two courses match.
    const beds = [0]
    while (beds[beds.length - 1] < highest) beds.push(beds[beds.length - 1] + spec.thick * (0.5 + random() * random() * 1.6))
    for (let k = 0; k < beds.length - 1; k++) {
      const thick = beds[k + 1] - beds[k]
      let s = -random() * spec.length * 0.6
      while (s < total) {
        const length = spec.length * (0.3 + random() * random() * 2.1)
        const from = Math.max(0, s),
          to = Math.min(total, s + length - 0.3 - random() * random() * 3.5)
        s += length
        if (to - from < 2.5) continue
        const push = (random() - 0.5) * 2 * spec.ledge - k * spec.setback
        const rise = random() * thick * 0.3
        const lean = DIP + (random() - 0.5) * 0.12
        // The broken ends run askew, the face folds, and the edge is not true.
        const slant = [(random() - 0.5) * thick * 1.4, (random() - 0.5) * thick * 1.4]
        const fold = (random() - 0.5) * spec.ledge * 1.5,
          over = (random() - 0.65) * spec.ledge * 1.2
        const steps = Math.max(1, Math.round((to - from) / 9))
        let before: { p: T.Vector3[]; g: number[]; shade: number[] } | undefined
        for (let i = 0; i <= steps; i++) {
          const u = from + ((to - from) * i) / steps
          const here = sample(u)
          const low = here.foot + beds[k] + lean * (u - (from + to) / 2) + rise
          let high = low + thick * (0.88 + random() * 0.24)
          // The top layers break off along the form's crest.
          high = Math.min(high, here.top + (random() - 0.5) * thick * 0.7)
          const bottom = k ? Math.min(high - 0.8, low - thick * 0.22) : here.foot - 2
          if (high - bottom < 0.9) {
            before = undefined
            continue
          }
          const face = push + (random() - 0.5) * spec.ledge * 0.8
          const bevel = Math.min(1.1, (high - bottom) * (0.1 + random() * 0.22))
          const askew = i === 0 ? slant[0] : i === steps ? slant[1] : 0
          const way = sample(u + 0.5)
          const back_ = sample(u - 0.5)
          const tx = way.x - back_.x,
            tz = way.z - back_.z
          const t = Math.hypot(tx, tz) || 1
          const point = (n: number, y: number, along = 0) =>
            new T.Vector3(here.x + here.outX * n + (tx / t) * along, y, here.z + here.outZ * n + (tz / t) * along)
          const middle = bottom + (high - bevel - bottom) * (0.35 + random() * 0.35)
          // Back low, front low, the fold, front high, chamfer, back high.
          const p = [
            point(face - spec.depth, bottom),
            point(face - 0.6, bottom, -askew * 0.5),
            point(face + fold, middle),
            point(face + over, high - bevel, askew * 0.5),
            point(face + over - bevel, high, askew * 0.5),
            point(face - spec.depth, high + 0.3),
          ]
          const g = p.map(q => spec.glow?.(q.y - here.foot, here) ?? 0)
          // Dark under each plate, pale where the edge has crushed.
          const shade = [0.45, 0.5, 0.85, 1, 1.4, 0.9].map(v => v * tone)
          const now = { p, g, shade }
          if (before) {
            const o = before
            const band = (i0: number, i1: number, snow: number) =>
              quad([o.p[i0], p[i0], p[i1], o.p[i1]], snow, [o.g[i0], g[i0], g[i1], o.g[i1]], [o.shade[i0], shade[i0], shade[i1], o.shade[i1]])
            band(0, 1, 0)
            band(1, 2, 0)
            band(2, 3, 0)
            band(3, 4, 0.5)
            band(4, 5, 0.9)
          }
          // The broken ends.
          const cap = (reverse: boolean) => {
            const fan = reverse ? [1, 2, 3, 4, 5, 0] : [0, 5, 4, 3, 2, 1]
            for (let j = 1; j < 5; j += 2)
              quad([p[fan[0]], p[fan[j]], p[fan[j + 1]], p[fan[Math.min(5, j + 2)]]], 0.08, [g[fan[0]], g[fan[j]], g[fan[j + 1]], g[fan[Math.min(5, j + 2)]]], [0.7 * tone, 0.7 * tone, 0.7 * tone, 0.7 * tone])
          }
          if (!before) cap(false)
          if (i === steps) cap(true)
          before = now
        }
      }
    }
    if (!spec.back) return
    for (let i = 1; i < run.length; i++) {
      const [o, p] = [run[i - 1], run[i]]
      const point = (s: Station, n: number, y: number) => new T.Vector3(s.x + s.outX * n, y, s.z + s.outZ * n)
      const inset = spec.depth * 0.75 + beds.length * spec.setback
      quad(
        [
          point(o, -inset, o.top - 1),
          point(p, -inset, p.top - 1),
          point(p, -inset - (p.back ?? 26), p.foot - 8),
          point(o, -inset - (o.back ?? 26), o.foot - 8),
        ].reverse(),
        0.75,
        [0, 0, 0, 0],
        [0.7 * tone, 0.7 * tone, 0.5 * tone, 0.5 * tone],
      )
    }
  }

  /** One mesh over everything added within each `tile` metres, so that it is culled in parts. */
  build(scene: T.Scene, material: T.Material, tile = 320) {
    const cells = new Map<string, number[]>()
    for (let i = 0; i < this.position.length; i += 9) {
      const key = Math.floor(this.position[i] / tile) + ' ' + Math.floor(this.position[i + 2] / tile)
      let list = cells.get(key)
      if (!list) cells.set(key, (list = []))
      list.push(i)
    }
    for (const list of cells.values()) {
      const geometry = new T.BufferGeometry()
      for (const [name, data] of [
        ['position', this.position],
        ['normal', this.normal],
        ['ground', this.ground],
        ['color', this.color],
      ] as const) {
        const out = new Float32Array(list.length * 9)
        list.forEach((from, k) => {
          for (let j = 0; j < 9; j++) out[k * 9 + j] = data[from + j]
        })
        geometry.setAttribute(name, new T.BufferAttribute(out, 3))
      }
      geometry.setAttribute('uv', new T.BufferAttribute(new Float32Array(list.length * 6), 2))
      const mesh = new T.Mesh(geometry, material)
      mesh.receiveShadow = true
      scene.add(mesh)
    }
  }
}
