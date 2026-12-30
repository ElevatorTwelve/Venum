import { randomSource, lerp, wrap } from '../util.ts'
import type { PowerKey, RaceConfig } from './catalog.ts'
import { PILOTS, POWERS, POWER_TIME } from './catalog.ts'
import {
  chip,
  damage,
  fly,
  launching,
  onRunway,
  separate,
  type Emit,
  type RaceEvent,
} from './flight.ts'
import {
  GUARD_COST,
  GUARD_TIME,
  LOCK_RANGE,
  NOVA_RANGE,
  PULSE_TIME,
  Pilot,
  rivalInput,
  type Input,
} from './pilot.ts'
import { Track } from './track.ts'

export const STEP = 1 / 120
export const LAUNCH_WINDOW = 0.67
export const LIVES = 3
export const CREDIT_VALUE = 10
export const BEAM_TIME = 0.15
export const POWER_CYCLE = 0.9
export const MINE_LIFE = 12
export const GOO_LIFE = 20
export const GOO_RADIUS = 4.5
/** How far to either side a mine catches. */
export const MINE_REACH = 3
const LASER_TIME = 1.1
const GUN_TIME = 0.1
// What the player's power weapons take from a target, and the energy a landed shot feeds back.
// Rivals keep the plain effects, so that their pick-ups don't raise the pace of the whole field.
const LASER_SLOW = 0.55
const LASER_STUN = 0.9
const LASER_LEECH = 28
const GUN_DRAG = 0.985
const GUN_LEECH = 5
const MINE_LEECH = 40
const GUN_RANGE = 130
const ROUND_SPEED = 420
export type Bolt = { from: number; to: number; age: number; duration: number; start: number; lane: number }
export type Beam = { from: number; to: number; age: number }
/** A machine gun tracer. `to` is -1 for a shot at nothing. */
export type Round = Bolt & { branch: number }
export type Mine = { from: number; at: number; lane: number; branch: number; life: number }
export type Goo = { at: number; lane: number; branch: number; radius: number; life: number }
export type Result = {
  order: number[]
  times: number[]
  laps: number[]
  peakSpeed: number
  pads: number
  hits: number
  /** Times the player's hull was destroyed. */
  wrecks: number
  /** Rivals lost over a gap. */
  falls: number
  /** Points picked up from credit pads. */
  credits: number
  /** The player ran out of lives and is classified last. */
  retired: boolean
}

export class Race {
  config: RaceConfig
  track: Track
  pilots: Pilot[]
  bolts: Bolt[] = []
  beams: Beam[] = []
  rounds: Round[] = []
  mines: Mine[] = []
  goo: Goo[] = []
  events: RaceEvent[] = []
  order: Pilot[]
  time = -3
  launchReady = false
  private boostHeld = false
  result: Result | null = null
  random: () => number
  /** Set when the player falls. The race stops and the game restarts it. */
  failed: 'fall' | '' = ''
  wrecks = 0
  lives: number
  credits = 0
  private falls = 0
  private peakSpeed = 0
  private pads = 0
  private hits = 0
  get player() {
    return this.pilots[0]
  }
  get rank() {
    return this.order.indexOf(this.player) + 1
  }
  get lap() {
    return Math.min(this.config.laps, this.player.laps.length + 1)
  }
  get finishDistance() {
    return this.config.laps * this.track.length
  }

