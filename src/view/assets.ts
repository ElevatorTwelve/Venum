import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { HULLS, PAINTS, type Hull } from '../race/catalog.ts'
import { crossPaint } from './livery.ts'
import { hullWet } from './damage.ts'
import { dropPack, loadPack, PACKS, type Pack } from './packs.ts'
import { loadShip, shipMaps, wear } from './ships.ts'
import { DROPLETS, GRIME, PUDDLE, ROAD, surfaceMaps, type SurfaceMaps } from './pbr.ts'
import type { Tier, TierName } from './tiers.ts'
import type { Frame } from '../race/track.ts'
import { GROUND } from './layout.ts'
import type { WorldModule } from './worlds/types.ts'

export type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void

export function texture(w: number, h: number, draw: Draw) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!, w, h)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.anisotropy = 4
  return map
}

export function radial(stops: [number, string][]) {
  return texture(128, 128, c => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    for (const [at, color] of stops) g.addColorStop(at, color)
    c.fillStyle = g
    c.fillRect(0, 0, 128, 128)
  })
}

const back = new T.Vector3()
export function basis(f: Frame, out = new T.Matrix4()) {
  return out.makeBasis(f.right, f.up, back.copy(f.forward).negate())
}

export function place(obj: T.Object3D, f: Frame, lane = 0, height = 0) {
  f.point(lane, height, obj.position)
  obj.quaternion.setFromRotationMatrix(basis(f))
  return obj
}

export function unlit(color: T.ColorRepresentation, brightness = 1, map?: T.Texture) {
  return new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(brightness), map: map ?? null })
}

export function plane(w: number, h: number, material: T.Material) {
  return new T.Mesh(new T.PlaneGeometry(w, h), material)
}

/** A vertical unit-box transform. The anchor can be on a banked or sloping frame. */
export function pier(anchor: T.Vector3, width: number, ground = GROUND) {
  const bottom = ground - 2
  const top = Math.max(bottom + 0.1, anchor.y)
  return new T.Matrix4()
    .makeScale(width, top - bottom, width)
    .setPosition(anchor.x, (top + bottom) * 0.5, anchor.z)
}

export function instance(parent: T.Object3D, obj: T.Object3D, matrices: T.Matrix4[]) {
  obj.traverse(child => {
    if (!(child instanceof T.Mesh)) return
    const mesh = new T.InstancedMesh(child.geometry, child.material, matrices.length)
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m))
    parent.add(mesh)
  })
}

export function disposeTree(root: T.Object3D) {
  const seen = new Set<{ dispose(): void }>()
  root.traverse(o => {
    if (o instanceof T.InstancedMesh) seen.add(o)
    if (!(o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points || o instanceof T.Sprite))
      return
    if (!o.geometry.userData.shared && !(o instanceof T.Sprite)) seen.add(o.geometry)
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.userData.shared) continue
      for (const t of Object.values(m)) {
        if (t instanceof T.Texture && !t.userData.shared) seen.add(t)
      }
      seen.add(m)
    }
  })
  for (const resource of seen) resource.dispose()
  root.clear()
}

/** A world's own models, and everything to be released with them. */
type Place = { key: string; limit: number; pack?: string; root: T.Group }
type Racer = { group: T.LOD; limits: string; maps: T.Texture[] }
type Surfaces = { road: SurfaceMaps; grime: T.Texture; puddles: T.Texture; droplets: T.Texture }

/** Release what a set of models holds, shared or not: nothing else uses it. */
function release(root: T.Object3D) {
  const seen = new Set<{ dispose(): void }>()
  const add = (m: T.Material) => {
    seen.add(m)
    for (const value of Object.values(m)) if (value instanceof T.Texture) seen.add(value)
    if (m.userData.simple) add(m.userData.simple)
  }
  root.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    seen.add(o.geometry)
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) add(m)
  })
  for (const resource of seen) resource.dispose()
  root.clear()
}

/** Full 4K ship maps only where there is the screen and the memory to show them. */
function cap() {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8
  return memory < 8 || Math.max(screen.width, screen.height) * devicePixelRatio < 1900 ? 2048 : 4096
}

/** Share of a load that has finished, 0..1. */
export type Progress = (share: number) => void

/**
 * Everything drawn that is not built at runtime. The core chunk is read at once; hulls and a
 * world's own chunk are read when a race or the hangar first asks for them.
 */
