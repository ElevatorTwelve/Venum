import { clamp, ease, lerp, wrap } from '../util.ts'
import { drift, LEVELS, slideCap, type Pilot } from './pilot.ts'
import { HULLS, type Difficulty } from './catalog.ts'
import { NOSE, type Gap, type Track } from './track.ts'

export type EventName =
  | 'rail'
  | 'bump'
  | 'boost'
  | 'cell'
  | 'bolt'
  | 'nova'
  | 'hit'
  | 'guard'
  | 'block'
  | 'lap'
  | 'finish'
  | 'recover'
  | 'empty'
  | 'lock'
  | 'start'
  | 'tick'
  | 'launch'
  | 'fall'
  | 'crash'
  | 'wreck'
  | 'drift'
  | 'air'
  | 'land'
  | 'repair'
  | 'power'
  | 'credit'
  | 'expire'
  | 'beam'
  | 'gun'
  | 'tag'
  | 'mine'
  | 'blast'
  | 'goo'
  | 'life'
  | 'retire'
export type RaceEvent = { kind: EventName; from: number; to: number; value: number }
export type Emit = (kind: EventName, from: number, to?: number, value?: number) => void

export const FALL_TIME = 1.3
/** Extra top speed and thrust from the Overdrive power. */
export const OVERDRIVE = 9
export const WRECK_TIME = 2.5
/** Road curvature (1/m) above which a slide into the bend charges the drift surge. */
export const DRIFT_TURN = 0.005
/** Charge per second of a full-brake drift, and the least that pays out. */
export const DRIFT_RATE = 3.5
export const DRIFT_MIN = 0.35
/** Seconds after a surge before the next one can start to charge. */
export const DRIFT_COOLDOWN = 1.5

/**
 * Take hull points. At zero the ship stops to rebuild; a ship in mid-air holds on with one.
 * The wreck event carries `by`, the attacker's id, or -1 when nobody is to blame.
 */
export function damage(p: Pilot, amount: number, emit: Emit, by = -1) {
  if (p.wrecked || p.falling) return
  p.integrity = Math.max(p.jump < 0 ? 0 : 1, p.integrity - amount * p.armor)
  if (p.integrity) return
  p.wrecked = WRECK_TIME
  p.speed = p.lateral = p.padTime = p.drifting = p.driftCharge = p.slip = 0
  emit('wreck', p.id, p.id, by)
}

// Whether the last step carried the ship over a point on the lap.
const passed = (track: Track, p: Pilot, before: number, at: number) => {
  const gap = track.gap(before, at)
  return gap > 0 && gap <= p.distance - before
}

function fall(p: Pilot, track: Track, dt: number) {
  const gap = track.gaps.find(g => g.branch === p.branch && track.within(g, p.distance))
  p.falling = Math.max(0, p.falling - dt)
  p.speed *= Math.exp(-1.6 * dt)
  const room = gap ? gap.to - 1 - wrap(p.distance, track.length) : 0
  p.distance += Math.max(0, Math.min(room, p.speed * dt))
  p.air = -20 * (1 - p.falling / FALL_TIME) ** 2
  // The player's race ends here. A rival is set down past the gap and pays in time and speed.
  if (p.falling || !p.id || !gap) return
  p.distance += track.gap(p.distance, gap.to + 4)
  p.speed = 30
  p.air = p.lane = p.lateral = p.steering = 0
  p.protection = 1.5
}

/** Metres of run-up to a required gap over which nobody else may spoil the jump. */
export const LAUNCH_GUARD = 140

/** Whether a lap position is on the run-up to a required gap, or over it. `reach` widens the start. */
export function onRunway(track: Track, at: number, branch: number, reach = 0) {
  return track.gaps.some(g => {
    // A run-up can cross a fork, so only two different branches rule each other out.
    if (!g.need || (g.branch >= 0 && branch >= 0 && g.branch !== branch)) return false
    return track.within(g, at) || (track.gap(at, g.from) >= 0 && track.gap(at, g.from) <= LAUNCH_GUARD + reach)
  })
}

/** Lining up a required gap or in the air over it: immune to being slowed or stunned by others. */
export function launching(p: Pilot, track: Track) {
  if (p.jump >= 0) return !!track.gaps[p.jump].need
  return onRunway(track, p.distance, p.branch)
}

/** What to tell a pilot about the required jump just ahead: nothing, you're set, or boost now. */
export function jumpCue(p: Pilot, track: Track, level: Difficulty): '' | 'good' | 'boost' {
  if (p.jump >= 0) return track.gaps[p.jump].need ? 'good' : ''
  const g = track.gaps.find(g => {
    const ahead = track.gap(p.distance, g.from)
    return g.need && g.branch === p.branch && ahead >= 0 && ahead <= LAUNCH_GUARD
  })
  return !g ? '' : clears(p, g, level) ? 'good' : 'boost'
}

