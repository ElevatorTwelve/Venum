/* The chase and pod cameras, including the camera shake. */
import * as T from 'three'
import { Frame, type Track } from '../race/track.ts'
import type { Race } from '../race/race.ts'
import type { Pilot } from '../race/pilot.ts'
import type { Options } from '../race/progress.ts'
import { clamp, ease } from '../util.ts'

const UP = new T.Vector3(0, 1, 0)
const RIGHT = new T.Vector3(1, 0, 0)

/** Strength, decay per second and frequency of each kind of knock. */
export const JOLTS = {
  rail: [0.75, 8, 52],
  bump: [0.45, 9, 38],
  crash: [1, 4.5, 30],
  damage: [0.7, 7, 63],
  tag: [0.22, 14, 88],
  blast: [1, 4, 46],
  land: [0.7, 6, 22],
  explosion: [0.8, 3.5, 27],
} as const
export type Jolt = keyof typeof JOLTS
const SLOTS = 8
/** Height on screen, in clip space, that the ship is held at: its centre, or the nose from the pod. */
const SEAT = { Chase: -0.46, Pod: -0.72 }
/** Radians a second the view may turn. Only a kink where a branch joins asks for more. */
const WHIP = 5.9
/** How much of the ship's drift toward a side is left in the frame, as a lean into the bend. */
const LEAN = 0.35
/** The chase camera: metres behind and above the ship, and off to one side so that a flank shows. */
const CHASE = { back: 6.4, up: 2.5, aside: 1.6 }

export class CameraRig {
  /** 0..1 pull back and widening while boosting. */
  push = 0
  private frame = new Frame()
  private ahead = new Frame()
  private target = new T.Vector3()
  private up = new T.Vector3()
  private look = new T.Matrix4()
  private turn = new T.Quaternion()
  /** The smoothed aim, before any shake. */
  private aim = new T.Quaternion()
  private nod = new T.Quaternion()
  private held = new T.Quaternion()
  /** The view as last drawn, before any shake. */
  private view = new T.Quaternion()
  private about = new T.Quaternion()
  private seen = new T.Vector3()
  private anchor = new T.Vector3()
  private hold = 1
  private bank = 0
  private angles = new T.Euler()
  private last = new T.Vector3()
  private lane = 0
  private branch = -1
  private started = false
  private jolts = Array.from({ length: SLOTS }, () => ({
    age: 0,
    amp: 0,
    decay: 1,
    rate: 1,
    x: 0,
    y: 0,
  }))

  /** Add a knock of the given kind. The weakest one running gives up its slot. */
  jolt(kind: Jolt, scale = 1) {
    if (scale <= 0) return
    const [amp, decay, rate] = JOLTS[kind]
    let slot = this.jolts[0]
    const left = (j: typeof slot) => j.amp * Math.exp(-j.decay * j.age)
    for (const j of this.jolts) if (left(j) < left(slot)) slot = j
    const a = Math.random() * Math.PI * 2
    slot.age = 0
    slot.amp = amp * Math.min(1.2, scale)
    slot.decay = decay
    slot.rate = rate
    slot.x = Math.cos(a)
    slot.y = Math.sin(a)
  }

  /** How hard the camera is being knocked right now, 0..1. */
  get shaking() {
    return Math.min(
      1,
      this.jolts.reduce((sum, j) => sum + (j.amp ? j.amp * Math.exp(-j.decay * j.age) : 0), 0),
    )
  }

  /** Turn the events of this frame into knocks. */
  hear(r: Race) {
    const me = r.player
    for (const e of r.events) {
      const mine = e.from === 0
      if (e.kind === 'rail' && mine) this.jolt('rail', 0.4 + me.impact * 0.7)
      else if (e.kind === 'bump' && (mine || e.to === 0)) this.jolt('bump')
      else if (e.kind === 'crash' && mine) this.jolt('crash')
      else if (e.kind === 'hit' && e.to === 0) this.jolt('damage')
      else if (e.kind === 'tag' && e.to === 0) this.jolt('tag')
      else if (e.kind === 'blast' && e.to === 0) this.jolt('blast')
      else if (e.kind === 'land' && mine) this.jolt('land', 0.3 + me.airTime * 0.8)
      else if (e.kind === 'wreck' && mine) this.jolt('crash', 1.2)
      else if (e.kind === 'wreck' || e.kind === 'blast') {
        const at = r.pilots[e.kind === 'blast' ? e.to : e.from]
        this.jolt('explosion', 1 - Math.abs(r.track.gap(me.distance, at.distance)) / 90)
      }
    }
  }

