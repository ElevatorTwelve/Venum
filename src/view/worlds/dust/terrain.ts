/*
 * The mesa as meshes: the height field in tiles, the cliffs skinned in front of its steps and
 * the road cuts, and a coarse stand-in that only casts shadows.
 */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { blockSouth, blockWest, gorges, ground, inGorge, noise, risers, roads, step } from './ground.ts'
import { DRAGLINE, EXCAVATOR } from './places.ts'

/** Grid lines: `fine` metres apart over [a, b], coarser out to [from, to]. */
function lines(from: number, a: number, b: number, to: number, fine: number) {
  const list: number[] = []
  for (let v = from; v < to; ) {
    list.push(v)
    const away = v < a ? a - v : v > b ? v - b : 0
    v += Math.min(34, fine + away * 0.09)
  }
  list.push(to)
  return list
}

function geometry(position: number[], color: number[], index?: number[]) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  if (index) g.setIndex(index)
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}

const TILE = 56

export function terrain(scene: T.Scene, track: Track, material: T.Material) {
  const height = ground(track)
  const xs = lines(-800, -90, 830, 1500, 4.6),
    zs = lines(-1150, -700, 260, 850, 4.6)
  const h = xs.map(x => zs.map(z => height(x, z)))
  const chasms = gorges(track)
  for (let i = 0; i < xs.length - 1; i += TILE)
    for (let k = 0; k < zs.length - 1; k += TILE) {
      const wide = Math.min(TILE, xs.length - 1 - i),
        deep = Math.min(TILE, zs.length - 1 - k)
      const position: number[] = [],
        color: number[] = [],
        index: number[] = []
      for (let a = 0; a <= wide; a++)
        for (let b = 0; b <= deep; b++) {
          const x = xs[i + a],
            z = zs[k + b],
            y = h[i + a][k + b]
          position.push(x, y, z)
          // Shaded at the foot of what rises beside it.
          let over = 0
          for (const [da, db] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) {
            const near = h[i + a + da]?.[k + b + db]
            if (near !== undefined) over += Math.max(0, near - y)
          }
          const shade = 1 / (1 + over * 0.03)
          const patchy = 0.82 + 0.36 * noise(x / 31, z / 31)
          // The chasm under a jump is black, whatever the light does.
          const dark = 1 - 0.9 * Math.max(0, ...chasms.map(g => inGorge(g, x, z) * (1 - step(g.floor + 14, g.floor + 34, y))))
          color.push(shade * patchy * dark, shade * patchy * dark, shade * patchy * dark)
          if (a && b) {
            const p = (a - 1) * (deep + 1) + b - 1,
              q = a * (deep + 1) + b - 1
            index.push(p, p + 1, q, q, p + 1, q + 1)
          }
        }
      const mesh = new T.Mesh(geometry(position, color, index), material)
      // The proxy casts in its place.
      mesh.castShadow = false
      mesh.receiveShadow = true
      scene.add(mesh)
    }
  proxy(scene, height)
  cliffs(scene, track, material, height)
  return height
}

/** A coarse copy kept inside the real surface: it casts into the atlas and both cascades. */
function proxy(scene: T.Scene, height: (x: number, z: number) => number) {
  const CELL = 14
  const position: number[] = [],
    color: number[] = [],
    index: number[] = []
  const nx = Math.round((1300 + 600) / CELL),
    nz = Math.round((450 + 1000) / CELL)
  for (let i = 0; i <= nx; i++)
    for (let k = 0; k <= nz; k++) {
      const x = -600 + i * CELL,
        z = -1000 + k * CELL
      let low = height(x, z)
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) low = Math.min(low, height(x + (dx * CELL) / 2, z + (dz * CELL) / 2))
      position.push(x, low - 1.5, z)
      color.push(0, 0, 0)
      if (i && k) {
        const p = (i - 1) * (nz + 1) + k - 1,
          q = i * (nz + 1) + k - 1
        index.push(p, p + 1, q, q, p + 1, q + 1)
      }
    }
  const mesh = new T.Mesh(geometry(position, color, index), new T.MeshBasicMaterial({ vertexColors: true }))
  mesh.userData.shadowOnly = true
  scene.add(mesh)
}

