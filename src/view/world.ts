import * as T from 'three'
import { Frame } from '../race/track.ts'
import { Race } from '../race/race.ts'
import type { Pilot } from '../race/pilot.ts'
import type { Options } from '../race/progress.ts'
import { Assets, disposeTree } from './assets.ts'
import { Circuit } from './circuit.ts'
import { Visibility } from './visibility.ts'
import { Detail, blackLift } from './detail.ts'
import { CLEAR, LATE, MOVERS, Optics, type Shot } from './optics.ts'
import { scenery } from './scenery.ts'
import { worldFor } from './worlds/index.ts'
import type { Theme, WorldModule } from './worlds/types.ts'
import { Weather } from './weather.ts'
import { Medium } from './medium.ts'
import { CameraRig } from './rig.ts'
import { Vehicle } from './vehicles.ts'
import { Effects } from './fx.ts'
import { atmosphere } from './atmosphere.ts'
import { software } from './device.ts'
import { tierOf, type Tier, type TierName } from './tiers.ts'
import { Grounding } from './grounding.ts'
import { Exhausts } from './exhaust.ts'
import { Wake } from './wake.ts'
import { Flares, Instancer } from './instances.ts'
import { Imposters } from './imposter.ts'
import { env, isLit } from './shading.ts'
import { LightGrid } from './lights.ts'
import { Probe } from './probe.ts'
import { Lightning } from './flash.ts'
import { trackLamps } from './lamps.ts'
import { CASTERS, PROXY, Cascades, returnShadow, seeing, shareShadow, type Lent } from './cascades.ts'
import { wetSurface } from './reflection.ts'
import { hullAir, hullWet } from './damage.ts'
import { SHIP_LODS } from './ships.ts'
import {
  falloff, FILL_AT, FILL_REACH, heroLamps, heroLift, KEY_AT, KEY_REACH, rivalShare, type Held, type Lamps,
} from './hero.ts'
import type { Cinematic } from './director.ts'

/** Near and far planes of the race camera, and of the roaming cinematic one. */
const RACE_PLANES = [0.12, 1740] as const
const CINE_PLANES = [0.4, 3200] as const
/** Radius in metres below which a lit prop is left out of the mirror. */
const SMALL = 6

/** How far the largest instance of a mesh reaches from its own origin. */
function radius(mesh: T.InstancedMesh) {
  mesh.geometry.computeBoundingSphere()
  const { center, radius } = mesh.geometry.boundingSphere!
  const m = new T.Matrix4()
  let scale = 0
  for (let i = 0; i < mesh.instanceMatrix.count; i++) {
    mesh.getMatrixAt(i, m)
    scale = Math.max(scale, m.getMaxScaleOnAxis())
  }
  return (center.length() + radius) * scale
}

export class World {
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(60, 1, ...RACE_PLANES)
  /** The opening cinematic, while it plays in place of the race view. */
  cine?: Cinematic
  /** Whether the cinematic has arrived in the pod. */
  private seated = false
  private detail: Detail
  private visibility: Visibility
  private imposters = new Imposters()
  private exhausts: Exhausts
  private props: Instancer
  private flares: Flares
  /** Glow sprites drawn by `flares` rather than by themselves. */
  private gathered: T.Sprite[] = []
  private view = new T.Frustum()
  private clip = new T.Matrix4()
  /** Three's own depth material lives as long as the renderer, and holds on to the last map it saw. */
  private depth = new T.MeshDepthMaterial()
  private sun: T.DirectionalLight
  private optics = new Optics()
  private lamps = new LightGrid()
  /** The player's moving surroundings, for the ships to mirror. Made with the programs. */
  private near?: Probe
  private lift?: T.Mesh
  private lightning?: Lightning
  private beside = new T.Vector3()
  private tick = 0
  private cascades?: Cascades
  /** Materials lent the live near shadows, where `theme.light.nearSun` is set. */
  private lent: Lent = new Map()
  /** Whether the world has shadow-only proxies. */
  private proxied = false
  private tier: Tier = tierOf('high')
  private drawn = 0
  /** Surroundings captured for reflections, once programs are being built. */
  private probe?: T.WebGLRenderTarget
  /** Scenery that only the higher setting draws. */
  private extras: T.Object3D[] = []
  private ahead = new T.Vector3()
  private at = new T.Vector3()
  private glow = new T.Color()
  private shot = -1
  /** Frames in a row too slow for the post chain, and whether Auto has given it up. */
  private slow = 0
  private plain = false
  private software?: boolean
  private track: Circuit
  private vehicles: Vehicle[]
  private weather: Weather
  /** Lit spray, dust and the like, and what falls, on the higher settings. */
  private medium?: Medium
  private droplets?: T.Texture
  /** Whether water stands on the lens of a world with something falling. */
  private beads: boolean
  private clocks: T.IUniform<number>[]
  private module: WorldModule
  private theme: Theme
  /** The player's four lamps in this world, at full power. */
  private hero: Lamps
  private quat = new T.Quaternion()
  private rig = new CameraRig()
  private effects: Effects
  private grounding: Grounding
  private road = new Frame()
  private spot = new Frame()
  private cineView!: Pick<Options, 'camera'>
  private light = new T.PointLight(0x37c6ff, 8, 8)
  private t = 0
  race: Race

