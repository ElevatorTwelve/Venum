/*
 * A world's sudden light, driven by WorldModule.flash. It borrows the lights a world already
 * has, the rim light above all, so that no program changes and no shadow is drawn when it
 * strikes; with nothing to show, everything stands exactly as the world built it.
 */
import * as T from 'three'
import { air } from './atmosphere.ts'
import { env } from './shading.ts'
import type { Detail } from './detail.ts'
import type { Flash, Theme, WorldModule } from './worlds/types.ts'

/** With "reduce motion": the share of its strength a flash keeps, and how fast it then fades. */
const CALM = 0.25
const FADE = 2.5

export class Lightning {
  private out: Flash = { power: 0, color: new T.Color(), from: new T.Vector3(), ambient: 0 }
  private rim: T.DirectionalLight
  private hemi: T.HemisphereLight
  private rest: { color: T.Color; way: T.Vector3; power: number; hemi: number }
  private color = new T.Color()
  private way = new T.Vector3(0, 1, 0)
  /** What is applied, held so that it may fade slowly. */
  private power = 0
  private ambient = 0
  private flash: NonNullable<WorldModule['flash']>
  private scene: T.Scene
  private theme: Theme

  constructor(scene: T.Scene, theme: Theme, flash: NonNullable<WorldModule['flash']>) {
    this.scene = scene
    this.theme = theme
    this.flash = flash
    this.rim = scene.getObjectByName('Rim') as T.DirectionalLight
    this.hemi = scene.getObjectByProperty('isHemisphereLight', true) as T.HemisphereLight
    const { color, position, intensity } = this.rim
    this.rest = { color: color.clone(), way: position.clone(), power: intensity, hemi: this.hemi.intensity }
  }

  /** Whether the eye is being struck just now. */
  get striking() {
    return this.power > 0.01 || this.ambient > 0.01
  }

  /** Ask the world, and light this frame. */
  strike(time: number, dt: number, eye: T.Vector3, calm: boolean, detail: Detail) {
    const out = this.out
    out.power = out.ambient = 0
    out.color.set(0xffffff)
    out.from.set(0, 1, 0)
    this.flash(time, eye, out)
    const share = calm ? CALM : 1
    const left = calm ? Math.exp(-dt * FADE) : 0
    if (out.power > 0 || out.ambient > 0) {
      this.color.copy(out.color)
      this.way.copy(out.from).normalize()
    }
    this.power = Math.max(out.power * share, this.power * left)
    this.ambient = Math.max(out.ambient * share, this.ambient * left)
    if (this.power < 1e-3) this.power = 0
    if (this.ambient < 1e-3) this.ambient = 0

    const { rest } = this
    const turn = Math.min(1, this.power)
    this.rim.color.copy(rest.color).lerp(this.color, turn)
    this.rim.position.copy(rest.way)
    if (turn) this.rim.position.normalize().lerp(this.way, turn).normalize()
    this.rim.intensity = rest.power + this.power
    const lift = 1 + this.ambient
    this.hemi.intensity = rest.hemi * lift
    this.scene.environmentIntensity = this.theme.light.environment * lift
    detail.lift(lift)
    env.flash.value = this.ambient
    env.strike.value = turn
  }

  /** The air's scatter, after `atmosphere` has written it for this frame. */
  haze() {
    for (let i = 4; i < 7; i++) air[i] *= 1 + this.ambient
  }

  dispose() {
    env.flash.value = env.strike.value = 0
  }
}
