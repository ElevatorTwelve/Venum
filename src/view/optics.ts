/*
 * The high setting's post chain over a floating-point scene with depth:
 *
 *   opaque scene → linear depth → occlusion, reflections, air (half size) → laid over the scene
 *   → see-through things → temporal resolve → motion blur → depth of field → bloom, streak,
 *   adaptation → grade to the screen.
 *
 * Its buffers exist only while it runs.
 */
import * as T from 'three'
import * as glsl from './post.ts'
import { gridUniforms } from './lights.ts'
import { env, noise } from './shading.ts'
import { air } from './atmosphere.ts'
import { nearShadow, seeing } from './cascades.ts'
import type { PostLook, Theme } from './worlds/types.ts'
import { softDepth } from './medium.ts'
import type { Tier } from './tiers.ts'

/** Layer of the see-through things, drawn after the air is laid over the rest. */
export const CLEAR = 2
/** Layer of the ships' solid meshes, drawn again for their velocity. */
export const MOVERS = 3
/** Layer of the engine flames, added after motion blur so that the road cannot smear them. */
export const LATE = 4

/** The theme's anamorphic streak, set when a world is built. */
const streak = { value: new T.Vector3() }
export function grade({ color, strength }: { color: number; strength: number }) {
  const c = new T.Color(color)
  streak.value.set(c.r, c.g, c.b).multiplyScalar(strength)
}

export type Shot = {
  /** True keeps the eye's adaptation where it is, as through a flash. */
  hold?: boolean
  time: number
  dt: number
  look: PostLook
  tier?: Tier
  /** 0..1 boost. */
  boost: number
  /** Strength of motion blur and lens effects, 0 when the player asks for less motion. */
  motion: number
  /** Distance in focus and width of the lens, or nothing for a sharp frame. */
  focus?: { at: number; aperture: number }
  /** Low banks of mist on the deck at `height`. */
  mist?: NonNullable<Theme['mist']> & { height: number }
  /** World height of the hot surface, where `look.heat` names none. */
  heatFloor?: number
  /** Water on the lens, 0..1, and the droplets it is made of. */
  lens?: { amount: number; map: T.Texture }
}

const halton = (i: number, base: number) => {
  let f = 1,
    r = 0
  for (; i > 0; i = Math.floor(i / base)) r += (f /= base) * (i % base)
  return r
}
const JITTER = Array.from({ length: 8 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5])
const LEVELS = 6

type Buffers = ReturnType<typeof allocate>

function allocate(width: number, height: number) {
  const make = (w: number, h: number, options: T.RenderTargetOptions = {}) =>
    new T.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: T.HalfFloatType,
      depthBuffer: false,
      ...options,
    })
  const nearest = { magFilter: T.NearestFilter, minFilter: T.NearestFilter } as const
  const hw = width >> 1,
    hh = height >> 1
  return {
    width,
    height,
    scene: make(width, height, {
      depthBuffer: true,
      depthTexture: new T.DepthTexture(width, height, T.FloatType),
    }),
    depth: make(width, height, { type: T.FloatType, format: T.RedFormat, ...nearest }),
    occlusion: make(hw, hh, { type: T.UnsignedByteType }),
    softened: make(hw, hh, { type: T.UnsignedByteType }),
    ships: make(width, height, { depthBuffer: true, ...nearest }),
    speeds: [make(width, height, nearest), make(width, height, nearest)],
    across: make(Math.ceil(width / glsl.TILE), height, nearest),
    tiles: make(Math.ceil(width / glsl.TILE), Math.ceil(height / glsl.TILE), nearest),
    mirror: make(hw, hh),
    air: make(hw, hh),
    history: [make(width, height), make(width, height)],
    moved: make(width, height),
    /** Made when a world first asks for heat shimmer. */
    heated: undefined as T.WebGLRenderTarget | undefined,
    /** Made when a cinematic first pulls focus. */
    focused: undefined as T.WebGLRenderTarget | undefined,
    make,
    pyramid: Array.from({ length: LEVELS }, (_, i) => make(width >> (i + 1), height >> (i + 1))),
    flare: make(width >> 3, height >> 3),
    level: [make(1, 1), make(1, 1)],
  }
}

