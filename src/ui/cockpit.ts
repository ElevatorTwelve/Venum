/*
 * Pod view instruments: a slim LED strip on the glass (proximity, incoming fire and thrust cues,
 * nothing the main HUD already says) and whatever has collected on the windshield. Both are plain 2D canvases, redrawn at a low rate and never read back from layout.
 */
import { MINE_REACH, type Race } from '../race/race.ts'
import { jumpCue, type RaceEvent } from '../race/flight.ts'

// The classic 5 x 7 matrix: five columns per glyph, least significant bit at the top.
const FONT: Record<string, string> = {
  '0': '3e5149453e',
  '1': '00427f4000',
  '2': '4261514946',
  '3': '2141454b31',
  '4': '1814127f10',
  '5': '2745454539',
  '6': '3c4a494930',
  '7': '0171090503',
  '8': '3649494936',
  '9': '064949291e',
  A: '7e1111117e',
  B: '7f49494936',
  C: '3e41414122',
  D: '7f4141221c',
  E: '7f49494941',
  F: '7f09090901',
  G: '3e4149497a',
  H: '7f0808087f',
  I: '00417f4100',
  J: '2040413f01',
  K: '7f08142241',
  L: '7f40404040',
  M: '7f020c027f',
  N: '7f0408107f',
  O: '3e4141413e',
  P: '7f09090906',
  Q: '3e4151215e',
  R: '7f09192946',
  S: '4649494931',
  T: '01017f0101',
  U: '3f4040403f',
  V: '1f2040201f',
  W: '3f4038403f',
  X: '6314081463',
  Y: '0708700807',
  Z: '6151494543',
  '%': '2313086462',
  '!': '00005f0000',
  '.': '0060600000',
  '-': '0808080808',
  '<': '0814224100',
  '>': '0041221408',
}
const COLS = 176
// The strip holds the scope alone, and grows upward by a line of text when there is something to say.
const QUIET = 11,
  LOUD = 20
const ACCENT = '#ff5c33',
  GOOD = '#8dffab',
  ICE = '#e8f4fb',
  DIM = '#e8f4fb99'
const SCOPE_RANGE = 120
const JUMP_NOTICE = 260
const MINE_NOTICE = 120

type Crack = { x: number; y: number; lines: [number, number][][] }
type Glass = { cracks: Crack[]; integrity: number }
// Kept per race, so the glass stays as it was when a pause rebuilds the instruments.
const panes = new WeakMap<Race, Glass>()

type Weather = 'rain' | 'frost' | 'dust' | 'ash' | 'acid' | 'mineral' | 'pitting'
const WEATHER: Record<string, Weather> = {
  harbor: 'rain',
  ocean: 'rain',
  polar: 'frost',
  ice: 'frost',
  rift: 'dust',
  dust: 'dust',
  lava: 'ash',
  toxic: 'acid',
  storm: 'rain',
  crystal: 'mineral',
  // No liquid in a vacuum: only what strikes the glass at speed.
  ring: 'pitting',
  void: 'pitting',
}

// A repeatable scatter, so specks stay put without being stored.
const scatter = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453
  return x - Math.floor(x)
}
// Pushes a 0-1 position toward the edges, where it doesn't hide the road.
const outward = (u: number) => 0.5 + Math.sign(u - 0.5) * 0.5 * Math.abs(u * 2 - 1) ** 0.45

function newCrack(): Crack {
  const side = Math.random() < 0.5
  const x = side ? 0.03 + Math.random() * 0.16 : 0.81 + Math.random() * 0.16
  const y = 0.14 + Math.random() * 0.5
  const arms = 5 + Math.floor(Math.random() * 4)
  const lines = Array.from({ length: arms }, (_, i) => {
    let angle = (i / arms) * Math.PI * 2 + Math.random() * 0.6
    let at: [number, number] = [0, 0]
    const line = [at]
    const reach = 0.015 + Math.random() * 0.035
    for (let n = 0; n < 3; n++) {
      angle += (Math.random() - 0.5) * 0.9
      at = [at[0] + Math.cos(angle) * reach, at[1] + Math.sin(angle) * reach]
      line.push(at)
    }
    return line
  })
  return { x, y, lines }
}

export class Cockpit {
  private race: Race
  private dash: HTMLCanvasElement
  private shield: HTMLCanvasElement
  private film = document.createElement('canvas')
  private glass: Glass
  private weather?: Weather
  private clock = 0
  private elapsed = 0
  private drawn = ''
  private filmed = ''

  constructor(race: Race, dash: HTMLElement, shield: HTMLElement) {
    this.race = race
    this.dash = dash as HTMLCanvasElement
    this.shield = shield as HTMLCanvasElement
    this.weather = WEATHER[race.track.world]
    this.glass = panes.get(race) ?? { cracks: [], integrity: 100 }
    panes.set(race, this.glass)
  }

