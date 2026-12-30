import { CatmullRomCurve3, Quaternion, Vector3 } from 'three'
import { clamp, lerp, wrap } from '../util.ts'
import { HULLS, type Hull, type TrackId } from './catalog.ts'
import {
  ROUTES,
  type Branch,
  type Features,
  type Gap,
  type Obstacle,
  type Pad,
  type Range,
  type Route,
  type Zone,
} from './routes.ts'

export { ROUTES, reversible } from './routes.ts'
export type { Gap, Obstacle, Pad, PadKind, Route, Zone } from './routes.ts'

/** A feature as built: `branch` is -1 on the main line, otherwise an index into Track.branches. */
export type Placed<T> = T & { branch: number }
export type Fork = Range & {
  side: -1 | 1
  secret: boolean
  halfWidth: number
  /**
   * Main-line lane of the branch centre at either nose, where a ship changes road. It is also
   * the offset its frame keeps outside its range.
   */
  join: number
  /** The noses. Before `split` and after `merge` the two roads are one surface. */
  split: number
  merge: number
  /** Main-line metres at either end over which the branch frame is laid on the main road. */
  peel: number
  length: number
  /** Main-line metres covered per metre of branch road, between the two peels. */
  rate: number
  frequency: number
  frames: Frame[]
}

export class Frame {
  pos = new Vector3()
  forward = new Vector3()
  right = new Vector3()
  up = new Vector3()
  turn = 0
  bank = 0
  point(lane: number, height = 0, out = new Vector3()) {
    return out.copy(this.pos).addScaledVector(this.right, lane).addScaledVector(this.up, height)
  }
}

/**
 * A fork peels off the main road on the main road's own surface: the branch centre starts with
 * its outer edge on the main edge and drifts out, easing into a steady slope over EASE metres.
 * Where NOSE metres have opened between the two roads the divider begins, and SETTLE metres
 * further on the branch takes its own shape. A narrow road peels off gently; being a shortcut
 * for those who know it, it also reaches its nose sooner.
 */
const noseAt = (halfWidth: number) => (halfWidth < 6 ? 65 : 85)
const EASE = 30
export const NOSE = 2
const SETTLE = 22
/** Metres over which a branch eases from the main road's bank into its own. */
const BLEND = 60

/** The steady slope of a peel, in metres out per metre along. */
const slopeOf = (halfWidth: number) => (2 * halfWidth + NOSE) / (noseAt(halfWidth) - EASE / 2)
/** How far the branch centre has moved out, `k` metres from the end of its fork. */
const drifted = (halfWidth: number, k: number) =>
  slopeOf(halfWidth) * (k < EASE ? (k * k) / (2 * EASE) : k - EASE / 2)

const smooth = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

/** The regular road frame: level across, then banked into the bend. */
function frameAt(path: (d: number) => Vector3, d: number) {
  const direction = (d: number) =>
    path(d + 4)
      .sub(path(d - 4))
      .normalize()
  const f = new Frame()
  f.pos.copy(path(d))
  f.forward.copy(direction(d))
  f.right.set(-f.forward.z, 0, f.forward.x).normalize()
  f.turn =
    direction(d + 14)
      .sub(direction(d - 14))
      .dot(f.right) / 28
  const bankTurn =
    direction(d + 50)
      .sub(direction(d - 32))
      .dot(f.right) / 82
  f.bank = clamp(bankTurn * 47, -0.52, 0.52)
  f.right.applyAxisAngle(f.forward, f.bank)
  f.up.crossVectors(f.right, f.forward).normalize()
  return f
}

function orient(f: Frame) {
  f.right.addScaledVector(f.forward, -f.right.dot(f.forward)).normalize()
  f.up.crossVectors(f.right, f.forward).normalize()
}

/**
 * The regular rule has no answer for a vertical road, so carry the frame along the loop
 * without twisting it, then spread what is left over to meet the regular frame again.
 */
