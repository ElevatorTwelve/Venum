/*
 * Plays a world's opening cinematic: the clock, the camera and where the ships are shown.
 * All of it is presentation. The sim does not step, and the grid does not move.
 */
import * as T from 'three'
import { Frame, type Track } from '../race/track.ts'
import type { Race } from '../race/race.ts'
import type { Options } from '../race/progress.ts'
import type { Shot, Spot, View } from './worlds/shots.ts'
import { CameraRig } from './rig.ts'
import { themeFor, worldFor } from './worlds/index.ts'
import { clamp, lerp } from '../util.ts'

/** Where a ship is shown, and how it flies there. */
export type Stage = { distance: number; lane: number; speed: number; bank: number; flare: number }

/** No cinematic runs longer than this. */
export const CINE_LIMIT = 15
/** The field is parked this long before the end. */
export const SETTLE = 0.8
/** Metres of road behind the line that the grid and its roll-up are centred in. */
const GRID = 140
/** Metres behind its slot that the front row starts rolling from. */
export const ROLL_UP = 130
/** How the roll-up slows. Near 1 the field would still be rolling fast when it arrives. */
const BRAKING = 1.6
const UP = new T.Vector3(0, 1, 0)
const AXIS = new T.Vector3(0, 0, 1)
const smooth = (x: number) => x * x * (3 - 2 * x)

export const duration = (shots: Shot[]) => shots.reduce((sum, s) => sum + s.secs, 0)

/** The shot playing at `t` and how far through it, holding the last frame at the end. */
export function timeline(shots: Shot[], t: number) {
  let start = 0
  for (let index = 0; index < shots.length; index++) {
    const { secs } = shots[index]
    if (t < start + secs) return { index, u: clamp((t - start) / secs, 0, 1), done: false }
    start += secs
  }
  return { index: shots.length - 1, u: 1, done: true }
}

/** Rows further back trail further, and close up as they arrive. */
export function stage(p: { id: number; distance: number; lane: number }, t: number, total: number): Stage {
  const time = total - SETTLE
  const u = clamp(t / time, 0, 1)
  const row = Math.max(0, Math.floor((-p.distance - 5) / 10))
  const back = ROLL_UP * (1 + 0.1 * row)
  const sway = Math.sin(t * 1.7 + p.id * 2.1) * (1 - u)
  return {
    distance: p.distance - back * (1 - u) ** BRAKING,
    // In tighter formation on the way, spreading into the slots.
    lane: p.lane * (0.7 + 0.3 * smooth(u)) + sway * 0.25,
    speed: (BRAKING * back * (1 - u) ** (BRAKING - 1)) / time,
    bank: sway * 0.09 - Math.sign(p.lane) * 0.3 * u * (1 - u),
    // One push of the thrusters as the field arrives.
    flare: Math.exp(-(((t - time) / 0.22) ** 2)),
  }
}

/** Where a spot's feature starts and ends on the main line, and the branch it lies on. */
function range(track: Track, spot: Spot): [number, number, number] {
  const { of, n = 0 } = spot
  const { loops, rolls } = track.route
  if (of === 'start') return [0, 0, -1]
  if (of === 'lap') return [0, track.length, -1]
  if (of === 'gallery') {
    const [from, to] = themeFor(track.world).galleries[n] ?? []
    if (from === undefined) throw new Error(`No gallery ${n} on ${track.world}`)
    return [from * track.length, to! * track.length, -1]
  }
  const feature =
    of === 'loop'
      ? loops?.[n]
      : of === 'roll'
        ? rolls?.[n]
        : of === 'gap'
          ? track.gaps[n]
          : of === 'branch'
            ? track.branches[n]
            : track.zones.filter(z => z.kind === 'repair' && z.branch < 0)[n]
  if (!feature) throw new Error(`No ${of} ${n} on ${track.world}`)
  const branch = of === 'gap' ? track.gaps[n].branch : of === 'branch' && spot.on ? n : -1
  return [feature.from, feature.to, branch]
}

const frame = new Frame()
const right = new T.Vector3()
const forward = new T.Vector3()