  constructor(assets: Assets, race: Race) {
    this.race = race
    this.module = worldFor(race.track.world)
    this.theme = this.module.theme
    this.hero = heroLamps(this.theme)
    this.planes(RACE_PLANES)
    this.camera.updateProjectionMatrix()
    this.scene.environment = assets.environment
    this.track = new Circuit(this.scene, race.track, assets)
    this.droplets = assets.surfaces?.droplets
    const hull = this.theme.hull
    this.beads = hull?.lens ?? (!hull?.frost && (hull?.wet ?? 1) > 0)
    this.clocks = scenery(this.scene, race.track, assets, this.imposters, this.lamps)
    // Animated props and every glow are drawn in batches.
    const parts: T.Mesh[] = []
    this.scene.updateMatrixWorld()
    for (const root of [this.scene, ...this.track.rigs]) {
      root.updateMatrixWorld()
      root.traverse(o => {
        if (o instanceof T.Sprite && o.material.map === assets.glow) this.gathered.push(o)
        else if (o instanceof T.Mesh && root !== this.scene) parts.push(o)
      })
    }
    // Sprites in the scene now belong to the batch; those on a rig stay there to be animated.
    for (const sprite of this.gathered)
      if (!this.track.rigs.some(r => isWithin(sprite, r))) sprite.removeFromParent()
    this.props = new Instancer(this.scene, parts)
    this.flares = new Flares(this.scene, assets.glow, this.gathered)
    // Static geometry casts into one cached light-space atlas. The moving vehicles
    // receive this light and use local contact shadows to avoid redrawing the city.
    this.scene.traverse(obj => {
      if (obj instanceof T.Mesh && isLit(obj.material)) {
        obj.castShadow =
          !this.track.floors.includes(obj) && !obj.userData.dynamic && !obj.material.transparent
        if (obj.castShadow) obj.customDepthMaterial = this.depth
        // A far quad has no surface of its own for a shadow to fall on.
        obj.receiveShadow = !obj.userData.fade
      }
    })
    // Lit props a few metres across are lost in the ripples of the mirror. Their lights are not.
    this.scene.traverse(o => {
      if (o instanceof T.InstancedMesh && !o.userData.dynamic && isLit(o.material))
        o.userData.small = !o.userData.mirrored && radius(o) < SMALL
    })
    for (const mesh of this.props.meshes)
      mesh.userData.small = isLit(mesh.material) && mesh.userData.reach < SMALL
    this.detail = new Detail(this.scene, this.track.floors, this.theme.light.low, this.theme.light.lowShadows)
    this.visibility = new Visibility(this.scene)
    const { lowLift } = this.theme.light
    if (lowLift !== undefined) this.scene.add((this.lift = blackLift(lowLift)))
    this.sun = this.scene.getObjectByName('Sun') as T.DirectionalLight
    if (this.module.flash) this.lightning = new Lightning(this.scene, this.theme, this.module.flash)
    this.exhausts = new Exhausts(this.scene)
    const hero = race.player.paint
    this.vehicles = race.pilots.map(
      (p, i) =>
        new Vehicle(
          assets,
          this.repaint(p, hero),
          new Wake(this.exhausts.wakes, i),
          p.id ? undefined : race.config.livery,
          this.theme.light.rim,
          this.theme.fx.rim,
          i > 0 && !!this.theme.hero?.rivals,
        ),
    )
    this.vehicles.forEach(v =>
      v.body.traverse(o => {
        if (o instanceof T.Mesh) o.receiveShadow = true
      }),
    )
    this.scene.add(...this.vehicles.map(v => v.root), this.light)
    this.effects = new Effects(this.scene, assets)
    this.grounding = new Grounding(this.scene, race)
    this.weather = new Weather(this.scene, this.theme.weather)
    if (this.module.medium) this.medium = new Medium(this.scene, this.module.medium)
    ;(this.module.lamps ?? trackLamps)(this.lamps, race.track, this.theme)
    this.sort()
    this.t = race.track.id * 10
  }