/** Hull wear that can never stop a ship short of its jump. */
export function chip(p: Pilot, amount: number, emit: Emit) {
  damage(p, Math.min(amount, (p.integrity - 1) / p.armor), emit)
}

/** Whether a ship leaves the ramp with enough to get across. Pad thrust only counts on Easy. */
export function clears(p: Pilot, g: Gap, level: Difficulty) {
  return !g.need || p.boosting || p.power === 'speed' || p.speed >= g.need || (!level && p.padTime > 0)
}

export function fly(
  p: Pilot,
  track: Track,
  level: Difficulty,
  dt: number,
  emit: Emit,
  time = 0,
  manual = true,
) {
  const input = p.input
  const stats = p.stats
  const mode = LEVELS[level]
  const human = p.id === 0
  if (p.falling) {
    fall(p, track, dt)
    return
  }
  const airborne = p.jump >= 0
  if (p.wrecked && !airborne) {
    p.speed = p.lateral = p.steering = 0
    p.boosting = false
    p.wrecked = Math.max(0, p.wrecked - dt)
    if (p.wrecked) return
    p.integrity = 100
    p.speed = 20
    p.protection = 1.5
  }
  if (input.recover && !p.recovery && !airborne) {
    p.lane = p.lateral = p.steering = 0
    p.speed *= 0.55
    p.recovery = 2
    p.protection = 0.9
    emit('recover', p.id)
  }
  const turn = track.turn(p.distance, p.branch)

  if (p.energy <= 0) p.exhausted = true
  if (p.energy > 22 || !input.boost) p.exhausted = false
  const available = !p.stunned && !p.exhausted && p.energy > 0 && !input.brake
  p.boosting = available && input.boost
  const regen = 3.7 + (p.drafting ? 7 : 0) + (human && p.power === 'shield' ? 4 : 0)
  p.energy = clamp(p.energy + dt * (p.boosting ? -27 : regen), 0, stats.cell)

  // Brake and steer together drift. Rivals only do it on circuits built for it.
  const drifting =
    manual &&
    (human || !!track.route.drift) &&
    !airborne &&
    !p.stunned &&
    input.brake > 0.3 &&
    Math.abs(input.steer) > 0.35 &&
    p.speed > 45
  p.driftCooldown = Math.max(0, p.driftCooldown - dt)
  if (drifting) {
    // Only a real corner, steered into, charges the surge. Weaving down a straight earns nothing.
    const cornering = Math.abs(turn) > DRIFT_TURN && turn * input.steer > 0
    if (cornering && !p.driftCooldown) {
      p.driftCharge = Math.min(2, p.driftCharge + dt * DRIFT_RATE * (0.6 + 0.4 * input.brake))
    }
  } else {
    if (p.driftCharge >= DRIFT_MIN && !airborne && !p.stunned) {
      p.padTime = Math.max(p.padTime, Math.min(2.2, p.driftCharge * 2))
      p.driftCooldown = DRIFT_COOLDOWN
      emit('drift', p.id, p.id, p.driftCharge)
    }
    p.driftCharge = 0
  }
  p.drifting = drifting ? input.steer : 0
  p.slip = ease(p.slip, p.drifting * 0.5, 9, dt)

  // The field quickens with every completed lap.
  const surge = 1 + 0.035 * Math.min(3, p.laps.length)
  const pace = (human ? 1 : p.pace * mode.pace) * surge
  // Braking overrides automatic thrust, including a pad crossed mid-turn.
  const padThrust = !!p.padTime && !input.brake
  const overdrive = p.power === 'speed' && !input.brake
  const bonus =
    (p.boosting ? 32 : 0) + (padThrust ? 20 : 0) + (p.drafting ? 6 : 0) + (overdrive ? OVERDRIVE : 0)
  const repairing = p.zone === 'repair'
  const maxSpeed = (stats.speed * pace + bonus) * (p.stunned ? 0.72 : 1) * (repairing ? 0.88 : 1)
  const gas = p.boosting || padThrust || overdrive ? 1 : input.throttle
  const thrust = stats.accel * surge * (1.45 - 0.63 * Math.min(1, p.speed / stats.speed))
  const force =
    thrust * gas +
    (p.boosting ? 39 : 0) +
    (padThrust ? 33 : 0) +
    (overdrive ? OVERDRIVE : 0) -
    (drifting ? 14 : 65) * input.brake -
    13 * (1 - gas)
  // Keep boost inertia after release, but never accelerate past the active limit.
  if (p.speed > maxSpeed) p.speed = Math.max(maxSpeed, p.speed + Math.min(force, -24) * dt)
  else p.speed = clamp(p.speed + force * dt, 0, maxSpeed)
  const response = input.response * (human ? mode.response : 1)
  p.steering = ease(p.steering, input.steer, stats.grip * 14 * response, dt)
  const reach = (human ? mode.reach : 1) * (drifting ? 1.3 : 1) * (airborne ? 0.45 : 1)
  const control = p.steering * (15 + Math.min(6, p.speed * 0.1)) * stats.grip * reach
  let slide = drift(p, turn, human ? mode.assist : 1, slideCap(track)) * (1 - 0.55 * input.brake)
  // A drift catches the slide that pushes against the steering.
  if (drifting && slide * input.steer < 0) slide *= 0.2
  if (airborne) slide *= 0.3
  const target = (control + slide) * Math.min(1, p.speed * 0.12)
  const bite = (airborne ? 0.3 : 1) * (p.zone === 'slick' ? 0.55 : 1)
  p.lateral = ease(p.lateral, target, (6.1 + input.brake * 7) * stats.grip * bite, dt)
  p.lane += p.lateral * dt
  wall(p, track, dt, emit, airborne)
  // A shorter inside line is quicker, although high lateral speed scrubs forward thrust.
  const line = clamp(1 + p.lane * turn * 0.78, 0.87, 1.13)
  const efficiency = 1 - Math.min(0.13, (p.lateral / Math.max(40, p.speed)) ** 2 * 0.8)
  const before = p.distance
  p.distance += p.speed * line * efficiency * track.rate(before, p.branch) * dt
  funnel(p, track, before)
  if (p.jump >= 0) flight(p, track, dt, emit)
  else ground(p, track, before, dt, emit, time)
  fork(p, track, before, dt, emit)
  for (const [i, g] of track.gaps.entries()) {
    if (g.branch !== p.branch || !passed(track, p, before, g.from)) continue
    if (clears(p, g, level)) {
      p.jump = i
      p.airTime = 0
      p.zone = ''
      emit('air', p.id, p.id, i)
    } else {
      p.falling = FALL_TIME
      p.falls++
      p.boosting = false
      p.drifting = p.driftCharge = p.slip = p.padTime = 0
      emit('fall', p.id, p.id, i)
    }
  }
}

