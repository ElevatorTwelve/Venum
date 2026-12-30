import { HULLS, PILOTS, specs } from './catalog.ts'
import type { Difficulty, Hull, PowerKey, RaceConfig } from './catalog.ts'
import { clamp } from '../util.ts'
import type { Track } from './track.ts'

export const PULSE_TIME = 4.8
export const GUARD_TIME = 6
export const GUARD_COST = 15
export const NOVA_RANGE = 55
export const LOCK_RANGE = 175
/** Metres before a required gap at which a rival stops spending energy. */
export const JUMP_RESERVE = 500

export type Input = {
  steer: number
  response: number
  throttle: number
  brake: number
  boost: boolean
  fire: boolean
  /** Fire held down, for the machine gun. */
  firing: boolean
  guard: boolean
  recover: boolean
}

export function idle(): Input {
  return {
    steer: 0,
    response: 1,
    throttle: 0,
    brake: 0,
    boost: false,
    fire: false,
    firing: false,
    guard: false,
    recover: false,
  }
}

export class Pilot {
  id: number
  hull: Hull
  paint: number
  stats: ReturnType<typeof specs>
  input = idle()
  distance: number
  lane: number
  speed = 0
  lateral = 0
  steering = 0
  energy: number
  boosting = false
  exhausted = false
  drafting = false
  padTime = 0
  nova = false
  shield = 0
  guardTimer = 0
  fireTimer = 0
  stunned = 0
  protection = 0
  wallTimer = 0
  contactTimer = 0
  recovery = 0
  impact = 0
  hitFlash = 0
  finish = 0
  /** Branch being flown, or -1 on the main line. */
  branch = -1
  /** Index into track.gaps while airborne, or -1. */
  jump = -1
  /** Height above the road frame, for rendering. Negative while falling. */
  air = 0
  airTime = 0
  falling = 0
  falls = 0
  /** Steering value of the active drift, or 0. */
  drifting = 0
  driftCharge = 0
  driftCooldown = 0
  /** Visual yaw angle in radians, positive toward the right. */
  slip = 0
  /** Hull points, 0-100. `hull` is the ship model. */
  integrity = 100
  wrecked = 0
  /** Share of incoming damage that reaches the hull. */
  armor: number
  /** Active power-up, or ''. */
  power: PowerKey | '' = ''
  powerTime = 0
  weaponTimer = 0
  /** Rival gun burst lasts until this time. */
  burst = 0
  blockTimer = 0
  /** A Gum Drops rival. */
  gum: boolean
  /** Inside sticky goo. */
  mired = false
  /** Out of lives. */
  retired = false
  zone: '' | 'repair' | 'slick' = ''
  laps: number[] = []
  lastLapAt = 0
  nextThink = 0
  urge = 0
  attackAt: number
  reaction: number
  pace: number
  style: number
  line: number
  target = -1
  incoming = 0
  warnings = 0

  constructor(id: number, config: RaceConfig, grid: number, random: () => number) {
    this.id = id
    this.gum = id > 0 && !!config.cheats?.gum
    // Rivals trade paint all race, so they are built tougher. Gum Drops are soft.
    this.armor = !id ? 1 : this.gum ? 2 : 0.42
    this.hull = id === 0 ? config.hull : PILOTS[id].hull
    this.paint = id === 0 ? config.paint : PILOTS[id].color
    this.stats = specs(this.hull, id === 0 ? config.levels : [0, 0, 0, 0])
    this.distance = -5 - Math.floor(grid / 2) * 10 - 2 * (grid % 2)
    this.lane = (grid % 2 === 0 ? -1 : 1) * 3.8
    this.line = this.lane
    this.energy = this.stats.cell
    this.style = random() * 6.283
    this.pace = 0.982 + random() * 0.039
    this.attackAt = 3.5 + random() * 8
    this.reaction = (0.09 + random() * 0.33) * [1.7, 1, 0.5][config.difficulty]
  }
}

// assist scales the corner slide; response and reach shape the human's steering.
export const LEVELS = [
  {
    pace: 0.873,
    error: 3.8,
    think: 0.21,
    attack: 12,
    guard: 0.11,
    skill: 0.58,
    assist: 0.71,
    response: 0.78,
    reach: 0.93,
  },
  {
    pace: 0.94,
    error: 2,
    think: 0.125,
    attack: 7.4,
    guard: 0.4,
    skill: 0.8,
    assist: 1,
    response: 1,
    reach: 1,
  },
  {
    pace: 1.01,
    error: 0.96,
    think: 0.072,
    attack: 5.2,
    guard: 0.69,
    skill: 0.97,
    assist: 1.08,
    response: 1.28,
    reach: 1.06,
  },
]

