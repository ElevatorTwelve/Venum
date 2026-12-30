/*
 * Grids of ice built along a line: columns of points, joined to their neighbours, with UVs in
 * metres of arc so that the ice runs unbroken, and normals split only at real fractures.
 */
import * as T from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'

/** `tube` places a vertex against the light frozen into the ice: see icemat.ts. */
export type Vertex = { x: number; y: number; z: number; tint: [number, number, number]; thin?: number; tube?: Tube }
export type Tube = [number, number, number]

/** Added to the heights in a vertex's `tube`, so that nought means no tube. */
export const TUBE = 64

/** Metres to one repeat of the ice maps. */
const TILE = 18

/** `columns[i][j]`: column i along the line, row j up or round the section. All the same length. */
/**
 * `before` and `after` are 1 where the first or last column is a neighbour's: it shades the
 * joint and is then cut away, so that no seam shows between two pieces.
 */
export function sweep(columns: Vertex[][], material: T.Material, along?: number, crease = 0.68, before = 0, after = 0) {
  const rows = columns[0].length
  const position: number[] = [],
    color: number[] = [],
    uv: number[] = [],
    thin: number[] = [],
    tube: number[] = [],
    index: number[] = []
  // One length along for the whole grid, taken from its middle row, so that strata never shear.
  const mid = rows >> 1
  let run = along ?? 0
  for (const [i, column] of columns.entries()) {
    if (i) {
      const a = column[mid],
        b = columns[i - 1][mid]
      run += Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
    }
    let down = 0
    for (const [j, v] of column.entries()) {
      if (j) down += Math.hypot(v.x - column[j - 1].x, v.y - column[j - 1].y, v.z - column[j - 1].z)
      position.push(v.x, v.y, v.z)
      color.push(...v.tint)
      thin.push(v.thin ?? 0)
      tube.push(...(v.tube ?? [0, 0, 0]))
      uv.push(run / TILE, -down / TILE)
      if (!i || !j) continue
      const q = i * rows + j,
        p = q - rows
      index.push(p - 1, q - 1, q, p - 1, q, p)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('thin', new T.Float32BufferAttribute(thin, 1))
  geometry.setAttribute('tube', new T.Float32BufferAttribute(tube, 3))
  geometry.setIndex(index)
  const creased = toCreasedNormals(geometry, crease)
  geometry.dispose()
  // The corners of one column of cells.
  const strip = (rows - 1) * 6
  if (before || after)
    for (const [name, a] of Object.entries(creased.attributes)) {
      const part = (a.array as Float32Array).slice(before * strip * a.itemSize, (a.count - after * strip) * a.itemSize)
      creased.setAttribute(name, new T.BufferAttribute(part, a.itemSize))
    }
  creased.computeBoundingSphere()
  const mesh = new T.Mesh(creased, material)
  mesh.receiveShadow = true
  mesh.userData.atlasOnly = true
  return mesh
}

/** Every second entry and the last. */
const thinned = <V>(list: V[]) => list.filter((_, i) => i % 2 === 0 || i === list.length - 1)

/**
 * Cut a long grid into pieces of `size` columns that share their joints, for culling. With
 * `beyond`, each piece has a form of a quarter the triangles past that many metres.
 */
export function pieces(scene: T.Object3D, columns: Vertex[][], material: T.Material, size = 40, crease = 0.68, beyond = 0) {
  for (let from = 0; from < columns.length - 1; from += size) {
    const to = Math.min(columns.length, from + size + 1)
    const before = from > 0 ? 1 : 0,
      after = to < columns.length ? 1 : 0
    const part = columns.slice(from - before, to + after)
    const along = (from * 2) % 1024
    const full = sweep(part, material, along, crease, before, after)
    if (!beyond) {
      scene.add(full)
      continue
    }
    // The form's own centre is the level of detail's place, or all would switch as one.
    const middle = full.geometry.boundingSphere!.center.clone()
    const coarse = sweep(thinned(columns.slice(from, to)).map(thinned), material, along, crease)
    const level = new T.LOD()
    for (const [mesh, distance] of [[full, 0], [coarse, beyond]] as const) {
      mesh.geometry.translate(-middle.x, -middle.y, -middle.z)
      mesh.geometry.computeBoundingSphere()
      level.addLevel(mesh, distance)
    }
    level.position.copy(middle)
    scene.add(level)
  }
}

/** One mesh of all that `build` lays into a group: for forms that are seen together. */
export function together(scene: T.Object3D, material: T.Material, build: (group: T.Group) => void) {
  const group = new T.Group()
  build(group)
  const parts = group.children.map(mesh => (mesh as T.Mesh).geometry)
  if (!parts.length) return
  const geometry = mergeGeometries(parts)!
  for (const part of parts) part.dispose()
  geometry.computeBoundingSphere()
  const mesh = new T.Mesh(geometry, material)
  mesh.receiveShadow = true
  mesh.userData.atlasOnly = true
  scene.add(mesh)
}
