import * as T from 'three'
import { CIRCUIT_STRIP } from './strip.ts'
import { Horizon, place, tallest, type Occluder, type Target } from './occlusion.ts'
import type { Fade } from './imposter.ts'

// Each road (the main line and every branch) and its rail strips share a topology. Cull
// short stretches together with one index buffer per road, keeping distant switchbacks visible.
// Strips merged by material bring a table of their own sections instead.
class Road {
  private strips: T.BufferGeometry[]
  private source: Uint16Array | Uint32Array
  private index: T.BufferAttribute
  private sections: { sphere: T.Sphere; start: number; end: number; visible: boolean }[] = []

  constructor(strips: T.BufferGeometry[]) {
    this.strips = strips
    const floor = strips[0]
    this.source = (floor.index!.array as Uint16Array).slice()
    this.index = new T.BufferAttribute(this.source.slice(), 1).setUsage(T.DynamicDrawUsage)
    strips.forEach(strip => {
      strip.setIndex(this.index)
      strip.setDrawRange(0, this.source.length)
    })
    const vertex = new T.Vector3()
    const box = new T.Box3()
    // Twelve stretches at a time. Gaps leave holes in the index, so read vertices from it.
    const twelve = 72 * (floor.userData.columns ?? 1)
    const table: [number, number][] =
      floor.userData.sections ??
      Array.from({ length: Math.ceil(this.source.length / twelve) }, (_, i) => [
        i * twelve,
        Math.min((i + 1) * twelve, this.source.length),
      ])
    for (const [start, end] of table) {
      box.makeEmpty()
      for (const strip of strips) {
        const points = strip.getAttribute('position')
        for (let k = start; k < end; k++)
          box.expandByPoint(vertex.fromBufferAttribute(points, this.source[k]))
      }
      const sphere = box.getBoundingSphere(new T.Sphere())
      sphere.radius += 5
      this.sections.push({ sphere, start, end, visible: true })
    }
  }

  update(frustum: T.Frustum, full: boolean) {
    let changed = false
    for (const section of this.sections) {
      const draw = full || frustum.intersectsSphere(section.sphere)
      if (section.visible !== draw) changed = true
      section.visible = draw
    }
    if (!changed) return
    let offset = 0
    for (const { visible, start, end } of this.sections) {
      if (!visible) continue
      this.index.array.set(this.source.subarray(start, end), offset)
      offset += end - start
    }
    this.index.clearUpdateRanges()
    this.index.addUpdateRange(0, offset)
    this.index.needsUpdate = true
    this.strips.forEach(strip => strip.setDrawRange(0, offset))
  }
}

const NEAR = 1
const FAR = 2

/** One buffer of an instanced mesh, holding the chosen instances at its front. */
function compact(mesh: T.InstancedMesh, original: Float32Array, state: Uint8Array, bit: number) {
  const instance = mesh.instanceMatrix
  let count = 0
  for (let i = 0; i < state.length; i++) {
    if (!(state[i] & bit)) continue
    instance.array.set(original.subarray(i * 16, i * 16 + 16), count * 16)
    count++
  }
  mesh.count = count
  mesh.visible = count > 0
  if (count) {
    instance.clearUpdateRanges()
    instance.addUpdateRange(0, count * 16)
    instance.needsUpdate = true
  }
}