export class Assets {
  scene: T.Group
  environment: T.Texture
  normal: T.CanvasTexture
  roughness: T.CanvasTexture
  /** The baked wet-deck sets, once a race has been entered. */
  surfaces?: Surfaces
  glow = radial([
    [0, '#fff'],
    [0.13, '#ffffffaf'],
    [0.36, '#ffffff40'],
    [0.7, '#ffffff0d'],
    [1, '#ffffff00'],
  ])
  shadow = radial([
    [0, '#000d'],
    [0.38, '#000b'],
    [0.72, '#0005'],
    [1, '#0000'],
  ])
  private renderer: T.WebGLRenderer
  private core: Pack
  private racers: Racer[] = []
  private place?: Place
  private stale: Place[] = []
  private surfaced = 0
  private queue: Promise<unknown> = Promise.resolve()

  static async load(renderer: T.WebGLRenderer) {
    const core = await loadPack('core')
    const [scene, img, droplets] = await Promise.all([
      core.model('kit.glb'),
      core.image('surface.png'),
      // Every hull wears them, in the hangar as on the road.
      core.map(DROPLETS, { anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), flip: true }),
    ])
    hullWet.map.value = droplets
    return new Assets(renderer, core, scene, img)
  }

  private get anisotropy() {
    return Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
  }

  /** One load at a time: the hangar may still be reading a hull when a race asks for it. */
  private inTurn<V>(load: () => Promise<V>) {
    const next = this.queue.then(load)
    this.queue = next.catch(() => {})
    return next
  }

  /** The three hulls with their maps: `hero`'s at full size, or all of them for the hangar. */
  /** The tier the world in hand was last entered at. */
  tier?: TierName

  hulls(tier: Tier, hero?: Hull, progress?: Progress) {
    return this.inTurn(() => this.readHulls(tier, hero, progress))
  }

  private async readHulls(tier: Tier, hero?: Hull, progress?: Progress) {
    const limit = cap()
    for (const [hull, { name }] of HULLS.entries()) {
      const id = 'ship-' + name.toLowerCase()
      const own = hero === undefined || hull === hero
      const limits = (own ? tier.hero : [tier.rivals, tier.rivals, tier.rivals, tier.rivals]).map(v =>
        Math.min(v, limit),
      )
      let racer = this.racers[hull]
      if (!racer || racer.limits !== limits.join()) {
        const pack = await loadPack(id)
        const group = racer?.group ?? (await loadShip(pack, name, hull))
        const maps = await shipMaps(pack, this.anisotropy, limits)
        for (const map of racer?.maps ?? []) map.dispose()
        wear(group, hull, maps)
        if (!racer) this.scene.add(group)
        racer = this.racers[hull] = { group, limits: limits.join(), maps }
      }
      progress?.((hull + 1) / HULLS.length)
    }
  }

  private async deck(limit: number) {
    if (this.surfaced === limit) return
    // The deck is seen almost edge on, so it takes all the anisotropy the machine has.
    const full = this.renderer.capabilities.getMaxAnisotropy()
    const { anisotropy, core } = this
    const [road, grime, puddles] = await Promise.all([
      surfaceMaps(core, ROAD, full, limit),
      ...[GRIME, PUDDLE].map(file => core.map(file, { anisotropy, limit, flip: true })),
    ] as const)
    const old = this.surfaces
    if (old)
      for (const map of [old.road.map, old.road.normalMap, old.road.orm, old.grime, old.puddles])
        map.dispose()
    this.surfaces = {
      road: road as SurfaceMaps,
      grime: grime as T.Texture,
      puddles: puddles as T.Texture,
      droplets: hullWet.map.value!,
    }
    this.surfaced = limit
  }

  /**
   * Make ready for a race: the hulls, the deck and the world's own chunk. The world left behind
   * stays until `sweep`, so that its programs carry over.
   */
  enter(world: WorldModule, tier: Tier, hero: Hull, progress?: Progress) {
    return this.inTurn(() => this.readWorld(world, tier, hero, progress))
  }

  private async readWorld(world: WorldModule, tier: Tier, hero: Hull, progress?: Progress) {
    this.tier = tier.name
    const chunk = world.models ? 'world-' + world.key : undefined
    // Weighted by the bytes each part reads.
    const ships = HULLS.reduce((sum, h) => sum + (PACKS['ship-' + h.name.toLowerCase()] ?? 1), 0)
    const own = chunk ? (PACKS[chunk] ?? 1) : 0
    const share = ships / (ships + own + 1)
    progress?.(0.02)
    await this.readHulls(tier, hero, s => progress?.(s * share))
    await this.deck(tier.world)
    const place = this.place
    if (place?.key === world.key && place.limit === tier.world) return progress?.(1)
    const root = new T.Group()
    // Back to a world not yet let go of.
    const kept = this.stale.findIndex(p => p.key === world.key && p.limit === tier.world)
    if (kept >= 0) this.place = this.stale.splice(kept, 1)[0]
    else {
      if (world.models) {
        const pack = await loadPack(chunk!)
        progress?.(share + (1 - share) * 0.4)
        const made = await world.models(pack, {
          anisotropy: this.anisotropy,
          limit: tier.world,
          core: this.core,
        })
        root.add(...made)
      }
      this.place = { key: world.key, limit: tier.world, pack: chunk, root }
    }
    if (place) this.stale.push(place)
    progress?.(1)
  }

  /** Free the worlds left behind: their geometry, maps and text. */
  sweep() {
    for (const { key, pack, root } of this.stale) {
      release(root)
      if (pack && key !== this.place?.key) dropPack(pack)
    }
    this.stale.length = 0
  }

  private constructor(renderer: T.WebGLRenderer, core: Pack, scene: T.Group, img: HTMLImageElement) {
    this.renderer = renderer
    this.core = core
    this.scene = scene
    const env = new RoomEnvironment()
    const pmrem = new T.PMREMGenerator(renderer)
    this.environment = pmrem.fromScene(env, 0.025, 0.1, 100, { size: 128 }).texture
    pmrem.dispose()
    env.dispose()
    const unpack = (rough: boolean) =>
      texture(img.width, img.height, (c, w, h) => {
        c.drawImage(img, 0, 0)
        const data = c.getImageData(0, 0, w, h)
        for (let i = 0; i < data.data.length; i += 4) {
          const a = data.data
          if (rough) {
            a[i] = a[i + 1] = a[i + 2]
          } else {
            a[i + 2] = 255
          }
        }
        c.putImageData(data, 0, 0)
      })
    this.normal = unpack(false)
    this.roughness = unpack(true)
    this.normal.colorSpace = this.roughness.colorSpace = T.NoColorSpace
    for (const map of [this.glow, this.shadow, this.normal, this.roughness, this.environment]) {
      map.userData.shared = true
    }
    // Track furniture from kit.glb. The racers join it already dressed.
    const finished = new Set<T.Material>()
    scene.traverse(o => {
      if (!(o instanceof T.Mesh)) return
      o.geometry.userData.shared = true
      const mat: T.MeshStandardMaterial = o.material
      mat.userData.shared = true
      if (['Ion', 'Hot', 'Light'].includes(mat.name)) {
        mat.emissive.copy(mat.color)
        mat.emissiveIntensity = mat.name === 'Hot' ? 3.1 : mat.name === 'Ion' ? 1.5 : 2.2
      } else {
        const pos = o.geometry.getAttribute('position')
        const uv = new Float32Array(pos.count * 2)
        for (let i = 0; i < pos.count; i++) {
          uv[2 * i] = (pos.getX(i) + pos.getY(i) * 0.55) * 0.45
          uv[2 * i + 1] = (pos.getZ(i) + pos.getY(i) * 0.57) * 0.45
        }
        o.geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
        mat.normalMap = this.normal
        mat.normalScale.setScalar(0.12)
        mat.roughnessMap = this.roughness
        if (!finished.has(mat)) mat.roughness *= 1.65
        finished.add(mat)
      }
    })
  }

  /** A model by name: the current world's own first, then the shared ones. */
  model(name: string) {
    return (this.place?.root.getObjectByName(name) ?? this.scene.getObjectByName(name))!
  }

  /** A racer with materials of its own, so that paint and damage never reach another ship. */
  ship(hull: Hull, paint: number) {
    const obj = this.model(HULLS[hull].name).clone()
    const made = new Map<T.Material, T.MeshStandardMaterial>()
    obj.traverse(child => {
      if (!(child instanceof T.Mesh)) return
      let m = made.get(child.material)
      if (!m) {
        m = child.material.clone() as T.MeshStandardMaterial
        m.userData = { ...m.userData, own: true, shared: false }
        if (m.name === 'Livery') m.color.set(PAINTS[paint][1])
        made.set(child.material, m)
      }
      child.material = m
    })
    crossPaint(obj)
    return obj
  }

  flare(color: T.ColorRepresentation, width: number, height = width, opacity = 1) {
    const sprite = new T.Sprite(
      new T.SpriteMaterial({
        color,
        map: this.glow,
        blending: T.AdditiveBlending,
        opacity,
        transparent: true,
        depthWrite: false,
      }),
    )
    sprite.scale.set(width, height, 1)
    return sprite
  }
}
