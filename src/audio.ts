import type { Race } from './race/race.ts'
import type { Options } from './race/progress.ts'
import type { RaceEvent } from './race/flight.ts'
import { GRID_SIZE } from './race/catalog.ts'
import { clamp, randomSource } from './util.ts'
import { Music, type Cue } from './music/player.ts'
import { emptyLibrary, songAt, type Library } from './music/library.mjs'

type Osc = OscillatorType
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12)

/** Most effect sources alive at once. Notes past the limit are dropped. */
export const VOICES = 32
/** The soundtrack's level under the effects, at full music volume. */
const MUSIC = 0.6

type RivalChannel = { motor: OscillatorNode; pan: StereoPannerNode; gain: GainNode }
type Spot = { pan: StereoPannerNode; gain: GainNode }

// Events the player should hear when a rival causes them nearby.
const NEARBY = new Set([
  'bolt',
  'nova',
  'hit',
  'guard',
  'fall',
  'crash',
  'wreck',
  'beam',
  'gun',
  'mine',
  'blast',
  'goo',
])
// Seconds before the same sound may play again, so bursts don't pile into noise.
const SPACING: Partial<Record<RaceEvent['kind'], number>> = {
  gun: 0.085,
  tag: 0.1,
  hit: 0.07,
  rail: 0.12,
  bump: 0.12,
  block: 0.22,
  goo: 0.3,
}
// One motif per entry of POWERS: shield, laser, gun, speed, mine.
const PICKUPS = [
  [64, 71, 76],
  [88, 76, 88],
  [57, 57, 69],
  [62, 69, 74, 81],
  [71, 65, 59],
]

// Distance and relative velocity along the line between two drones. This also
// places lapped pilots on the correct side of the start/finish seam.
export function engineMix(r: Race, index: number) {
  const listener = r.player,
    other = r.pilots[index]
  const gap = r.track.gap(listener.distance, other.distance)
  if (other.finish || Math.abs(gap) > 82) return null
  const lane = other.lane - listener.lane
  const distance = Math.max(1, Math.hypot(lane, gap))
  const closing =
    ((listener.speed - other.speed) * gap + (listener.lateral - other.lateral) * lane) / distance
  const doppler = 343 / (343 - clamp(closing, -120, 85))
  const pitch = 88 + other.hull * 13 + other.speed * 1.32 + (other.boosting ? 28 : 0)
  return {
    frequency: pitch * doppler,
    pan: clamp(lane / (3 + Math.abs(gap) * 0.46), -0.97, 0.97),
    gain: (Math.min(1, other.speed / 45) * 0.073) / (1 + (distance / 10) ** 2),
  }
}

/** No sample downloads. Effects are built from oscillators; the soundtrack is the acid rack. */
export class Sound {
  private ctx?: AudioContext
  private fx!: GainNode
  private song!: GainNode
  private master!: GainNode
  private noise!: AudioBuffer
  private engine!: GainNode
  private motors: OscillatorNode[] = []
  private rivals: RivalChannel[] = []
  private rush!: GainNode
  private cutoff!: BiquadFilterNode
  private music?: Music
  private library: Library = emptyLibrary()
  /** The workstation has the rack: the game leaves it alone. */
  private studio = false
  /** What should be playing, also before the first gesture starts the audio. */
  private slot = 'menu'
  private cue: Cue = 'start'
  private countdown = false
  private final = false
  private drift!: GainNode
  private whine!: OscillatorNode
  private spots: Spot[] = []
  private race: Race | null = null
  private played: Record<string, number> = {}
  private voices: number[] = []
  private opts: Options

  constructor(options: Options) {
    this.opts = options
  }