  update(
    camera: T.PerspectiveCamera,
    track: Track,
    p: Pilot,
    opts: Pick<Options, 'camera' | 'shake' | 'reduceMotion'>,
    t: number,
    dt: number,
  ) {
    const f = track.at(p.distance, this.frame, p.branch)
    const power = p.boosting || p.padTime > 0
    const pod = opts.camera === 'Pod'
    this.push = ease(this.push, power ? 1 : 0, 6, dt)
    if (!this.started) this.lane = p.lane
    // Lanes are measured from the centre of the road being flown.
    if (p.branch !== this.branch) {
      this.lane += (track.branches[this.branch]?.join ?? 0) - (track.branches[p.branch]?.join ?? 0)
      this.branch = p.branch
    }
    this.lane = ease(this.lane, p.lane, 11, dt)
    const zoom = clamp(p.speed / 116, 0, 1)
    const shake = opts.shake * 0.01 * (p.impact * 0.24 + this.push * 0.035)
    const back = pod ? -(p.hull === 2 ? 1.43 : 1.05) : CHASE.back + this.push * 0.74
    const lane = pod ? p.lane : this.lane * 0.53 + p.lane * 0.47 + CHASE.aside
    // Follow a jump, but stay on the road and watch when the ship drops off it.
    const lift = p.falling ? 0 : p.air
    const height =
      (pod ? 2.37 + p.impact * 0.23 + Math.sin(t * 4.53 + p.style) * 0.067 : CHASE.up - zoom * 0.1) +
      shake * Math.sin(t * 133) +
      lift * (pod ? 1 : 0.8)
    f.point(lane + shake * Math.sin(t * 81), height, camera.position).addScaledVector(f.forward, -back)
    const look = track.at(p.distance + (pod ? 27 : 32), this.ahead, p.branch)
    if (p.falling) f.point(p.lane, p.air + 1, this.target).addScaledVector(f.forward, pod ? 9 : 2)
    else
      look.point(
        p.lane * (pod ? 0.94 : 0.82) + p.lateral * 0.064,
        (pod ? 1.024 : 0.04) + lift * 0.8,
        this.target,
      )
    // Lean part of the way into gentle banks. Past that, ride the road's own up, loops included.
    const steep = 1 - T.MathUtils.smoothstep(f.up.y, 0.55, 0.85)
    const share = pod ? 0.91 : 0.71
    this.up
      .copy(UP)
      .lerp(f.up, share + (1 - share) * steep)
      .addScaledVector(f.right, p.steering * (pod ? 0.086 : 0.041))
      .normalize()
    // A vertical road leaves no heading for world up to work with.
    if (steep > 0.99) this.up.copy(f.up)
    this.turn.setFromRotationMatrix(this.look.lookAt(camera.position, this.target, this.up))
    const jumped = !this.started || this.last.distanceToSquared(camera.position) > 900
    if (jumped) this.aim.copy(this.turn)
    else this.aim.slerp(this.turn, 1 - Math.exp(-22 * dt))
    this.last.copy(camera.position)
    this.started = true
    camera.up.copy(this.up)

    // Knocks are applied over the smoothed camera, so they never feed back into it.
    let x = 0,
      y = 0
    for (const j of this.jolts) {
      if (!j.amp) continue
      const amp = j.amp * Math.exp(-j.decay * j.age)
      x += amp * j.x * Math.cos(j.age * j.rate)
      y += amp * j.y * Math.cos(j.age * j.rate * 1.31)
      j.age += dt
      if (amp < 0.004) j.amp = 0
    }
    // A fine rumble near top speed and while dragging through goo.
    const rumble = clamp((p.speed - 112) / 30, 0, 1) * 0.07 + (p.mired ? 0.13 : 0)
    const scale = opts.shake * 0.02
    x = clamp(x + rumble * Math.sin(t * 97), -1, 1) * scale
    y = clamp(y + rumble * Math.sin(t * 121), -1, 1) * scale
    const move = pod ? 0.07 : 0.34,
      tilt = pod ? 0.026 : 0.009
    camera.position.addScaledVector(f.right, x * move).addScaledVector(f.up, y * move)
    // At speed the horizon leans into the bend ahead, a little.
    const roll = pod || p.falling || opts.reduceMotion ? 0 : clamp(track.turn(p.distance + 20) * 7, -0.11, 0.11) * zoom * Math.min(1, opts.shake / 50)
    this.bank = dt ? ease(this.bank, roll, 4, dt) : roll
    this.nod.setFromEuler(this.angles.set(y * tilt, x * tilt * 0.6, x * tilt * 1.6 + this.bank))
    const aspectCompensation = clamp(1.43 - camera.aspect, 0, 0.76)
    camera.fov = (pod ? 74 : 57) + zoom * 7 + this.push * 7 + aspectCompensation * 26

    // Aiming at the road ahead alone would throw the ship down the frame wherever the road curves
    // up or away. So the aim is turned until the ship is back in its seat. A fall is left to happen.
    const wanted = p.falling ? 0 : 1
    this.hold = jumped ? wanted : ease(this.hold, wanted, 9, dt)
    if (pod) f.point(p.lane, height - 0.91, this.anchor).addScaledVector(f.forward, 1.45 - back)
    else f.point(p.lane, 1.46 + lift * 0.8, this.anchor)
    this.anchor.sub(camera.position)
    const seat = () => this.seen.copy(this.anchor).applyQuaternion(this.about.copy(this.held).invert())
    this.held.copy(this.aim)
    seat()
    if (this.seen.z < 0) {
      const side = Math.atan2(this.seen.x, -this.seen.z)
      this.held.multiply(this.about.setFromAxisAngle(UP, -(1 - LEAN) * side))
      seat()
      const low = Math.atan(SEAT[opts.camera] * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
      this.held.multiply(this.about.setFromAxisAngle(RIGHT, Math.atan2(this.seen.y, -this.seen.z) - low))
    }
    this.held.slerp(this.aim, 1 - this.hold)
    if (jumped || !dt) this.view.copy(this.held)
    else this.view.rotateTowards(this.held, WHIP * dt)
    camera.quaternion.copy(this.view).multiply(this.nod)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
}
