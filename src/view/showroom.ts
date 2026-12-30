import * as T from 'three'
import { Assets, disposeTree, plane, unlit } from './assets.ts'
import { liveryOf, type Profile } from '../race/progress.ts'
import { HULLS } from '../race/catalog.ts'
import { dressShip, glowColor, ledGeometry } from './livery.ts'
import { ShipSkin } from './damage.ts'
import { numberMap } from './numbers.ts'
import { CLEAR, MOVERS, Optics } from './optics.ts'
import { air } from './atmosphere.ts'
import { software } from './device.ts'
import { PLAIN } from './worlds/base.ts'
import type { PostLook } from './worlds/types.ts'

/** Height of the bay's floor. */
const FLOOR = -1.18
/** The bay's own grade, teal in the blacks, with no air in it. */
const LOOK: PostLook = {
  ...PLAIN,
  exposure: 1.02,
  bloom: 0.05,
  occlusion: 0.9,
  shutter: 0.007,
  shaft: 0,
  glow: 0,
  haze: 0,
  drift: 0,
  lamps: 0,
  lift: [0.004, 0.028, 0.042],
  gamma: [0.97, 0.98, 0.985],
  gain: [1.02, 1.015, 1.02],
  shade: [-0.006, 0.002, 0.004],
  saturation: 0.92,
  vignette: 0.5,
  grain: 0.022,
  key: 0.12,
}

export class Showroom {
  private renderer: T.WebGLRenderer
  private camera = new T.PerspectiveCamera(36, 1, 0.1, 50)
  private scene = new T.Scene()
  private model = new T.Group()
  private yaw = -0.84
  private time = 0
  private still = 0
  private drag: number | undefined
  private panel: HTMLElement
  private assets: Assets
  private ship?: T.Object3D
  private led?: T.MeshBasicMaterial
  private ledColor = new T.Color()
  private warm = new T.PointLight(0xffa640, 0, 9)
  private mirrored = new T.Group()
  private lit?: T.WebGLRenderTarget
  private optics?: Optics
  /** What the ship on the stage was built from. */
  private built = ''