/** A point of a cliff's foot line: where it is, which way it faces, and what it spans. */
type Spine = { x: number; z: number; out: T.Vector2; base: number; top: number; room?: boolean } | null

/** The beds of the sandstone, by height in the world: uneven, some proud and some cut back. */
function bedding() {
  const beds: { top: number; proud: number; tone: number }[] = []
  for (let y = -60, i = 0; y < 220; i++) {
    // From half a metre to ten times that.
    y += 0.6 * 10 ** (noise(i * 7.31, 3) ** 1.3)
    beds.push({ top: y, proud: noise(i * 3.17, 9), tone: noise(i * 5.77, 4) })
  }
  return beds
}

/**
 * Skin a cliff along a foot line: bed on bed of jointed blocks, buttresses and clefts, crisp
 * faces. It leans back a little and closes over its own top.
 */
function skin(scene: T.Scene, material: T.Material, spine: Spine[], apron = 0) {
  const beds = bedding()
  const bedAt = (y: number) => beds.findIndex(b => b.top > y)
  const CHUNK = 56
  let run = 0
  const along = spine.map((p, i) => {
    const q = spine[i - 1]
    if (p && q) run += Math.hypot(p.x - q.x, p.z - q.z)
    return run
  })
  for (let from = 0; from < spine.length - 1; from += CHUNK) {
    const part = spine.slice(from, from + CHUNK + 1)
    let lowest = Infinity,
      highest = -Infinity
    for (const p of part)
      if (p) {
        lowest = Math.min(lowest, p.base)
        highest = Math.max(highest, p.top)
      }
    if (lowest === Infinity) continue
    // Rows at each bed's foot, lip and head, so that ledges are sharp.
    const rows: { y: number; bed: number; lip: number }[] = []
    for (let b = Math.max(1, bedAt(lowest)); beds[b - 1] && beds[b - 1].top < highest; b++) {
      const low = beds[b - 1].top,
        high = beds[b].top
      rows.push({ y: low + 0.02, bed: b, lip: 0.35 }, { y: low + (high - low) * 0.22, bed: b, lip: 1 })
      if (high - low > 3.4) rows.push({ y: (low + high) / 2, bed: b, lip: 0.92 })
      rows.push({ y: high - 0.02, bed: b, lip: 0.8 })
    }
    const place = (i: number, row: (typeof rows)[number]) => {
      const p = part[i]!
      const s = along[from + i]
      const bed = beds[row.bed]
      const y = Math.min(p.top, Math.max(p.base, row.y))
      const high = (y - p.base) / Math.max(1, p.top - p.base)
      // Joints run through many beds at once and wander; buttresses run through all of them.
      const lift = Math.floor((y + 4 * noise(s / 23, 31)) / 13)
      const cell = Math.floor((s + 6 * noise(s / 11, y / 9) + lift * 5.3) / 9.5)
      const block = noise(cell * 1.7 + lift * 11.3, lift)
      const rib = 1 - Math.abs(2 * noise(s / 17, 5) - 1)
      const pier = step(0.55, 0.75, noise(s / 39, 21))
      const cleft = Math.max(0, noise(s / 9, 12) - 0.7) * 3.3
      // Fallen stone heaped at the foot, where there is room for it.
      const heap = (p.room ? apron : 0) * Math.max(0, 1 - high / 0.38) * (p.top - p.base) * (0.3 + 0.25 * noise(s / 13, 41))
      const out =
        row.lip * (0.3 + bed.proud * 1.5) + block * 1.5 + rib * rib * 2.8 + pier * (3.2 - high * 2) - cleft * 2.4 +
        (noise(s / 2.3, y / 1.7) - 0.5) * 1.5 + (noise(s / 6, y / 5) - 0.5) * 2 - high * 3.4 - 2.4 + heap
      const x = p.x + p.out.x * out,
        z = p.z + p.out.y * out
      const tone =
        (0.6 + 0.7 * bed.tone) * (0.86 + 0.28 * block) * (0.45 + 0.55 * step(0, 0.18, high)) * (1 - 0.35 * cleft) * (0.75 + 0.25 * row.lip)
      return { x, y: y + (noise(s / 9, row.bed * 3) - 0.5) * 0.8, z, tone }
    }
    const position: number[] = [],
      color: number[] = []
    /** Triangles with no area are left out: they would have no normal, and light would break on them. */
    const put = (...points: { x: number; y: number; z: number; tone: number }[]) => {
      for (let t = 0; t < points.length; t += 3) {
        const [a, b, c] = points.slice(t, t + 3)
        const ux = b.x - a.x,
          uy = b.y - a.y,
          uz = b.z - a.z,
          vx = c.x - a.x,
          vy = c.y - a.y,
          vz = c.z - a.z
        if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-4) continue
        for (const p of [a, b, c]) {
          position.push(p.x, p.y, p.z)
          color.push(p.tone, p.tone, p.tone)
        }
      }
    }
    for (let i = 0; i < part.length - 1; i++) {
      const a = part[i],
        b = part[i + 1]
      if (!a || !b) continue
      // Which way round faces the viewer depends on which way the line runs.
      const flip = (b.x - a.x) * a.out.y - (b.z - a.z) * a.out.x < 0
      const quad = (p: ReturnType<typeof place>, q: ReturnType<typeof place>, r: ReturnType<typeof place>, s: ReturnType<typeof place>) =>
        flip ? put(p, r, q, q, r, s) : put(p, q, r, q, s, r)
      let low = [place(i, rows[0]), place(i + 1, rows[0])]
      for (let r = 1; r < rows.length; r++) {
        const next = [place(i, rows[r]), place(i + 1, rows[r])]
        if (next[0].y - low[0].y > 0.01 || next[1].y - low[1].y > 0.01) quad(low[0], low[1], next[0], next[1])
        low = next
      }
      // Over the top and back into the ground behind.
      const crown = (p: Spine, at: ReturnType<typeof place>) => ({
        x: p!.x - p!.out.x * 7,
        y: p!.top - 0.4,
        z: p!.z - p!.out.y * 7,
        tone: at.tone,
      })
      quad(low[0], low[1], crown(a, low[0]), crown(b, low[1]))
      // Close the ends where the wall stops, so that it is never seen as a sheet.
      for (const [edge, p, at] of [[!spine[from + i - 1], a, i], [!spine[from + i + 2], b, i + 1]] as const) {
        if (!edge) continue
        for (let r = 1; r < rows.length; r++) {
          const u = place(at, rows[r - 1]),
            v = place(at, rows[r])
          const back = (w: typeof u) => ({ x: p.x - p.out.x * 7, y: w.y, z: p.z - p.out.y * 7, tone: w.tone })
          if ((at === i) !== flip) put(u, v, back(u), v, back(v), back(u))
          else put(u, back(u), v, v, back(u), back(v))
        }
      }
    }
    if (!position.length) continue
    const mesh = new T.Mesh(geometry(position, color), material)
    mesh.userData.atlasOnly = true
    mesh.receiveShadow = true
    scene.add(mesh)
  }
}