const every = (b: Buffers) => [
  b.scene,
  b.depth,
  b.occlusion,
  b.softened,
  b.ships,
  ...b.speeds,
  b.across,
  b.tiles,
  b.mirror,
  b.air,
  ...b.history,
  b.moved,
  ...(b.focused ? [b.focused] : []),
  ...(b.heated ? [b.heated] : []),
  ...b.pyramid,
  b.flare,
  ...b.level,
]

export class Optics {
  private buffers?: Buffers
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private kept = new T.Color()
  private materials = new Map<string, T.ShaderMaterial>()
  private quad = new T.Mesh(new T.PlaneGeometry(2, 2))
  private proj = { value: new T.Vector4() }
  private depthMap = { value: null as T.Texture | null }
  private world = { value: new T.Matrix4() }
  private previous = { value: new T.Matrix4() }
  private unjittered = new T.Matrix4()
  private viewProj = { value: new T.Matrix4() }
  private shipId = { value: 0 }
  private prevModel = { value: new T.Matrix4() }
  /** Where each ship mesh stood a frame ago. */
  private stood = new WeakMap<T.Object3D, T.Matrix4>()
  private shutter = { value: 0 }
  private rush = { value: 0 }
  private centre = { value: new T.Vector2(0.5, 0.55) }
  private mover?: T.ShaderMaterial
  private frame = { value: 0 }
  private eye = new T.Vector3()
  private facing = new T.Vector3()
  private lastEye = new T.Vector3()
  private lastFacing = new T.Vector3()
  private count = 0
  /** Set when the next frame has nothing in common with the last. */
  private cut = true
  /** Passes left out, so that a measuring script can price each by its absence. */
  skip = new Set<string>()

  /** Where the scene is drawn before the passes; for building programs ahead of time. */
  get scene() {
    return this.buffers?.scene
  }

  /** Whether the large buffers exist. */
  get allocated() {
    return !!this.buffers
  }

  private material(name: Exclude<keyof typeof glsl, 'TILE' | 'SKY' | 'movingVertex' | 'movingFragment'>, uniforms: Record<string, T.IUniform>, extra: T.ShaderMaterialParameters = {}) {
    let m = this.materials.get(name)
    if (!m) {
      m = new T.ShaderMaterial({
        name: 'post ' + name,
        vertexShader: glsl.vertex,
        fragmentShader: glsl[name] as string,
        uniforms,
        depthTest: false,
        depthWrite: false,
        ...extra,
      })
      this.materials.set(name, m)
    }
    return m
  }

