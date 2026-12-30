/*
 * The ice sheet: a height field that lies just under the deck along the open shelf, banks up
 * beyond the rails, falls away into crevasses where the road crosses on trestles and runs out
 * flat to the horizon with wind ridges and cracks.
 */
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Track } from '../../../race/track.ts'
import { fbm, noise, smooth } from './noise.ts'
import { CROSSINGS } from './places.ts'

/** Metres past which the road no longer shapes the ice. */
const REACH = 230
const CELL = 64

/** A point of the road: `nx, nz` its right in the ground plane and `slope` the deck's bank. */
type Sample = { x: number; y: number; z: number; share: number; nx: number; nz: number; slope: number }

export class Ice {
  private cells = new Map<string, Sample[]>()
  readonly level: number
  /** Level ground kept free under something large. */
  private flats: { x: number; z: number; r: number; y: number }[] = []

  constructor(track: Track, level: number) {
    this.level = level
    for (let d = 0; d < track.length; d += 6) {
      const f = track.at(d)
      const key = `${Math.floor(f.pos.x / CELL)},${Math.floor(f.pos.z / CELL)}`
      let list = this.cells.get(key)
      if (!list) this.cells.set(key, (list = []))
      const flat = Math.hypot(f.right.x, f.right.z) || 1
      list.push({
        x: f.pos.x,
        y: f.pos.y,
        z: f.pos.z,
        share: d / track.length,
        nx: f.right.x / flat,
        nz: f.right.z / flat,
        slope: f.right.y / flat,
      })
    }
  }

  flatten(x: number, z: number, r: number, y: number) {
    this.flats.push({ x, z, r, y })
  }

  /** Distance to the road in the ground plane, its height there, and the ceiling it puts on the ice. */
  near(x: number, z: number) {
    let best = REACH,
      road = this.level,
      share = 0,
      ceiling = Infinity,
      weight = 0,
      sum = 0
    const span = Math.ceil(REACH / CELL)
    const cx = Math.floor(x / CELL),
      cz = Math.floor(z / CELL)
    for (let i = cx - span; i <= cx + span; i++)
      for (let j = cz - span; j <= cz + span; j++) {
        const list = this.cells.get(`${i},${j}`)
        if (!list) continue
        for (const s of list) {
          const d = Math.hypot(s.x - x, s.z - z)
          if (d >= REACH) continue
          if (d < best) {
            best = d
            road = s.y
            share = s.share
          }
          const lateral = Math.max(-20, Math.min(20, (x - s.x) * s.nx + (z - s.z) * s.nz))
          const deck = s.y + s.slope * lateral
          // Under any road that passes here the heated deck has cut its trench; outside it the
          // snow may stand almost as high as the deck.
          ceiling = Math.min(ceiling, deck - 8 + smooth(13.5, 19, d) * 7.2 + Math.max(0, d - 19) * 0.5)
          const w = 1 / (d * d + 400) ** 2
          weight += w
          sum += deck * w
        }
      }
    return { away: best, road: weight ? sum / weight : road, share, ceiling }
  }

  height(x: number, z: number) {
    const { away, road, share, ceiling } = this.near(x, z)
    const level = this.level
    const rough = fbm(x / 70, z / 70) - 0.5
    // The open sheet: long wind ridges and narrow cracks.
    const ridge = 1 - Math.abs(2 * noise(x / 190 + fbm(x / 300, z / 300) * 2, z / 80) - 1)
    const crack = smooth(0.06, 0.0, Math.abs(noise(x / 46 + rough * 1.4, z / 130) - 0.5))
    let far = level + 4 + ridge ** 3 * 20 + rough * 14 - crack * 16
    // Along the road it rises to meet the deck, with banks of drifted snow beyond the rails.
    const bank = smooth(18, 34, away) * (1 - smooth(46, 90, away))
    let shelf = road - 2 + bank * (1 + fbm(x / 23, z / 23) * 9) + rough * 6 * smooth(20, 50, away) - crack * 9 * smooth(30, 60, away)
    // Where a crevasse crosses, the banks drop so that its lips show past the rail.
    let gap = 0
    for (const c of CROSSINGS) gap = Math.max(gap, smooth(0.028, 0.012, Math.abs(share - c)))
    shelf += (road - 1.8 - shelf) * gap * (1 - smooth(90, 160, away))
    let y = shelf + (far - shelf) * smooth(60, 200, away)
    y = Math.min(y, ceiling)
    for (const f of this.flats) {
      const d = Math.hypot(x - f.x, z - f.z)
      if (d < f.r * 1.8) y += (Math.min(y, f.y) - y) * (1 - smooth(f.r, f.r * 1.8, d))
    }
    return Math.max(level - 14, y)
  }

