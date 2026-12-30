// Whether a world's scenery covers its racing deck (tests/clearance.test.mjs). The volume to keep clear is the deck's width
// swept from BOTTOM to TOP metres along its local up, on the main line and every branch. Only what
// `scenery` builds is looked at: the track's own furniture, pads, obstacles and markings are
// Circuit's and are never here. A scenery mesh that is meant to hang inside the volume says so with
// `userData.cover = true`.
import * as T from 'three'
import { headless, worldKit } from './headless.mjs'
import { Track } from '../src/race/track.ts'

/** Metres above the deck: below is kerb and paint, above is free for a tunnel or a gallery. */
export const BOTTOM = 0.3,
  TOP = 6
/** The longest slice of road looked at as one straight box, and the turn or twist it may hide. */
export const STEP = 5
const BEND = (3 * Math.PI) / 180
/** An edge is the last lane's: what only touches it from outside is not on the deck. */
const EDGE = 0.05
/** The widest step across the deck between two probes for ground that has swallowed the volume. */
const ACROSS = 2.5
/** How far up such a probe looks. */
const BURIED = 60
const CELL = 10

/**
 * The volume to keep clear, as boxes: each a slice of one road with its own frame, `x` across,
 * `y` up from the deck and `z` along. Slices are shortened where the road turns or twists.
 */
export function slices(track) {
  const list = []
  const roads = [
    { branch: -1, from: 0, to: track.length, half: track.route.halfWidth, rate: 1 },
    ...track.branches.map((b, branch) => ({ branch, from: b.from, to: b.to, half: b.halfWidth, rate: b.rate })),
  ]
  for (const { branch, from, to, half, rate } of roads) {
    // A fork's range is half open.
    const at = d => track.at(branch < 0 ? d : Math.min(d, to - 0.01), undefined, branch)
    const cut = (a, b) => {
      const p = at(a),
        q = at(b)
      const length = p.pos.distanceTo(q.pos)
      if (b - a > 0.6 && (p.up.angleTo(q.up) > BEND || p.forward.angleTo(q.forward) > BEND)) {
        cut(a, (a + b) / 2)
        cut((a + b) / 2, b)
        return
      }
      const d = (a + b) / 2
      if (track.inGap(d, branch)) return
      const f = at(d)
      const frame = new T.Matrix4().makeBasis(f.right, f.up, f.forward).setPosition(f.pos)
      // A little over at each end, to close the wedge between two slices on a bend.
      const reach = length / 2 + 0.2
      list.push({
        branch,
        d,
        metres: (b - a) / rate,
        frame: f,
        half,
        into: frame.clone().invert(),
        keep: new T.Box3(new T.Vector3(-half + EDGE, BOTTOM, -reach), new T.Vector3(half - EDGE, TOP, reach)),
        around: new T.Box3(new T.Vector3(-half, BOTTOM, -reach), new T.Vector3(half, TOP, reach)).applyMatrix4(frame),
      })
    }
    const count = Math.ceil((to - from) / rate / STEP)
    for (let i = 0; i < count; i++)
      cut(from + ((to - from) * i) / count, from + ((to - from) * (i + 1)) / count)
  }
  return list
}

/** What of a polygon, in a slice's own coordinates, lies inside its box. */
function clip(polygon, box) {
  for (const axis of ['x', 'y', 'z'])
    for (const [limit, sign] of [
      [box.min[axis], 1],
      [box.max[axis], -1],
    ]) {
      const kept = []
      for (let i = 0; i < polygon.length; i++) {
        const p = polygon[i],
          q = polygon[(i + 1) % polygon.length]
        const u = (p[axis] - limit) * sign,
          v = (q[axis] - limit) * sign
        if (u >= 0) kept.push(p)
        if (u * v < 0) kept.push(p.clone().lerp(q, u / (u - v)))
      }
      polygon = kept
      if (!polygon.length) return polygon
    }
  return polygon
}

/** What of a scene can stand in a ship's way. */
function solid(mesh) {
  if (!mesh.isMesh || !mesh.visible || mesh.userData.cover || mesh.userData.shadowOnly) return false
  // What is never culled is placed by its shader, like a sea that travels with the eye: its
  // vertices say nothing of where it is drawn.
  if (!mesh.frustumCulled && !mesh.isInstancedMesh) return false
  // A module's far form is drawn only far from the eye: the near one stands for it.
  if (mesh.userData.band?.[0] > 0) return false
  // Decals, glows, curtains and spray are flown through.
  return [mesh.material].flat().some(m => m.visible && !m.transparent && !m.userData.flat)
}