  event(e: RaceEvent) {
    // 'hit' follows the shield check. A mine's 'blast' does not, so it never cracks by itself.
    const struck =
      (e.kind === 'hit' && e.to === 0) || ((e.kind === 'crash' || e.kind === 'wreck') && e.from === 0)
    if (!struck) return
    this.glass.cracks.push(newCrack())
    if (this.glass.cracks.length > 10) this.glass.cracks.shift()
  }

  update(pod: boolean, dt: number) {
    const p = this.race.player,
      glass = this.glass
    const worn = Math.floor((100 - p.integrity) / 15)
    // Repairs clear the glass; damage that arrives without an impact still marks it.
    if (p.integrity > glass.integrity || (p.zone === 'repair' && p.integrity >= 100)) {
      glass.cracks.length = Math.min(glass.cracks.length, worn)
    }
    while (glass.cracks.length < worn) glass.cracks.push(newCrack())
    glass.integrity = p.integrity
    this.elapsed += dt
    this.clock -= dt
    if (!pod || this.clock > 0) return
    this.clock = 0.09
    this.cluster()
    this.windshield()
  }

  private cluster() {
    const canvas = this.dash
    const r = this.race,
      p = r.player,
      track = r.track
    const blink = Math.floor(this.elapsed * 3) % 2 === 0
    // Warnings pulse between bright and dim so that they can always be read.
    const flash = blink ? ACCENT : '#ffb29c'

    // The nearest mine lying in this lane ahead.
    let mine = Infinity
    for (const m of r.mines) {
      const gap = track.gap(p.distance, m.at)
      if (!m.from || m.branch !== p.branch || Math.abs(m.lane - p.lane) > MINE_REACH) continue
      if (gap > 0 && gap < Math.min(mine, MINE_NOTICE)) mine = gap
    }
    const beam = r.beams.some(b => b.to === 0)
    const lasing = r.pilots.some(
      o => o.id && o.power === 'laser' && o.target === 0 && !o.wrecked && !o.falling,
    )

    // Incoming fire, from where and how long.
    let warning: [string, string] | undefined
    const bolt = r.bolts.find(b => b.to === 0)
    const gunner = r.rounds.find(shot => shot.to === 0)
    const from = bolt?.from ?? gunner?.from
    const open = !r.shielded(p)
    if (beam && open) warning = ['! Laser beam', flash]
    else if (from !== undefined && open) {
      const side = track.gap(p.distance, r.pilots[from].distance) < 0 ? 'Rear' : 'Front'
      const what = bolt ? side + ' ' + Math.max(0, p.incoming).toFixed(1) + ' sec' : side + ' gunfire'
      warning = ['! ' + what, flash]
    } else if (mine < Infinity) warning = ['! Mine ' + Math.round(mine) + ' m', ACCENT]
    else if (lasing && open) warning = ['! Laser lock', ACCENT]

    // Thrust: a required jump coming, or cleared. The HUD says when to boost, and shows the countdown.
    const jump = r.time > 0 ? jumpCue(p, track, r.config.difficulty) : ''
    let ahead = Infinity
    for (const g of track.gaps) {
      const gap = track.gap(p.distance, g.from)
      if (g.need && g.branch === p.branch && gap > 0 && gap < ahead) ahead = gap
    }
    let thrust: [string, string] | undefined
    if (jump === 'good') thrust = ['Thrust good', GOOD]
    else if (ahead < JUMP_NOTICE) thrust = ['Jump ' + Math.round(ahead) + ' m', ICE]

    const pitch = Math.max(2, Math.min(6, Math.round((canvas.clientWidth * devicePixelRatio) / COLS)))
    const rows = warning || thrust ? LOUD : QUIET
    if (canvas.width !== COLS * pitch || canvas.height !== rows * pitch) {
      canvas.width = COLS * pitch
      canvas.height = rows * pitch
    }
    const c = canvas.getContext('2d')!
    c.clearRect(0, 0, canvas.width, canvas.height)
    // A dark halo keeps the dots legible over a bright road.
    c.shadowColor = '#02080f'
    c.shadowBlur = pitch
    const size = pitch * 0.82
    const dot = (x: number, y: number) => c.fillRect(x * pitch, y * pitch, size, size)
    const box = (x: number, y: number, w: number, h: number) => {
      for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) dot(x + i, y + j)
    }
    const text = (value: string, x: number, y: number, colour: string) => {
      c.fillStyle = colour
      for (const char of value.toUpperCase()) {
        const glyph = FONT[char]
        if (glyph) {
          for (let col = 0; col < 5; col++) {
            const bits = parseInt(glyph.slice(col * 2, col * 2 + 2), 16)
            for (let row = 0; row < 7; row++) if (bits & (1 << row)) dot(x + col, y + row)
          }
        }
        x += 6
      }
    }
    // One message sits in the middle; two share the line.
    const wide = ([value]: [string, string]) => value.length * 6 - 1
    if (warning) text(warning[0], thrust ? 2 : (COLS - wide(warning)) >> 1, 2, warning[1])
    if (thrust) text(thrust[0], warning ? COLS - 2 - wide(thrust) : (COLS - wide(thrust)) >> 1, 2, thrust[1])