  /** A rival in a paint the world keeps for the player, or in the player's own, changes it. */
  private repaint(p: Pilot, hero: number) {
    const { reserved } = this.module
    return p.id && reserved && (reserved.paints.includes(p.paint) || p.paint === hero)
      ? { ...p, paint: reserved.swap }
      : p
  }

  private follow(dt: number, opts: Options) {
    const r = this.race,
      p = r.player
    this.rig.hear(r)
    this.rig.update(this.camera, r.track, p, opts, this.t, dt)
    // The wet road mirrors about the plane under the player.
    const f = r.track.at(p.distance, this.road, p.branch)
    f.point(p.lane, 0.85 + p.air, this.light.position).addScaledVector(f.forward, -3.6)
    // Under boost the light reaches out to the rails.
    this.light.intensity = 3 + 90 * this.rig.push
    this.light.distance = 8 + 20 * this.rig.push
  }

  /** Put every object on the layers of the passes that draw it. */
  private sort() {
    seeing(this.camera.layers)
    this.scene.traverse(o => {
      if (o.userData.rich) this.extras.push(o)
      if ((o as T.Light).isLight) return void o.layers.enableAll()
      const material = (o as T.Mesh).material as T.Material | undefined
      if (!material) return
      if (o.userData.shadowOnly) {
        o.layers.set(PROXY)
        o.castShadow = true
        o.receiveShadow = false
        // The atlas takes its casters by the shadow camera's own layers, whoever draws first.
        this.sun.shadow.camera.layers.enableAll()
        this.proxied = true
        return
      }
      if (material.transparent) o.layers.set(o.userData.late ? LATE : CLEAR)
      else if (o instanceof T.Mesh && o.castShadow && !o.userData.atlasOnly) o.layers.enable(CASTERS)
    })
    this.vehicles.forEach((v, i) =>
      v.body.traverse(o => {
        if (!(o instanceof T.Mesh) || (o.material as T.Material).transparent) return
        o.layers.enable(CASTERS)
        o.layers.enable(MOVERS)
        o.userData.mover = i + 1
      }),
    )
    for (const mesh of this.props.meshes) if (isLit(mesh.material)) mesh.layers.enable(CASTERS)
  }

  /** Capture the surroundings as the light that reflections and metal pick up. */
  private reflect(renderer: T.WebGLRenderer) {
    if (this.probe || !this.module.probe || !renderer.capabilities) return
    const pmrem = new T.PMREMGenerator(renderer)
    const shown = this.vehicles.map(v => v.root.visible)
    for (const v of this.vehicles) v.root.visible = false
    const position = this.race.track.at(0, this.spot).point(0, 5)
    this.probe = pmrem.fromScene(this.scene, 0, 0.5, Math.max(1800, this.theme.farPlane ?? 0), { size: 256, position })
    this.vehicles.forEach((v, i) => (v.root.visible = shown[i]))
    pmrem.dispose()
    this.scene.environment = this.probe.texture
  }