/**
 * Hold a scene against the volume of a track. Returns every slice that is intruded on, with its
 * depth (the highest point of scenery found over the deck), the lanes and what stands there.
 */
export function probe(track, scene) {
  const all = slices(track)
  const grid = new Map()
  const key = (i, j, k) => ((i + 2048) * 4096 + (j + 2048)) * 4096 + (k + 2048)
  const lo = new T.Vector3(),
    hi = new T.Vector3()
  const cells = (b, visit) => {
    lo.copy(b.min).divideScalar(CELL).floor()
    hi.copy(b.max).divideScalar(CELL).floor()
    for (let i = lo.x; i <= hi.x; i++)
      for (let j = lo.y; j <= hi.y; j++) for (let k = lo.z; k <= hi.z; k++) visit(key(i, j, k))
  }
  const add = (b, item) => cells(b, c => (grid.get(c) ?? grid.set(c, []).get(c)).push(item))
  const bounds = new T.Box3()
  const probes = []
  for (const slice of all) {
    add(slice.around, { slice, box: slice.around })
    bounds.union(slice.around)
    const across = Math.ceil((2 * slice.half) / ACROSS)
    for (let i = 0; i <= across; i++) {
      const lane = -slice.half + (2 * slice.half * i) / across
      const from = slice.frame.point(lane, TOP),
        to = slice.frame.point(lane, BURIED)
      const item = {
        slice,
        lane,
        box: new T.Box3().setFromPoints([slice.frame.point(lane, BOTTOM), to]),
        ray: new T.Ray(slice.frame.point(lane, BOTTOM), slice.frame.up),
      }
      probes.push(item)
      add(item.box, item)
      bounds.union(item.box)
    }
  }

  const found = new Map()
  const note = (slice, lanes, heights, name, mesh) => {
    let s = found.get(slice)
    if (!s) {
      const { branch, d, metres } = slice
      found.set(slice, (s = { branch, d, metres, depth: 0, low: Infinity, lanes: new Set(), names: new Set(), meshes: new Set() }))
    }
    s.depth = Math.max(s.depth, ...heights)
    s.low = Math.min(s.low, ...heights)
    for (const lane of lanes) s.lanes.add(lane)
    s.names.add(name)
    s.meshes.add(mesh)
  }

  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    hit = new T.Vector3(),
    normal = new T.Vector3(),
    ab = new T.Vector3(),
    matrix = new T.Matrix4(),
    reach = new T.Box3(),
    box = new T.Box3(),
    local = new T.Box3()
  const corners = [new T.Vector3(), new T.Vector3(), new T.Vector3()]
  let stamp = 0
  const triangle = (name, mesh, mirrored) => {
    box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c)
    if (!box.intersectsBox(bounds)) return
    stamp++
    const test = item => {
      if (item.seen === stamp) return
      item.seen = stamp
      if (!box.intersectsBox(item.box)) return
      const { slice, ray } = item
      if (!ray) {
        corners[0].copy(a).applyMatrix4(slice.into)
        corners[1].copy(b).applyMatrix4(slice.into)
        corners[2].copy(c).applyMatrix4(slice.into)
        local.setFromPoints(corners)
        if (!local.intersectsBox(slice.keep)) return
        const inside = clip(corners, slice.keep)
        if (inside.length) note(slice, inside.map(p => p.x), inside.map(p => p.y), name, mesh)
        return
      }
      if (!ray.intersectTriangle(a, b, c, false, hit)) return
      // The nearest thing over the deck, to tell a roof from ground seen from beneath.
      const height = BOTTOM + hit.distanceTo(ray.origin)
      if (height > BURIED || (item.above && item.above.height <= height)) return
      normal.subVectors(c, b).cross(ab.subVectors(a, b))
      item.above = { height, name, mesh, back: normal.dot(ray.direction) > 0 !== mirrored }
    }
    // A sheet far wider than the course is cheaper tried against everything.
    const span = (box.max.x - box.min.x + CELL) * (box.max.y - box.min.y + CELL) * (box.max.z - box.min.z + CELL)
    if (span > grid.size * CELL ** 3) for (const list of grid.values()) list.forEach(test)
    else cells(box, k => grid.get(k)?.forEach(test))
  }

  scene.updateMatrixWorld(true)
  scene.traverseVisible(o => {
    if (!solid(o) || o.material === scene.userData.sky) return
    const position = o.geometry.getAttribute('position')
    const index = o.geometry.index?.array
    const materials = [o.material].flat()
    const name = `${materials[0].name || o.name || o.geometry.type}`
    const count = index?.length ?? position.count
    o.geometry.computeBoundingBox()
    for (let n = 0; n < (o.isInstancedMesh ? o.count : 1); n++) {
      if (o.isInstancedMesh) o.getMatrixAt(n, matrix)
      else matrix.identity()
      matrix.premultiply(o.matrixWorld)
      if (!reach.copy(o.geometry.boundingBox).applyMatrix4(matrix).intersectsBox(bounds)) continue
      const mirrored = matrix.determinant() < 0
      for (let k = 0; k < count; k += 3) {
        a.fromBufferAttribute(position, index ? index[k] : k).applyMatrix4(matrix)
        b.fromBufferAttribute(position, index ? index[k + 1] : k + 1).applyMatrix4(matrix)
        c.fromBufferAttribute(position, index ? index[k + 2] : k + 2).applyMatrix4(matrix)
        triangle(name, o, mirrored)
      }
    }
  })
  buried(probes, found, note)
  return [...found.values()].sort((x, y) => x.branch - y.branch || x.d - y.d)
}

