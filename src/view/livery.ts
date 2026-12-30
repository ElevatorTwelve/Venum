import * as T from 'three'
import { LAMPS } from './damage.ts'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HULLS, type Hull, type Livery } from '../race/catalog.ts'

/**
 * Stripes and light lettering on a hull swap between the two paint parts. Tell each of the two
 * materials the colour of the other. The ship shader in damage.ts reads it.
 */
export function crossPaint(body: T.Object3D) {
  const paint: Record<string, T.MeshStandardMaterial[]> = { Ceramic: [], Livery: [] }
  body.traverse(o => {
    if (o instanceof T.Mesh) paint[(o.material as T.Material).name]?.push(o.material)
  })
  const [ceramic, livery] = [paint.Ceramic[0], paint.Livery[0]]
  if (!ceramic || !livery) return
  for (const m of paint.Ceramic) m.userData.stripe = livery.color.getHex()
  for (const m of paint.Livery) m.userData.stripe = ceramic.color.getHex()
}

/** The middle level of detail, where hull outlines are traced, or the whole object. */
const outline = (ship: T.Object3D) => ship.getObjectByName(ship.name + '_L1') ?? ship

/** The mesh's material, cloned on first write so that no other ship shares the change. */
export function own(mesh: T.Mesh) {
  const material = mesh.material as T.MeshStandardMaterial
  if (material.userData.own) return material
  const copy = material.clone()
  copy.userData = { ...copy.userData, own: true, shared: false }
  mesh.material = copy
  return copy
}

// Lacquer needs a clear coat: a near-black metal alone reflects almost nothing.
function lacquer(source: T.MeshStandardMaterial) {
  const m = new T.MeshPhysicalMaterial()
  T.MeshStandardMaterial.prototype.copy.call(m, source)
  m.defines = { STANDARD: '', PHYSICAL: '' }
  m.clearcoat = 1
  m.clearcoatRoughness = 0.04
  // A thicker lacquer than glass, so that the sheen reads on near-black.
  m.ior = 2.2
  return m
}

/** Apply a resolved finish to one ship. Stock parts keep the model's own materials. */
export function dressShip(body: T.Object3D, livery: Livery) {
  body.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    const name: string = o.material.name
    let part = livery.parts.find(p => p.materials.includes(name))
    if (!part || part.stock) return
    // Matte black on matte black is one silhouette. Gloss panels make the trim read.
    if (livery.theme === 'vanta' && part.name === 'Panels')
      part = { ...part, color: '#17171f', roughness: 0.05, metalness: 0.9 }
    let m = own(o)
    const lamp = LAMPS.includes(name)
    if (!lamp && part.roughness <= 0.08) o.material = m = lacquer(m)
    m.color.set(part.color)
    m.metalness = part.metalness
    m.roughness = part.roughness
    // Truly matte: no gloss map, and the shader drops the specular term too.
    m.userData.matte = !lamp && part.roughness >= 0.9 ? 0.93 : 0
    if (m.userData.matte) {
      m.roughnessMap = null
      if (m instanceof T.MeshPhysicalMaterial) m.clearcoat = 0
    }
    m.emissive.set(part.emissive ? part.color : '#000000')
    m.emissiveIntensity = part.emissive || 1
  })
  crossPaint(body)
  // The body of a racer is named after its hull.
  if (livery.theme === 'brass') fitBrass(body, TRIM_PATHS[HULLS.findIndex(h => h.name === body.name)])
}

/** A line in plan, [x, z] in metres in ship space, on the right side: the left mirrors it. */
type Line = [number, number][]
type TrimPaths = { led: Line[]; pipe: Line; straps: Line[] }
/**
 * Where a hull's trim runs, by hull number, for one that is not a single solid: the tracer
 * takes its height from the hull and the lines from here. A hull left out is traced by itself,
 * along its widest outline, a seam at a fixed x and three straps from side to side.
 */
export const TRIM_PATHS: Partial<Record<number, TrimPaths>> = {
  // The Mantis (tools/models/mantis.py, game z = -Blender y): blades, chin, thorax and nacelles.
  1: {
    led: [
      // The outboard edge of each blade, knee to tip.
      [[2.04, 0.2], [2.08, -0.3], [2.08, -1.25], [1.9, -1.95], [1.58, -2.6], [1.16, -3.12]],
      // The chin of the head.
      [[0.6, -1.7], [0.14, -2.4]],
      // The shoulder of the thorax.
      [[0.34, 2.4], [0.45, 1.85], [0.51, 0.9], [0.46, -0.1], [0.31, -0.7]],
      // The outboard edge of each nacelle.
      [[1.3, 2.34], [1.35, 2.0], [1.35, 1.0], [1.3, 0.55]],
    ],
    pipe: [[1.24, 2.2], [1.24, 0.6]],
    straps: [
      [[0, 1.25], [0.5, 1.25]],
      [[0.8, 1.7], [1.34, 1.7]],
      [[1.56, -0.35], [2.08, -0.35]],
    ],
  },
}