  setOptions(options: Options) {
    this.opts = options
    this.mix()
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    if (!window.AudioContext) return
    const c = (this.ctx = new AudioContext())
    const limit = c.createDynamicsCompressor()
    limit.threshold.value = -10
    limit.ratio.value = 6
    limit.connect(c.destination)
    this.master = c.createGain()
    this.master.connect(limit)
    this.fx = c.createGain()
    this.song = c.createGain()
    this.fx.connect(this.master)
    this.song.connect(this.master)
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const data = this.noise.getChannelData(0)
    const random = randomSource(293)
    for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1
    this.engine = c.createGain()
    this.engine.gain.value = 0
    this.cutoff = c.createBiquadFilter()
    this.cutoff.type = 'lowpass'
    this.cutoff.frequency.value = 370
    this.cutoff.Q.value = 1.8
    this.engine.connect(this.cutoff).connect(this.fx)
    if (c.createStereoPanner) {
      for (let i = 1; i < GRID_SIZE; i++) {
        const motor = c.createOscillator(),
          pan = c.createStereoPanner(),
          gain = c.createGain()
        gain.gain.value = 0
        motor.type = 'triangle'
        motor.connect(pan).connect(gain).connect(this.fx)
        motor.start()
        this.rivals.push({ motor, pan, gain })
      }
    }
    for (const wave of ['sawtooth', 'triangle', 'sine'] as Osc[]) {
      const motor = c.createOscillator()
      motor.type = wave
      motor.connect(this.engine)
      motor.start()
      this.motors.push(motor)
    }
    for (let i = 1; i < GRID_SIZE && c.createStereoPanner; i++) {
      const gain = c.createGain(),
        pan = c.createStereoPanner()
      gain.connect(pan).connect(this.fx)
      this.spots.push({ gain, pan })
    }
    this.scrape()
    this.music = new Music(c, this.song)
    if (!this.studio) this.music.play(songAt(this.library, this.slot), this.cue)
    document.addEventListener?.('visibilitychange', () => this.mix())
    const wind = c.createBufferSource()
    this.rush = c.createGain()
    this.rush.gain.value = 0
    const filter = c.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 680
    wind.buffer = this.noise
    wind.loop = true
    wind.connect(filter).connect(this.rush).connect(this.fx)
    wind.start()
    this.mix()
  }

  mix() {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.master.gain.setTargetAtTime(this.opts.muted ? 0 : 0.69, t, 0.027)
    this.fx.gain.setTargetAtTime(this.opts.effects / 100, t, 0.027)
    // In the workstation the music is the point: its own master volume sets the level.
    const level = this.studio ? 1 : this.opts.music / 100
    this.song.gain.setTargetAtTime(level * MUSIC, t, 0.12)
    this.music!.run(!this.opts.muted && level > 0 && !document.hidden)
  }

  /** The player's songs and which of them play where. */
  setLibrary(library: Library) {
    this.library = library
  }

  /**
   * Hand the rack to the workstation, starting the audio if need be. Call from a gesture. The
   * `output` node carries the rack alone, for a spectrum display. Undefined without Web Audio.
   */
  openStudio() {
    this.studio = true
    this.unlock()
    if (!this.ctx || !this.music) return
    this.mix()
    return { ctx: this.ctx, music: this.music, output: this.song as AudioNode, muted: this.opts.muted }
  }

  /** Take the rack back. The next menu() or race starts its song afresh. */
  closeStudio() {
    if (!this.studio) return
    this.studio = false
    this.slot = ''
    this.music?.forget()
    this.music?.send({ type: 'meters', on: false })
    this.music?.send({ type: 'transport', playing: true })
    this.mix()
  }

  // The drift layer: tyre-less grit and a rising coil whine, silent until drive() opens it.
  private scrape() {
    const c = this.ctx!
    this.drift = c.createGain()
    this.drift.gain.value = 0
    this.drift.connect(this.fx)
    const grit = c.createBufferSource()
    const band = c.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 2600
    band.Q.value = 3.5
    grit.buffer = this.noise
    grit.loop = true
    grit.connect(band).connect(this.drift)
    grit.start()
    this.whine = c.createOscillator()
    this.whine.type = 'sawtooth'
    this.whine.frequency.value = 620
    const level = c.createGain()
    level.gain.value = 0.16
    this.whine.connect(level).connect(this.drift)
    this.whine.start()
  }

  // Refuse a source once the pool is full. Entries are stop times.
  private admit(time: number, end: number) {
    const now = this.ctx!.currentTime
    const live = (this.voices = this.voices.filter(stop => stop > now))
    if (live.filter(stop => stop > time).length >= VOICES) return false
    live.push(end)
    return true
  }

  private release(source: AudioScheduledSourceNode, ...nodes: AudioNode[]) {
    source.onended = () => {
      source.disconnect()
      for (const node of nodes) node.disconnect()
    }
  }

  private ready(key: string, spacing: number) {
    const t = this.ctx!.currentTime
    if (t - (this.played[key] ?? -Infinity) < spacing) return false
    this.played[key] = t
    return true
  }