// Three culls an InstancedMesh as one object. A batch covering an entire course
// therefore submits every tower or cliff on every draw, even on the opposite straight.
// Retain an immutable copy and compact visible transforms into the front of the buffer.
class Batch {
  mesh: T.InstancedMesh
  original: Float32Array
  bounds: T.Sphere[]
  state: Uint8Array
  /** The occlusion target that answers for each instance. */
  ids!: Int32Array
  /** Quads that replace the instances beyond the fade distance. */
  far?: T.InstancedMesh
  /** Metres from the eye, over the ground, between which this form of a module is drawn. */
  private band?: [number, number]
  private colors?: Float32Array
  /** Holds every instance, so that a batch out of sight is passed over whole. */
  private all = new T.Sphere()
  private empty = false
  constructor(mesh: T.InstancedMesh) {
    this.mesh = mesh
    mesh.frustumCulled = false
    mesh.userData.unculled = 'culled instance by instance'
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.original = new Float32Array(mesh.instanceMatrix.array)
    this.state = new Uint8Array(mesh.count).fill(NEAR)
    this.far = mesh.userData.far
    this.band = mesh.userData.band
    if (mesh.instanceColor) this.colors = new Float32Array(mesh.instanceColor.array)
    this.far?.instanceMatrix.setUsage(T.DynamicDrawUsage)
    const m = new T.Matrix4()
    mesh.geometry.computeBoundingBox()
    this.bounds = Array.from({ length: mesh.count }, (_, i) => {
      mesh.getMatrixAt(i, m)
      const box = mesh.geometry.boundingBox!.clone().applyMatrix4(m)
      const bound = box.getBoundingSphere(new T.Sphere())
      bound.radius += 2
      return bound
    })
    const box = new T.Box3()
    for (const b of this.bounds) {
      box.expandByPoint(b.center.clone().addScalar(b.radius))
      box.expandByPoint(b.center.clone().subScalar(b.radius))
    }
    box.getBoundingSphere(this.all)
  }

  /** Whether no instance can be drawn: all out of view, or all beyond the band of this form. */
  private out(frustum: T.Frustum, eye: T.Vector3, low: boolean) {
    if (!frustum.intersectsSphere(this.all)) return true
    const { center, radius } = this.all
    return !!this.band && !low && Math.hypot(center.x - eye.x, center.z - eye.z) - radius > this.band[1]
  }

  /**
   * Widen the box of each placement by this batch's instances of it. The meshes and levels of
   * detail of one module stand on the same matrix, and are hidden or shown together.
   */
  claim(places: Map<string, number>, boxes: T.Box3[]) {
    const m = new T.Matrix4()
    const box = new T.Box3()
    this.ids = Int32Array.from(this.bounds, (_, i) => {
      m.fromArray(this.original, i * 16)
      box.copy(this.mesh.geometry.boundingBox!).applyMatrix4(m)
      const key = m.elements.map(v => Math.round(v * 100)).join()
      let id = places.get(key)
      if (id === undefined) {
        places.set(key, (id = boxes.length))
        boxes.push(box.clone())
      } else boxes[id].union(box)
      return id
    })
  }

  update(frustum: T.Frustum, full: boolean, eye: T.Vector3, quads: boolean, low: boolean, targets?: Target[]) {
    const none = !full && this.out(frustum, eye, low)
    // Nothing to draw, and already nothing drawn.
    if (none && this.empty) return
    this.empty = none
    let changed = 0
    const fade: Fade | undefined = quads ? this.far?.userData.fade : undefined
    for (let i = 0; i < this.bounds.length; i++) {
      let show = NEAR
      // `full` keeps everything for the shadow atlas, which quads are no part of.
      if (!full && (none || !frustum.intersectsSphere(this.bounds[i]) || targets?.[this.ids[i]].hidden)) show = 0
      else if (this.band) {
        // The shadow atlas and the low setting take the light form everywhere.
        const d = Math.hypot(this.original[i * 16 + 12] - eye.x, this.original[i * 16 + 14] - eye.z)
        const light = this.band[1] === Infinity
        show = full || low ? (light ? NEAR : 0) : d >= this.band[0] && d < this.band[1] ? NEAR : 0
      } else if (fade) {
        // The same distance as in the dissolve shaders, so that no pixel is left out.
        const o = this.original,
          k = i * 16
        const radius = Math.hypot(o[k], o[k + 1], o[k + 2])
        const d = Math.hypot(o[k + 12] - eye.x, o[k + 14] - eye.z) - radius
        const from = fade.from.value
        show = (full || d < from + fade.length.value + 1 ? NEAR : 0) | (d > from - 1 ? FAR : 0)
      }
      changed |= this.state[i] ^ show
      this.state[i] = show
    }
    if (changed & NEAR) {
      compact(this.mesh, this.original, this.state, NEAR)
      if (this.colors) this.paint()
    }
    if (this.far && changed & FAR) compact(this.far, this.original, this.state, FAR)
  }

  /** Keep each instance's colour beside its transform. */
  private paint() {
    const colors = this.mesh.instanceColor!
    let count = 0
    for (let i = 0; i < this.state.length; i++) {
      if (!(this.state[i] & NEAR)) continue
      colors.array.set(this.colors!.subarray(i * 3, i * 3 + 3), count++ * 3)
    }
    colors.needsUpdate = true
  }
}