  private passes() {
    const value = <V>(v: V) => ({ value: v })
    const depth = this.depthMap,
      proj = this.proj,
      frame = this.frame,
      world = this.world
    const trail = { shutter: this.shutter, rush: this.rush, centre: this.centre }
    return {
      linearize: this.material('linearize', { source: value(null), planes: value(new T.Vector2()) }),
      occlusion: this.material('occlusion', {
        depth,
        proj,
        frame,
        size: value(new T.Vector2()),
        focal: value(1),
        radius: value(1.7),
        steps: value(5),
      }),
      soften: this.material('soften', { depth, proj, source: value(null) }),
      velocity: this.material('velocity', { depth, proj, world, previous: this.previous, ships: value(null) }),
      tileAcross: this.material('tileAcross', { source: value(null), ...trail }),
      tileDown: this.material('tileDown', { source: value(null) }),
      reflections: this.material('reflections', {
        depth,
        proj,
        frame,
        world,
        source: value(null),
        noiseMap: value(noise()),
        projection: value(new T.Matrix4()),
        size: value(new T.Vector2()),
        on: value(1),
      }),
      volume: this.material('volume', {
        depth,
        proj,
        frame,
        world,
        eye: value(this.eye),
        fogColor: value(new T.Color()),
        fogDensity: value(0),
        time: value(0),
        fogAir: value(air),
        noiseMap: value(noise()),
        sunColor: env.sunColor,
        haze: value(new T.Vector4()),
        reach: value(105),
        steps: value(new T.Vector3(12, 10, 110)),
        mist: value(new T.Vector4()),
        mistColor: value(new T.Vector3()),
        mistLit: value(new T.Vector3()),
        mistToward: value(new T.Vector3()),
        ...nearShadow,
        ...gridUniforms,
      }),
      apply: this.material(
        'apply',
        {
          depth,
          aoMap: value(null),
          mirrorMap: value(null),
          airMap: value(null),
          halfTexel: value(new T.Vector2()),
          aoStrength: value(1),
        },
        {
          transparent: true,
          blending: T.CustomBlending,
          blendSrc: T.OneFactor,
          blendDst: T.SrcAlphaFactor,
          blendSrcAlpha: T.ZeroFactor,
          blendDstAlpha: T.OneFactor,
        },
      ),
      temporal: this.material('temporal', {
        depth,
        proj,
        source: value(null),
        history: value(null),
        speeds: value(null),
        before: value(null),
        jitter: value(new T.Vector2()),
        keep: value(0.9),
      }),
      motion: this.material('motion', {
        depth,
        proj,
        frame,
        ...trail,
        source: value(null),
        speeds: value(null),
        tiles: value(null),
      }),
      heat: this.material('heat', {
        depth,
        proj,
        world,
        eye: value(this.eye),
        source: value(null),
        speeds: value(null),
        noiseMap: value(noise()),
        strength: value(0),
        rise: value(1),
        speed: value(1),
        floorAt: value(0),
        time: value(0),
        aspect: value(1),
      }),
      focus: this.material('focus', {
        depth,
        proj,
        frame,
        source: value(null),
        size: value(new T.Vector2()),
        focusAt: value(10),
        aperture: value(0),
      }),
      defocus: this.material('defocus', {
        depth,
        proj,
        source: value(null),
        size: value(new T.Vector2()),
        focusAt: value(10),
        aperture: value(0),
      }),
      shrink: this.material('shrink', { source: value(null), first: value(false) }),
      spread: this.material(
        'spread',
        { source: value(null), amount: value(1) },
        {
          transparent: true,
          blending: T.CustomBlending,
          blendSrc: T.OneFactor,
          blendDst: T.OneFactor,
        },
      ),
      smear: this.material('smear', { source: value(null), stepX: value(0) }),
      adapt: this.material('adapt', { source: value(null), last: value(null), rate: value(0.05) }),
      display: this.material('display', {
        source: value(null),
        glow: value(null),
        flare: value(null),
        level: value(null),
        streakColor: streak,
        lift: value(new T.Vector3()),
        gain: value(new T.Vector3()),
        gamma: value(new T.Vector3()),
        shade: value(new T.Vector3()),
        bloom: value(0.05),
        exposure: value(1),
        saturation: value(1),
        contrast: value(1),
        vignette: value(0.3),
        grain: value(0.02),
        fringe: value(0),
        time: value(0),
        key: value(0.18),
        dropMap: value(null),
        lens: value(0),
      }),
    }
  }