/** The road a spot is measured from: a ship's place, or a distance. */
function resolve(track: Track, spot: Spot, ships: Stage[]) {
  const { of, u = 0, d = 0, lane = 0 } = spot
  if (of === 'player') {
    const at = ships[0]
    return { d: at.distance + d, lane: at.lane + lane * Math.sign(at.lane || 1), branch: -1 }
  }
  if (of === 'pack') {
    const mean = ships.reduce((sum, s) => sum + s.distance, 0) / ships.length
    return { d: mean + d, lane, branch: -1 }
  }
  const [from, to, branch] = range(track, spot)
  return { d: lerp(from, to, u) + d, lane, branch }
}

function point(track: Track, spot: Spot, ships: Stage[], ride: boolean, out: T.Vector3) {
  const at = resolve(track, spot, ships)
  const f = track.at(at.d, frame, at.branch)
  const { up = 0, ahead = 0 } = spot
  if (ride || spot.of === 'player' || spot.of === 'pack')
    return f.point(at.lane, up, out).addScaledVector(f.forward, ahead)
  forward.set(f.forward.x, 0, f.forward.z).normalize()
  right.set(-forward.z, 0, forward.x)
  out.copy(f.pos).addScaledVector(right, at.lane).addScaledVector(forward, ahead)
  out.y += up
  return out
}

export type Pose = {
  position: T.Vector3
  quaternion: T.Quaternion
  fov: number
  /** Share of the world's fog in the air. */
  fog: number
  /** How far into the pilot's seat the pod view has got, 0..1. */
  seated: number
  /** The road the camera is looking at, for the wet road's mirror. */
  road: { d: number; branch: number }
}

export class Cinematic {
  t = 0
  readonly shots: Shot[]
  readonly total: number
  /** Where the eight ships are shown at `t`. */
  ships: Stage[] = []
  private race: Race
  private pose: Pose = {
    position: new T.Vector3(),
    quaternion: new T.Quaternion(),
    fov: 60,
    seated: 0,
    fog: 1,
    road: { d: 0, branch: -1 },
  }
  private eye = new T.Vector3()
  private end = new T.Vector3()
  private via = new T.Vector3()
  private target = new T.Vector3()
  private aim = new T.Vector3()
  private up = new T.Vector3()
  private look = new T.Matrix4()
  private twist = new T.Quaternion()
  private chase = new T.PerspectiveCamera()
  private cabin = new T.PerspectiveCamera()

  constructor(race: Race, shots = worldFor(race.track.world).shots) {
    this.race = race
    this.shots = shots
    this.total = duration(shots)
  }

  /** How far the last frame sampled sat in the pod, 0..1. */
  get seated() {
    return this.pose.seated
  }

  get fog() {
    return this.pose.fog
  }

  get done() {
    return this.t >= this.total
  }

  get index() {
    return timeline(this.shots, this.t).index
  }

  /** What to call out during this shot, or ''. */
  get callout() {
    const { focus } = this.shots[this.index]
    if (!focus) return ''
    if (focus.of === 'gap') return this.race.track.gaps[focus.n ?? 0].need ? 'Boost jump' : 'Jump'
    return { loop: 'Loop', roll: 'Corkscrew', branch: 'Fork', repair: 'Repair lane' }[focus.of]
  }