/** Points on the hull along a line in plan, `apart` metres at most; a hole where there is none. */
function onHull(meshes: T.BufferGeometry[], line: Line, apart: number) {
  const points: (T.Vector3 | undefined)[] = []
  line.forEach(([x, z], i) => {
    if (!i) return
    const [fromX, fromZ] = line[i - 1]
    const steps = Math.ceil(Math.hypot(x - fromX, z - fromZ) / apart)
    for (let k = i > 1 ? 1 : 0; k <= steps; k++) {
      const at = new T.Vector3(fromX + ((x - fromX) * k) / steps, 0, fromZ + ((z - fromZ) * k) / steps)
      at.y = Math.max(...meshes.map(g => top(g, at.x, at.z)))
      points.push(at.y > -Infinity ? at : undefined)
    }
  })
  return points
}

/** Rivet rows, copper straps, steam pipes, gauges and lit vents, traced over the hull. */
const BRASS = [
  { name: 'Brass fitting', color: 0xe0ac45, metalness: 0.95, roughness: 0.24, emissive: 0x2a1600, glow: 1 },
  { name: 'Copper fitting', color: 0xc8622c, metalness: 0.95, roughness: 0.32, emissive: 0x1c0700, glow: 1 },
  { name: 'Fitting glow', color: 0x1a0c02, metalness: 0.2, roughness: 0.5, emissive: 0xff8a1e, glow: 3.2 },
]