  /** Build the passes' own programs ahead of the first frame that runs them. */
  async compile(renderer: T.WebGLRenderer) {
    const { display, ...rest } = this.passes()
    const small = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType })
    for (const [materials, target] of [
      [Object.values(rest), small],
      [[display], null],
    ] as const) {
      const scene = new T.Scene()
      for (const material of materials) scene.add(new T.Mesh(this.quad.geometry, material))
      renderer.setRenderTarget(target)
      const ready = renderer.compileAsync(scene, this.camera)
      renderer.setRenderTarget(null)
      await ready
    }
    small.dispose()
  }

  private velocityMaterial() {
    this.mover ??= new T.ShaderMaterial({
      name: 'post moving',
      vertexShader: glsl.movingVertex,
      fragmentShader: glsl.movingFragment,
      uniforms: { viewProj: this.viewProj, prevViewProj: this.previous, prevModel: this.prevModel, ship: this.shipId },
      side: T.DoubleSide,
    })
    this.mover.onBeforeRender = (_renderer, _scene, _camera, _geometry, object) => {
      const was = this.stood.get(object)
      this.prevModel.value.copy(was && !this.cut ? was : object.matrixWorld)
      this.shipId.value = object.userData.mover
      this.mover!.uniformsNeedUpdate = true
      if (was) was.copy(object.matrixWorld)
      else this.stood.set(object, object.matrixWorld.clone())
    }
    return this.mover
  }

  private pass(renderer: T.WebGLRenderer, material: T.ShaderMaterial, target: T.WebGLRenderTarget | null) {
    this.quad.material = material
    renderer.setRenderTarget(target)
    renderer.render(this.quad, this.camera)
  }

  private run(name: string, pass: () => void) {
    if (!this.skip.has(name)) pass()
  }

  /** Forget the last frame, as after a camera cut. */
  reset() {
    this.cut = true
  }

  draw(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, shot: Shot) {
    const { width, height } = renderer.domElement
    let b = this.buffers
    if (!b || b.width !== width || b.height !== height) {
      this.release()
      b = this.buffers = allocate(width, height)
      this.cut = true
    }
    const m = this.passes()
    const { look, motion } = shot
    const half = { w: b.occlusion.width, h: b.occlusion.height }
    const samples = shot.tier?.samples ?? 1
    this.count++
    this.frame.value = this.count % 16
    camera.getWorldPosition(this.eye)
    camera.getWorldDirection(this.facing)
    // A jump of the camera leaves nothing to reproject.
    if (this.eye.distanceToSquared(this.lastEye) > 64 || this.facing.dot(this.lastFacing) < 0.86) this.cut = true

    const p = camera.projectionMatrix.elements
    this.unjittered.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    if (this.cut) this.previous.value.copy(this.unjittered)
    const [jx, jy] = JITTER[this.count % JITTER.length]
    const [ox, oy] = [p[8], p[9]]
    p[8] += (jx * 2) / width
    p[9] += (jy * 2) / height
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    this.proj.value.set(1 / p[0], 1 / p[5], p[8], p[9])
    this.world.value.copy(camera.matrixWorld)

    const fog = scene.fog as T.FogExp2
    const density = fog.density
    const background = scene.background
    const clear = renderer.autoClear
    // Opaque things first, without fog: the air pass lays it over them from the depth.
    this.run('scene', () => {
      fog.density = 0
      camera.layers.set(0)
      renderer.setRenderTarget(b.scene)
      renderer.render(scene, camera)
      fog.density = density
    })

    this.run('depth', () => {
      m.linearize.uniforms.source.value = b.scene.depthTexture
      m.linearize.uniforms.planes.value.set(p[10], p[14])
      this.pass(renderer, m.linearize, b.depth)
      this.depthMap.value = b.depth.texture
    })

    this.run('occlusion', () => {
      m.occlusion.uniforms.size.value.set(half.w, half.h)
      m.occlusion.uniforms.focal.value = (p[5] * half.h) / 2
      m.occlusion.uniforms.steps.value = samples < 1 ? 3 : 5
      this.pass(renderer, m.occlusion, b.occlusion)
      m.soften.uniforms.source.value = b.occlusion.texture
      this.pass(renderer, m.soften, b.softened)
    })

    this.run('reflections', () => {
      m.reflections.uniforms.on.value = Number(shot.tier?.reflections ?? true)
      m.reflections.uniforms.source.value = b.scene.texture
      m.reflections.uniforms.projection.value.copy(camera.projectionMatrix)
      m.reflections.uniforms.size.value.set(half.w, half.h)
      this.pass(renderer, m.reflections, b.mirror)
    })

    this.run('air', () => {
      const u = m.volume.uniforms
      u.steps.value.set(Math.round(12 * samples), Math.round(10 * samples), Math.round(110 * samples))
      u.fogColor.value.copy(fog.color)
      u.fogDensity.value = density
      u.time.value = shot.time
      u.haze.value.set(look.shaft, look.glow, look.haze, look.drift)
      u.reach.value = look.shaftReach ?? 105
      u.mist.value.set(shot.mist?.height ?? 0, shot.mist?.density ?? 0, 0, 0)
      if (shot.mist) {
        u.mistColor.value.fromArray(shot.mist.color)
        u.mistLit.value.fromArray(shot.mist.lit)
        u.mistToward.value.fromArray(shot.mist.toward).normalize()
      }
      this.pass(renderer, m.volume, b.air)
    })

    this.run('apply', () => {
      const u = m.apply.uniforms
      u.aoMap.value = b.softened.texture
      u.mirrorMap.value = b.mirror.texture
      u.airMap.value = b.air.texture
      u.halfTexel.value.set(1 / half.w, 1 / half.h)
      u.aoStrength.value = look.occlusion
      renderer.autoClear = false
      this.pass(renderer, m.apply, b.scene)
    })

    this.run('clear', () => {
      camera.layers.set(CLEAR)
      scene.background = null
      softDepth.map.value = b.depth.texture
      softDepth.frame.value.set(1 / width, 1 / height, 1)
      renderer.setRenderTarget(b.scene)
      renderer.render(scene, camera)
      softDepth.frame.value.z = 0
      softDepth.map.value = null
      scene.background = background
      renderer.autoClear = clear
      seeing(camera.layers)
    })

    p[8] = ox
    p[9] = oy
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()

    this.viewProj.value.copy(this.unjittered)
    const [now, before] = [b.history[this.count % 2], b.history[(this.count + 1) % 2]]
    const [speeds, spoke] = [b.speeds[this.count % 2], b.speeds[(this.count + 1) % 2]]
    this.run('velocity', () => {
      const color = renderer.getClearColor(this.kept),
        alpha = renderer.getClearAlpha()
      const override = scene.overrideMaterial
      camera.layers.set(MOVERS)
      scene.background = null
      scene.overrideMaterial = this.velocityMaterial()
      renderer.setClearColor(0, 0)
      renderer.autoClear = true
      renderer.setRenderTarget(b.ships)
      renderer.render(scene, camera)
      renderer.setClearColor(color, alpha)
      scene.overrideMaterial = override
      scene.background = background
      seeing(camera.layers)
      m.velocity.uniforms.ships.value = b.ships.texture
      this.pass(renderer, m.velocity, speeds)
    })
    this.run('temporal', () => {
      const u = m.temporal.uniforms
      u.source.value = b.scene.texture
      u.history.value = before.texture
      u.speeds.value = speeds.texture
      u.before.value = this.cut ? speeds.texture : spoke.texture
      u.jitter.value.set(jx / width, jy / height)
      u.keep.value = this.cut ? 0 : 0.9
      this.pass(renderer, m.temporal, now)
    })
    let image = this.skip.has('temporal') ? b.scene : now

    // The camera's travel over a shutter of a fixed share of a second, whatever the frame rate.
    this.shutter.value = this.cut || shot.dt <= 0 ? 0 : Math.min(2.5, look.shutter / shot.dt) * motion
    this.rush.value = shot.boost * 0.035 * motion
    this.run('motion', () => {
      m.tileAcross.uniforms.source.value = speeds.texture
      this.pass(renderer, m.tileAcross, b.across)
      m.tileDown.uniforms.source.value = b.across.texture
      this.pass(renderer, m.tileDown, b.tiles)
      const u = m.motion.uniforms
      u.source.value = image.texture
      u.speeds.value = speeds.texture
      u.tiles.value = b.tiles.texture
      this.pass(renderer, m.motion, b.moved)
      image = b.moved
    })

    const { heat } = look
    if (heat && motion > 0)
      this.run('heat', () => {
        const heated = (b.heated ??= b.make(width, height))
        const u = m.heat.uniforms
        u.source.value = image.texture
        u.speeds.value = speeds.texture
        u.strength.value = heat.strength
        u.rise.value = heat.height
        u.speed.value = heat.speed
        u.floorAt.value = heat.floor ?? shot.heatFloor ?? 0
        u.time.value = shot.time % 512
        u.aspect.value = width / height
        this.pass(renderer, m.heat, heated)
        image = heated
      })

    // The flames go on after the blur, and test the depth themselves.
    this.run('late', () => {
      camera.layers.set(LATE)
      scene.background = null
      softDepth.map.value = b.depth.texture
      softDepth.frame.value.set(1 / width, 1 / height, 1)
      renderer.autoClear = false
      renderer.setRenderTarget(image)
      renderer.render(scene, camera)
      softDepth.frame.value.z = 0
      softDepth.map.value = null
      scene.background = background
      renderer.autoClear = clear
      seeing(camera.layers)
    })

    const { focus } = shot
    if (focus)
      this.run('focus', () => {
        const focused = (b.focused ??= b.make(width, height))
        const u = m.focus.uniforms
        u.source.value = image.texture
        u.size.value.set(width, height)
        u.focusAt.value = focus.at
        u.aperture.value = focus.aperture
        this.pass(renderer, m.focus, focused)
        const d = m.defocus.uniforms
        d.source.value = focused.texture
        d.size.value.set(width, height)
        d.focusAt.value = focus.at
        d.aperture.value = focus.aperture
        this.pass(renderer, m.defocus, b.moved)
        image = b.moved
      })

    this.run('bloom', () => {
      let source = image
      for (let i = 0; i < LEVELS; i++) {
        m.shrink.uniforms.source.value = source.texture
        m.shrink.uniforms.first.value = i === 0
        this.pass(renderer, m.shrink, b.pyramid[i])
        source = b.pyramid[i]
      }
      m.smear.uniforms.source.value = b.pyramid[1].texture
      m.smear.uniforms.stepX.value = 3 / b.flare.width
      this.pass(renderer, m.smear, b.flare)
      m.adapt.uniforms.source.value = b.pyramid[LEVELS - 2].texture
      m.adapt.uniforms.last.value = b.level[(this.count + 1) % 2].texture
      // Lightning is not something the eye gets used to: it holds still, or the dark after it would sink.
      m.adapt.uniforms.rate.value = this.cut ? 1 : shot.hold ? 0 : 1 - Math.exp(-shot.dt * 1.6)
      this.pass(renderer, m.adapt, b.level[this.count % 2])
      renderer.autoClear = false
      for (let i = LEVELS - 1; i > 0; i--) {
        m.spread.uniforms.source.value = b.pyramid[i].texture
        m.spread.uniforms.amount.value = 0.82
        this.pass(renderer, m.spread, b.pyramid[i - 1])
      }
      renderer.autoClear = clear
    })

    this.run('grade', () => {
      const u = m.display.uniforms
      u.source.value = image.texture
      u.glow.value = b.pyramid[0].texture
      u.flare.value = b.flare.texture
      u.level.value = b.level[this.count % 2].texture
      u.lift.value.fromArray(look.lift)
      u.gamma.value.fromArray(look.gamma)
      u.gain.value.fromArray(look.gain)
      u.shade.value.fromArray(look.shade)
      u.bloom.value = look.bloom
      u.exposure.value = look.exposure
      u.saturation.value = look.saturation
      u.contrast.value = look.contrast
      u.vignette.value = look.vignette
      u.grain.value = look.grain
      u.fringe.value = 0.006 * motion * (1 + shot.boost)
      u.time.value = shot.time
      u.key.value = look.key
      u.dropMap.value = shot.lens?.map ?? null
      u.lens.value = shot.lens?.amount ?? 0
      this.pass(renderer, m.display, null)
    })

    this.previous.value.copy(this.unjittered)
    this.lastEye.copy(this.eye)
    this.lastFacing.copy(this.facing)
    this.cut = false
  }

  /** Free the large buffers, as on leaving the high setting. */
  release() {
    if (!this.buffers) return
    for (const target of every(this.buffers)) {
      target.depthTexture?.dispose()
      target.dispose()
    }
    this.buffers = undefined
    this.depthMap.value = null
  }

  dispose() {
    this.release()
    this.quad.geometry.dispose()
    this.mover?.dispose()
    for (const m of this.materials.values()) m.dispose()
    this.materials.clear()
  }
}