  /** The camera and ships at `t`. `clock` is the time the race view animates by. */
  sample(view: Pick<Options, 'camera'>, aspect: number, clock: number): Pose {
    const { track, pilots, player } = this.race
    const { index, u } = timeline(this.shots, this.t)
    let shot = this.shots[index]
    // The sky is painted in world directions, which a reversed lap does not turn. So a shot that
    // only looks at it keeps its eye where it stood to the grid, now on the other side of the line.
    if (track.reverse && shot.to !== 'race' && 'sky' in shot.from.look && 'sky' in shot.to.look) {
      const turned = (v: View): View => ({
        ...v,
        eye: { ...v.eye, d: -GRID - (v.eye.d ?? 0), lane: -(v.eye.lane ?? 0) },
      })
      shot = { ...shot, from: turned(shot.from), to: turned(shot.to) }
    }
    const ships = (this.ships = pilots.map(p => stage(p, this.t, this.total)))
    const held = shot.hold ?? 0
    const k = held ? clamp((u * shot.secs - held) / (shot.secs - held), 0, 1) : u
    const e = shot.ease === 'linear' ? k : shot.ease === 'out' ? 1 - (1 - k) ** 2 : smooth(k)
    const ride = !!shot.ride
    const { from, to } = shot
    const pose = this.pose
    // Portrait screens widen the view as the race camera does.
    const widen = clamp(1.43 - aspect, 0, 0.76) * 26
    const race = to === 'race' ? this.shoot(this.chase, 'Chase', aspect, clock) : null
    const next = to === 'race' ? from : to

    this.place(from.eye, ride, this.eye)
    if (race) this.end.copy(race.position)
    else this.place(next.eye, ride, this.end)
    if (ride) {
      // Interpolate in track coordinates, so that the path follows the road.
      const mix = (a: Spot, b: Spot): Spot => ({
        ...a,
        u: lerp(a.u ?? 0, b.u ?? 0, e),
        d: lerp(a.d ?? 0, b.d ?? 0, e),
        lane: lerp(a.lane ?? 0, b.lane ?? 0, e),
        up: lerp(a.up ?? 0, b.up ?? 0, e),
      })
      const eye = mix(from.eye, next.eye)
      point(track, eye, ships, true, pose.position)
      const at = resolve(track, eye, ships)
      this.up.copy(track.at(at.d, frame, at.branch).up)
      point(track, mix(from.look as Spot, next.look as Spot), ships, true, this.target)
    } else {
      this.up.copy(UP)
      if (shot.via) {
        this.place(shot.via, false, this.via)
        pose.position
          .copy(this.eye)
          .multiplyScalar((1 - e) ** 2)
          .addScaledVector(this.via, 2 * e * (1 - e))
          .addScaledVector(this.end, e * e)
      } else pose.position.lerpVectors(this.eye, this.end, e)
      this.sight(from, this.eye, this.target)
      // Arriving, keep the eye on the player's ship: the race camera holds it low in frame, and
      // the turn to that camera's own aim at the end is what lowers it there.
      if (race) this.place({ of: 'player', up: 1.6, ahead: 0.5 }, false, this.aim)
      else this.sight(next, this.end, this.aim)
      this.target.lerp(this.aim, e)
    }
    this.look.lookAt(pose.position, this.target, this.up)
    pose.quaternion.setFromRotationMatrix(this.look)
    const tilt = T.MathUtils.degToRad(lerp(from.roll ?? 0, next.roll ?? 0, e))
    pose.quaternion.multiply(this.twist.setFromAxisAngle(AXIS, tilt))
    if (race) pose.quaternion.slerp(race.quaternion, smooth(clamp((e - 0.66) / 0.34, 0, 1)))
    pose.fov = lerp(from.fov + widen, race ? race.fov : next.fov + widen, e)
    // The last shot brings the race's own air back with it.
    pose.fog = lerp(shot.fog ?? 1, race ? 1 : (shot.fog ?? 1), e)
    pose.seated = 0
    if (race && view.camera === 'Pod') {
      // Over the canopy from behind and down into the seat.
      const cabin = this.shoot(this.cabin, 'Pod', aspect, clock)
      const w = (pose.seated = smooth(clamp((e - 0.66) / 0.34, 0, 1)))
      pose.position.lerp(cabin.position, w)
      pose.quaternion.slerp(cabin.quaternion, w)
      pose.fov = lerp(pose.fov, cabin.fov, w)
    }

    const focus = next.look
    const road = 'of' in focus ? resolve(track, focus, ships) : null
    if (road) pose.road = { d: road.d, branch: road.branch }
    else pose.road = { d: player.distance, branch: -1 }
    return pose
  }

  /** Point `camera` for this moment. */
  frame(camera: T.PerspectiveCamera, view: Pick<Options, 'camera'>, clock: number) {
    const pose = this.sample(view, camera.aspect, clock)
    camera.position.copy(pose.position)
    camera.quaternion.copy(pose.quaternion)
    camera.fov = pose.fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    return pose.road
  }

  private place(spot: Spot, ride: boolean, out: T.Vector3) {
    return point(this.race.track, spot, this.ships, ride, out)
  }

  private sight(view: View, eye: T.Vector3, out: T.Vector3) {
    const { look } = view
    if ('of' in look) return this.place(look, false, out)
    return out.fromArray(look.sky).normalize().multiplyScalar(200).add(eye)
  }

  /** The race camera as the countdown will find it. */
  private shoot(camera: T.PerspectiveCamera, mode: Options['camera'], aspect: number, clock: number) {
    const { track, player } = this.race
    camera.aspect = aspect
    new CameraRig().update(camera, track, player, { camera: mode, shake: 0 }, clock, 0)
    return camera
  }
}