    // Proximity scope: rivals behind to the left, ahead to the right, lanes top to bottom.
    const top = rows - QUIET,
      middle = COLS >> 1,
      half = 52,
      y = top + 5
    text('Rear', 4, top + 2, DIM)
    text('Fwd', COLS - 21, top + 2, DIM)
    c.fillStyle = '#e8f4fb3d'
    for (let x = middle - half; x <= middle + half; x += 4) dot(x, y)
    const width = track.route.halfWidth * 2
    for (const other of r.pilots) {
      if (!other.id || other.finish || other.retired) continue
      const gap = track.gap(p.distance, other.distance)
      if (Math.abs(gap) > SCOPE_RANGE) continue
      const x = Math.round(middle + (gap / SCOPE_RANGE) * half)
      const row = Math.round(y + Math.max(-1, Math.min(1, (other.lane - p.lane) / width)) * 3)
      // A ship on another road shows as a hollow mark.
      const hollow = other.branch !== p.branch
      c.fillStyle = !hollow && Math.abs(gap) < 20 ? ACCENT : ICE
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if (!hollow || i || j) dot(x + i, row + j)
    }
    c.fillStyle = ICE
    box(middle - 2, y, 5, 1)
    box(middle - 1, y - 1, 3, 1)
    box(middle, y - 2, 1, 1)
    box(middle - 2, y + 1, 1, 1)
    box(middle + 2, y + 1, 1, 1)
  }

  private windshield() {
    const w = innerWidth,
      h = innerHeight
    const dirt = Math.min(110, Math.floor(Math.max(0, this.race.time) * 0.8))
    const film = [w, h, dirt, this.glass.cracks.length, this.glass.cracks.at(-1)?.x].join()
    // Only water moves. Everything else waits until something lands on the glass.
    const flow = this.weather === 'rain' ? this.elapsed : this.weather === 'acid' ? this.elapsed * 0.25 : 0
    const frame = film + Math.floor(flow * 11)
    if (frame === this.drawn) return
    this.drawn = frame
    if (film !== this.filmed) {
      this.filmed = film
      this.film.width = w
      this.film.height = h
      this.settle(this.film.getContext('2d')!, w, h, dirt)
    }
    if (this.shield.width !== w || this.shield.height !== h) {
      this.shield.width = w
      this.shield.height = h
    }
    const c = this.shield.getContext('2d')!
    c.clearRect(0, 0, w, h)
    c.drawImage(this.film, 0, 0)
    if (this.weather === 'rain') this.rain(c, w, h, Math.floor(flow * 11) / 11)
    if (this.weather === 'acid') this.acid(c, w, h, Math.floor(flow * 11) / 11)
  }

  // Beads that have settled on the glass and creep outward. The falling rain belongs to the world.
  private rain(c: CanvasRenderingContext2D, w: number, h: number, t: number) {
    for (let i = 0; i < 46; i++) {
      const x = outward(scatter(i, 1)) * w
      if (Math.abs(x / w - 0.5) < 0.3) continue
      const y = ((scatter(i, 2) + t * (0.004 + scatter(i, 3) ** 3 * 0.05)) % 1) * h
      const size = 1.5 + scatter(i, 4) ** 2 * 4.5
      // A dark underside and a bright glint make a drop of water rather than a streak of rain.
      c.fillStyle = '#04101c4d'
      c.beginPath()
      c.ellipse(x, y, size, size * 1.25, 0, 0, 7)
      c.fill()
      c.strokeStyle = '#d8f2ff59'
      c.lineWidth = 1
      c.beginPath()
      c.arc(x, y + size * 0.2, size * 0.8, 0.15, 2.9)
      c.stroke()
      c.fillStyle = '#f4fdff8c'
      c.fillRect(x - size * 0.4, y - size * 0.6, 1.5, 1.5)
    }
  }

  private acid(c: CanvasRenderingContext2D, w: number, h: number, t: number) {
    for (let i = 0; i < 34; i++) {
      const x = outward(scatter(i, 5)) * w
      const y = ((scatter(i, 6) + t * (0.08 + scatter(i, 7) * 0.2)) % 1) * h
      const size = 2 + scatter(i, 8) * 4.5
      c.strokeStyle = '#a6ff2e30'
      c.lineWidth = size * 0.6
      c.beginPath()
      c.moveTo(x, y - size * 7)
      c.lineTo(x, y)
      c.stroke()
      c.fillStyle = '#b9ff4a70'
      c.beginPath()
      c.arc(x, y, size, 0, 7)
      c.fill()
    }
  }

  // Frost, dust, ash, road dirt and cracks.
  private settle(c: CanvasRenderingContext2D, w: number, h: number, dirt: number) {
    const speck = (i: number, salt: number, size: number, colour: string) => {
      c.fillStyle = colour
      c.beginPath()
      c.arc(outward(scatter(i, salt)) * w, scatter(i, salt + 1) * h * 0.86, size, 0, 7)
      c.fill()
    }
    const film = (inner: string, outer: string) => {
      const g = c.createRadialGradient(
        w / 2,
        h / 2,
        Math.min(w, h) * 0.32,
        w / 2,
        h / 2,
        Math.hypot(w, h) / 2,
      )
      g.addColorStop(0, inner)
      g.addColorStop(1, outer)
      c.fillStyle = g
      c.fillRect(0, 0, w, h)
    }
    if (this.weather === 'frost') {
      film('#dff6ff00', '#dff6ff52')
      c.strokeStyle = '#effcff42'
      c.lineWidth = 1
      for (let i = 0; i < 110; i++) {
        // Feathers of ice growing in from the frame.
        const t = scatter(i, 11),
          edge = i % 4
        const x = edge === 0 ? 0 : edge === 1 ? w : t * w
        const y = edge === 2 ? 0 : edge === 3 ? h : t * h
        const angle = Math.atan2(h / 2 - y, w / 2 - x) + (scatter(i, 12) - 0.5) * 1.3
        const length = 14 + scatter(i, 13) * Math.min(w, h) * 0.1
        c.beginPath()
        c.moveTo(x, y)
        const ex = x + Math.cos(angle) * length,
          ey = y + Math.sin(angle) * length
        c.lineTo(ex, ey)
        for (const k of [0.4, 0.7]) {
          for (const turn of [-0.8, 0.8]) {
            const bx = x + (ex - x) * k,
              by = y + (ey - y) * k
            c.moveTo(bx, by)
            c.lineTo(bx + Math.cos(angle + turn) * length * 0.25, by + Math.sin(angle + turn) * length * 0.25)
          }
        }
        c.stroke()
      }
    } else if (this.weather === 'dust') {
      film('#c98a5a00', '#b8744742')
      for (let i = 0; i < 260; i++) speck(i, 21, 0.6 + scatter(i, 23) * 1.8, '#e2b08066')
    } else if (this.weather === 'mineral') {
      // Condensation creeping in from the frame, dusted with bright flakes.
      film('#d9c8ff00', '#d9c8ff38')
      for (let i = 0; i < 150; i++)
        speck(i, 51, 0.6 + scatter(i, 53) * 1.6, i % 4 ? '#e6dcff5c' : '#9ff4ffa0')
      for (let i = 0; i < 40; i++) speck(i, 55, 4 + scatter(i, 57) * 9, '#e9e2ff14')
    } else if (this.weather === 'pitting') {
      // Micro-meteor strikes: a dark pit with a bright chipped rim.
      for (let i = 0; i < 70; i++) {
        const size = 0.7 + scatter(i, 63) ** 3 * 3.2
        speck(i, 61, size + 0.9, '#dbeaff70')
        speck(i, 61, size * 0.6, '#04070cc0')
      }
    } else if (this.weather === 'ash') {
      film('#1a100c00', '#2a140c52')
      for (let i = 0; i < 110; i++) {
        speck(i, 31, 0.7 + scatter(i, 33) * 1.8, i % 9 ? '#8f858266' : '#ff9a4a99')
      }
    }
    for (let i = 0; i < dirt; i++) {
      speck(i, 41, 0.8 + scatter(i, 43) ** 3 * 4, i % 3 ? '#1c140e66' : '#cdbfae38')
    }
    for (const crack of this.glass.cracks) {
      for (const [colour, width, shift] of [
        ['#02070c73', 1.8, 1.2],
        ['#e8fbff6b', 0.9, 0],
      ] as const) {
        c.strokeStyle = colour
        c.lineWidth = width
        c.beginPath()
        for (const line of crack.lines) {
          line.forEach(([x, y], i) => {
            const px = crack.x * w + x * h + shift,
              py = crack.y * h + y * h + shift
            if (i) c.lineTo(px, py)
            else c.moveTo(px, py)
          })
        }
        // A ring joining the arms.
        crack.lines.forEach(([, [x, y]], i) => {
          const px = crack.x * w + x * h * 0.8 + shift,
            py = crack.y * h + y * h * 0.8 + shift
          if (i) c.lineTo(px, py)
          else c.moveTo(px, py)
        })
        c.closePath()
        c.stroke()
      }
    }
  }
}
