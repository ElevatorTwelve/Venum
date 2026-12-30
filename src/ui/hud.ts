import { Vector3 } from 'three'
import { PILOTS, POWERS, POWER_TIME, type PowerKey } from '../race/catalog.ts'
import { DRIFT_MIN, jumpCue, type RaceEvent } from '../race/flight.ts'
import { GUARD_COST, GUARD_TIME, PULSE_TIME } from '../race/pilot.ts'
import { LAUNCH_WINDOW, type Race } from '../race/race.ts'
import type { Options } from '../race/progress.ts'
import type { World } from '../view/world.ts'
import { clamp, formatTime, wrap } from '../util.ts'
import { kbd, tool } from './common.ts'
import { icon, type Icon } from './icons.ts'
import { cheatBadge } from './cheats.ts'
import { Cockpit } from './cockpit.ts'

const POWER_ICONS: Record<PowerKey, Icon> = {
  shield: 'guard',
  laser: 'laser',
  gun: 'gun',
  speed: 'speed',
  mine: 'mine',
}
const WEAPONS = { pulse: 'Pulse', nova: 'Nova', laser: 'Laser', gun: 'Gun', mine: 'Mine' } as const

function minimap(r: Race) {
  const points = r.track.frames.filter((_, i) => i % 9 === 0)
  const xs = points.map(f => f.pos.x),
    ys = points.map(f => f.pos.z)
  const x = Math.min(...xs),
    y = Math.min(...ys)
  const w = Math.max(...xs) - x,
    h = Math.max(...ys) - y
  const scale = 170 / Math.max(w, h)
  const xy = (v: Vector3) => [100 + (v.x - x - w / 2) * scale, 100 + (v.z - y - h / 2) * scale]
  const path = points.map(f => xy(f.pos).map(Math.round).join(',')).join(' ')
  const dots = r.pilots
    .map(p => `<circle id="dot${p.id}" r="${p.id ? 4.6 : 7.2}"/>`)
    .reverse()
    .join('')
  const [cx, cy] = xy(points[0].pos)
  return {
    xy,
    markup: `<svg class="minimap" viewBox="0 0 200 200" aria-label="Circuit map">
      <polygon points="${path}" stroke="#050b1494" stroke-width="7.5" fill="none"/>
      <polygon points="${path}" stroke="#e8f4fbd9" stroke-width="2.4" fill="none"/>
      <rect x="${cx - 7}" y="${cy - 2}" width="14" height="4" fill="#fff"/>${dots}</svg>`,
  }
}

// Styled on the elements themselves: page selectors don't reach inside <use>.
const line = (opacity: string, width = 1) =>
  `fill="none" stroke="#dff3ff" stroke-opacity="${opacity}" stroke-width="${width}" vector-effect="non-scaling-stroke"`
const lit = line('.55'),
  shade = line('.2')
// A canopy of thin glass struts: two header arcs and two sills, everything between them open.
const canopy = `<svg class="canopy" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
  <defs>
    <linearGradient id="strut" x2=".4" y2="1">
      <stop stop-color="#cfe8ff" stop-opacity=".16"/><stop offset=".45" stop-color="#0a1420" stop-opacity=".42"/>
      <stop offset="1" stop-color="#0a1420" stop-opacity=".22"/>
    </linearGradient>
    <g id="rim">
      <path fill="url(#strut)" d="M0 196 180 46 430 0H466L196 58 0 232Z"/>
      <path fill="url(#strut)" d="M0 668 372 806 548 900H508L356 828 0 702Z"/>
      <path fill="#040a12" fill-opacity=".16" d="M0 702 356 828 508 900H0Z"/>
      <path ${lit} d="M0 196 180 46 430 0M0 668 372 806 548 900"/>
      <path ${shade} d="M0 232 196 58 466 0M0 702 356 828 508 900"/>
    </g>
  </defs>
  <use href="#rim"/><use href="#rim" transform="translate(1600 0) scale(-1 1)"/>
  <path ${shade} d="M548 900Q800 852 1052 900"/>
  <path ${line('.55', 1.5)} d="M738 452H770L780 459M862 452H830L820 459M795 454H805"/>
</svg><div class="lens left"></div><div class="lens right"></div>`