  constructor(config: RaceConfig) {
    this.config = config
    this.lives = config.lives ?? LIVES
    this.random = randomSource(config.seed)
    this.track = new Track(config.track, config.reverse)
    const grid = [1, 2, 3, 4, 5, 6, 0, 7]
    for (let i = 5; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1))
      ;[grid[i], grid[j]] = [grid[j], grid[i]]
    }
    this.pilots = PILOTS.map((_, id) => new Pilot(id, config, grid.indexOf(id), this.random))
    this.order = grid.map(id => this.pilots[id])
    this.emit('tick', 0)
  }

  private emit: Emit = (kind, from, to = from, value = 0) => {
    if (kind === 'power') value = this.grant(this.pilots[from], value)
    if (kind === 'credit') {
      // Only the player banks credits.
      if (from) return
      value = CREDIT_VALUE
      this.credits += value
    }
    if (!from && kind === 'boost') this.pads++
    if (!from && kind === 'hit') this.hits++
    if (from && kind === 'fall') this.falls++
    const done = this.player.finish || this.player.retired
    if (!done || (kind === 'finish' && from === 0)) this.events.push({ kind, from, to, value })
    if (kind !== 'wreck') return
    if (!from) {
      this.wrecks++
      this.loseLife()
    } else if (this.pilots[from].gum) {
      const p = this.pilots[from]
      const at = wrap(p.distance, this.track.length)
      if (onRunway(this.track, at, p.branch, GOO_RADIUS)) return
      this.goo.push({ at, lane: p.lane, branch: p.branch, radius: GOO_RADIUS, life: GOO_LIFE })
    }
  }

  private loseLife() {
    if (this.config.cheats?.lives || !this.lives) return
    this.lives--
    this.emit('life', 0, 0, this.lives)
  }

  /** The power a pad is showing right now. Crossing it grants exactly this. */
  powerAt(padIndex: number, p = this.player): PowerKey {
    const kit = p.id ? undefined : this.config.kit
    const cycle = POWERS.filter(({ key }) => !kit || key === 'shield' || key === 'speed' || kit[key])
    // Pads are out of step with each other so that waiting at one is a choice.
    const beat = Math.floor(Math.max(0, this.time) / POWER_CYCLE + padIndex * 0.37)
    return cycle[(beat + padIndex) % cycle.length].key
  }

  private grant(p: Pilot, padIndex: number) {
    p.power = this.powerAt(padIndex, p)
    p.powerTime = POWER_TIME
    p.weaponTimer = p.burst = 0
    return POWERS.findIndex(power => power.key === p.power)
  }

  /** The power weapon on the fire button, or '' for nova and pulse. */
  weapon(p: Pilot) {
    if (p.power === 'laser' || p.power === 'gun' || p.power === 'mine') return p.power
    return !p.id && this.config.cheats?.gun ? 'gun' : ''
  }

  /** Whether hits bounce off without any action from the pilot. */
  shielded(p: Pilot) {
    return p.shield > 0 || p.power === 'shield' || (!p.id && !!this.config.cheats?.shield)
  }

  private sense(p: Pilot) {
    let range = LOCK_RANGE
    p.target = -1
    p.drafting = false
    for (const other of this.pilots) {
      if (p === other || other.finish || other.retired || other.branch !== p.branch) continue
      const gap = this.track.gap(p.distance, other.distance)
      if (gap < 1) continue
      if (p.speed > 22 && gap < 46 && gap > 5 && Math.abs(other.lane - p.lane) < 3.1) p.drafting = true
      // No lock on a wreck or a falling ship. Rivals also hold their fire on a jump run-up.
      if (this.untouchable(other) || (p.id && launching(other, this.track))) continue
      if (gap < range && Math.abs(other.lane - p.lane) < 9 + gap * 0.07) {
        p.target = other.id
        range = gap
      }
    }
    p.incoming = 0
    for (const bolt of this.bolts) {
      if (bolt.to === p.id) p.incoming = Math.min(p.incoming || Infinity, bolt.duration - bolt.age)
    }
  }

  private feed(id: number, energy: number) {
    if (id) return
    const p = this.pilots[id]
    p.energy = Math.min(p.stats.cell, p.energy + energy)
  }

  private untouchable(p: Pilot) {
    return !!(p.finish || p.retired || p.wrecked || p.falling)
  }

  private hit(from: number, p: Pilot, power = 12, safe = 2.5, slow = 0.69, stun = 0.57) {
    if (this.untouchable(p)) return
    if (this.shielded(p) || p.protection) {
      this.emit('block', from, p.id)
      if (p.shield) p.energy = Math.min(p.stats.cell, p.energy + 10)
      return
    }
    if (launching(p, this.track)) {
      this.emit('block', from, p.id)
      p.hitFlash = 0.3
      p.protection = safe
      chip(p, power * 0.35, this.emit)
      return
    }
    p.stunned = stun
    p.speed *= slow
    p.protection = safe
    p.padTime = 0
    p.hitFlash = 0.5
    p.impact = 1
    this.emit('hit', from, p.id)
    damage(p, power, this.emit, from)
    return true
  }

  // A gun round wears the hull and drags a little, without the stun of a heavy hit.
  private tag(from: number, p: Pilot) {
    if (this.untouchable(p)) return
    if (this.shielded(p) || p.protection) {
      // One notice per burst, not one per round.
      if (!p.blockTimer && this.shielded(p)) this.emit('block', from, p.id)
      p.blockTimer = 0.5
      return
    }
    const guarded = launching(p, this.track)
    if (!guarded) p.speed *= from ? 0.992 : GUN_DRAG
    this.feed(from, GUN_LEECH)
    p.hitFlash = Math.max(p.hitFlash, 0.15)
    p.impact = Math.max(p.impact, 0.3)
    this.emit('tag', from, p.id)
    if (guarded) chip(p, p.id ? 2.4 : 1, this.emit)
    else damage(p, p.id ? 2.4 : 1, this.emit, from)
  }

  private useSystems(p: Pilot) {
    if (p.wrecked || p.falling) return
    if (p.input.guard && !p.guardTimer) {
      if (p.energy >= GUARD_COST) {
        p.shield = 1.9
        p.guardTimer = GUARD_TIME
        p.energy -= GUARD_COST
        this.emit('guard', p.id)
      } else if (!p.id) this.emit('empty', p.id)
    }
    const weapon = this.weapon(p)
    if (weapon === 'gun') {
      // The cheat's gun is not a power cell, so a collected nova still goes off on the press.
      if (p.power !== 'gun' && p.nova) this.fire(p)
      this.fireGun(p)
    } else if (weapon === 'laser') this.fireLaser(p)
    else if (weapon === 'mine') this.dropMine(p)
    else this.fire(p)
  }

  private fire(p: Pilot) {
    if (!p.input.fire || p.fireTimer) return
    if (p.nova) {
      p.nova = false
      p.fireTimer = PULSE_TIME
      this.emit('nova', p.id)
      for (const other of this.pilots) {
        if (p === other || p.branch !== other.branch) continue
        if (Math.abs(this.track.gap(p.distance, other.distance)) < NOVA_RANGE) {
          this.hit(p.id, other)
        }
      }
    } else if (p.target >= 0) {
      const gap = this.track.gap(p.distance, this.pilots[p.target].distance)
      this.bolts.push({
        from: p.id,
        to: p.target,
        age: 0,
        duration: 0.74 + gap / 245,
        start: p.distance,
        lane: p.lane,
      })
      p.fireTimer = PULSE_TIME
      this.emit('bolt', p.id, p.target)
    } else if (!p.id) {
      this.emit('lock', p.id)
    }
  }

  private fireLaser(p: Pilot) {
    if (!p.input.fire || p.weaponTimer) return
    if (p.target < 0) {
      if (!p.id) this.emit('lock', p.id)
      return
    }
    const to = p.target
    p.weaponTimer = LASER_TIME
    this.beams.push({ from: p.id, to, age: 0 })
    this.emit('beam', p.id, to)
    // Rivals can be struck again by the next shot. The player gets the usual respite.
    const [slow, stun] = p.id ? [undefined, undefined] : [LASER_SLOW, LASER_STUN]
    if (this.hit(p.id, this.pilots[to], to ? 34 : 22, to ? 1 : 2.5, slow, stun)) {
      this.feed(p.id, LASER_LEECH)
    }
  }

  private fireGun(p: Pilot) {
    if (!(p.input.firing || p.input.fire) || p.weaponTimer) return
    let to = -1
    let range = GUN_RANGE
    for (const other of this.pilots) {
      if (p === other || this.untouchable(other) || other.branch !== p.branch) continue
      if (p.id && launching(other, this.track)) continue
      const gap = this.track.gap(p.distance, other.distance)
      if (gap < 1 || gap >= range || Math.abs(other.lane - p.lane) > 3 + gap * 0.07) continue
      to = other.id
      range = gap
    }
    p.weaponTimer = GUN_TIME
    this.rounds.push({
      from: p.id,
      to,
      age: 0,
      duration: range / ROUND_SPEED + 0.03,
      start: p.distance,
      lane: p.lane,
      branch: p.branch,
    })
    this.emit('gun', p.id, to)
  }

  private dropMine(p: Pilot) {
    if (!p.input.fire || p.weaponTimer || p.jump >= 0) return
    const at = wrap(p.distance - 3, this.track.length)
    if (onRunway(this.track, at, p.branch)) return
    p.weaponTimer = 0.6
    const own = this.mines.filter(m => m.from === p.id)
    if (own.length >= 3) this.mines.splice(this.mines.indexOf(own[0]), 1)
    this.mines.push({ from: p.id, at, lane: p.lane, branch: p.branch, life: MINE_LIFE })
    this.emit('mine', p.id)
  }

  // Whatever is lying on the road where the ship has just been.
  private hazards(p: Pilot, before: number) {
    if (p.wrecked || p.falling || p.jump >= 0) return
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i]
      if (m.from === p.id || m.branch !== p.branch || Math.abs(p.lane - m.lane) > MINE_REACH) continue
      const gap = this.track.gap(before, m.at)
      if (gap <= 0 || gap > p.distance - before) continue
      this.mines.splice(i, 1)
      this.emit('blast', m.from, p.id)
      if (this.hit(m.from, p, 22)) this.feed(m.from, MINE_LEECH)
    }
    const stuck = this.goo.some(
      g =>
        g.branch === p.branch && Math.hypot(this.track.gap(p.distance, g.at), p.lane - g.lane) < g.radius,
    )
    if (stuck) {
      if (!p.mired) this.emit('goo', p.id)
      p.speed = Math.min(p.speed, p.stats.speed * 0.55)
    }
    p.mired = stuck
  }

  private move(p: Pilot) {
    if (p.finish || p.retired) return
    this.sense(p)
    if (p.id !== 0) {
      const hazards = [...this.goo, ...this.mines.map(m => ({ ...m, radius: MINE_REACH }))]
      rivalInput(p, this.pilots, this.track, this.config.difficulty, this.time, this.random, hazards)
    }
    p.wallTimer = Math.max(0, p.wallTimer - STEP)
    p.contactTimer = Math.max(0, p.contactTimer - STEP)
    p.recovery = Math.max(0, p.recovery - STEP)
    p.shield = Math.max(0, p.shield - STEP)
    p.fireTimer = Math.max(0, p.fireTimer - STEP)
    p.guardTimer = Math.max(0, p.guardTimer - STEP)
    p.protection = Math.max(0, p.protection - STEP)
    p.padTime = Math.max(0, p.padTime - STEP)
    p.stunned = Math.max(0, p.stunned - STEP)
    p.impact = Math.max(0, p.impact - STEP * 3.4)
    p.hitFlash = Math.max(0, p.hitFlash - STEP)
    p.weaponTimer = Math.max(0, p.weaponTimer - STEP)
    p.blockTimer = Math.max(0, p.blockTimer - STEP)
    if (p.power) {
      p.powerTime = Math.max(0, p.powerTime - STEP)
      // Guard against the rounding left over after fifteen seconds of steps.
      if (p.powerTime < 1e-6) {
        this.emit('expire', p.id, p.id, POWERS.findIndex(power => power.key === p.power))
        p.power = ''
        p.powerTime = 0
      }
    }
    this.useSystems(p)
    const from = p.distance
    const falling = p.falling
    const drift = !!p.id || (this.config.kit?.drift ?? true)
    fly(p, this.track, this.config.difficulty, STEP, this.emit, this.time, drift)
    if (!p.id && falling && !p.falling) {
      this.loseLife()
      // With no lives left the race retires the player instead of restarting.
      if (this.lives) this.failed = 'fall'
    }
    this.hazards(p, from)
    if (!p.id) this.peakSpeed = Math.max(this.peakSpeed, p.speed)
    const line = (p.laps.length + 1) * this.track.length
    if (p.distance >= line) {
      const at = this.time - (STEP * (p.distance - line)) / (p.distance - from)
      p.laps.push(at - p.lastLapAt)
      p.lastLapAt = at
      if (p.laps.length === this.config.laps) {
        p.finish = at
        this.emit('finish', p.id)
      } else this.emit('lap', p.id, p.id, p.laps.length)
    }
  }

  private tick() {
    this.time += STEP
    for (const p of this.pilots) this.move(p)
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]
      b.age += STEP
      if (b.age >= b.duration) {
        this.hit(b.from, this.pilots[b.to])
        this.bolts.splice(i, 1)
      }
    }
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const r = this.rounds[i]
      r.age += STEP
      if (r.age < r.duration) continue
      // A ship that has taken a fork since the shot is out of the line of fire.
      if (r.to >= 0 && this.pilots[r.to].branch === r.branch) this.tag(r.from, this.pilots[r.to])
      this.rounds.splice(i, 1)
    }
    for (const b of this.beams) b.age += STEP
    this.beams = this.beams.filter(b => b.age < BEAM_TIME)
    for (const m of this.mines) m.life -= STEP
    this.mines = this.mines.filter(m => m.life > 0)
    for (const g of this.goo) g.life -= STEP
    this.goo = this.goo.filter(g => g.life > 0)
    const out = (p: Pilot) => !!p.finish || p.retired
    for (let a = 0; a < this.pilots.length; a++) {
      if (out(this.pilots[a])) continue
      for (let b = a + 1; b < this.pilots.length; b++) {
        if (!out(this.pilots[b])) separate(this.pilots[a], this.pilots[b], this.track, this.emit)
      }
    }
    this.order.sort((a, b) => {
      if (a.retired || b.retired) return Number(a.retired) - Number(b.retired)
      if (a.finish || b.finish) return (a.finish || Infinity) - (b.finish || Infinity)
      return b.distance - a.distance
    })
  }

  /** Always advance by exactly one physics step. Rendering can use any refresh rate. */
  step(input: Input) {
    if (this.result || this.failed) return
    if (this.time < 0) {
      if (this.time >= -LAUNCH_WINDOW && input.boost && !this.boostHeld && !input.brake) {
        this.launchReady = true
      }
      this.boostHeld = input.boost
      const before = Math.ceil(-this.time)
      this.time = Math.min(0, this.time + STEP)
      if (this.time > -1e-8) this.time = 0
      if (Math.ceil(-this.time) < before) this.emit(this.time ? 'tick' : 'start', 0)
      if (this.time === 0 && this.launchReady && !input.brake) {
        this.player.padTime = 0.94
        this.emit('launch', 0)
      }
      return
    }
    this.player.input = input
    this.tick()
    const retiring = !this.lives && !this.player.finish
    if (this.player.finish || retiring) {
      if (retiring) {
        this.emit('retire', 0)
        this.player.retired = true
      }
      // Resolve the entire field for championship scoring, even on a photo finish.
      const finish = this.time
      while (this.pilots.some(p => !p.finish && !p.retired) && this.time - finish < 240) this.tick()
      this.result = {
        order: this.order.map(p => p.id),
        times: this.pilots.map(p => p.finish),
        laps: [...this.player.laps],
        peakSpeed: this.peakSpeed,
        pads: this.pads,
        hits: this.hits,
        wrecks: this.wrecks,
        falls: this.falls,
        credits: this.credits,
        retired: this.player.retired,
      }
      this.time = this.player.finish || finish
    }
  }

  roundPosition(r: Round) {
    const t = r.age / r.duration
    const p = this.pilots[r.to]
    return {
      distance: r.start + (p ? this.track.gap(r.start, p.distance) : GUN_RANGE) * t,
      lane: p ? lerp(r.lane, p.lane, t) : r.lane,
      branch: r.branch,
      height: 1.4,
    }
  }

  boltPosition(b: Bolt) {
    const p = this.pilots[b.to]
    const t = b.age / b.duration
    return {
      distance: b.start + this.track.gap(b.start, p.distance) * t,
      lane: lerp(b.lane, p.lane, t),
      branch: p.branch,
      height: 1.6 + Math.sin(Math.PI * t) * 2.4,
    }
  }
}