export class Visibility {
  private roads: Road[]
  private batches: Batch[] = []
  private view = new T.Frustum()
  private projection = new T.Matrix4()
  private limit: number
  private frames = 0
  /** Occlusion for the eye and for its reflection, which see past different things. */
  private horizons: { horizon: Horizon; targets: Target[] }[] = []
  /** Off for comparison stills. */
  occlusion = true
  /** Off on the low setting, whose rocks are cheaper to draw than a quad that stands in for one. */
  imposters = true
  /** On the low setting, which draws every module in its light form. */
  low = false
  private eye = new T.Vector3()
  /** A cinematic camera roams far from the road: see to the far plane and hide nothing. */
  free = false
  constructor(scene: T.Scene) {
    const roads = new Map<unknown, T.BufferGeometry[]>()
    scene.traverse(o => {
      if (!(o instanceof T.Mesh) || o.geometry.name !== CIRCUIT_STRIP) return
      const key: unknown = o.geometry.userData.sections ? o.geometry : o.geometry.userData.road
      if (!roads.has(key)) roads.set(key, [])
      roads.get(key)!.push(o.geometry)
    })
    this.roads = [...roads.values()].map(strips => new Road(strips))
    // Very clear worlds name their own cull distance.
    this.limit = scene.userData.far ?? 2.23 / (scene.fog as T.FogExp2).density
    scene.traverse(o => {
      if (o instanceof T.InstancedMesh && (o.count > 1 || o.userData.band) && !o.userData.dynamic)
        this.batches.push(new Batch(o))
    })
    const occluders: Occluder[] = []
    const m = new T.Matrix4()
    for (const batch of this.batches) {
      const local: Occluder[] | undefined = batch.mesh.userData.occluders
      if (!local) continue
      for (let i = 0; i < batch.bounds.length; i++)
        place(local, m.fromArray(batch.original, i * 16), occluders)
    }
    if (occluders.length) {
      const places = new Map<string, number>()
      const boxes: T.Box3[] = []
      for (const batch of this.batches) batch.claim(places, boxes)
      const standing = tallest(occluders)
      for (let eye = 0; eye < 2; eye++) {
        const targets = boxes.map(box => ({
          x: (box.min.x + box.max.x) / 2,
          z: (box.min.z + box.max.z) / 2,
          r: Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2,
          top: box.max.y,
          hidden: false,
        }))
        const horizon = new Horizon(standing, targets, scene.userData.floor ?? -Infinity)
        this.horizons.push({ horizon, targets })
      }
    }
  }

  /** Cull for a shadow cascade: all that its box holds, near or far from the eye, hidden or not. */
  cast(camera: T.Camera) {
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.view.setFromProjectionMatrix(this.projection)
    for (const road of this.roads) road.update(this.view, false)
    for (const batch of this.batches) batch.update(this.view, false, this.eye, false, this.low)
  }

  /** Cull for `camera`: the eye, or with `mirror` its reflection in the road. */
  update(camera: T.PerspectiveCamera, shadowPass: boolean, mirror: boolean) {
    // A small margin around bends. Ripples in the water reach past the edges of a reflection.
    this.projection.copy(camera.projectionMatrix)
    this.projection.elements[0] *= mirror ? 0.85 : 0.96
    this.projection.elements[5] *= mirror ? 0.72 : 0.95
    this.projection.multiply(camera.matrixWorldInverse)
    this.view.setFromProjectionMatrix(this.projection)
    if (!this.free) this.view.planes[4].constant -= Math.max(0, camera.far - this.limit)
    for (const road of this.roads) road.update(this.view, shadowPass)
    const occlusion = this.occlusion && !this.free && !shadowPass ? this.horizons[Number(mirror)] : undefined
    // The eye and the mirror sweep on alternate frames. The mirror is culled first.
    if (mirror && !shadowPass) this.frames++
    occlusion?.horizon.update(camera.position, this.frames % 2 === Number(mirror))
    if (!mirror) this.eye.copy(camera.position)
    for (const batch of this.batches)
      batch.update(this.view, shadowPass, camera.position, this.imposters, this.low, occlusion?.targets)
  }
}