  /** Give the ships a probe that travels with the player, and fill it where they stand. */
  private follows(renderer: T.WebGLRenderer) {
    if (this.near || !this.probe) return
    this.near = new Probe(renderer)
    for (let i = 0; i < 7; i++) this.surround(renderer)
    this.tick = 0
    for (const v of this.vehicles)
      v.body.traverse(o => {
        const m = (o as T.Mesh).material as T.MeshStandardMaterial | undefined
        if (!m?.isMeshStandardMaterial) return
        m.envMap = this.near!.texture
        m.envMapIntensity = 0.95
      })
  }

  /** Draw the next face of the travelling probe, one frame in `every`. */
  private surround(renderer: T.WebGLRenderer, every = 1) {
    if (this.tick++ % every) return
    const p = this.race.player
    const at = this.race.track.at(p.distance, this.spot, p.branch).point(p.lane, 2.6 + p.air, this.beside)
    const shown = this.vehicles.map(v => v.root.visible)
    for (const v of this.vehicles) v.root.visible = false
    // Solid things only, in their light forms and without what is too small for 128 pixels.
    this.near!.update(renderer, this.scene, at, eye => {
      eye.layers.set(0)
      this.visibility.low = true
      this.visibility.update(eye, false, true)
      this.visibility.low = false
      this.cull(eye)
    })
    this.vehicles.forEach((v, i) => (v.root.visible = shown[i]))
  }

  /** `theme.farPlane` puts the far plane further out, never nearer. */
  private planes([near, far]: readonly [number, number]) {
    this.camera.near = near
    this.camera.far = Math.max(far, this.theme.farPlane ?? 0)
  }

  /** Start or, with nothing, end a cinematic. */
  play(cine?: Cinematic) {
    this.cine = cine
    this.fog(1)
    this.visibility.free = !!cine
    this.planes(cine ? CINE_PLANES : RACE_PLANES)
    this.camera.updateProjectionMatrix()
  }

