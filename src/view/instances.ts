/*
 * Draw-call batching for many small things. Animated props keep their own little scene graph
 * off stage (a rig) and are drawn as one instanced mesh per geometry and material; glow
 * sprites share one instanced billboard.
 */
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const shown = (o: T.Object3D) => {
  for (let at: T.Object3D | null = o; at; at = at.parent) if (!at.visible) return false
  return true
}

/** Frustum test for something `reach` metres across, with room for a reflection. */
const around = new T.Sphere()
function near(frustum: T.Frustum | undefined, m: T.Matrix4, reach: number) {
  if (!frustum) return true
  around.center.setFromMatrixPosition(m)
  around.radius = reach + 12
  return frustum.intersectsSphere(around)
}

/** Meshes of one material are split by map square once they are worth culling apart. */
const HEAVY = 2000
const SQUARE = 400

/**
 * Bake everything under `still`, which never moves, into one mesh per material in `scene`.
 * Sprites are moved across as they are. `shared` geometry is not disposed.
 */
export function weld(scene: T.Object3D, still: T.Object3D, shared?: T.BufferGeometry) {
  still.updateMatrixWorld(true)
  // By material, and by the attributes a part has: unlike ones cannot be merged.
  const sets = new Map<string, [T.Material, T.BufferGeometry[]]>()
  const loose: T.Object3D[] = []
  still.traverse(o => {
    if (o instanceof T.Mesh) {
      const key = o.material.id + ' ' + Object.keys(o.geometry.attributes).sort().join()
      let list = sets.get(key)
      if (!list) sets.set(key, (list = [o.material, []]))
      list[1].push(o.geometry.clone().applyMatrix4(o.matrixWorld))
    } else if (o instanceof T.Sprite || o instanceof T.Points) loose.push(o)
  })
  still.traverse(o => {
    if (o instanceof T.Mesh && o.geometry !== shared && !o.geometry.userData.shared) o.geometry.dispose()
  })
  for (const o of loose) scene.attach(o)
  const centre = new T.Vector3()
  for (const [material, list] of sets.values()) {
    const size = (g: T.BufferGeometry) => (g.index?.count ?? g.attributes.position.count) / 3
    const heavy = list.reduce((sum, g) => sum + size(g), 0) > HEAVY
    const squares = new Map<string, T.BufferGeometry[]>()
    for (const g of list) {
      g.computeBoundingBox()
      g.boundingBox!.getCenter(centre)
      const key = heavy ? Math.floor(centre.x / SQUARE) + ',' + Math.floor(centre.z / SQUARE) : ''
      let part = squares.get(key)
      if (!part) squares.set(key, (part = []))
      part.push(g)
    }
    for (const part of squares.values()) {
      // Faceted solids come without an index.
      const flat = part.some(g => !g.index)
      const merged = mergeGeometries(flat ? part.map(g => (g.index ? g.toNonIndexed() : g)) : part)
      scene.add(new T.Mesh(merged, material))
    }
    list.forEach(g => g.dispose())
  }
}

export class Instancer {
  private parts: T.Mesh[]
  private buckets = new Map<string, T.InstancedMesh>()
  private reach: number[]

  /** A part whose material changes lists them all in `userData.materials`. */
  constructor(scene: T.Object3D, parts: T.Mesh[]) {
    this.parts = parts
    const capacity = new Map<T.BufferGeometry, number>()
    const pairs = new Map<string, [T.BufferGeometry, T.Material]>()
    const materials = new Map<T.BufferGeometry, Set<T.Material>>()
    for (const { geometry, material, userData } of parts) {
      capacity.set(geometry, (capacity.get(geometry) ?? 0) + 1)
      let list = materials.get(geometry)
      if (!list) materials.set(geometry, (list = new Set()))
      for (const m of userData.materials ?? [material]) list.add(m)
    }
    for (const [geometry, list] of materials)
      for (const m of list) pairs.set(geometry.id + ':' + m.id, [geometry, m])
    for (const [key, [geometry, material]] of pairs) {
      const mesh = new T.InstancedMesh(geometry, material, capacity.get(geometry)!)
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      mesh.frustumCulled = false
      mesh.userData.unculled = 'instances move along the whole course; `sync` culls them one by one'
      mesh.userData.dynamic = true
      mesh.count = 0
      scene.add(mesh)
      this.buckets.set(key, mesh)
    }
    this.reach = parts.map(p => {
      p.geometry.computeBoundingSphere()
      const { center, radius } = p.geometry.boundingSphere!
      return center.length() + radius
    })
    for (const [i, { geometry, material, userData, matrixWorld }] of parts.entries())
      for (const m of userData.materials ?? [material]) {
        const bucket = this.buckets.get(geometry.id + ':' + m.id)!
        const size = this.reach[i] * matrixWorld.getMaxScaleOnAxis()
        bucket.userData.reach = Math.max(bucket.userData.reach ?? 0, size)
      }
  }

