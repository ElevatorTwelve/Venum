/*
 * The distance: a crown of black nunataks a kilometre and more out, black shapes against the
 * band at the horizon, and the Horn among them.
 */
import * as T from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Track } from '../../../race/track.ts'
import type { Clearance } from '../../layout.ts'
import { inSlot, type Slot } from './crevasse.ts'
import { noise, ridged, smooth } from './noise.ts'
import { HORN, inCanyon, inGallery } from './places.ts'
import type { Ice } from './terrain.ts'
import { theme } from './theme.ts'

/** Metres out, peaks of the ring, their height and half width. */
const RINGS = [
  { far: 1150, count: 17, tall: 85, wide: 190 },
  { far: 1750, count: 19, tall: 250, wide: 260 },
  { far: 2600, count: 15, tall: 430, wide: 420 },
]

type Form = {
  /** Metres to the summit and to the foot of a mean arête. */
  tall: number
  wide: number
  /** Heading of the long arête. */
  turn: number
  seed: number
  /** Arêtes, columns round the compass and rings from summit to foot. */
  ribs: number
  round: number
  rings: number
  /** How long the two ridge arêtes are against the others. */
  long: number
}

/**
 * One mountain: a summit, arêtes running down from it, concave faces between them cut by
 * couloirs, and ledges. Snow is worked out here, where the ground can hold it (slopes, ledges
 * and the floors of couloirs), and carried to the material as `thin` below -1.
 */