  private tone(
    wave: Osc,
    start: number,
    end: number,
    duration: number,
    level: number,
    time: number,
    dest = this.fx,
    attack = 0.009,
  ) {
    if (!this.admit(time, time + duration + 0.01)) return
    const c = this.ctx!
    const osc = c.createOscillator()
    const gain = c.createGain()
    osc.type = wave
    osc.frequency.setValueAtTime(start, time)
    osc.frequency.exponentialRampToValueAtTime(end, time + duration)
    gain.gain.setValueAtTime(0, time)
    gain.gain.linearRampToValueAtTime(level, time + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration)
    osc.connect(gain).connect(dest)
    osc.start(time)
    osc.stop(time + duration + 0.01)
    this.release(osc, gain)
  }

  private hiss(
    freq: number,
    duration: number,
    level: number,
    time: number,
    dest = this.fx,
    type: BiquadFilterType = 'highpass',
  ) {
    if (!this.admit(time, time + duration)) return
    const c = this.ctx!
    const src = c.createBufferSource()
    src.buffer = this.noise
    const filter = c.createBiquadFilter()
    filter.type = type
    filter.frequency.value = freq
    const volume = c.createGain()
    volume.gain.setValueAtTime(level, time)
    volume.gain.exponentialRampToValueAtTime(0.0001, time + duration)
    src.connect(filter).connect(volume).connect(dest)
    src.start(time)
    src.stop(time + duration)
    this.release(src, filter, volume)
  }

  private play(slot: string, cue: Cue) {
    this.slot = slot
    this.cue = cue
    this.countdown = cue === 'grid'
    this.final = false
    this.music?.play(songAt(this.library, slot), this.reactive ? cue : 'start')
  }

  private get reactive() {
    return this.library.race.reactive
  }

  private mood(cutoff = 1, lowpass = 20000, level = 1, lift = false) {
    this.music?.mood({ cutoff, lowpass, level, lift })
  }

  /** The menus and the hangar. */
  menu() {
    if (this.slot !== 'menu') this.play('menu', 'start')
    this.mood()
  }

  results() {
    if (this.slot !== 'results') this.play('results', 'start')
    this.mood()
  }

  /** The same song carries on from behind a low-pass until the race moves again. */
  pause() {
    this.mood(1, 700, 0.7)
  }

  // Follow the race: the world's song, its intro on the grid, the drop on GO, a lift for the
  // last lap, the filters open under boost and shut on a wreck.
  private direct(race: Race | null) {
    if (!race) return
    const p = race.player,
      world = race.track.world
    const countdown = race.time < 0
    if (!this.reactive) {
      // The song plays straight through, whatever happens on the track.
      if (world !== this.slot) this.play(world, 'start')
      return this.mood()
    }
    if (countdown && (!this.countdown || world !== this.slot)) this.play(world, 'grid')
    else if (world !== this.slot) this.play(world, 'race')
    else if (this.countdown && !countdown) this.music?.go()
    this.countdown = countdown
    const final = !countdown && race.config.laps > 1 && race.lap >= race.config.laps
    if (final && !this.final) this.music?.peak()
    this.final = final
    const down = p.wrecked || p.falling
    const hot = p.boosting || p.padTime || p.power === 'speed'
    this.mood(down ? 0.6 : hot ? 1.5 : final ? 1.25 : 1, down ? 420 : 20000, down ? 0.8 : 1, final)
  }

  click() {
    if (!this.ctx) return
    this.tone('triangle', 670, 1200, 0.09, 0.17, this.ctx.currentTime)
  }

  // Where a rival's sound comes from, or null when it is out of earshot.
  private spot(index: number) {
    const race = this.race
    const other = race?.pilots[index],
      channel = this.spots[index - 1]
    if (!race || !other || !channel) return null
    const gap = race.track.gap(race.player.distance, other.distance)
    if (Math.abs(gap) > 82) return null
    const lane = other.lane - race.player.lane
    const t = this.ctx!.currentTime
    channel.gain.gain.setTargetAtTime(0.6 / (1 + (Math.hypot(lane, gap) / 20) ** 2), t, 0.005)
    channel.pan.pan.setTargetAtTime(clamp(lane / (3 + Math.abs(gap) * 0.46), -0.97, 0.97), t, 0.005)
    return channel.gain
  }