const brass = new WeakMap<T.BufferGeometry, T.BufferGeometry[]>()
function brassParts(whole: T.Object3D, paths?: TrimPaths) {
  const ship = outline(whole)
  const meshes: T.BufferGeometry[] = []
  ship.traverse(o => o instanceof T.Mesh && meshes.push(o.geometry))
  let merged = brass.get(meshes[0])
  if (merged) return merged
  const [bright, copper, glow]: T.BufferGeometry[][] = [[], [], []]
  const at = new T.Object3D()
  const add = (list: T.BufferGeometry[], g: T.BufferGeometry, p: T.Vector3, turn?: T.Vector3) => {
    at.position.copy(p)
    at.rotation.set(0, 0, 0)
    if (turn) at.lookAt(turn)
    at.updateMatrix()
    list.push((g.index ? g.toNonIndexed() : g).applyMatrix4(at.matrix))
  }
  const deck = (x: number, z: number, lift: number) => {
    const y = Math.max(...meshes.map(g => top(g, x, z)))
    return y > -Infinity ? new T.Vector3(x, y + lift, z) : undefined
  }
  const half = (z: number) => outermost(ship, z)?.x ?? 0
  // Whether pipes and straps `lift` over the hull have it under them from end to end.
  const laid = (a: T.Vector3, b: T.Vector3, lift: number) =>
    seated(meshes, a.clone().setY(a.y - lift), b.clone().setY(b.y - lift))
  const rivet = new T.IcosahedronGeometry(0.036)
  for (const side of [-1, 1]) {
    for (let z = -2.4; z <= 2.4; z += 0.2) {
      // A row down the spine and one just inside the wing edge.
      for (const x of [0.3, half(z) - 0.14]) {
        const p = x > 0.1 && deck(side * x, z, 0.012)
        if (p) add(bright, rivet.clone(), p)
      }
    }
    // A steam pipe along each flank, with collars and a flared mouth at the stern.
    let run: T.Vector3[] = [],
      piece: T.Vector3[] = []
    const route: (T.Vector3 | undefined)[] = paths
      ? onHull(meshes, paths.pipe, 0.29).map(p => p && new T.Vector3(side * p.x, p.y + 0.085, p.z))
      : Array.from({ length: 11 }, (_, i) => -0.7 + i * 0.29).map(z =>
          deck(side * Math.min(0.66, half(z) * 0.62), z, 0.085),
        )
    for (const p of route) {
      if (!p) continue
      // Break the pipe where it would cross open air, and keep the longest length of it.
      if (piece.length && !laid(piece[piece.length - 1], p, 0.085)) piece = []
      piece.push(p)
      if (piece.length > run.length) run = piece
    }
    if (run.length < 3) continue
    const curve = new T.CatmullRomCurve3(run)
    copper.push(new T.TubeGeometry(curve, 28, 0.062, 7).toNonIndexed())
    for (const u of [0.05, 0.36, 0.68, 0.96]) {
      const p = curve.getPointAt(u)
      const collar = new T.CylinderGeometry(0.092, 0.092, 0.08, 9).rotateX(Math.PI / 2)
      add(bright, collar, p, p.clone().add(curve.getTangentAt(u)))
    }
    const end = run[run.length - 1]
    add(bright, new T.CylinderGeometry(0.12, 0.075, 0.2, 9, 1, true).rotateX(Math.PI / 2), end)
    add(glow, new T.CircleGeometry(0.095, 9), end.clone().setZ(end.z + 0.08))
    // Vent slots glowing from the firebox.
    for (let i = 0; i < 4; i++) {
      const p = deck(side * 0.45, 0.55 + i * 0.16, 0.02)
      if (p) add(glow, new T.BoxGeometry(0.19, 0.02, 0.055), p)
    }
    // A pressure gauge: bezel, lit dial and needle.
    const gauge = deck(side * Math.min(1, half(1.45) * 0.72), 1.45, 0.075)
    if (gauge) {
      add(bright, new T.TorusGeometry(0.17, 0.035, 6, 18).rotateX(Math.PI / 2), gauge)
      add(copper, new T.CylinderGeometry(0.17, 0.2, 0.08, 18), gauge.clone().setY(gauge.y - 0.04))
      add(glow, new T.CircleGeometry(0.13, 18).rotateX(-Math.PI / 2), gauge.clone().setY(gauge.y + 0.005))
      const needle = new T.BoxGeometry(0.02, 0.012, 0.13).rotateY(side * 0.7)
      add(copper, needle, gauge.clone().setY(gauge.y + 0.015))
    }
  }
  // Copper straps riveted across the hull.
  const straps: (T.Vector3 | undefined)[][] = paths
    ? paths.straps.flatMap(line =>
        [-1, 1].map(side =>
          onHull(meshes, line, 0.12).map(p => p && new T.Vector3(side * p.x, p.y + 0.018, p.z)),
        ),
      )
    : [-1.25, 0.35, 1.9].map(z => {
        const reach = half(z) * 0.82
        const points = []
        for (let x = -reach; x <= reach + 0.01; x += reach / 9) points.push(deck(x, z, 0.018))
        return points
      })
  for (const strap of straps) {
    let last: T.Vector3 | undefined
    for (const p of strap) {
      if (p && last && last.distanceTo(p) < 0.5 && laid(last, p, 0.018)) {
        const length = last.distanceTo(p) + 0.02
        add(copper, new T.BoxGeometry(0.11, 0.035, length), last.clone().add(p).multiplyScalar(0.5), p)
        add(bright, rivet.clone(), p.clone().setY(p.y + 0.025))
      }
      last = p
    }
  }
  rivet.dispose()
  merged = [bright, copper, glow].map(list => {
    const g = list.length ? mergeGeometries(list) : new T.BoxGeometry(0.01, 0.01, 0.01)
    for (const part of list) part.dispose()
    g.userData.shared = true
    return g
  })
  brass.set(meshes[0], merged)
  return merged
}

function fitBrass(ship: T.Object3D, paths?: TrimPaths) {
  brassParts(ship, paths).forEach((geometry, i) => {
    const { name, color, metalness, roughness, emissive, glow } = BRASS[i]
    const material = new T.MeshStandardMaterial({ color, metalness, roughness, emissive })
    material.name = name
    material.emissiveIntensity = glow
    material.userData.own = true
    ship.add(new T.Mesh(geometry, material))
  })
}

/** The recoloured glow, for engine flames and LEDs. Undefined while it is stock. */
export function glowColor(livery?: Livery) {
  const part = livery?.parts.find(p => p.name === 'Glow')
  return part && !part.stock ? part.color : undefined
}

// The widest point of the hull where it crosses the plane z = at.
function outermost(ship: T.Object3D, at: number) {
  const tri = [new T.Vector3(), new T.Vector3()]
  const hit = new T.Vector3()
  let best: T.Vector3 | undefined
  ship.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    const position = o.geometry.getAttribute('position')
    const index = o.geometry.index
    const count = index ? index.count : position.count
    for (let i = 0; i < count; i += 3) {
      for (let k = 0; k < 3; k++) {
        tri[0].fromBufferAttribute(position, index ? index.getX(i + k) : i + k)
        tri[1].fromBufferAttribute(position, index ? index.getX(i + ((k + 1) % 3)) : i + ((k + 1) % 3))
        const [a, b] = tri
        if ((a.z - at) * (b.z - at) > 0 || a.z === b.z) continue
        hit.lerpVectors(a, b, (at - a.z) / (b.z - a.z))
        if (!best || hit.x > best.x) best = hit.clone()
      }
    }
  })
  return best
}