function mountain(at: T.Vector3, { tall, wide, turn, seed, ribs, round, rings, long }: Form) {
  const arete = Array.from({ length: ribs }, (_, k) => {
    const az = turn + ((k + 0.5 * (noise(seed + k * 3.1, 7) - 0.5)) / ribs) * Math.PI * 2
    const axis = Math.abs(Math.cos(az - turn))
    const reach = wide * (0.72 + 0.56 * noise(seed, k * 2.7 + 1)) * (1 + (long - 1) * axis ** 3)
    return { az, x: Math.cos(az) * reach, z: Math.sin(az) * reach, shoulder: noise(seed + k * 5.3, 2), at: 0.3 + 0.35 * noise(k, seed) }
  })
  const position: number[] = [],
    hollow: number[] = [],
    flat: number[] = [],
    index: number[] = []
  const TAU = Math.PI * 2
  for (let i = 0; i <= round; i++) {
    const angle = turn + ((i % round) / round) * TAU
    // The two arêtes this column lies between, and how far from one toward the next.
    let k = 0,
      share = 0
    for (let n = 0; n < ribs; n++) {
      const a = arete[n],
        b = arete[(n + 1) % ribs]
      const span = (b.az - a.az + TAU * 2) % TAU || TAU,
        past = (angle - a.az + TAU * 2) % TAU
      if (past <= span) [k, share] = [n, past / span]
    }
    const a = arete[k],
      b = arete[(k + 1) % ribs]
    // Where the column meets the straight line from foot to foot, so that faces are flat.
    const cx = Math.cos(angle),
      cz = Math.sin(angle)
    const cross = (b.x - a.x) * cz - (b.z - a.z) * cx
    const straight = Math.abs(cross) > 1e-3 ? (b.x * a.z - a.x * b.z) / cross : wide
    const face = Math.sin(Math.PI * share)
    const foot = Math.min(wide * long * 1.3, Math.abs(straight)) * (1 - 0.2 * face)
    for (let j = 0; j <= rings; j++) {
      const t = (j / rings) ** 1.2
      // Couloirs run down the faces, wandering, wider toward the foot.
      const lane = share * 3.2 + k * 3.2 + (noise(t * 5 + seed, k) - 0.5) * 0.9 + seed
      const couloir = ridged(lane, seed * 0.3) ** 3 * Math.min(1, face * 1.8) * smooth(0.05, 0.22, t)
      const spur = ridged(lane * 2.3 + 7, t * 3 + seed) - 0.5
      const near = (1 - face) ** 4
      // Each arête has a shoulder, and teeth along its crest.
      const lump = (share < 0.5 ? a : b).shoulder * Math.exp(-(((t - (share < 0.5 ? a : b).at) / 0.11) ** 2))
      const teeth = (ridged(t * 9 + k * 4 + seed, 2) - 0.6) * 0.07 * near * smooth(0.03, 0.15, t)
      let h = (1 - t) ** 1.32 + lump * 0.34 * near * (1 - t) + teeth * 1.6
      h -= couloir * 0.11 * (1 - t * 0.7)
      h += spur * 0.09 * face * smooth(0.05, 0.2, t) * (1 - t)
      // Ledges: benches in the rock, tipped a little, with steep steps between.
      const bench = h * 8.5 + (cx * 0.55 + cz * 0.3) * t * 2 + noise(angle * 2 + seed, t * 4) * 0.8
      const step = bench - Math.floor(bench)
      h += ((smooth(0.3, 1, step) - step) / 8.5) * 0.6 * smooth(0.04, 0.2, t) * (1 - near * 0.6)
      const r = foot * t * (1 + (noise(angle * 7 + seed, t * 9) - 0.5) * 0.2 * smooth(0, 0.3, t))
      // The summit leans, as a horn does.
      const lean = (1 - t) ** 3 * wide * 0.1
      // A broken skyline: blocks and notches at a scale the eye can count.
      const px = at.x + cx * r + lean,
        pz = at.z + cz * r + lean * 0.4
      const broke = (ridged(px / 62 + seed, pz / 62) - 0.6) * 0.075 * smooth(0.02, 0.14, t) * (1 - t * 0.6)
      position.push(px, at.y + tall * Math.max(0, h + broke) - Math.min(30, tall * 0.2) * t * t, pz)
      hollow.push(couloir)
      flat.push(1 - smooth(0.2, 0.45, step))
      if (!i || !j) continue
      const q = i * (rings + 1) + j,
        p = q - rings - 1
      if (j > 1) index.push(p - 1, q - 1, q)
      index.push(p - 1, q, p)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const normal = geometry.getAttribute('normal'),
    color: number[] = [],
    thin: number[] = []
  for (let v = 0; v < normal.count; v++) {
    const x = position[v * 3],
      y = position[v * 3 + 1],
      z = position[v * 3 + 2]
    const up = normal.getY(v)
    const high = (y - at.y) / tall
    const rough = noise(x / 47 + seed, z / 47) - 0.5
    let snow = smooth(0.47, 0.72, up + rough * 0.3)
    // The benches hold it.
    snow = Math.max(snow, flat[v] * smooth(0.28, 0.6, noise(x / 31, y / 23 + z / 31)) * 0.62)
    // Snow lies in the couloirs' floors, and drifts over the foot.
    snow = Math.max(snow, smooth(0.3, 0.7, hollow[v] + rough * 0.5) * 0.9)
    snow = Math.max(snow, smooth(0.26, 0.06, high + rough * 0.25))
    thin.push(-1.05 - snow)
    const value = 0.72 + 0.56 * noise(x / 90 + seed, y / 60)
    color.push(value, value, value * 1.06)
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  geometry.setAttribute('thin', new T.Float32BufferAttribute(thin, 1))
  const sharp = toCreasedNormals(geometry, 0.62)
  geometry.dispose()
  sharp.computeBoundingSphere()
  return sharp
}

export function nunataks(scene: T.Object3D, center: T.Vector3, level: number, material: T.Material) {
  /** One mesh to a quarter of the compass, so that half the ring is culled at a glance. */
  const quarters: T.BufferGeometry[][] = [[], [], [], []]
  for (const [k, ring] of RINGS.entries())
    for (let i = 0; i < ring.count; i++) {
      const seed = k * 31 + i
      const angle = ((i + 0.7 * noise(seed, 5)) / ring.count) * Math.PI * 2
      const far = ring.far * (0.88 + 0.24 * noise(seed, 9))
      const at = new T.Vector3(center.x + Math.sin(angle) * far, level - 6, center.z - Math.cos(angle) * far)
      const tall = ring.tall * (0.45 + 0.9 * noise(seed, 2) ** 1.5)
      // Broad shouldered ridges across the line of sight: mountains, not needles.
      const wide = ring.wide * (0.75 + 0.6 * noise(seed, 4))
      const geometry = mountain(at, {
        tall, wide, turn: angle + 0.7 * (noise(seed, 6) - 0.5), seed: seed * 1.37,
        ribs: 4 + (i % 2), round: 30, rings: 9, long: 2.1,
      })
      quarters[Math.min(3, Math.floor((angle / (Math.PI * 2)) * 4))].push(geometry)
    }
  for (const parts of quarters) add(scene, parts, material)
  // The Horn: the second landmark, strung with the station's masts (far.ts).
  const horn = (x: number, z: number, form: Form) => mountain(new T.Vector3(x, level - 8, z), form)
  const summit = [
    horn(HORN.x, HORN.z, { tall: HORN.tall, wide: HORN.wide, turn: 0.45, seed: 4.2, ribs: 4, round: 80, rings: 34, long: 1.4 }),
    // Its two lower summits, along the same ridge.
    horn(HORN.x - 230, HORN.z - 70, { tall: HORN.tall * 0.58, wide: HORN.wide * 0.8, turn: 0.3, seed: 9.6, ribs: 4, round: 44, rings: 18, long: 1.5 }),
    horn(HORN.x + 230, HORN.z + 110, { tall: HORN.tall * 0.46, wide: HORN.wide * 0.8, turn: 0.7, seed: 2.9, ribs: 3, round: 36, rings: 14, long: 1.5 }),
  ]
  return add(scene, summit, material)
}

/** One static mesh of all the parts, which it returns. */
function add(scene: T.Object3D, parts: T.BufferGeometry[], material: T.Material) {
  if (!parts.length) return
  const geometry = mergeGeometries(parts)!
  for (const part of parts) part.dispose()
  geometry.computeBoundingSphere()
  const mesh = new T.Mesh(geometry, material)
  mesh.userData.atlasOnly = true
  mesh.receiveShadow = true
  scene.add(mesh)
  return mesh
}

/** Black rock breaking through the sheet beside the road, in knots of three. */
export function outcrops(scene: T.Object3D, track: Track, ice: Ice, cracks: Slot[], clear: Clearance, material: T.Material) {
  let parts: T.BufferGeometry[] = []
  for (let s = 40, n = 0; s < track.length; s += 118, n++) {
    // Knots that lie near one another along the road share a mesh.
    if (n % 6 === 0) {
      add(scene, parts, material)
      parts = []
    }
    const share = s / track.length
    if (inCanyon(share, 0.012) || inGallery(theme.galleries, share, 0.015)) continue
    const f = track.at(s + 60 * noise(n, 11))
    const side = noise(n, 13) < 0.5 ? -1 : 1
    const out = track.route.halfWidth + 17 + 40 * noise(n, 17)
    for (let i = 0; i < 3; i++) {
      const wide = (i ? 3.5 : 8) * (0.7 + 0.7 * noise(n * 3 + i, 19))
      const x = f.pos.x + f.right.x * side * (out + i * 3) + (noise(n, i * 7) - 0.5) * 26 * Math.min(1, i),
        z = f.pos.z + f.right.z * side * (out + i * 3) + (noise(i * 7, n) - 0.5) * 26 * Math.min(1, i)
      const y = ice.height(x, z)
      if (inSlot(cracks, x, z, wide + 3) || clear.hits(x, z, wide * 1.6, y - 4, y + wide * 2)) continue
      parts.push(mountain(new T.Vector3(x, y - 0.6, z), {
        tall: wide * (0.7 + 1.1 * noise(n + i, 23)), wide: wide * 0.8, turn: noise(n, i) * 6.28, seed: n * 5 + i,
        ribs: 4, round: 16, rings: 6, long: 1.6,
      }))
    }
  }
  add(scene, parts, material)
}