  event(e: RaceEvent, victory = false) {
    if (!this.ctx) return
    const own = !e.from || !e.to
    let out = this.fx
    if (!own) {
      if (!NEARBY.has(e.kind)) return
      const struck = e.kind === 'hit' || e.kind === 'blast'
      const near = this.spot(struck ? e.to : e.from)
      if (!near) return
      out = near
    }
    const spacing = SPACING[e.kind]
    if (spacing && !this.ready(e.kind + (own ? '' : ' rival'), own ? spacing : spacing * 2)) return
    const t = this.ctx.currentTime
    // Rivals share a smaller part of the pool so they never crowd out the player.
    if (!own && this.voices.filter(stop => stop > t).length >= VOICES / 2) return
    const tone = (wave: Osc, from: number, to: number, duration: number, level: number, delay = 0) =>
      this.tone(wave, from, to, duration, level, t + delay, out)
    const noise = (
      freq: number,
      duration: number,
      level: number,
      type: BiquadFilterType = 'highpass',
      delay = 0,
    ) => this.hiss(freq, duration, level, t + delay, out, type)
    switch (e.kind) {
      case 'tick':
        tone('sine', 610, 610, 0.18, 0.52)
        break
      case 'start':
        tone('sine', 1160, 1160, 0.67, 0.58)
        break
      case 'launch':
      case 'boost':
        tone('triangle', 111, 892, 0.5, 0.33)
        noise(1150, 0.63, 0.33)
        break
      case 'cell':
      case 'guard':
      case 'block':
        tone('sine', 412, 845, 0.27, 0.36)
        tone('sine', 1116, 1340, 0.24, 0.27, 0.09)
        break
      case 'bolt':
        if (e.from && !e.to) for (const d of [0, 0.18, 0.36]) tone('square', 630, 518, 0.13, 0.13, d)
        else tone('sawtooth', 1040, 72, 0.26, 0.27)
        break
      case 'nova':
        tone('sawtooth', 190, 34, 0.61, 0.41)
        noise(300, 0.72, 0.48)
        break
      case 'hit':
      case 'rail':
      case 'bump':
        noise(850, 0.33, e.to ? 0.18 : 0.46)
        tone('sine', 128, 34, 0.35, 0.56)
        break
      case 'lap':
        tone('triangle', 785, 939, 0.27, 0.34)
        break
      case 'finish':
        ;(victory ? [62, 66, 69, 74] : [60, 57, 53, 50]).forEach((note, i) =>
          tone('triangle', hz(note), hz(note), 0.86, 0.5, i * 0.13),
        )
        break
      case 'recover':
        tone('sine', 220, 660, 0.3, 0.24)
        noise(900, 0.3, 0.12, 'bandpass')
        break
      case 'empty':
        for (const d of [0, 0.11]) tone('square', 165, 140, 0.08, 0.16, d)
        break
      case 'lock':
        tone('square', 320, 240, 0.14, 0.14)
        break
      case 'fall':
        tone('sine', 980, 70, 1.2, 0.34)
        tone('sawtooth', 490, 35, 1.2, 0.13)
        noise(700, 1.1, 0.16, 'bandpass')
        break
      case 'air':
        tone('triangle', 190, 760, 0.42, 0.24)
        noise(1800, 0.45, 0.2)
        break
      case 'land':
        tone('sine', 165, 42, 0.28, 0.55)
        noise(420, 0.2, 0.34, 'lowpass')
        tone('triangle', 410, 260, 0.12, 0.14, 0.015)
        break
      case 'crash':
        noise(2600, 0.46, 0.5, 'lowpass')
        tone('square', 240, 48, 0.3, 0.3)
        tone('triangle', 1370, 910, 0.34, 0.18, 0.02)
        tone('triangle', 930, 610, 0.42, 0.15, 0.05)
        break
      case 'wreck':
        noise(5200, 0.3, 0.55, 'lowpass')
        noise(700, 1.6, 0.75, 'lowpass')
        tone('sine', 96, 23, 1.5, 0.75)
        tone('sawtooth', 150, 30, 0.8, 0.3)
        for (const d of [0.22, 0.37, 0.61, 0.9]) noise(2400, 0.09, 0.2, 'bandpass', d)
        break
      case 'drift': {
        const push = clamp(e.value / 2, 0.25, 1)
        tone('sawtooth', 220, 440 + 620 * push, 0.32, 0.12 + 0.14 * push)
        tone('sine', 880, 1760, 0.2, 0.2 * push, 0.08)
        noise(2400, 0.34, 0.2 * push)
        break
      }
      case 'repair':
        ;[69, 73, 76, 81].forEach((note, i) => tone('sine', hz(note), hz(note), 0.3, 0.22, i * 0.09))
        break
      case 'power':
        ;(PICKUPS[e.value] ?? PICKUPS[0]).forEach((note, i) =>
          tone('square', hz(note), hz(note + 0.3), 0.16, 0.22, i * 0.07),
        )
        break
      case 'expire':
        tone('triangle', 620, 470, 0.14, 0.24)
        tone('triangle', 415, 260, 0.26, 0.22, 0.14)
        break
      case 'credit':
        tone('square', hz(83), hz(83), 0.07, 0.2)
        tone('square', hz(88), hz(88), 0.28, 0.2, 0.065)
        break
      case 'beam':
        tone('sawtooth', 2700, 190, 0.34, 0.24)
        tone('square', 1340, 1290, 0.22, 0.11)
        noise(3600, 0.22, 0.18, 'bandpass')
        break
      case 'gun':
        noise(1500, 0.05, 0.45, 'bandpass')
        tone('square', 210, 62, 0.06, 0.3)
        break
      case 'tag':
        tone('triangle', 2350, 1500, 0.07, e.to ? 0.14 : 0.3)
        noise(4200, 0.04, e.to ? 0.08 : 0.2)
        break
      case 'mine':
        tone('sine', 190, 70, 0.14, 0.4)
        for (const d of [0.14, 0.24]) tone('square', 1480, 1480, 0.045, 0.14, d)
        break
      case 'blast':
        noise(1100, 0.6, 0.55, 'lowpass')
        tone('sine', 115, 30, 0.55, 0.56)
        for (const d of [0.03, 0.1, 0.19]) tone('sawtooth', 1900, 240, 0.07, 0.16, d)
        break
      case 'goo':
        tone('sine', 340, 62, 0.34, 0.45)
        tone('sine', 96, 230, 0.2, 0.3, 0.12)
        noise(520, 0.42, 0.34, 'lowpass')
        break
      case 'life':
        tone('square', hz(70), hz(69), 0.24, 0.17, 0.5)
        tone('square', hz(63), hz(62), 0.5, 0.17, 0.76)
        break
      case 'retire':
        ;[57, 53, 50, 45].forEach((note, i) =>
          tone('sawtooth', hz(note), hz(note - 1), 0.55, 0.2, 0.9 + i * 0.24),
        )
        break
    }
  }