function flight(p: Pilot, track: Track, dt: number, emit: Emit) {
  const g = track.gaps[p.jump]
  p.airTime += dt
  if (track.within(g, p.distance)) {
    const progress = (wrap(p.distance, track.length) - g.from) / (g.to - g.from)
    p.air = Math.sin(Math.PI * progress) * clamp((g.to - g.from) * 0.08, 2, 9)
  } else {
    emit('land', p.id, p.id, p.jump)
    p.jump = -1
    p.air = 0
    p.impact = Math.max(p.impact, 0.5)
  }
}

// Everything the ship can touch while it is over the road.
function ground(p: Pilot, track: Track, before: number, dt: number, emit: Emit, time: number) {
  const stats = p.stats
  let station = -1
  for (const [i, pad] of track.pads.entries()) {
    if (pad.branch !== p.branch || !passed(track, p, before, pad.at)) continue
    if (Math.abs(p.lane - pad.lane) > 3.4) continue
    if (pad.kind === 'boost') {
      // A row across the road is one station, even for a ship that clips two of its arrows.
      if (pad.at === station) continue
      station = pad.at
      p.padTime = 1.1
      p.energy = Math.min(stats.cell, p.energy + 13)
      // Fresh charge is usable at once, so a dry ship holding boost still gets its thrust.
      p.exhausted = false
      emit('boost', p.id)
    } else if (pad.kind === 'nova') {
      p.nova = true
      p.fireTimer = 0
      emit('cell', p.id)
    } else emit(pad.kind, p.id, p.id, i) // the race turns the pad index into its reward
  }
  for (const [i, o] of track.obstacles.entries()) {
    if (o.branch !== p.branch || !passed(track, p, before, o.at)) continue
    const off = p.lane - track.obstacleLane(o, time)
    if (Math.abs(off) >= o.radius + HULLS[p.hull].span * 0.5) continue
    p.speed *= 0.6
    p.lateral = (off >= 0 ? 1 : -1) * 14
    p.padTime = p.driftCharge = 0
    p.impact = 1
    emit('crash', p.id, p.id, i)
    damage(p, 20, emit)
  }
  const zone = track.zones.findIndex(
    z => z.branch === p.branch && track.within(z, p.distance) && p.lane >= z.lane0 && p.lane <= z.lane1,
  )
  const kind = track.zones[zone]?.kind ?? ''
  if (kind === 'repair') {
    if (p.zone !== 'repair') emit('repair', p.id, p.id, zone)
    p.integrity = Math.min(100, p.integrity + 35 * dt)
    p.energy = Math.min(stats.cell, p.energy + 12 * dt)
  }
  p.zone = kind
}