/** Inertial drift (m/s) left after banking and automatic yaw stabilization. */
export function drift(p: Pilot, turn: number, assist: number, cap = 22) {
  return clamp((-turn * p.speed * p.speed * 0.158 * assist) / p.stats.grip, -cap, cap)
}

/** Tight drift circuits let the slide outgrow what plain steering can hold. */
export const slideCap = (track: Track) => (track.route.drift ? 44 : 22)

/** Something lying on the road: another ship's mine, or goo. */
export type Hazard = { at: number; lane: number; branch: number; radius: number; from?: number }

export function rivalInput(
  p: Pilot,
  pilots: Pilot[],
  track: Track,
  difficulty: Difficulty,
  time: number,
  random: () => number,
  hazards: Hazard[] = [],
) {
  const level = LEVELS[difficulty]
  const input = p.input
  input.fire = input.guard = false
  if (time < p.nextThink || time < p.reaction) return
  p.nextThink = time + level.think * (0.83 + random() * 0.3)
  const look = 12 + p.speed * 0.46
  const turn = track.turn(p.distance + look, p.branch)
  const nextTurn = track.turn(p.distance + look + 60, p.branch)
  const wobble = Math.sin(time * 0.94 + p.style) * level.error
  let line = clamp((turn + nextTurn) * 310, -5.8, 5.8) + wobble
  // A pilot commits to the next pad early, then aims for the exit of the bend.
  for (const pad of track.pads) {
    const gap = track.gap(p.distance, pad.at)
    if (pad.branch !== p.branch || gap < 1 || gap > 93 || (pad.kind === 'nova' && p.nova)) continue
    if (Math.sin(p.style + pad.at) < level.skill * 2 - 1) {
      line = pad.lane + wobble * 0.75
    }
  }
  let passing = false
  let nearby = false
  let chased = false
  for (const other of pilots) {
    if (p === other || other.finish || other.retired || other.branch !== p.branch) continue
    const gap = track.gap(p.distance, other.distance)
    if (Math.abs(gap) < NOVA_RANGE * 0.87) nearby = true
    if (gap < -2 && gap > -40 && Math.abs(other.lane - p.lane) < 4) chased = true
    const clearance = (HULLS[p.hull].span + HULLS[other.hull].span) * 0.5 + 0.13
    if (gap < -4 || gap > 23 || Math.abs(other.lane - line) > clearance) continue
    const side = Math.abs(other.lane) > 5 ? -Math.sign(other.lane) : p.lane > other.lane ? 1 : -1
    line = other.lane + side * 4.5
    passing = true
  }
  // Leave more room beside the rails where the slide is strong.
  const limit = track.limit(p.hull, p.branch) - (track.route.drift ? 2.5 : 1)
  let [left, right] = [-limit, limit]
  // Repairs cost speed, so only a battered ship goes looking for them.
  for (const zone of track.zones) {
    const gap = track.gap(p.distance, zone.from)
    if (zone.kind !== 'repair' || zone.branch !== p.branch) continue
    if (!track.within(zone, p.distance) && (gap < 0 || gap > 90)) continue
    if (p.integrity < 70) line = clamp((zone.lane0 + zone.lane1) * 0.5, -limit, limit)
    else if (line > zone.lane0 - 1 && line < zone.lane1 + 1) {
      line = zone.lane0 > -limit ? zone.lane0 - 1.5 : zone.lane1 + 1.5
    }
  }
  // Sharper pilots steer round goo and mines they spot. Easy ones never look.
  for (const h of difficulty ? hazards : []) {
    const ahead = track.gap(p.distance, h.at)
    if (h.from === p.id || h.branch !== p.branch || ahead < 0 || ahead > 25 + p.speed * 0.8) continue
    if (Math.sin(p.style * 11 + h.at) > level.skill * 2 - 1) continue
    const room = h.radius + 0.8
    if (Math.abs(line - h.lane) >= room) continue
    const side = h.lane + room > limit ? -1 : h.lane - room < -limit ? 1 : p.lane > h.lane ? 1 : -1
    line = h.lane + side * room
  }
  // Dodge the nearest obstacle. Weaker pilots sometimes fail to notice it.
  let o: Track['obstacles'][number] | undefined
  let gap = 40 + p.speed * 1.1
  for (const next of track.obstacles) {
    const ahead = track.gap(p.distance, next.at)
    if (next.branch === p.branch && ahead >= 0 && ahead < gap) {
      o = next
      gap = ahead
    }
  }
  if (o && Math.sin(p.style * 3 + o.at) <= level.skill * 2 - 0.5) {
    const at = track.obstacleLane(o, time + gap / Math.max(30, p.speed))
    const room = o.radius + HULLS[p.hull].span * 0.5 + 2
    if (Math.abs(line - at) < room || Math.abs(p.lane - at) < room) {
      const side = at + room > limit ? -1 : at - room < -limit ? 1 : p.lane > at ? 1 : -1
      line = at + side * room
    }
  }
  // Line up the boost pads and boost for a required gap, saving energy while one is coming.
  let thrust = false
  let saving = false
  for (const g of track.gaps) {
    const gap = track.gap(p.distance, g.from)
    if (!g.need || (g.branch >= 0 && g.branch !== p.branch) || gap < 0 || gap > JUMP_RESERVE) continue
    saving = true
    if (g.branch !== p.branch || gap > 170) continue
    if (difficulty === 0 && Math.sin(p.style * 7 + g.from + p.laps.length) < -0.97) {
      line = 6
    } else {
      line = 0
      thrust = true
    }
  }
  // Open forks are a choice made early, and held to the nose. Secret ones are the player's.
  if (p.branch < 0) {
    for (const b of track.branches) {
      const gap = track.gap(p.distance, b.from)
      const nose = track.gap(p.distance, b.split)
      if (nose < 0 || gap > 75) continue
      const edge = track.route.halfWidth
      // Fewer of them risk a narrow cut that saves a long way, or the field would run off.
      const keen = b.to - b.from - b.length > 100 ? 0.75 : 0.2
      if (!b.secret && Math.sin(p.style * 5 + b.from + p.laps.length) > keen) {
        // Over toward the exit, then out into the wedge as it opens.
        const out = gap > 0 ? edge - 3 : b.join * b.side
        line = b.side * out
        if (b.side > 0) right = Math.max(right, out)
        else left = Math.min(left, -out)
      } else if (b.side * line > edge - 4) line = b.side * (edge - 4)
    }
  }
  p.line = clamp(time < 1.1 ? p.lane : line, left, right)
  const cap = slideCap(track)
  const slide = drift(p, track.turn(p.distance + 13, p.branch), 1, cap) * (p.drifting ? 0.2 : 1)
  const compensation = slide * level.skill
  input.steer = clamp(
    ((p.line - p.lane) * 3.4 - p.lateral * 0.35 - compensation * 1.18) / (19 * p.stats.grip),
    -1,
    1,
  )
  input.throttle = 1
  const danger = (Math.abs(turn) * p.speed * p.speed) / p.stats.grip
  input.brake = !thrust && danger > 120 + difficulty * 14 && p.speed > 90 ? 0.43 : 0
  // In a hairpin, brake with the wheel held into the bend to drift it.
  const bend = track.turn(p.distance + 13, p.branch)
  const inward = Math.sign(bend)
  const pressure = (Math.max(Math.abs(bend), Math.abs(turn)) * p.speed * p.speed * 0.158) / p.stats.grip
  if (track.route.drift && !thrust && pressure > 19 && p.speed > 50) {
    input.brake = 0.45
    // Never at the cost of a line that leads the other way.
    if (p.lane * inward < limit - 1 && (p.line - p.lane) * inward > -1) {
      input.steer = inward * Math.max(0.4, input.steer * inward)
    }
  }
  if (p.energy > 52 && (passing || Math.abs(turn) < 0.0042) && time > 1.3 && random() < level.skill * 0.45) {
    p.urge = time + 0.55 + random() * 1.4
  }
  input.boost = thrust || (!saving && p.urge > time && !input.brake && danger < 102 && p.energy > 16)
  if (p.power === 'gun') {
    // Bursts, longer for the sharper pilots.
    if (time > p.attackAt && p.target >= 0) {
      p.burst = time + 0.3 + level.skill * 0.8
      p.attackAt = p.burst + level.attack * (0.2 + random() * 0.3)
    }
  } else {
    p.burst = 0
    const armed = p.power === 'laser' || p.power === 'mine'
    const ready = p.power === 'mine' ? chased : p.nova && !armed ? nearby : p.target >= 0
    if (time > p.attackAt && ready) {
      input.fire = true
      p.attackAt = time + level.attack * (0.82 + random() * 0.85) * (armed ? 0.6 : 1)
    }
  }
  input.firing = time < p.burst
  if (p.power !== 'shield' && p.incoming > 0 && p.incoming < 0.54 && p.warnings === 0) {
    // Never spend the energy a jump is about to need.
    input.guard = random() < level.guard && (!saving || p.energy > GUARD_COST + 30)
    p.warnings++
  }
  if (!p.incoming) p.warnings = 0
}