  /** The field as tiles, fine near the road, each with a skirt against cracks between them. */
  build(
    scene: T.Object3D,
    material: T.Material,
    [x0, x1, z0, z1]: [number, number, number, number],
    /** Ground that is left open. */
    open: (x: number, z: number) => boolean,
  ) {
    const SIZE = 480
    const add = (geometry: T.BufferGeometry) => {
      geometry.computeBoundingSphere()
      const mesh = new T.Mesh(geometry, material)
      mesh.receiveShadow = true
      mesh.userData.atlasOnly = true
      scene.add(mesh)
    }
    /** What lies beyond the road is one mesh a quarter of the field. */
    const beyond: T.BufferGeometry[][] = [[], [], [], []]
    const tile = (x: number, z: number, size: number, cells: number) => {
      const n = cells + 1
      const step = size / cells
      const heights = new Float32Array((n + 2) * (n + 2))
      for (let j = -1; j <= n; j++)
        for (let i = -1; i <= n; i++) heights[(j + 1) * (n + 2) + i + 1] = this.height(x + i * step, z + j * step)
      const h = (i: number, j: number) => heights[(j + 1) * (n + 2) + i + 1]
      const position: number[] = [],
        normal: number[] = [],
        uv: number[] = [],
        color: number[] = [],
        index: number[] = []
      const v = new T.Vector3()
      const push = (i: number, j: number, drop: number) => {
        const y = h(i, j)
        position.push(x + i * step, y - drop, z + j * step)
        v.set(h(i - 1, j) - h(i + 1, j), 2 * step, h(i, j - 1) - h(i, j + 1)).normalize()
        normal.push(v.x, v.y, v.z)
        uv.push((x + i * step) / 9, -(z + j * step) / 9)
        // Steep faces show their blue ice; hollows are darker than crests.
        const steep = smooth(0.88, 0.55, v.y)
        const deep = smooth(this.level + 30, this.level - 4, y)
        const shade = (0.8 + 0.2 * noise((x + i * step) / 37, (z + j * step) / 37)) * (1 - 0.5 * deep)
        color.push((0.96 - 0.4 * steep) * shade, (0.98 - 0.3 * steep) * shade, (1 - 0.18 * steep) * shade)
        return position.length / 3 - 1
      }
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) push(i, j, 0)
      for (let j = 0; j < cells; j++)
        for (let i = 0; i < cells; i++) {
          const a = j * n + i
          if (open(x + (i + 0.5) * step, z + (j + 0.5) * step)) continue
          index.push(a, a + n, a + n + 1, a, a + n + 1, a + 1)
        }
      const edge = (cells_: [number, number][]) => {
        let last: [number, number] | undefined
        for (const [i, j] of cells_) {
          const top = j * n + i
          const under = push(i, j, step * 1.5 + 2)
          if (last && !open(x + i * step, z + j * step)) index.push(last[0], under, last[1], last[0], top, under)
          last = [top, under]
        }
      }
      const run = Array.from({ length: n }, (_, i) => i)
      edge(run.map(i => [i, 0]))
      edge(run.map(i => [cells, i]))
      edge(run.map(i => [cells - i, cells]))
      edge(run.map(i => [0, cells - i]))
      const geometry = new T.BufferGeometry()
      geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
      geometry.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
      geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
      geometry.setAttribute('color', new T.Float32BufferAttribute(color, 3))
      geometry.setIndex(index)
      return geometry
    }
    for (let z = z0; z < z1; z += SIZE)
      for (let x = x0; x < x1; x += SIZE) {
        const middle = this.near(x + SIZE / 2, z + SIZE / 2)
        if (middle.away > SIZE * 0.72) {
          beyond[(x > (x0 + x1) / 2 ? 1 : 0) + (z > (z0 + z1) / 2 ? 2 : 0)].push(tile(x, z, SIZE, 12))
          continue
        }
        for (const dz of [0, SIZE / 2])
          for (const dx of [0, SIZE / 2]) {
            const close = this.near(x + dx + SIZE / 4, z + dz + SIZE / 4).away < SIZE / 3
            add(tile(x + dx, z + dz, SIZE / 2, close ? 21 : 7))
          }
      }
    for (const list of beyond) {
      if (!list.length) continue
      add(mergeGeometries(list)!)
      for (const part of list) part.dispose()
    }
  }
}