// Hold the ship inside the rails of the road it is on.
function wall(p: Pilot, track: Track, dt: number, emit: Emit, airborne: boolean) {
  const [left, right] = track.bounds(p.hull, p.distance, p.branch)
  if (p.lane >= left && p.lane <= right) return
  const side = p.lane > right ? 1 : -1
  p.lane = side > 0 ? right - 0.08 : left + 0.08
  if (airborne) p.lateral = 0
  else if (!p.wallTimer && p.speed > 4) {
    const impact = Math.min(1, Math.abs(p.lateral) / 15)
    p.speed *= lerp(0.94, 0.75, impact)
    p.padTime = p.driftCharge = 0
    p.wallTimer = 0.48
    p.impact = impact * 0.6 + 0.4
    p.lateral = -side * (7 + 12 * impact)
    emit('rail', p.id, p.id, side)
    // Scrapes and a ship leaning on the rail are free. Only the hard, steep hits dent the hull.
    damage(p, 14 * Math.max(0, impact - 0.5), emit)
  } else {
    p.lateral = -side * 3
    p.speed = Math.max(0, p.speed - 25 * dt)
  }
}

// Where two roads run back together, the closing wedge carries a ship in it across, unharmed.
function funnel(p: Pilot, track: Track, before: number) {
  if (p.branch >= 0) return
  const fork = track.branches[track.wedge(p.distance)]
  if (!fork) return
  const limit = track.limit(p.hull)
  const out = p.lane * fork.side
  if (out <= limit) return
  const was = track.bounds(p.hull, before)
  const now = track.bounds(p.hull, p.distance)
  const edge = fork.side > 0 ? 1 : 0
  const [from, to] = [Math.abs(was[edge]), Math.abs(now[edge])]
  if (to < from && from > limit) p.lane = fork.side * (limit + (out - limit) * ((to - limit) / (from - limit)))
}

/**
 * A ship changes road at a divider nose. At the split it takes the branch if it is past the
 * middle of the divider; at the merge the branch hands it back, in the same place.
 */
function fork(p: Pilot, track: Track, before: number, dt: number, emit: Emit) {
  const current = track.branches[p.branch]
  if (current) {
    if (track.gap(current.merge, p.distance) < 0) return
    p.lane += track.offset(current, p.distance)
    p.branch = -1
    return
  }
  for (const [i, b] of track.branches.entries()) {
    if (!passed(track, p, before, b.split) || (b.secret && p.id) || p.jump >= 0) continue
    if (b.side * p.lane > track.route.halfWidth + NOSE / 2) {
      p.branch = i
      p.lane -= track.offset(b, p.distance)
    }
    // A ship astride the nose has hit the cushion, and is bounced off to its own side.
    wall(p, track, dt, emit, false)
    return
  }
}

export function separate(a: Pilot, b: Pilot, track: Track, emit: Emit) {
  // Ships on different roads, in mid-air or out of action pass each other.
  if (a.branch !== b.branch || a.falling || b.falling || a.wrecked || b.wrecked) return
  if (a.jump >= 0 || b.jump >= 0) return
  const gap = track.gap(a.distance, b.distance)
  const side = b.lane - a.lane
  if (Math.abs(gap) >= 6.4) return
  const width = (HULLS[a.hull].span + HULLS[b.hull].span) * 0.5
  const depth = Math.sqrt(1 - gap ** 2 / 6.4 ** 2) * width - Math.abs(side)
  if (depth <= 0) return
  const dir = side >= 0 ? 1 : -1
  // Share the separation unless a wall leaves one ship no space to move.
  const [leftA, rightA] = track.bounds(a.hull, a.distance, a.branch)
  const [leftB, rightB] = track.bounds(b.hull, b.distance, b.branch)
  const roomA = dir > 0 ? a.lane - leftA : rightA - a.lane
  const roomB = dir > 0 ? rightB - b.lane : b.lane - leftB
  const share = Math.min(roomA, Math.max(depth * 0.5, depth - roomB))
  a.lane = clamp(a.lane - dir * share, leftA, rightA)
  b.lane = clamp(b.lane + dir * (depth - share), leftB, rightB)
  if (a.contactTimer || b.contactTimer) return
  const push = Math.min(9, Math.abs(a.lateral - b.lateral) * 0.55 + 3)
  const guardA = launching(a, track),
    guardB = launching(b, track)
  // A ship on its run-up holds its line and its speed.
  if (!guardA) a.lateral -= dir * push
  if (!guardB) b.lateral += dir * push
  a.contactTimer = b.contactTimer = 0.36
  const behind = gap > 0 ? a : b
  if (!(behind === a ? guardA : guardB)) behind.speed *= 0.96
  emit('bump', a.id, b.id)
  if (guardA) chip(a, 2, emit)
  else damage(a, 2, emit)
  if (guardB) chip(b, 2, emit)
  else damage(b, 2, emit)
}