  drive(race: Race | null) {
    this.race = race
    this.direct(race)
    if (!this.ctx) return
    const t = this.ctx.currentTime,
      p = race?.player
    const velocity = clamp((p?.speed || 0) / 148, 0, 1.2)
    const boost = p?.boosting || p?.padTime
    const pitch = 49 + velocity * 112 + (boost ? 24 : 0)
    this.rivals.forEach((channel, i) => {
      const mix = race && engineMix(race, i + 1)
      channel.gain.gain.setTargetAtTime(mix?.gain ?? 0, t, 0.067)
      if (!mix) return
      channel.motor.frequency.setTargetAtTime(mix.frequency, t, 0.055)
      channel.pan.pan.setTargetAtTime(mix.pan, t, 0.038)
    })
    this.engine.gain.setTargetAtTime(p?.finish || !p ? 0 : 0.043 + velocity * 0.035, t, 0.07)
    this.motors.forEach((osc, i) => osc.frequency.setTargetAtTime(pitch * [1, 1.015, 2.99][i], t, 0.06))
    this.cutoff.frequency.setTargetAtTime(189 + velocity * 550, t, 0.1)
    this.rush.gain.setTargetAtTime(p ? velocity ** 2 * 0.25 + (boost ? 0.21 : 0) : 0, t, 0.08)
    const slide = p && !p.wrecked && !p.falling ? Math.min(1, Math.abs(p.drifting)) : 0
    this.drift.gain.setTargetAtTime(slide * (0.05 + velocity * 0.07), t, 0.05)
    this.whine.frequency.setTargetAtTime(480 + velocity * 520 + slide * 130, t, 0.08)
    const failing = p && p.integrity < 25 && !p.wrecked && !p.falling && !p.finish && !p.retired
    if (failing && this.ready('alarm', 0.9)) {
      this.tone('square', 392, 392, 0.14, 0.1, t)
      this.tone('square', 311, 311, 0.2, 0.1, t + 0.17)
    }
  }
}