  get meshes() {
    return [...this.buckets.values()]
  }

  /** The rigs' world matrices must be current. */
  sync(frustum?: T.Frustum) {
    for (const mesh of this.buckets.values()) mesh.count = 0
    for (let i = 0; i < this.parts.length; i++) {
      const part = this.parts[i]
      if (!shown(part)) continue
      const size = this.reach[i] * part.matrixWorld.getMaxScaleOnAxis()
      if (!near(frustum, part.matrixWorld, size)) continue
      const mesh = this.buckets.get(part.geometry.id + ':' + (part.material as T.Material).id)!
      mesh.setMatrixAt(mesh.count++, part.matrixWorld)
    }
    for (const mesh of this.buckets.values()) {
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}

const vertexShader = `
  attribute vec3 centre;
  attribute vec2 size;
  attribute vec4 tone;
  varying vec2 tex;
  varying vec4 shade;
  #include <fog_pars_vertex>
  void main(){
    tex = uv;
    shade = tone;
    vec4 mvPosition = viewMatrix*vec4(centre,1.);
    mvPosition.xy += position.xy*size;
    gl_Position = projectionMatrix*mvPosition;
    #include <fog_vertex>
  }
`
// The same steps, in the same order, as three's sprite shader.
const fragmentShader = `
  uniform sampler2D map;
  varying vec2 tex;
  varying vec4 shade;
  #include <fog_pars_fragment>
  void main(){
    vec4 texel = texture2D(map, tex);
    gl_FragColor = vec4(shade.rgb*texel.rgb, shade.a*texel.a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

/** Additive glow billboards that all use one map, drawn in a single call. */
export class Billboards {
  mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private centre: T.InstancedBufferAttribute
  private size: T.InstancedBufferAttribute
  private tone: T.InstancedBufferAttribute
  private count = 0

  constructor(map: T.Texture, capacity: number) {
    const quad = new T.PlaneGeometry(1, 1)
    const geometry = new T.InstancedBufferGeometry()
    geometry.index = quad.index
    geometry.setAttribute('position', quad.getAttribute('position'))
    geometry.setAttribute('uv', quad.getAttribute('uv'))
    const attribute = (name: string, width: number) => {
      const a = new T.InstancedBufferAttribute(new Float32Array(capacity * width), width)
      geometry.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
      return a
    }
    this.centre = attribute('centre', 3)
    this.size = attribute('size', 2)
    this.tone = attribute('tone', 4)
    this.mesh = new T.Mesh(
      geometry,
      new T.ShaderMaterial({
        fog: true,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), map: { value: map } },
        vertexShader,
        fragmentShader,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.userData.unculled = 'instances lie all over the course, culled as they are written'
    this.mesh.renderOrder = 1
    this.mesh.userData.dynamic = true
  }

  begin() {
    this.count = 0
  }

  push(x: number, y: number, z: number, width: number, height: number, color: T.Color, opacity: number) {
    const i = this.count++
    this.centre.setXYZ(i, x, y, z)
    this.size.setXY(i, width, height)
    this.tone.setXYZW(i, color.r, color.g, color.b, opacity)
  }

  end() {
    this.mesh.geometry.instanceCount = this.count
    this.mesh.visible = this.count > 0
    if (!this.count) return
    for (const a of [this.centre, this.size, this.tone]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, this.count * a.itemSize)
      a.needsUpdate = true
    }
  }
}

/** Gathers glow sprites, still or riding a rig, into one billboard mesh. */
export class Flares {
  private batch: Billboards
  private sprites: T.Sprite[]

  constructor(scene: T.Object3D, map: T.Texture, sprites: T.Sprite[]) {
    this.sprites = sprites
    this.batch = new Billboards(map, Math.max(1, sprites.length))
    scene.add(this.batch.mesh)
  }

  sync(frustum?: T.Frustum) {
    this.batch.begin()
    for (const sprite of this.sprites) {
      if (!shown(sprite)) continue
      const e = sprite.matrixWorld.elements
      const width = Math.hypot(e[0], e[1], e[2]),
        height = Math.hypot(e[4], e[5], e[6])
      if (!near(frustum, sprite.matrixWorld, Math.max(width, height))) continue
      const { color, opacity } = sprite.material
      this.batch.push(e[12], e[13], e[14], width, height, color, opacity)
    }
    this.batch.end()
  }
}