function transport(frames: Frame[], path: (d: number) => Vector3, first: number, last: number, step: number) {
  const exit = frames[last].right.clone()
  const q = new Quaternion()
  for (let i = first + 1; i <= last; i++) {
    const f = frames[i]
    f.right.copy(frames[i - 1].right).applyQuaternion(q.setFromUnitVectors(frames[i - 1].forward, f.forward))
    f.bank = 0
    orient(f)
  }
  const end = frames[last]
  const error = Math.atan2(new Vector3().crossVectors(end.right, exit).dot(end.forward), end.right.dot(exit))
  const direction = (d: number) =>
    path(d + 4)
      .sub(path(d - 4))
      .normalize()
  for (let i = first + 1; i <= last; i++) {
    const f = frames[i]
    f.right.applyAxisAngle(f.forward, (error * (i - first)) / (last - first))
    orient(f)
    const d = i * step
    f.turn =
      direction(d + 14)
        .sub(direction(d - 14))
        .dot(f.right) / 28
  }
}

function interpolate(a: Frame, b: Frame, t: number, out: Frame) {
  out.pos.lerpVectors(a.pos, b.pos, t)
  out.forward.lerpVectors(a.forward, b.forward, t).normalize()
  out.right.lerpVectors(a.right, b.right, t).normalize()
  out.up.crossVectors(out.right, out.forward).normalize()
  out.turn = lerp(a.turn, b.turn, t)
  out.bank = lerp(a.bank, b.bank, t)
  return out
}

/**
 * Distance, in metres, is the common coordinate for the flight model, rendering,
 * collision, minimap and AI. Build the banked reference frame only once per circuit.
 */
export class Track {
  id: TrackId
  route: Route
  reverse: boolean
  world: string
  length: number
  frames: Frame[] = []
  branches: Fork[] = []
  pads: Placed<Pad>[] = []
  gaps: Placed<Gap>[] = []
  obstacles: Placed<Obstacle>[] = []
  zones: Placed<Zone>[] = []
  /** Distance of each control point, for authoring routes. */
  marks: number[]
  private frequency: number

  constructor(id: TrackId, reverse = false) {
    this.id = id
    this.route = ROUTES[id]
    this.world = this.route.world
    // One-way circuits place their features for the forward direction only.
    this.reverse = reverse && !this.route.oneWay
    const points = this.route.points.map(([x, y, z]) => new Vector3(x, y, z))
    if (this.reverse) points.push(...points.splice(1).reverse())
    const curve = new CatmullRomCurve3(points, true, 'centripetal')
    curve.arcLengthDivisions = 6000
    this.length = curve.getLength()
    const lengths = curve.getLengths()
    this.marks = points.map((_, i) => lengths[Math.round((i / points.length) * 6000)])
    const n = Math.ceil(this.length / 2)
    this.frequency = n / this.length
    const path = (d: number) => curve.getPointAt(wrap(d / this.length, 1))
    for (let i = 0; i < n; i++) this.frames.push(frameAt(path, i / this.frequency))
    for (const loop of this.route.loops ?? []) {
      const first = Math.ceil(loop.from * this.frequency)
      transport(this.frames, path, first, Math.floor(loop.to * this.frequency), 1 / this.frequency)
    }
    for (const roll of this.route.rolls ?? []) {
      this.frames.forEach((f, i) => {
        const t = (i / this.frequency - roll.from) / (roll.to - roll.from)
        if (t <= 0 || t >= 1) return
        const angle = Math.PI * 2 * roll.turns * smooth(t)
        f.right.applyAxisAngle(f.forward, angle)
        f.turn *= Math.cos(angle)
        orient(f)
      })
    }
    this.place(this.route, -1)
    for (const [i, branch] of (this.route.branches ?? []).entries()) {
      this.branches.push(this.fork(branch))
      this.place(branch, i)
    }
    if (this.route.pads) return
    // Alternate inside lines, straights and outside shortcuts in both directions.
    const count = 14 + id * 2
    for (let i = 0; i < count; i++) {
      const at = ((i + 0.72) / count) * this.length
      const lane = (this.turn(at + 40) > 0 ? 1 : -1) * (i % 4 === 0 ? 0 : i % 4 === 2 ? -5 : 5.6)
      this.pads.push({ at, lane, kind: i % 3 === 1 ? 'nova' : 'boost', branch: -1 })
    }
    for (const pad of this.route.extra ?? []) {
      const mirrored = this.reverse ? { at: this.length - pad.at, lane: -pad.lane } : {}
      this.pads.push({ ...pad, ...mirrored, branch: -1 })
    }
  }

  private place(from: Features, branch: number) {
    for (const pad of from.pads ?? []) this.pads.push({ ...pad, branch })
    for (const gap of from.gaps ?? []) this.gaps.push({ ...gap, branch })
    for (const obstacle of from.obstacles ?? []) this.obstacles.push({ ...obstacle, branch })
    for (const zone of from.zones ?? []) this.zones.push({ ...zone, branch })
  }