function touchMarkup() {
  return `<div class="touch">
    <div><button data-hold="left" aria-label="Steer left">${icon('prev')}</button>
      <button data-hold="right" aria-label="Steer right">${icon('next')}</button></div>
    <div><button data-hold="guard" aria-label="Shield">${icon('guard')}</button>
      <button data-hold="fire" aria-label="Fire">${icon('pulse')}</button>
      <button data-hold="brake" aria-label="Brake">${icon('brake')}</button>
      <button data-hold="boost" aria-label="Boost">${icon('boost')}</button></div>
  </div>`
}

const byId = (id: string) => document.getElementById(id)!
const write = (element: Element, value: string) => {
  if (element.textContent !== value) element.textContent = value
}
/** Contextual instruments fade out but stay in the document, with their text up to date. */
const show = (element: Element, on: boolean) => element.classList.toggle('off', !on)
// How long a change stays on screen, and when the start-of-race reminders go away, in seconds.
const NOTICE = 3,
  HINTS = 6,
  NEAR = 30

export class HUD {
  private race: Race
  private map: ReturnType<typeof minimap>
  private dots: HTMLElement[]
  private labels: HTMLElement[]
  private rivals: Race['pilots']
  private visibleLabels: { x: number; y: number }[] = []
  private point = new Vector3()
  private root: HTMLElement
  private timer = 0
  private priority = 0
  private mapClock = 0
  private armed: keyof typeof WEAPONS = 'pulse'
  private power = ''
  private surge = 0
  private seen = { rank: -1, lives: -1, credits: -1, laps: -1 }
  private fresh = { rank: 0, lives: 0, credits: 0, laps: 0 }
  private badge: Element | null
  private cockpit: Cockpit
  private nodes: Record<string, HTMLElement> = {}

  constructor(ui: HTMLElement, r: Race, opts: Options, touch: boolean, pad: boolean) {
    this.race = r
    this.map = minimap(r)
    const keys = (pad ? ['A', 'X', 'B', 'RT', 'Y'] : ['Shift', 'Space', 'Q', 'W', 'V']).map(kbd)
    ui.innerHTML = `<section class="hud ${touch ? 'mobile' : ''}" aria-label="Race instruments">
      <canvas id="windshield" aria-hidden="true"></canvas>
      ${canopy}
      <div class="vignette"></div><div id="damage"></div><div id="wash"></div>
      <div class="hud-top">
        <div class="standing">
          <div class="position glass"><div><label>Pos</label><b id="rank"></b><i> / 8</i></div>
            <div><label>Lap</label><b id="lap"></b><i> / ${r.config.laps}</i></div>
          </div>
          <div id="relative" class="glass off"></div>
        </div>
        <div class="clocks glass"><b id="time"></b><small id="last-lap" class="off"></small>
          <div class="lap-bar"><div id="progress"></div></div></div>
        <div class="radar">
          <div>${tool('camera', 'camera', 'Switch camera (V)')}${tool('pause', 'pause', 'Pause (Esc)')}</div>${this.map.markup}
        </div>
      </div>
      <div class="markers">${r.pilots.map(p => `<div class="marker" id="pilot${p.id}">${PILOTS[p.id].name}</div>`).join('')}</div>
      <div id="warning" class="glass"></div><div id="callout" class="glass"></div>
      <div id="thrust"></div><div id="fail" class="glass"></div>
      <div id="drift" class="glass" hidden><label>Drift</label><div><i id="drift-fill"></i></div></div>
      <div class="dock">
        ${cheatBadge(r.config.cheats)}
        <div id="zone" class="glass"></div>
        <div id="powerup" class="glass" hidden><span class="ring"><span id="power-icon"></span></span>
          <div><label id="power-name"></label><b id="power-time"></b></div></div>
        <div class="hull glass">
          <label>Hull <b id="hull"></b></label>
          <div class="hull-bar"><div id="hull-fill"></div></div>
          <div class="tally"><span id="lives" class="glass off"></span><span id="credits" class="glass off"></span></div>
        </div>
      </div>
      <div class="systems">
        <div class="ability glass" id="fire"><span id="weapon">${icon('pulse')}</span>
          <div><label id="ammo">Pulse</label><b id="lock"></b></div>${keys[1]}</div>
        <div class="ability glass off" id="guard">${icon('guard')}<div>
          <label>Shield</label><b id="shield"></b></div>${keys[2]}</div>
      </div>
      <canvas id="cluster" class="glass" aria-label="Cockpit instruments"></canvas>
      <div class="speed glass">
        <div><b id="speed"></b><small>km/h</small></div>
        <div class="meter"><div id="energy"></div></div>
        <div class="boost-label">Boost ${keys[0]}<b id="power"></b></div>
      </div>
      <div id="launch"><div id="count"></div><div id="launch-guide" class="glass">${
        touch
          ? 'Touch arrows to steer · Auto-throttle on'
          : `<span>${opts.auto ? 'Auto-throttle on' : keys[3] + ' Accelerate'}</span> <span>${pad ? 'Left stick' : kbd('A') + kbd('D')} Steer</span>
        <span>${keys[4]} View</span>`
      }</div>
        <div id="timing" class="glass" hidden>${touch ? icon('boost') : keys[0]} <span id="launch-cue"></span></div>
      </div>
      ${touch ? touchMarkup() : ''}
    </section>`
    this.root = ui.querySelector('.hud')!
    this.dots = r.pilots.map(p => byId('dot' + p.id))
    this.labels = r.pilots.map(p => byId('pilot' + p.id))
    this.labels.forEach(label => (label.hidden = true))
    this.rivals = r.pilots.slice(1)
    this.root.querySelectorAll<HTMLElement>('[id]').forEach(node => (this.nodes[node.id] = node))
    this.badge = this.root.querySelector('.cheat-badge')
    this.look(opts)
    this.cockpit = new Cockpit(r, this.nodes.cluster, this.nodes.windshield)
  }