  constructor(renderer: T.WebGLRenderer, assets: Assets, panel: HTMLElement, p: Profile) {
    this.renderer = renderer
    this.assets = assets
    this.scene.environment = assets.environment
    // A dark wet bay: long strip lights to draw the hull's planes, one vermilion accent, and a
    // floor that gives the ship back.
    this.scene.background = new T.Color(0x081119)
    this.scene.fog = new T.FogExp2(0x0b161f, 0.034)
    this.scene.environmentIntensity = 1
    const top = new T.DirectionalLight(0xe4f1ff, 2.3)
    top.position.set(2.5, 5, 3)
    const fill = new T.HemisphereLight(0x9fc4de, 0x10202c, 0.55)
    const edge = new T.DirectionalLight(0x8fe3ff, 2.4)
    edge.position.set(-3.5, 1.6, 2.5)
    const front = new T.DirectionalLight(0xdbe8f5, 0.7)
    front.position.set(-2, 2.5, -5)
    // Directional, and from the camera's side, so the glossy floor shows no hot spot of it.
    const rim = new T.DirectionalLight(0xff431d, 1.5)
    rim.position.set(-5, 1, -1.5)
    this.warm.position.set(1.5, 1.4, 2.2)
    this.scene.add(top, edge, front, rim, fill, this.warm, this.model)
    for (const light of [top, fill, edge, front, rim, this.warm]) light.layers.enableAll()

    // The strips, and the same strips as the light the paint mirrors.
    const strips = new T.Group()
    const strip = (color: number, power: number, w: number, h: number, x: number, y: number, z: number) => {
      const bar = new T.Mesh(new T.PlaneGeometry(w, h), unlit(color, power))
      bar.material.side = T.DoubleSide
      bar.position.set(x, y, z)
      bar.lookAt(0, y * 0.6, 0)
      strips.add(bar)
    }
    for (const [x, high] of [[-10.5, 3.4], [-7.2, 4.6], [7.2, 4.6], [10.5, 3.4]]) strip(0xcfe6ff, 1.5, 0.07, high, x, FLOOR + 0.4 + high / 2, 11)
    strip(0x8fe3ff, 0.55, 21, 0.035, 0, FLOOR + 0.16, 11)
    strip(0xff3a14, 2, 2.6, 0.06, -8.8, FLOOR + 0.5, 10)
    const softboxes = new T.Group()
    for (const [w, h, x, y, z, power] of [
      [9, 1.6, 0, 6, 1, 3],
      [1.2, 6, -7, 2, -3, 1.6],
      [1.2, 6, 7, 2, 3, 2.2],
    ]) {
      const box = new T.Mesh(new T.PlaneGeometry(w, h), unlit(0xdcebfa, power))
      box.material.side = T.DoubleSide
      box.position.set(x, y, z)
      box.lookAt(0, 0, 0)
      softboxes.add(box)
    }
    if (renderer.capabilities) {
      const room = new T.Scene()
      room.background = new T.Color(0x070d13)
      room.add(strips.clone(), softboxes)
      const pmrem = new T.PMREMGenerator(renderer)
      this.lit = pmrem.fromScene(room, 0.02)
      pmrem.dispose()
      this.scene.environment = this.lit.texture
    } else this.scene.environment = assets.environment
    this.scene.add(strips)
    // Their image in the floor: the same things mirrored about it, seen through its dark skin.
    const reflected = strips.clone()
    reflected.scale.y = -1
    reflected.position.y = FLOOR * 2
    this.mirrored.scale.y = -1
    this.mirrored.position.y = FLOOR * 2
    this.scene.add(reflected, this.mirrored)
    const floor = plane(
      60,
      60,
      new T.MeshStandardMaterial({ color: 0x05080b, metalness: 0.2, roughness: 0.24, transparent: true, opacity: 0.86, envMapIntensity: 0.25 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = FLOOR
    floor.layers.set(CLEAR)
    this.scene.add(floor)
    const shadow = plane(
      5.8,
      7.5,
      new T.MeshBasicMaterial({ map: assets.shadow, transparent: true, opacity: 0.85 }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = FLOOR + 0.006
    shadow.layers.set(CLEAR)
    this.model.add(shadow)
    this.camera.layers.enableAll()
    // Low and on a longer lens, as a product is photographed.
    this.camera.position.set(0, 2.35, -10.4)
    this.camera.lookAt(0, -0.55, 0)
    this.panel = panel
    this.attach(panel)
    this.refresh(p)
  }

  /** Show the room in `panel`, which may be a fresh copy of the page it was in. */
  attach(panel: HTMLElement) {
    this.panel = panel
    this.drag = undefined
    panel.prepend(this.renderer.domElement)
    this.panel.onpointerdown = e => {
      this.panel.setPointerCapture(e.pointerId)
      this.drag = e.clientX
    }
    this.panel.onpointermove = e => {
      if (this.drag === undefined) return
      this.yaw -= (e.clientX - this.drag) * 0.012
      this.still = this.time + 5
      this.drag = e.clientX
    }
    this.panel.onlostpointercapture = () => {
      this.drag = undefined
    }
  }

  /** Rebuild the ship on the stage from the profile's hull, paint and theme. */
  refresh(p: Profile) {
    const livery = liveryOf(p, p.hull)
    const built = JSON.stringify([p.hull, p.paints[p.hull], livery])
    if (built === this.built) return
    this.built = built
    const old = this.ship
    if (old) this.model.remove(old)
    const ship = this.assets.ship(p.hull, p.paints[p.hull])
    dressShip(ship, livery)
    new ShipSkin(ship, 0, undefined, undefined, numberMap(HULLS[p.hull].no))
    // Vanta's matte swallows light, so its gloss trim gets a brighter room to mirror.
    ship.traverse(o => {
      if (livery.theme !== 'vanta' || !(o instanceof T.Mesh)) return
      // Only the lacquered parts. The stock clear coat on paint and matte finishes stay as they are.
      if (!(o.material.clearcoat === 1) || o.material.name === 'Visor') return
      o.material.envMap = this.assets.environment
      o.material.envMapIntensity = 1.8
    })
    this.warm.intensity = livery.theme === 'brass' ? 34 : 0
    this.led = undefined
    if (livery.led) {
      this.led = new T.MeshBasicMaterial()
      this.ledColor.set(glowColor(livery) ?? '#62faff')
      ship.add(new T.Mesh(ledGeometry(p.hull, this.assets.model(HULLS[p.hull].name)), this.led))
    }
    this.ship = ship
    this.model.add(ship)
    ship.traverse(o => {
      if (!(o instanceof T.Mesh)) return
      if ((o.material as T.Material).transparent) return void o.layers.set(CLEAR)
      o.layers.enable(MOVERS)
      o.userData.mover = 1
    })
    // The floor's copy shares the ship's shapes and materials.
    this.mirrored.clear()
    const twin = ship.clone()
    twin.traverse(o => o.layers.disable(MOVERS))
    this.mirrored.add(twin)
    if (!old) return
    // Built before the old ship lets go of them, the programs carry over.
    this.renderer.compile(this.scene, this.camera)
    disposeTree(old)
  }

  get angle() {
    return this.yaw
  }
  set angle(y: number) {
    this.yaw = y
  }

  draw(dt: number) {
    this.time += dt
    if (this.time > this.still && this.drag === undefined) this.yaw += dt * 0.236
    this.model.rotation.y = this.mirrored.rotation.y = this.yaw
    this.ship!.position.y = Math.sin(this.time * 2) * 0.067
    const twin = this.mirrored.children[0]
    twin.position.y = this.ship!.position.y
    this.led?.color.copy(this.ledColor).multiplyScalar(1.5 + Math.sin(this.time * 3.4) * 0.5)
    const w = this.panel.clientWidth,
      h = this.panel.clientHeight
    if (!w || !h) return
    const s = Math.min(2, Math.max(1.5, devicePixelRatio))
    if (
      this.renderer.domElement.width !== Math.floor(w * s) ||
      this.renderer.domElement.height !== Math.floor(h * s)
    ) {
      this.renderer.setSize(w * s, h * s, false)
    }
    this.camera.aspect = w / h
    this.camera.fov = Math.max(35, 41 / this.camera.aspect)
    this.camera.updateProjectionMatrix()
    if (this.renderer.extensions?.has('EXT_color_buffer_float') && !software(this.renderer)) {
      // No weather in here, whatever the last world left behind.
      air.fill(0)
      this.optics ??= new Optics()
      this.optics.draw(this.renderer, this.scene, this.camera, {
        time: this.time,
        dt,
        look: LOOK,
        boost: 0,
        motion: 0,
      })
    } else this.renderer.render(this.scene, this.camera)
  }
  dispose() {
    this.optics?.dispose()
    this.lit?.dispose()
    document.body.prepend(this.renderer.domElement)
    disposeTree(this.scene)
  }
}