  private fork(b: Branch): Fork {
    const halfWidth = b.halfWidth ?? this.route.halfWidth
    const nose = noseAt(halfWidth)
    const peel = nose + SETTLE
    const shell = { from: b.from, to: b.to, side: b.side, halfWidth, peel }
    const lead = (d: number) => this.beside(shell, d, new Frame()).pos
    const head = b.from + peel,
      tail = b.to - peel
    const control = [
      lead(head - 28),
      lead(head - 14),
      lead(head),
      ...b.points.map(([x, y, z]) => new Vector3(x, y, z)),
      lead(tail),
      lead(tail + 14),
      lead(tail + 28),
    ]
    const curve = new CatmullRomCurve3(control, false, 'centripetal')
    curve.arcLengthDivisions = 3000
    const lengths = curve.getLengths()
    const at = (point: number) => lengths[Math.round((point / (control.length - 1)) * 3000)]
    // The stretch of the curve that is flown, between the two peels.
    const start = at(2),
      free = at(control.length - 3) - start
    const total = curve.getLength()
    const length = free + 2 * peel
    // Close enough together that the peels, a little longer than their main-line metres, stay fine.
    const n = Math.ceil(length / 1.3)
    const path = (d: number) => {
      const u = clamp((start + d) / total, 0, 1)
      return curve.getPointAt(u).addScaledVector(curve.getTangentAt(u), start + d - u * total)
    }
    const frames: Frame[] = []
    // What the curve's own frame is out by where it takes over from each peel.
    const seams = [
      [head, 0],
      [tail, free],
    ].map(([d, s]) => {
      const main = this.beside(shell, d, new Frame())
      const own = frameAt(path, s)
      return {
        forward: main.forward.sub(own.forward),
        right: main.right.sub(own.right),
        bank: main.bank - own.bank,
        turn: main.turn - own.turn,
      }
    })
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * length
      const s = u - peel
      if (s <= 0 || s >= free) {
        const f = this.beside(shell, s <= 0 ? b.from + u : b.to - (length - u), new Frame())
        // A frame read between two samples is a hair out of square.
        orient(f)
        frames.push(f)
        continue
      }
      const f = frameAt(path, s)
      // Ease out of the frame the peel ended on.
      const w = 1 - smooth(Math.min(s, free - s) / BLEND)
      if (w > 0) {
        const seam = seams[s < free / 2 ? 0 : 1]
        f.forward.addScaledVector(seam.forward, w).normalize()
        f.right.addScaledVector(seam.right, w)
        f.turn += seam.turn * w
        f.bank += seam.bank * w
        orient(f)
      }
      frames.push(f)
    }
    return {
      from: b.from,
      to: b.to,
      side: b.side,
      secret: !!b.secret,
      halfWidth,
      join: b.side * (this.route.halfWidth + halfWidth + NOSE),
      split: b.from + nose,
      merge: b.to - nose,
      peel,
      length,
      rate: (tail - head) / free,
      frequency: n / length,
      frames,
    }
  }

  /** Main-line lane of a branch centre at `d`, within `peel` of either end of its fork. */
  offset(fork: Pick<Fork, 'from' | 'to' | 'side' | 'halfWidth'>, d: number) {
    const u = wrap(d, this.length)
    const k = Math.max(0, Math.min(u - fork.from, fork.to - u))
    return fork.side * (this.route.halfWidth - fork.halfWidth + drifted(fork.halfWidth, k))
  }

  /**
   * The branch frame on a peel: the main road's own cross section, moved sideways. Once the
   * roads are clear of each other it turns to head the way it is going.
   */
  private beside(fork: Pick<Fork, 'from' | 'to' | 'side' | 'halfWidth' | 'peel'>, d: number, out: Frame) {
    this.at(d, out)
    out.pos.addScaledVector(out.right, this.offset(fork, d))
    const u = wrap(d, this.length)
    const leaving = u - fork.from < fork.to - u
    const past = (leaving ? u - fork.from : fork.to - u) - noseAt(fork.halfWidth)
    if (past <= 0) return out
    const yaw = Math.atan(slopeOf(fork.halfWidth)) * smooth(past / SETTLE) * fork.side * (leaving ? 1 : -1)
    const { forward, right } = out
    const x = forward.x,
      y = forward.y,
      z = forward.z
    forward.multiplyScalar(Math.cos(yaw)).addScaledVector(right, Math.sin(yaw))
    right.multiplyScalar(Math.cos(yaw))
    right.x -= x * Math.sin(yaw)
    right.y -= y * Math.sin(yaw)
    right.z -= z * Math.sin(yaw)
    forward.normalize()
    return out
  }

  /** Branch metres at a main-line distance inside the fork. */
  private along(fork: Fork, d: number) {
    const u = wrap(d, this.length)
    if (u <= fork.from + fork.peel) return u - fork.from
    if (u >= fork.to - fork.peel) return fork.length - (fork.to - u)
    return fork.peel + (u - fork.from - fork.peel) / fork.rate
  }

  /** Main-line metres covered per metre flown at `d`. */
  rate(d: number, branch = -1) {
    const b = this.branches[branch]
    if (!b) return 1
    const u = wrap(d, this.length)
    return u > b.from + b.peel && u < b.to - b.peel ? b.rate : 1
  }

  /**
   * The fork whose wedge lies beside the main road at `d`, if any: paved all the way from the
   * main road to the branch's outer rail.
   */
  wedge(d: number) {
    const u = wrap(d, this.length)
    return this.branches.findIndex(
      b => (u >= b.from && u < b.split) || (u >= b.merge && u < b.to),
    )
  }

  /** How far off the centre of its own road a ship's centre can go. */
  limit(hull: Hull, branch = -1) {
    const halfWidth = branch < 0 ? this.route.halfWidth : this.branches[branch].halfWidth
    return halfWidth - HULLS[hull].span * 0.5 - 0.05
  }

  /** How far to either side a ship's centre can go, as [leftmost, rightmost] lanes. */
  bounds(hull: Hull, d: number, branch = -1): [number, number] {
    const limit = this.limit(hull, branch)
    const b = branch < 0 ? this.branches[this.wedge(d)] : undefined
    if (!b) return [-limit, limit]
    const far = Math.max(limit, this.offset(b, d) * b.side + this.limit(hull, this.branches.indexOf(b)))
    return b.side > 0 ? [-limit, far] : [-far, limit]
  }

  /** Shortest signed road distance from a to b, including lapped traffic. */
  gap(a: number, b: number) {
    return wrap(b - a + this.length / 2, this.length) - this.length / 2
  }

  /** Whether a lap position lies in [from, to). */
  within(range: Range, d: number) {
    const u = wrap(d, this.length)
    return u >= range.from && u < range.to
  }

  turn(d: number, branch = -1) {
    const b = this.branches[branch]
    if (b && this.within(b, d)) {
      return b.frames[Math.floor(this.along(b, d) * b.frequency)].turn
    }
    return this.frames[Math.floor(wrap(d, this.length) * this.frequency) % this.frames.length].turn
  }

  /**
   * The road frame at a main-line distance, on the main line or a branch. Outside a branch's
   * range its frame continues alongside the main line, so look-ahead stays continuous.
   */
  at(d: number, out = new Frame(), branch = -1): Frame {
    const b = this.branches[branch]
    if (b && this.within(b, d)) {
      const s = this.along(b, d)
      // Exactly, not between samples: here the two roads must be one surface.
      if (s <= b.peel || s >= b.length - b.peel) return this.beside(b, d, out)
      const u = s * b.frequency
      const i = Math.min(Math.floor(u), b.frames.length - 2)
      return interpolate(b.frames[i], b.frames[i + 1], u - i, out)
    }
    const u = wrap(d, this.length) * this.frequency
    const i = Math.floor(u)
    interpolate(this.frames[i % this.frames.length], this.frames[(i + 1) % this.frames.length], u - i, out)
    if (b) out.pos.addScaledVector(out.right, b.join)
    return out
  }

  obstacleLane(o: Obstacle, time: number) {
    return o.lane + (o.sway ?? 0) * Math.sin((Math.PI * 2 * time) / (o.period ?? 4))
  }

  inGap(d: number, branch = -1) {
    return this.gaps.some(g => g.branch === branch && this.within(g, d))
  }

  /** Whether there is road to draw or fly on at (d, branch). */
  surface(d: number, branch = -1) {
    const b = this.branches[branch]
    return (!b || this.within(b, d)) && !this.inGap(d, branch)
  }
}