  private look(opts: Options) {
    this.root.classList.toggle('pod', opts.camera === 'Pod')
    // Blurring behind the glass costs a weak graphics chip too much.
    this.root.classList.toggle('flat', opts.quality === 'Low')
    this.root.classList.toggle('calm', !!opts.reduceMotion)
  }

  /** True for a moment after `value` changes. The first value counts as old unless `open` says otherwise. */
  private changed(key: keyof HUD['seen'], value: number, dt: number, open = false) {
    if (this.seen[key] !== value) {
      if (this.seen[key] >= 0 || open) this.fresh[key] = NOTICE
      this.seen[key] = value
    } else this.fresh[key] = Math.max(0, this.fresh[key] - dt)
    return this.fresh[key] > 0
  }

  event(e: RaceEvent) {
    this.cockpit.event(e)
    if (e.kind === 'drift' && !e.from) this.surge = 0.7
  }

  fail(text: string) {
    write(this.nodes.fail, text)
  }

  message(text: string, priority = 1, time = 1.1) {
    if (this.timer > 0 && this.priority > priority) return
    this.timer = time
    this.priority = priority
    write(this.nodes.callout, text)
  }

  update(view: World, opts: Options, dt: number) {
    const r = this.race,
      p = r.player,
      n = this.nodes
    this.look(opts)
    // Key caps are a reminder for the start of a race; the pause menu keeps the full list.
    this.root.classList.toggle('hinted', r.time > HINTS)
    if (this.badge) show(this.badge, r.time < HINTS)
    this.root.classList.toggle('boosting', p.boosting || !!p.padTime)
    this.root.classList.toggle('guarded', !!p.shield)
    n.wash.style.opacity = String(p.shield ? 0.78 : p.boosting || p.padTime ? 0.43 : 0)
    n.damage.style.opacity = String(Math.max(p.hitFlash * 1.7, p.impact * 0.54))
    write(n.rank, String(r.rank))
    write(n.lap, String(r.lap))
    write(n.time, r.time <= 0 ? '0:00.000' : formatTime(r.time))
    const lapDistance = Math.max(0, p.distance - p.laps.length * r.track.length)
    n.progress.style.transform = 'scaleX(' + lapDistance / r.track.length + ')'
    const rival = r.order[r.rank === 1 ? 1 : r.rank - 2]
    const gap = Math.round(Math.abs(rival.distance - p.distance))
    const range = gap > 1000 ? (gap / 1000).toFixed(1) + ' km' : gap + ' m'
    write(
      n.relative,
      r.time < 1 || rival.finish
        ? ''
        : PILOTS[rival.id].name + ' · ' + range + (r.rank === 1 ? ' back' : ' ahead'),
    )
    if (p.laps.length) write(n['last-lap'], 'Last  ' + formatTime(p.laps.at(-1)!))
    show(n['last-lap'], this.changed('laps', p.laps.length, dt))
    const passed = this.changed('rank', r.rank, dt)
    show(n.relative, !!n.relative.textContent && (passed || gap <= NEAR))
    write(n.speed, String(Math.round(p.speed * 3.6)))
    write(n.power, String(Math.floor(p.energy)))
    n.energy.style.transform = `scaleX(${p.energy / p.stats.cell})`
    // With only the cheat's gun, a collected nova is still what the next press sets off.
    const held = p.nova && p.power !== 'gun' && r.weapon(p) === 'gun' ? '' : r.weapon(p)
    const weapon = held || (p.nova ? 'nova' : 'pulse')
    if (this.armed !== weapon) {
      this.armed = weapon
      n.weapon.innerHTML = icon(weapon)
      write(n.ammo, WEAPONS[weapon])
    }
    // Power weapons run on their own timer; nova and pulse share the recharge.
    const special = weapon === 'laser' || weapon === 'gun' || weapon === 'mine'
    const cooling = special ? p.weaponTimer : p.fireTimer
    const aimed = weapon === 'laser' || weapon === 'gun' || weapon === 'pulse'
    const target = aimed && p.target >= 0 && (weapon === 'gun' || !cooling)
    n.fire.classList.toggle(
      'ready',
      weapon === 'gun' || (weapon === 'pulse' || weapon === 'laser' ? target : weapon === 'nova' || !cooling),
    )
    n.guard.classList.toggle('ready', !!p.shield)
    write(
      n.lock,
      weapon === 'gun'
        ? 'Hold to fire'
        : cooling
          ? cooling.toFixed(1) + ' s'
          : weapon === 'nova'
            ? '55 m radius'
            : weapon === 'mine'
              ? 'Ready to drop'
              : target
                ? 'Lock • ' + PILOTS[p.target].name
                : 'Scanning',
    )
    write(
      n.shield,
      p.shield
        ? 'Active'
        : p.guardTimer
          ? p.guardTimer.toFixed(1) + ' s'
          : p.energy < GUARD_COST
            ? 'Low energy'
            : 'Ready',
    )
    show(n.guard, !!p.shield || !!p.guardTimer || p.energy < GUARD_COST)
    n.guard.style.setProperty('--ready', 100 * (1 - p.guardTimer / GUARD_TIME) + '%')
    n.fire.style.setProperty('--ready', 100 * (1 - (special ? 0 : p.fireTimer / PULSE_TIME)) + '%')
    write(n.warning, p.incoming && !r.shielded(p) && !p.protection ? 'Pulse incoming' : '')
    this.vitals(dt)
    this.cockpit.update(opts.camera === 'Pod', dt)
    this.timer -= dt
    if (this.timer <= 0) write(n.callout, p.drafting ? 'Slipstream' : '')
    const stationary = r.time > 1.5 && p.speed < 1 && !p.input.throttle && !p.input.brake
    if (n.launch.hidden !== (r.time > 0.77 && !stationary)) n.launch.hidden = r.time > 0.77 && !stationary
    if (!n.launch.hidden) {
      n.count.hidden = stationary
      write(n.count, r.time < 0 ? String(Math.ceil(-r.time)) : 'Go')
      const cue = r.time >= -1.48 && r.time < 0
      const ready = cue && r.time >= -LAUNCH_WINDOW
      n['launch-guide'].hidden = cue || (r.time >= 0 && !stationary)
      n.timing.hidden = !cue
      n.launch.classList.toggle('ready', ready)
      if (cue)
        write(n['launch-cue'], r.launchReady ? 'Launch charged' : ready ? 'Boost now' : 'Tap boost on cyan')
    }
    this.mapClock -= dt
    for (const pilot of r.pilots) {
      const i = pilot.id
      if (this.mapClock <= 0) {
        const u = wrap(pilot.distance, r.track.length) / r.track.length
        const [x, y] = this.map.xy(r.track.frames[Math.floor(u * r.track.frames.length)].pos)
        this.dots[i].setAttribute('cx', String(x))
        this.dots[i].setAttribute('cy', String(y))
      }
    }
    if (this.mapClock <= 0) this.mapClock = 0.05
    // Project a lock first. Nearer markers get the remaining clear space.
    this.visibleLabels.length = 0
    this.rivals.sort(
      (a, b) =>
        Number(b.id === p.target) - Number(a.id === p.target) ||
        r.track.gap(p.distance, a.distance) - r.track.gap(p.distance, b.distance),
    )
    const scale = clamp(innerWidth / 1150, 0.72, 2)
    for (const pilot of this.rivals) {
      const i = pilot.id
      const gap = r.track.gap(p.distance, pilot.distance)
      const label = this.labels[i]
      const lock = i === p.target && target
      const v =
        !pilot.finish && r.time >= 0.8 && gap >= 5 && gap <= (lock ? 175 : 74)
          ? view.project(i, this.point)
          : null
      if (!v || v.z > 1 || Math.abs(v.x) > 0.93 || Math.abs(v.y) > 0.83) {
        if (!label.hidden) label.hidden = true
        continue
      }
      const x = (v.x + 1) * innerWidth * 0.5,
        y = (1 - v.y) * innerHeight * 0.5
      if (
        this.visibleLabels.some(
          other => Math.abs(other.x - x) < 60 * scale && Math.abs(other.y - y) < 30 * scale,
        )
      ) {
        if (!label.hidden) label.hidden = true
        continue
      }
      this.visibleLabels.push({ x, y })
      if (label.hidden) label.hidden = false
      label.classList.toggle('locked', lock)
      label.style.left = x + 'px'
      label.style.top = y + 'px'
    }
  }