/**
 * Ground that has risen past the whole volume crosses no wire and only shows the probes its
 * underside, as an open-bottomed thing high overhead also does. It is ground where the same mesh
 * cuts into the volume close by, and from there for as long as the underside goes on.
 */
function buried(probes, found, note) {
  const under = probes.filter(p => p.above?.back && p.above.height > TOP)
  for (let grew = true; grew; ) {
    grew = false
    for (const item of under) {
      if (item.done) continue
      const { slice, above, lane } = item
      const near = [...found.values()].some(
        s => s.branch === slice.branch && Math.abs(s.d - slice.d) <= STEP * 2 && s.meshes.has(above.mesh),
      )
      if (!near) continue
      note(slice, [lane], [above.height], above.name + ' (under)', above.mesh)
      item.done = grew = true
    }
  }
}

/** Every kit model a world's scenery may ask for, its own before the shared one. */
async function assetsFor(t, world) {
  const { scenery, assets } = await headless(t)
  const [own, core] = await Promise.all([worldKit(world), worldKit('..')])
  const block = assets.model
  return {
    scenery,
    assets: { ...assets, model: name => own.getObjectByName(name) ?? core.getObjectByName(name) ?? block() },
  }
}

/** Build one track's scenery alone and probe it. */
export async function clearance(t, id, reverse = false) {
  const track = new Track(id, reverse)
  const { scenery, assets } = await assetsFor(t, track.world)
  const scene = new T.Scene()
  scenery(scene, track, assets)
  const stations = probe(track, scene)
  return { track, stations, ...summary(stations) }
}

/** Metres of road intruded on, the worst depth, and the runs of stations they make up. */
export function summary(stations) {
  const runs = []
  for (const s of stations) {
    let run = runs.at(-1)
    if (!run || run.branch !== s.branch || s.d - run.to > STEP * 2)
      runs.push((run = { branch: s.branch, from: s.d, to: s.d, depth: 0, low: Infinity, lo: Infinity, hi: -Infinity, names: new Set() }))
    run.to = s.d
    run.depth = Math.max(run.depth, s.depth)
    run.low = Math.min(run.low, s.low)
    for (const lane of s.lanes) (run.lo = Math.min(run.lo, lane)), (run.hi = Math.max(run.hi, lane))
    for (const name of s.names) run.names.add(name)
  }
  return {
    metres: Math.round(stations.reduce((sum, s) => sum + s.metres, 0)),
    depth: Math.round(Math.max(0, ...stations.map(s => s.depth)) * 10) / 10,
    runs,
  }
}

export const describe = run =>
  `${run.branch < 0 ? 'main' : 'branch ' + run.branch} ${run.from.toFixed(0)}-${run.to.toFixed(0)} m, ` +
  `lanes ${run.lo.toFixed(1)}..${run.hi.toFixed(1)}, ` +
  `${run.low.toFixed(1)}-${run.depth.toFixed(1)} m over the deck: ${[...run.names].join(', ')}`