const strips = new WeakMap<T.Object3D, T.BufferGeometry>()
/** LED lines traced along the wing edges and two top panel seams of a hull model. */
export function ledGeometry(hull: Hull, model: T.Object3D) {
  let merged = strips.get(model)
  if (merged) return merged
  const traced = outline(model)
  const parts: T.BufferGeometry[] = []
  const step = new T.Object3D()
  const meshes: T.BufferGeometry[] = []
  traced.traverse(o => o instanceof T.Mesh && meshes.push(o.geometry))
  const trace = (points: (T.Vector3 | undefined)[], side: number, flank = 0) => {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      // A jump in the outline is a gap between two pieces of hull, not an edge.
      if (!a || !b || a.distanceTo(b) > 0.55 || !seated(meshes, a, b, a.z < NOSE ? flank : 0)) continue
      step.position.set((side * (a.x + b.x)) / 2, (a.y + b.y) / 2 + 0.025, (a.z + b.z) / 2)
      step.lookAt(side * b.x, b.y + 0.025, b.z)
      step.updateMatrix()
      parts.push(new T.BoxGeometry(0.05, 0.035, a.distanceTo(b) + 0.03).applyMatrix4(step.matrix))
    }
  }
  const along = Array.from({ length: 33 }, (_, i) => -3 + i * 0.175)
  const edge = along.map(z => {
    const p = outermost(traced, z)
    if (p) p.x -= 0.035
    return p
  })
  const x = HULLS[hull].span * 0.115
  const seam = along.map(z => {
    let y = -Infinity
    traced.traverse(o => {
      if (o instanceof T.Mesh) y = Math.max(y, top(o.geometry, x, z))
    })
    return y > -Infinity ? new T.Vector3(x, y, z) : undefined
  })
  const paths = TRIM_PATHS[hull]
  for (const side of [-1, 1]) {
    if (paths) for (const line of paths.led) trace(onHull(meshes, line, 0.15), side)
    else {
      trace(edge, side)
      trace(seam, side, FLANK)
    }
  }
  merged = parts.length ? mergeGeometries(parts) : new T.BoxGeometry(0.05, 0.05, 0.05)
  for (const part of parts) part.dispose()
  merged.userData.shared = true
  strips.set(model, merged)
  return merged
}

/** How far the hull may fall away under a trim bar before the bar hangs in the air, metres. */
const SEAT = 0.05
/** Half the width of the strip of hull that a seam along a panel needs, metres. */
const FLANK = 0.07
/** Ahead of here hulls taper, and a seam that goes on over the rim reads as a loose bar. */
const NOSE = -1

/**
 * Whether the hull carries a straight piece of trim from `a` to `b` (points on its surface) all
 * the way: no gap, step or overhang under it. With `flank`, a piece along z also needs hull that
 * far to both sides.
 */
export function seated(meshes: T.BufferGeometry[], a: T.Vector3, b: T.Vector3, flank = 0) {
  const p = new T.Vector3()
  for (let k = 0; k <= 4; k++) {
    p.lerpVectors(a, b, k / 4)
    if (!meshes.some(g => top(g, p.x, p.z, p.y + SEAT) >= p.y - SEAT)) return false
    for (const x of flank ? [p.x - flank, p.x + flank] : [])
      if (!meshes.some(g => top(g, x, p.z, p.y + 2 * SEAT) >= p.y - 2 * SEAT)) return false
  }
  return true
}

// The highest surface above (x, z), no higher than `under`.
function top(geometry: T.BufferGeometry, x: number, z: number, under = Infinity) {
  const position = geometry.getAttribute('position')
  const index = geometry.index
  const count = index ? index.count : position.count
  let y = -Infinity
  for (let i = 0; i < count; i += 3) {
    const a = index ? index.getX(i) : i,
      b = index ? index.getX(i + 1) : i + 1,
      c = index ? index.getX(i + 2) : i + 2
    const ax = position.getX(a),
      az = position.getZ(a),
      bx = position.getX(b) - ax,
      bz = position.getZ(b) - az,
      cx = position.getX(c) - ax,
      cz = position.getZ(c) - az
    const det = bx * cz - cx * bz
    if (Math.abs(det) < 1e-8) continue
    const u = ((x - ax) * cz - (z - az) * cx) / det,
      v = ((z - az) * bx - (x - ax) * bz) / det
    if (u < 0 || v < 0 || u + v > 1) continue
    const ay = position.getY(a)
    const at = ay + u * (position.getY(b) - ay) + v * (position.getY(c) - ay)
    if (at > y && at <= under) y = at
  }
  return y
}