  private vitals(dt: number) {
    const r = this.race,
      p = r.player,
      n = this.nodes
    const hull = Math.ceil(p.integrity)
    write(n.hull, String(hull))
    n['hull-fill'].style.transform = `scaleX(${p.integrity / 100})`
    this.root.classList.toggle('worn', hull < 55)
    this.root.classList.toggle('critical', hull < 25)
    write(n.lives, 'Lives ' + (r.config.cheats?.lives ? '∞' : r.lives))
    write(n.credits, 'Credits ' + r.credits)
    // Lives show at the start, when one is lost, and for as long as only one is left.
    const lost = this.changed('lives', r.lives, dt, true)
    show(n.lives, lost || (r.lives <= 1 && !r.config.cheats?.lives))
    show(n.credits, this.changed('credits', r.credits, dt))
    if (this.power !== p.power) {
      this.power = p.power
      n.powerup.hidden = !p.power
      if (p.power) {
        n['power-icon'].innerHTML = icon(POWER_ICONS[p.power])
        write(n['power-name'], POWERS.find(x => x.key === p.power)!.name)
      }
    }
    if (p.power) {
      write(n['power-time'], Math.ceil(p.powerTime) + ' s')
      n.powerup.style.setProperty('--left', (p.powerTime / POWER_TIME).toFixed(2) + 'turn')
    }
    write(
      n.zone,
      p.mired
        ? 'Stuck in goo'
        : p.zone === 'repair'
          ? 'Repair lane'
          : p.zone === 'slick'
            ? 'Slick surface'
            : '',
    )
    n.zone.className = 'glass ' + (p.mired ? 'goo' : p.zone)
    this.surge = Math.max(0, this.surge - dt)
    const drift = !p.drifting && !this.surge
    if (n.drift.hidden !== drift) n.drift.hidden = drift
    n.drift.classList.toggle('ready', p.driftCharge >= DRIFT_MIN)
    n.drift.classList.toggle('surge', !!this.surge)
    n['drift-fill'].style.transform = `scaleX(${this.surge ? 1 : p.driftCharge / 2})`
    const cue = r.time > 0 && !r.failed && jumpCue(p, r.track, r.config.difficulty) === 'boost'
    write(n.thrust, cue ? 'Boost!' : '')
  }
}