const SAMPLE = 2.1

function cliffs(scene: T.Scene, track: Track, material: T.Material, height: (x: number, z: number) => number) {
  const near = roads(track)
  /** Whether a road is within `reach` of a point, at a height the wall would cross. */
  const taken = (x: number, z: number, reach: number, base: number, top: number) => {
    let hit = false
    near(x, z, reach, (_, _d, y) => {
      if (y > base - 3 && y < top + 8) hit = true
    })
    return hit
  }
  /** A wall along a step of the land: `at` gives the foot line, `out` faces the low side. */
  const riser = (from: number, to: number, at: (v: number) => [number, number], out: T.Vector2) => {
    const spine: Spine[] = []
    for (let v = from; v <= to; v += SAMPLE) {
      const [x, z] = at(v)
      const base = height(x + out.x * 7, z + out.y * 7) - 2
      const top = height(x - out.x * 9, z - out.y * 9) + 0.6 + 4 * (noise(x / 21, z / 21) - 0.4) + 2.5 * Math.max(0, noise(x / 5, z / 5) - 0.6)
      spine.push(
        top - base < 6 || taken(x, z, 15, base, top) ? null : { x: x + out.x * 2.2, z: z + out.y * 2.2, out, base, top, room: !taken(x, z, 30, base, top) },
      )
    }
    skin(scene, material, spine, 1)
  }
  const south = new T.Vector2(0, 1),
    west = new T.Vector2(-1, 0)
  for (const [i, edge] of risers.entries()) riser(-190, i === 2 ? 860 : 425, x => [x, edge(x)], south)
  riser(-645, -322, z => [blockWest(z), z], west)
  riser(440, 690, x => [x, blockSouth(x)], south)

  // The pads of the giants stand on their own cliffs.
  for (const giant of [EXCAVATOR, DRAGLINE]) {
    const spine: Spine[] = []
    const around = Math.ceil((Math.PI * 2 * giant.pad) / SAMPLE)
    for (let i = 0; i <= around; i++) {
      const out = new T.Vector2(Math.cos((i / around) * Math.PI * 2), Math.sin((i / around) * Math.PI * 2))
      // Where the land's own edge wobbles to on this bearing.
      let r = giant.pad + 4.5
      for (let k = 0; k < 4; k++) r = giant.pad + 4.5 - 26 * (noise((giant.x + out.x * r) / 38, (giant.z + out.y * r) / 38) - 0.5)
      const x = giant.x + out.x * r,
        z = giant.z + out.y * r
      const base = height(x + out.x * 9, z + out.y * 9) - 2
      const top = height(x - out.x * 10, z - out.y * 10) + 0.6
      spine.push(
        top - base < 6 || taken(x, z, 8, base, top) ? null : { x: x + out.x * 2.2, z: z + out.y * 2.2, out, base, top, room: !taken(x, z, 30, base, top) },
      )
    }
    skin(scene, material, spine, 1)
  }

  // The road cuts: wherever the land stands over a road, a wall faces it.
  const cut = (from: number, to: number, branch: number, half: number) => {
    for (const side of [-1, 1]) {
      const spine: Spine[] = []
      for (let d = from; d < to; d += SAMPLE) {
        const f = track.at(d, undefined, branch)
        const out = new T.Vector2(f.right.x, f.right.z).normalize().multiplyScalar(side)
        const gap = branch < 0 ? half + 8.6 : half + 4.6
        const x = f.pos.x + out.x * gap,
          z = f.pos.z + out.y * gap
        const top = height(f.pos.x + out.x * (gap + 9), f.pos.z + out.y * (gap + 9)) + 0.5
        const edge = f.point(side * half, 0).y
        const base = edge - 2.4
        // Not where it would stand in another road: a fork's mouth, or a hairpin's other side.
        let crosses = false
        near(x - out.x * 2.5, z - out.y * 2.5, 3, (_, _d, y) => {
          if (Math.abs(y - edge) < 14) crosses = true
        })
        spine.push(top - edge < 6 || f.up.y < 0.6 || track.inGap(d, branch) || crosses ? null : { x, z, out: out.clone().negate(), base, top })
      }
      skin(scene, material, spine)
    }
  }
  cut(0, track.length, -1, track.route.halfWidth)
  track.branches.forEach((b, i) => cut(b.from + 2, b.to - 2, i, b.halfWidth))

  // Below the benches that stand high over the basin, the drop is faced too.
  for (const side of [-1, 1]) {
    const spine: Spine[] = []
    for (let d = 0; d < track.length; d += SAMPLE) {
      const f = track.at(d)
      const out = new T.Vector2(f.right.x, f.right.z).normalize().multiplyScalar(side)
      const gap = track.route.halfWidth + 6.4
      const x = f.pos.x + out.x * gap,
        z = f.pos.z + out.y * gap
      const base = height(f.pos.x + out.x * (gap + 13), f.pos.z + out.y * (gap + 13)) - 1.5
      const top = f.point(side * track.route.halfWidth, 0).y - 1.5
      spine.push(top - base < 7 || f.up.y < 0.6 || track.inGap(d) || taken(x, z, 9, base, top) ? null : { x, z, out, base, top })
    }
    skin(scene, material, spine)
  }
}