  /**
   * Build, before the countdown, every program that either quality setting can ask for, so
   * that nothing compiles in the middle of a race, where a stall would cost a crash. Both
   * camera views share them: the pod only hides things.
   */
  async prepare(renderer: T.WebGLRenderer, tier: TierName | boolean) {
    const hdr = renderer.extensions.has('EXT_color_buffer_float')
    this.imposters.capture(renderer)
    this.reflect(renderer)
    this.follows(renderer)
    for (const rich of [true, false]) {
      this.quality(renderer, tierOf(rich))
      // The mirror, and the bloom behind it, draw into linear buffers.
      const buffer = hdr ? new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType }) : null
      const targets = rich ? [buffer] : [null]
      if (rich && this.theme.road.mirror) targets.push(this.track.reflection.buffer)
      for (const target of targets) {
        renderer.setRenderTarget(target)
        const ready = renderer.compileAsync(this.scene, this.camera)
        renderer.setRenderTarget(null)
        await ready
      }
      buffer?.dispose()
    }
    if (hdr) {
      await this.optics.compile(renderer)
      // The shadow cascades draw with their own depth programs.
      this.quality(renderer, tierOf('high'))
      this.shade(renderer)
      this.cascades!.off()
    }
    // Three looks a program over on its first use, which waits for the link. Do that now too.
    for (const program of renderer.info?.programs ?? []) {
      program.getUniforms()
      program.getAttributes()
    }
    this.quality(renderer, tierOf(tier))
    // The low setting's shadows need the atlas, which only a frame with shadows on draws.
    if (this.theme.light.lowShadows && !this.sun.shadow.map && renderer.shadowMap) {
      renderer.shadowMap.enabled = true
      this.visibility.update(this.camera, true, false)
      renderer.render(this.scene, this.camera)
      renderer.shadowMap.enabled = this.tier.shadows
    }
    // Upload the maps now too: the ships' large sets would otherwise stall the first frame. Only
    // those of the materials this setting draws, so that Low holds none of High's own.
    if (renderer.initTexture)
      this.scene.traverse(o => {
        const material = (o as T.Mesh).material
        if (!material) return
        for (const value of Object.values(material))
          if (value instanceof T.Texture && value.image && !value.isRenderTargetTexture)
            renderer.initTexture(value)
      })
  }

  private shade(renderer: T.WebGLRenderer) {
    if (this.cascades && this.cascades.size !== this.tier.cascade) {
      this.cascades.dispose()
      this.cascades = undefined
    }
    this.cascades ??= new Cascades(this.tier.cascade)
    this.cascades.render(renderer, this.scene, this.camera, env.sun.value, light => {
      // With no mirror this is the first draw, and the atlas is made in it: proxies need all there.
      if (this.proxied && this.sun.shadow.needsUpdate) this.visibility.update(this.camera, true, false)
      else this.visibility.cast(light)
      this.cull(light)
    })
  }

  private quality(renderer: T.WebGLRenderer, tier: Tier) {
    this.tier = tier
    renderer.shadowMap.enabled = tier.shadows
    this.detail.set(tier.shadows)
    this.effects.quality(tier.shadows)
    this.track.reflection.quality(tier.mirror)
  }

  /** Seconds left of the opening cinematic, nothing while racing. */
  private left() {
    return this.cine && this.cine.total - this.cine.t
  }

  /**
   * Lend rivals close by the hero's key and fill, on the grid and in the cinematic. They are
   * two lights of each rival's own material, not lamps: the grid's cells stay as they were.
   * `strength` is the post look's `lamps`, or nothing where no lamps are drawn.
   */
  private lend(race: Race, strength: number) {
    if (!this.theme.hero?.rivals) return
    const lift = heroLift(this.theme.hero, this.left()) * strength
    const { key, fill } = this.hero
    const gloss = this.theme.heroKey?.specular
    const hero = this.vehicles[0].root.position
    this.vehicles.forEach((v, i) => {
      const rig = v.skin.uniforms.rig
      if (!i || !rig) return
      const share = lift * rivalShare(this.theme.hero, v.root.position.distanceTo(hero), race.time, !!this.cine)
      v.body.getWorldQuaternion(this.quat)
      const set = (n: number, lamp: Held, [x, y, z]: [number, number, number], reach: number) => {
        // As that lamp stands to the middle of the player's own hull.
        const way = rig.way.value[n].set(x, y - 0.3, z)
        const reached = falloff(way.length(), reach) * lamp.power * share
        way.normalize().applyQuaternion(this.quat)
        rig.light.value[n].copy(lamp.color).multiplyScalar(reached)
      }
      set(0, key, this.theme.hero?.keyAt ?? KEY_AT, KEY_REACH)
      set(1, fill, FILL_AT, FILL_REACH)
      rig.gloss.value = gloss === undefined ? -1 : gloss
    })
  }

  /** This frame's engine, weapon and blast light. */
  private flashes(race: Race) {
    this.lamps.begin()
    this.vehicles.forEach((v, i) => {
      const p = race.pilots[i]
      if (!v.root.visible || !v.body.visible || p.falling) return
      const boosted = p.boosting || p.padTime > 0
      this.glow.set(p.power === 'speed' ? 0x46ff2a : 0x8fe3ff)
      this.at.set(0, -0.3, boosted ? 3.8 : 3.1)
      v.body.localToWorld(this.at)
      // The engines' own light on deck and spray; the wet road streaks it.
      this.lamps.flash(this.at, this.glow, boosted ? 7 : 2.2, boosted ? 12 : 8)
      // With no air to carry it, the thrusters' light is what shows on the deck.
      const ion = this.module.medium?.ion
      if (ion) {
        v.body.localToWorld(this.at.set(0, -0.9, 1.2))
        this.lamps.flash(this.at, this.glow.set(ion.color), ion.power * (boosted ? 2 : 1), ion.reach)
      }
      if (i) return
      // The player's ship carries its own lighting, as a hero is lit: the key high on the sky
      // side, past the ship as the chase camera sees it, so that planes model and edges
      // catch; the road's warm bounce from low on the right; a little cold fill from behind.
      const { key, bounce, fill, head } = this.hero
      const lift = heroLift(this.theme.hero, this.left())
      const held = (
        { color, power }: Held,
        x: number,
        y: number,
        z: number,
        reach: number,
        only?: Theme['heroKey'],
      ) => {
        v.body.localToWorld(this.at.set(x, y, z))
        this.lamps.flash(this.at, color, power * lift, reach, undefined, true, only?.shipOnly, only?.specular)
      }
      held(key, ...(this.theme.hero?.keyAt ?? KEY_AT), KEY_REACH, this.theme.heroKey)
      held(bounce, 3.4, -0.5, 0.6, 8, { shipOnly: this.theme.hero?.bounceShipOnly })
      held(fill, ...FILL_AT, FILL_REACH)
      // The headlight: on the road ahead, and into the spray it throws.
      held(head, 0, 0.9, -7.5, 11)
    })
    for (const bolt of race.bolts) {
      const pos = race.boltPosition(bolt)
      race.track.at(pos.distance, this.spot, pos.branch).point(pos.lane, pos.height, this.at)
      this.lamps.flash(this.at, this.glow.set(0xff6841), 45, 13)
    }
    for (const beam of race.beams) {
      const a = this.vehicles[beam.from].root.position,
        b = this.vehicles[beam.to].root.position
      this.lamps.flash(this.at.copy(a).setY(a.y + 1.4), this.glow.set(0xff2255), 40, 11, b)
    }
  }

  /** `WorldModule.air` where the eye is, 0 to 1. */
  private airShare() {
    if (!this.module.air) return 1
    const { position } = this.camera
    const { frames, length } = this.race.track
    let near = 0,
      best = Infinity
    frames.forEach((f, i) => {
      const away = f.pos.distanceToSquared(position)
      if (away < best) (best = away), (near = i)
    })
    return T.MathUtils.clamp(this.module.air((near / frames.length) * length, position), 0, 1)
  }

  /** What the post chain needs to know about this frame. */
  private composition(dt: number, opts: Options, air: number): Shot {
    const cine = this.cine
    if (cine && cine.index !== this.shot) this.optics.reset()
    this.shot = cine ? cine.index : -1
    const pod = opts.camera === 'Pod' && (!cine || this.seated)
    const subject = this.vehicles[0].body.getWorldPosition(this.at)
    return {
      time: this.t,
      dt,
      hold: this.lightning?.striking,
      // Drops on the lens at speed behind the ship. The pod has its own windshield rain.
      lens:
        !cine && !pod && this.medium?.spec.falling && this.beads && this.droplets && !opts.reduceMotion
          ? { map: this.droplets, amount: Math.min(1, this.race.player.speed / 90) }
          : undefined,
      look: air === 1 ? this.theme.post : thinned(this.theme.post, air),
      mist: this.theme.mist && {
        ...this.theme.mist,
        density: this.theme.mist.density * air,
        height: this.road.pos.y,
      },
      heatFloor: this.road.pos.y,
      tier: this.tier,
      boost: cine ? 0 : this.rig.push * Math.min(1, opts.shake / 50),
      motion: opts.reduceMotion ? 0 : cine ? 0.6 : 1,
      // The pod's nose sits inside any near blur, so the pod keeps everything sharp.
      focus: cine && !pod
          ? {
              at: Math.max(4, this.camera.position.distanceTo(subject)),
              // Stopped down as it arrives in the race camera, which keeps everything sharp.
              aperture: 0.055 * Math.min(1, Math.max(0, (cine.total - 0.35 - cine.t) / 1.2)),
            }
          : undefined,
    }
  }

  private fog(share: number) {
    ;(this.scene.fog as T.FogExp2).density = this.theme.fog.density * share
  }

  private direct(cine: Cinematic) {
    const r = this.race
    const at = cine.frame(this.camera, this.cineView, this.t)
    this.seated = cine.seated > 0.85
    this.fog(cine.fog)
    r.track.at(at.d, this.road, at.branch)
    const ship = cine.ships[0]
    const f = r.track.at(ship.distance, this.spot)
    f.point(ship.lane, 0.85, this.light.position).addScaledVector(f.forward, -3.6)
    this.light.intensity = 7
    this.light.distance = 8
  }

  draw(renderer: T.WebGLRenderer, dt: number, opts: Options, wanted: TierName | boolean) {
    const race = this.race
    this.t += dt
    hullWet.time.value = this.t % 512
    const { frost, wet = frost ? 0 : 1, low = 0.3, key = 0, sun = 1, shoulder = 0, ...hull } = this.theme.hull ?? {}
    const dust = frost ? { color: 0xdbe9ff, amount: frost } : hull.dust
    hullAir.wet.value = wet
    hullAir.dust.value = dust?.amount ?? 0
    if (dust) hullAir.color.value.set(dust.color)
    // The game asks for High through a cinematic whatever the machine, so Auto watches for
    // itself: after a few frames under eleven a second this world stays on the low setting,
    // whose programs `prepare` has built.
    this.slow = dt > 0.09 ? this.slow + (dt > 0.25 ? 2 : 1) : 0
    this.software ??= software(renderer)
    this.plain = opts.quality === 'Auto' && (this.plain || this.software || this.slow >= 3)
    const tier = (this.tier = tierOf(this.plain ? 'low' : wanted))
    // The higher settings: lit materials, real shadows and all the scenery.
    const high = tier.shadows
    env.tier.value = ['low', 'medium', 'high'].indexOf(tier.name)
    hullAir.low.value = high ? 0 : low
    hullAir.key.value = high ? key : 0
    hullAir.sun.value = high ? sun : 1
    hullAir.shoulder.value = high ? shoulder : 0
    for (const clock of this.clocks) clock.value = this.t
    this.camera.aspect = renderer.domElement.width / renderer.domElement.height
    const cine = this.cine
    this.cineView = opts
    if (cine) this.direct(cine)
    else this.follow(dt, opts)
    this.lightning?.strike(this.t, dt, this.camera.position, !!opts.reduceMotion, this.detail)
    if (high) this.imposters.capture(renderer)
    this.visibility.imposters = high
    this.visibility.low = !high
    this.exhausts.begin(this.t)
    this.vehicles.forEach((v, i) => {
      const pod = (!cine || this.seated) && opts.camera === 'Pod'
      v.update(race, race.pilots[i], this.t, pod, high, cine?.ships[i])
      // The low setting never draws a hull at its full detail.
      if (v.body instanceof T.LOD) v.body.levels[1].distance = high ? SHIP_LODS[1] : 0
      v.burn(this.exhausts)
    })
    this.exhausts.end()
    this.weather.update(this.camera, this.t, race.player.speed, dt)
    this.track.animate(this.t, race, !!cine)
    const hdr = renderer.extensions.has('EXT_color_buffer_float')
    const rich = tier.post && hdr
    const air = this.airShare()
    atmosphere(high, this.t, air)
    this.lightning?.haze()
    this.grounding.cascaded = rich
    this.grounding.update(race, this.vehicles, high && !rich)
    if (this.medium) {
      const lit = rich && tier.medium
      // Lit falling drops replace the plain streaks.
      this.weather.visible = !(lit && this.medium.spec.falling)
      if (lit) this.medium.update(race, this.camera, this.t, dt)
      else this.medium.hide()
    }
    this.effects.update(race, dt, high)
    renderer.shadowMap.enabled = high
    this.detail.set(high)
    if (!high && this.theme.light.lowShadows) this.detail.shadow(this.sun.shadow)
    for (const o of this.extras) o.visible = high
    this.track.reflection.quality(tier.mirror)
    wetSurface.ssr.value = Number(rich && tier.reflections)
    wetSurface.damp.value = Number(this.theme.road.mirror > 0)
    wetSurface.rain.value = Number(rich && this.theme.weather.kind === 'rain')
    wetSurface.clock.value = this.t
    if (rich) {
      this.scene.updateMatrixWorld()
      this.flashes(race)
      this.camera.getWorldDirection(this.ahead)
      this.lamps.update(this.camera.position, this.ahead, this.theme.post.lamps)
    } else this.lamps.off()
    this.lend(race, rich ? this.theme.post.lamps : 0)
    if (rich && this.near && tier.probe && !this.optics.skip.has('probe')) this.surround(renderer, tier.probe)
    const mirror = tier.mirror > 0 && this.theme.road.mirror > 0
    this.batch(mirror)
    if (rich && this.theme.light.nearSun) shareShadow(renderer, this.scene, this.lent)
    // The first pass of a new world also draws the shadow atlas, with everything in it.
    const whole = () => high && this.sun.shadow.needsUpdate
    // Between two drawings of the mirror the last one stands.
    if (!mirror || this.drawn++ % tier.mirrorEvery === 0)
      this.track.reflection.render(
        renderer,
        this.scene,
        this.camera,
        this.track.floors,
        this.road,
        mirror && !this.optics.skip.has('mirror'),
        reflected => {
          // What the wet road shows is drawn out into streaks: the light forms are enough there.
          this.visibility.low ||= rich
          this.visibility.update(reflected, whole(), true)
          this.visibility.low = !high
        },
      )
    if (rich && this.optics.skip.has('shadows')) this.cascades?.off()
    else if (rich) {
      this.shade(renderer)
      this.cull(this.camera, mirror)
    } else {
      this.cascades?.dispose()
      this.cascades = undefined
      this.optics.release()
    }
    this.visibility.update(this.camera, whole(), false)
    if (rich) this.optics.draw(renderer, this.scene, this.camera, this.composition(dt, opts, air))
    else {
      // Only the eye's own frame is lifted: never the mirror or a probe.
      if (this.lift) this.lift.visible = !high
      renderer.render(this.scene, this.camera)
      if (this.lift) this.lift.visible = false
    }
    // These are shared by every lit material, the hangar's too.
    hullAir.wet.value = 1
    hullAir.dust.value = 0
    hullAir.low.value = 0
    hullAir.key.value = 0
    hullAir.sun.value = 1
    hullAir.shoulder.value = 0
    this.lamps.off()
    this.cascades?.off()
  }

  /** Place the props and glows, with room around the view for what a reflection shows. */
  private batch(mirror: boolean) {
    for (const rig of this.track.rigs) rig.updateMatrixWorld()
    this.cull(this.camera, mirror)
    this.flares.sync(this.view)
  }

  private cull(camera: T.Camera, mirror = false) {
    this.clip.copy(camera.projectionMatrix)
    if (mirror) this.clip.elements[5] *= 0.6
    this.view.setFromProjectionMatrix(this.clip.multiply(camera.matrixWorldInverse))
    this.props.sync(this.view)
  }

  project(id: number, dest: T.Vector3) {
    const { position, quaternion } = this.vehicles[id].root
    return dest.set(0, 3.26, 0).applyQuaternion(quaternion).add(position).project(this.camera)
  }

  dispose() {
    this.optics.dispose()
    this.cascades?.dispose()
    returnShadow(this.lent)
    this.probe?.dispose()
    this.near?.dispose()
    this.lightning?.dispose()
    this.lamps.off()
    wetSurface.ssr.value = wetSurface.rain.value = 0
    this.detail.dispose()
    this.sun.shadow.dispose()
    this.effects.dispose()
    this.track.reflection.dispose()
    this.imposters.dispose()
    this.depth.dispose()
    for (const sprite of this.gathered) sprite.material.dispose()
    disposeTree(this.scene)
  }
}

/** A look with only `share` of what hangs in its air. */
const thinned = (post: Theme['post'], share: number) => ({
  ...post,
  shaft: post.shaft * share,
  glow: post.glow * share,
  haze: post.haze * share,
})

const isWithin = (o: T.Object3D, root: T.Object3D): boolean =>
  o === root || (!!o.parent && isWithin(o.parent, root))
