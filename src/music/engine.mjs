// The rack: two 303s, a sine sub, two drum machines, delay, reverb, pattern-controlled filter,
// sidechain, compressor and limiter, driven by 16-step patterns chained into a song.
// No Node or browser APIs: createRack(song).process(left, right, frames) works offline or live.
// The song format and every parameter are described in README.md beside this file.
import { RATE, TAU, hz, db, biquad, smooth, randomSource, stereo } from './dsp.mjs'
import { createVoice, KNOBS } from './tb303.mjs'
import { drumSound } from './drums.mjs'
import { createDelay, createReverb, createCompressor, createOutput } from './fx.mjs'

export const STEMS = ['303a', '303b', 'sub', 'kick', 'drums', 'fx']
const CHUNK = 32
const OPEN = 20000 // Hz; the performance low-pass is out of the way here
const VOICES = ['a', 'b']
// Drum lane characters: X accent, x hit, o soft, . rest.
const HIT = { X: 1.2, x: 1, o: 0.55 }
// How far each stem steps back under the kick. Deep ducking makes the whole mix pump.
const DUCK = { sub: 0.6, '303a': 0.25, '303b': 0.15, fx: 0.25 }

// Drum sounds already built, so changing songs on the audio thread does not rebuild them.
const sounds = new Map()
const soundKey = (name, set) => [RATE, name, set.tune, set.decay, set.drive].join()
function keep(key, buffer) {
  sounds.set(key, buffer)
  if (sounds.size > 240) sounds.delete(sounds.keys().next().value)
  return buffer
}
function sound(name, set) {
  const key = soundKey(name, set)
  return sounds.get(key) ?? keep(key, drumSound(...name.split('.'), set))
}
/** Hand in a sound built on another thread, so that turning a knob never synthesizes here. */
export const primeSound = (name, set, buffer) => keep(soundKey(name, set), buffer)

// Mixer channels of a song: the two 303s and the two drum machines.
const CHANNEL = { level: 1, pan: 0, delaySend: 0, dist: 0, distOn: true, mute: false, solo: false }
const MACHINE = { 808: 'd8', 909: 'd9' }

export const songBars = song => song.chain.reduce((sum, c) => sum + c.bars, 0)
export function timing(song, rate = RATE) {
  const bars = songBars(song)
  const step = (rate * 60) / song.bpm / 4
  return { bars, step, length: Math.round(bars * 16 * step), seconds: (bars * 240) / song.bpm }
}

export const automated = (points, bar, exponential) => {
  if (bar <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i++) {
    const [b, v] = points[i]
    if (bar < b) {
      const [a, u] = points[i - 1]
      const p = (bar - a) / (b - a)
      return exponential ? u * (v / u) ** p : u + (v - u) * p
    }
  }
  return points.at(-1)[1]
}

export function createRack(initial) {
  let song = initial
  let bars = songBars(song)
  let totalSteps = bars * 16

  // Which chain entry and pattern bar each bar of the song plays.
  let map = []
  const remap = () => {
    map = []
    for (const entry of song.chain)
      for (let bar = 0; bar < entry.bars; bar++) map.push({ entry, bar })
  }
  remap()

  const live = new Set() // parameters a player has taken over from automation
  const tempo = smooth(song.bpm, 0.05, CHUNK)
  const shuffle = smooth(song.shuffle ?? 0, 0.05, CHUNK)

  const voices = VOICES.map(id => {
    const part = song.tb303[id]
    return {
      id,
      part,
      synth: createVoice(part.knobs),
      mono: new Float32Array(CHUNK),
      raw: new Float32Array(CHUNK),
      cut: biquad('highpass', id === 'a' ? 55 : 150, 0.7),
      // A little presence, so the line cuts through small speakers.
      presence: biquad('peak', 900, 0.7, 4),
      mix: Object.fromEntries(
        ['level', 'pan', 'delaySend', 'reverbSend'].map(k => [k, smooth(part[k] ?? 0, 0.02, CHUNK)]),
      ),
      pcf: [biquad('lowpass', 8000, 3), biquad('lowpass', 8000, 3)],
      open: 0,
      energy: 0.04,
    }
  })

  const kit = new Map()
  const piece = name => {
    let p = kit.get(name)
    if (!p) {
      const instrument = name.split('.')[1]
      const set = song.drums.kit[name] ?? {}
      p = {
        name,
        instrument,
        machine: name.split('.')[0],
        set,
        buffer: sound(name, set),
        level: smooth(set.level ?? 0.4, 0.02, CHUNK),
        on: smooth(1, 0.01, CHUNK),
      }
      kit.set(name, p)
    }
    return p
  }
  const fill = () => {
    for (const pattern of Object.values(song.drums.patterns)) for (const name of Object.keys(pattern)) piece(name)
  }
  fill()
  const crash = piece('909.crash')
  let hits = []

  const fx = {
    subLevel: smooth(song.sub?.level ?? 0.42, 0.02, CHUNK),
    delayLevel: smooth(song.delay?.level ?? 0, 0.02, CHUNK),
    feedback: smooth(song.delay?.feedback ?? 0.4, 0.02, CHUNK),
    delaySteps: smooth(song.delay?.steps ?? 3, 0.08, CHUNK),
    reverbLevel: smooth(song.reverb?.level ?? 0.18, 0.02, CHUNK),
    pcf: smooth(0, 0.01, CHUNK),
    gain: smooth(song.master?.gain ?? 1, 0.02, CHUNK),
    volume: smooth(song.master?.volume ?? 1, 0.02, CHUNK),
    pcfCutoff: smooth(song.pcf?.cutoff ?? 220, 0.03, CHUNK),
    pcfRes: smooth(song.pcf?.resonance ?? 3, 0.03, CHUNK),
    drive: smooth(db(song.master?.drive ?? 0), 0.02, CHUNK),
  }
  // Live performance controls, neutral until the game or a player moves them.
  const perform = {
    lowpass: smooth(OPEN, 0.08, CHUNK),
    level: smooth(1, 0.08, CHUNK),
    lift: false,
  }
  const shade = [biquad('lowpass', OPEN, 0.7), biquad('lowpass', OPEN, 0.7)]
  const delay = createDelay()
  const reverb = createReverb(song.reverb?.seconds ?? 1.4)
  const compressor = createCompressor()
  const output = createOutput()
  const squash = { threshold: -10, ratio: 2, attack: 0.025, release: 0.2, ...song.compressor }
  const squeezing = Object.fromEntries(Object.entries(squash).map(([k, v]) => [k, smooth(v, 0.03, CHUNK)]))
  const send = new Float32Array(CHUNK)
  const toEcho = new Float32Array(CHUNK) // the drum machines' delay send
  const lanesOf = from =>
    (from.automation ?? []).map(({ target, points }) => {
      const [id, knob] = target.split('.')
      return { target, points, knob, voice: VOICES.indexOf(id) }
    })
  let lanes = lanesOf(song)

  // Each machine's mixer channel. Its kick and its other drums go to separate stems, and are
  // gathered apart first only when the channel distorts.
  const machines = Object.fromEntries(
    Object.values(MACHINE).map(id => [
      id,
      {
        gain: smooth(1, 0.01, CHUNK),
        pan: smooth(0, 0.02, CHUNK),
        delaySend: smooth(0, 0.02, CHUNK),
        dist: smooth(0, 0.02, CHUNK),
        kick: stereo(CHUNK),
        drums: stereo(CHUNK),
      },
    ]),
  )
  const channels = { a: smooth(1, 0.01, CHUNK), b: smooth(1, 0.01, CHUNK) }
  // Set the mixer's targets from the song: mute, solo, and the drum channels' settings.
  const mixer = snap => {
    const of = id => ({ ...CHANNEL, ...song.mixer?.[id] })
    const solo =
      ['a', 'b', 'd8', 'd9'].some(id => of(id).solo) || Object.values(song.drums.kit).some(k => k.solo)
    const to = (value, target) => {
      value.target = target
      if (snap) value.value = target
    }
    for (const voice of voices) {
      const c = of(voice.id)
      to(channels[voice.id], c.mute || (solo && !c.solo) ? 0 : c.level)
      // Distortion switched off keeps its amount for when it comes back.
      voice.distOn = c.distOn
      if (!c.distOn) voice.synth.knobs.dist.target = 0
      else if (!lanes.some(l => l.target === voice.id + '.dist'))
        voice.synth.knobs.dist.target = voice.part.knobs.dist ?? 0
    }
    for (const [id, m] of Object.entries(machines)) {
      const c = of(id)
      to(m.gain, c.mute ? 0 : c.level)
      to(m.pan, c.pan)
      to(m.delaySend, c.delaySend)
      to(m.dist, c.distOn ? c.dist : 0)
    }
    const voiceSolo = new Set(
      Object.entries(song.drums.kit)
        .filter(([, k]) => k.solo)
        .map(([name]) => MACHINE[name.split('.')[0]]),
    )
    for (const p of kit.values()) {
      const set = song.drums.kit[p.name] ?? {}
      const id = MACHINE[p.machine]
      // A soloed voice narrows its machine's channel solo down to itself.
      const soloed = set.solo || (of(id).solo && !voiceSolo.has(id))
      to(p.on, set.mute || (solo && !soloed) ? 0 : 1)
    }
  }
  mixer(true)
  // A hit nobody can hear has no side effects: a muted kick ducks nothing and a muted closed hat
  // leaves the open one ringing.
  const audible = p => p.on.target > 0 && p.level.target > 0 && machines[MACHINE[p.machine]].gain.target > 0
  let reduction = 1 // the compressor's lowest gain since it was last read
  let lastTime = 0
  // Tone, one filter chain per stem and side, so stems add up to the mix.
  const tone = () => [
    biquad('highpass', 28, 0.75),
    biquad('lowshelf', 70, 0.7, 1),
    biquad('peak', 280, 0.9, -1.5),
    biquad('highshelf', 8000, 0.7, 2.5),
  ]
  const eq = [tone(), tone()] // the mix
  const stemEq = Object.fromEntries(STEMS.map(k => [k, [tone(), tone()]])) // only when stems are asked for
  const bus = Object.fromEntries(STEMS.map(k => [k, stereo(CHUNK)]))

  // Sine sub under 303 A, folded into one octave so it stays low.
  const fold = note => {
    while (hz(note) > 70) note -= 12
    while (hz(note) < 35) note += 12
    return note
  }
  const sub = { phase: 0, pitch: 33, target: 33, amp: 0, gate: 0, filter: biquad('lowpass', 95, 0.7) }

  // Sidechain envelope: the kick owns the first moments of each beat.
  const duck = { value: 0, hold: 0, rising: false }

  let random = randomSource(song.seed ?? 1)
  const rise = { band: biquad('bandpass', 400, 2.5), at: 0, length: 0 }
  const bed = [biquad('bandpass', 900, 0.6), biquad('highpass', 300, 0.7)]

  let position = 0 // in steps, within the song
  let next = 0 // next step to start
  let region = [0, totalSteps] // the steps that repeat
  let pending = null // where to jump at the next bar line
  let held = false // the sequencer is stopped; tails and auditions still sound

  const part = (voice, step) => {
    const { entry, bar } = map[Math.floor(step / 16) % map.length]
    const list = entry[voice.id]
    if (!list || !list.length) return null
    const pattern = voice.part.patterns[list[bar % list.length]]
    return pattern?.[(step % 16) % pattern.length] ?? null
  }

  function startStep(index, stepLength) {
    const step = index % totalSteps
    const { entry, bar } = map[Math.floor(step / 16)]
    const s = step % 16
    if (step === 0) {
      random = randomSource(song.seed ?? 1)
    }
    if (s === 0 && bar === 0) {
      if (entry.crash) hits.push({ piece: crash, at: 0, gain: 0.26 / (crash.level.value || 1), pan: -0.15, send: 0, kick: false })
      if (!entry.sweep) rise.length = 0
    }
    if (entry.rise && s === 0 && bar === entry.bars - entry.rise) {
      rise.at = 0
      rise.length = entry.rise * 16 * stepLength
    }
    // A run of bars marked `sweep` carries one rising noise, as `rise` does inside a long entry.
    const at = Math.floor(step / 16)
    if (s === 0 && entry.sweep && !map[at - 1]?.entry.sweep) {
      let run = 1
      while (map[at + run]?.entry.sweep) run++
      rise.at = 0
      rise.length = run * 16 * stepLength
    }

    for (const voice of voices) {
      const cell = part(voice, step)
      // PCF: each step opens the filter to its level (0 to 9), then it falls.
      voice.open = Number((song.pcf?.steps ?? '9372946293729578')[s]) / 9
      if (!cell || cell.gate !== 'note') continue
      let ties = 1
      while (ties < 32 && part(voice, (step + ties) % totalSteps)?.gate === 'tie') ties++
      const after = part(voice, (step + ties) % totalSteps)
      const length = Math.round((ties - 1 + (after?.gate === 'note' && after.slide ? 1.08 : 0.66)) * stepLength)
      const note = voice.part.base + cell.note + 12 * (cell.octave ?? 0)
      const slide = !!cell.slide
      voice.synth.noteOn(note, length, { accented: !!cell.accent, slide })
      if (voice.id === 'a') {
        if (!(slide && sub.gate > 0)) sub.pitch = fold(note)
        sub.target = fold(note)
        sub.gate = Math.max(length, Math.round(stepLength * 0.85))
      }
    }

    const playing = []
    for (const list of [entry.drums, entry.d8, entry.d9]) if (list?.length) playing.push(list[bar % list.length])
    if (perform.lift) playing.push('lift')
    for (const id of playing) {
      const pattern = song.drums.patterns[id]
      if (!pattern) continue
      for (const [name, lane] of Object.entries(pattern)) {
        const level = HIT[lane[s % lane.length]]
        if (!level) continue
        const p = piece(name)
        // Hats vary a little from hit to hit, the same way on every pass.
        const vary = p.instrument === 'closed' ? 0.85 + 0.15 * ((step * 0.618) % 1) : 1
        const isKick = p.instrument === 'kick'
        // A closed hat cuts off the open one, as on the hardware.
        if (p.instrument === 'closed' && audible(p))
          for (const h of hits)
            if (h.piece.instrument === 'open' && h.piece.machine === p.machine) h.choke ??= 1
        hits.push({
          piece: p,
          at: 0,
          gain: level * vary,
          pan: p.set.pan ?? 0,
          send: p.set.send ?? 0,
          kick: isKick,
        })
        if (isKick && audible(p)) duck.rising = true
      }
    }
  }

  const pan = (value, side) => Math.SQRT2 * (side ? Math.sin : Math.cos)(((value + 1) * Math.PI) / 4)

  function render(left, right, offset, frames, stems, tap) {
    const rate = RATE
    const bpm = tempo.next()
    const stepLength = (rate * 60) / bpm / 4
    const bar = position / 16

    for (const lane of lanes) {
      const knob = voices[lane.voice]?.synth.knobs[lane.knob]
      if (knob && !live.has(lane.target))
        knob.target =
          lane.knob === 'dist' && !voices[lane.voice].distOn ? 0 : automated(lane.points, bar % bars, lane.knob === 'cutoff')
    }
    shuffle.next()
    for (const [name, value] of Object.entries(squeezing)) squash[name] = value.next()
    const { entry } = map[Math.floor(bar) % map.length]
    fx.pcf.target = (song.pcf?.on ?? entry.pcf) ? 1 : 0

    for (const name of STEMS) for (const side of bus[name]) side.fill(0, 0, frames)

    // 303s
    const filtered = fx.pcf.next()
    for (const voice of voices) {
      voice.synth.process(voice.raw, 0, frames)
      const level = voice.mix.level.next() * 3.9 * channels[voice.id].next()
      const p = voice.mix.pan.next()
      const l = pan(p, 0),
        r = pan(p, 1)
      voice.mix.delaySend.next()
      voice.mix.reverbSend.next()
      const base = voice.id === 'a' ? fx.pcfCutoff.next() : fx.pcfCutoff.value
      const q = voice.id === 'a' ? fx.pcfRes.next() : fx.pcfRes.value
      const out = bus['303' + voice.id]
      for (let i = 0; i < frames; i++) {
        let x = voice.presence(voice.cut(voice.raw[i]))
        // Round off accent spikes well above the line's usual level.
        if (Math.abs(x) > 0.01) voice.energy += (x * x - voice.energy) * 0.00002
        const top = 2.2 * Math.sqrt(voice.energy)
        x = top * Math.tanh(x / top)
        voice.mono[i] = x * level
        let a = x * level * l,
          b = x * level * r
        if (filtered > 0.001) {
          if (i % CHUNK === 0) {
            const s = position % 1
            const cutoff = base * 20 ** (voice.open * Math.exp(-s * 1.6))
            voice.pcf[0].tune(cutoff, q)
            voice.pcf[1].tune(cutoff, q)
          }
          a = a * (1 - filtered) + voice.pcf[0](a) * filtered * 1.3
          b = b * (1 - filtered) + voice.pcf[1](b) * filtered * 1.3
        }
        out[0][i] = a
        out[1][i] = b
      }
    }

    // Sub
    const subLevel = fx.subLevel.next()
    for (let i = 0; i < frames; i++) {
      const open = sub.gate > 0
      if (open) sub.gate--
      sub.pitch += (sub.target - sub.pitch) * 0.0009
      sub.phase = (sub.phase + hz(sub.pitch) / rate) % 1
      sub.amp += ((open ? 1 : 0) - sub.amp) * (open ? 0.006 : 0.0025)
      const x = sub.filter(Math.sin(TAU * sub.phase) * sub.amp) * subLevel * channels.a.value
      bus.sub[0][i] = x
      bus.sub[1][i] = x
    }

    // Drums
    send.fill(0)
    toEcho.fill(0)
    for (const m of Object.values(machines)) {
      m.gain.next()
      m.pan.next()
      m.delaySend.next()
      m.dist.next()
      for (const side of [...m.kick, ...m.drums]) side.fill(0, 0, frames)
    }
    for (const p of kit.values()) {
      p.level.next()
      p.on.next()
    }
    for (const hit of hits) {
      const { buffer, level, on, machine } = hit.piece
      const m = machines[MACHINE[machine]]
      const stem = hit.kick ? 'kick' : 'drums'
      const target = m.dist.value > 0.001 ? m[stem] : bus[stem]
      // A preview is heard whatever is muted or soloed, at its channel's level.
      const gain = hit.gain * level.value * (hit.preview ?? on.value * m.gain.value)
      const at = Math.max(-1, Math.min(1, hit.pan + m.pan.value))
      const l = gain * pan(at, 0),
        r = gain * pan(at, 1)
      const echo = gain * m.delaySend.value
      for (let i = 0; i < frames && hit.at < buffer.length; i++, hit.at++) {
        if (hit.choke !== undefined) hit.choke *= 0.996
        const x = buffer[hit.at] * (hit.choke ?? 1)
        target[0][i] += x * l
        target[1][i] += x * r
        send[i] += x * gain * hit.send
        toEcho[i] += x * echo
      }
    }
    hits = hits.filter(h => h.at < h.piece.buffer.length && !(h.choke < 0.001))
    for (const m of Object.values(machines)) {
      const dist = m.dist.value
      if (dist <= 0.001) continue
      // Drive into a soft clip, turned back down so that it gets dirtier more than louder.
      const drive = 1 + dist * 14,
        makeup = 0.55 / Math.tanh(drive * 0.55),
        amount = Math.min(1, dist * 3)
      for (const stem of ['kick', 'drums'])
        for (let c = 0; c < 2; c++)
          for (let i = 0; i < frames; i++) {
            const x = m[stem][c][i]
            bus[stem][c][i] += x * (1 - amount) + Math.tanh(x * drive) * makeup * amount
          }
    }

    // Effects
    const time = fx.delaySteps.next() * stepLength
    const from = lastTime || time
    lastTime = time
    const feedback = Math.min(0.9, fx.feedback.next())
    const delayLevel = fx.delayLevel.next()
    const reverbLevel = fx.reverbLevel.next()
    for (let i = 0; i < frames; i++) {
      let toDelay = toEcho[i],
        toReverb = send[i]
      for (const voice of voices) {
        toDelay += voice.mono[i] * voice.mix.delaySend.value
        toReverb += voice.mono[i] * voice.mix.reverbSend.value
      }
      const echo = delay(toDelay, from + ((time - from) * (i + 1)) / frames, feedback)
      const room = reverb(toReverb)
      let l = echo[0] * delayLevel + room[0] * reverbLevel,
        r = echo[1] * delayLevel + room[1] * reverbLevel
      // Rising filtered noise before a drop.
      if (rise.at < rise.length) {
        const p = rise.at++ / rise.length
        if (i === 0) rise.band.tune(400 * 20 ** p)
        const x = rise.band(random() * 2 - 1) * p * p * Math.min(1, (rise.length - rise.at) / 500) * 0.4
        l += x
        r += x
      }
      if (entry.bed) {
        const x = bed[1](bed[0](random() * 2 - 1)) * 0.05
        l += x
        r += x
      }
      bus.fx[0][i] = l
      bus.fx[1][i] = r
    }

    // Sidechain, tone, mix and master.
    const fall = Math.exp(-1 / ((60 / bpm) * 0.22 * rate))
    const rising = 1 / (0.003 * rate)
    const gain = fx.gain.next(),
      drive = fx.drive.next()
    const shadeAt = perform.lowpass.next()
    for (const f of shade) f.tune(shadeAt)
    const shaded = shadeAt < OPEN * 0.85
    const level = perform.level.next() * fx.volume.next()
    for (let i = 0; i < frames; i++) {
      if (duck.rising) {
        duck.value = Math.min(1, duck.value + rising)
        if (duck.value === 1) {
          duck.rising = false
          duck.hold = Math.round(rate * 0.055)
        }
      } else if (duck.hold > 0) duck.hold--
      else duck.value *= fall

      let l = 0,
        r = 0
      for (const name of STEMS) {
        const keep = 1 - (song.duck?.[name] ?? DUCK[name] ?? 0) * duck.value
        let a = bus[name][0][i] * keep,
          b = bus[name][1][i] * keep
        l += a
        r += b
        if (stems) {
          for (const f of stemEq[name][0]) a = f(a)
          for (const f of stemEq[name][1]) b = f(b)
          stems[name][0][offset + i] = a
          stems[name][1][offset + i] = b
        }
      }
      for (const f of eq[0]) l = f(l)
      for (const f of eq[1]) r = f(r)
      l *= gain
      r *= gain
      // The filters run even when out of the way, so they engage without a click.
      const dullLeft = shade[0](l),
        dullRight = shade[1](r)
      if (shaded) {
        l = dullLeft
        r = dullRight
      }
      const squeeze = compressor(Math.max(Math.abs(l), Math.abs(r)), squash)
      if (squeeze < reduction) reduction = squeeze
      l *= squeeze
      r *= squeeze
      if (tap) {
        tap.left[offset + i] = l
        tap.right[offset + i] = r
        tap.gain[offset + i] = gain * squeeze
      }
      const y = output(l, r, drive)
      left[offset + i] = y[0] * level
      right[offset + i] = y[1] * level
    }
  }

  // Swap in an edited copy of the song without stopping: every control glides to its new value.
  function update(next_) {
    const old = song
    song = next_
    remap()
    bars = songBars(song)
    totalSteps = bars * 16
    lanes = lanesOf(song)
    const automatedNow = new Set(lanes.map(l => l.target))
    live.clear()
    for (const voice of voices) {
      voice.part = song.tb303[voice.id]
      const knobs = { ...KNOBS, ...voice.part.knobs }
      for (const [name, target] of Object.entries(voice.synth.knobs))
        if (!automatedNow.has(voice.id + '.' + name)) target.target = knobs[name]
      voice.synth.wave.target = knobs.waveform === 'square' ? 1 : 0
      for (const [name, value] of Object.entries(voice.mix)) value.target = voice.part[name] ?? 0
    }
    for (const p of kit.values()) {
      const set = song.drums.kit[p.name] ?? {}
      const changed = soundKey(p.name, set) !== soundKey(p.name, p.set)
      p.set = set
      p.level.target = set.level ?? 0.4
      if (changed) p.buffer = sound(p.name, set)
    }
    fill()
    mixer(false)
    tempo.target = song.bpm
    shuffle.target = song.shuffle ?? 0
    fx.subLevel.target = song.sub?.level ?? 0.42
    fx.delayLevel.target = song.delay?.level ?? 0
    fx.feedback.target = song.delay?.feedback ?? 0.4
    fx.delaySteps.target = song.delay?.steps ?? 3
    fx.reverbLevel.target = song.reverb?.level ?? 0.18
    fx.gain.target = song.master?.gain ?? 1
    fx.drive.target = db(song.master?.drive ?? 0)
    fx.volume.target = song.master?.volume ?? 1
    fx.pcfCutoff.target = song.pcf?.cutoff ?? 220
    fx.pcfRes.target = song.pcf?.resonance ?? 3
    const comp = { threshold: -10, ratio: 2, attack: 0.025, release: 0.2, ...song.compressor }
    for (const [name, value] of Object.entries(squeezing)) value.target = comp[name]
    // A loop that ran to the end of the song still does.
    const whole = region[1] === songBars(old) * 16
    region[1] = whole ? totalSteps : Math.min(region[1], totalSteps)
    region[0] = Math.min(region[0], region[1] - 16)
    if (position >= totalSteps) {
      position = region[0] + (position % 16)
      next = Math.ceil(position)
    }
    if (pending !== null && pending >= totalSteps) pending = null
  }

  return {
    get song() {
      return song
    },
    update,
    latency: output.latency,
    get position() {
      return position
    },
    get bpm() {
      return tempo.value
    },
    /** The most the compressor has turned down since the last call, in dB (positive). */
    reduction() {
      const least = reduction
      reduction = 1
      return -20 * Math.log10(least)
    },
    /** Stop or restart the sequencer. Stopping goes back to the start of the loop. */
    hold(on) {
      if (on === held) return
      held = on
      if (!on) return
      position = next = region[0]
      pending = null
      rise.length = 0
    },
    /** Sound one drum, or one 303 note, outside the sequence. `through` ignores mute and solo. */
    audition(name, { note = 0, accent = false, through = false } = {}) {
      const voice = voices.find(v => v.id === name)
      if (voice) {
        const length = Math.round(RATE * 0.2)
        voice.open = 1
        voice.synth.noteOn(voice.part.base + note, length, { accented: accent })
        return
      }
      const p = piece(name)
      mixer(false)
      const preview = through ? (song.mixer?.[MACHINE[p.machine]]?.level ?? 1) : undefined
      const { pan = 0, send = 0 } = p.set
      hits.push({ piece: p, at: 0, gain: accent ? HIT.X : HIT.x, pan, send, kick: p.instrument === 'kick', preview })
    },
    /** Jump to a step of the song. */
    seek(step) {
      position = step % totalSteps
      next = Math.ceil(position)
      pending = null
      rise.length = 0
    },
    /** Repeat the bars from `from` up to `to`. Playing from before `from` runs into the loop. */
    loop(from = 0, to = bars) {
      region = [from * 16, to * 16]
    },
    /** Move to the start of a bar at the next bar line. */
    jump(bar) {
      pending = (bar * 16) % totalSteps
    },
    /**
     * Change a parameter while playing; it glides there. Paths: tempo, shuffle, a.cutoff (and
     * other knobs), a.waveform, a.level, a.pan, a.delaySend, a.reverbSend, drum.909.kick.level,
     * drum.909.kick.tune|decay|drive, sub.level, delay.level|feedback|steps, reverb.level,
     * compressor.threshold|ratio|attack|release, master.gain|drive, pcf.steps, and the
     * performance controls perform.cutoff|lowpass|level|lift.
     */
    setParam(path, value) {
      const keys = path.split('.')
      const voice = voices.find(v => v.id === keys[0])
      if (path === 'tempo') tempo.target = value
      else if (path === 'shuffle') shuffle.target = value
      else if (voice) {
        const knob = keys[1]
        if (knob === 'waveform') voice.synth.wave.target = value === 'square' ? 1 : 0
        else if (knob in KNOBS) {
          live.add(path)
          voice.synth.knobs[knob].target = value
        } else if (voice.mix[knob]) voice.mix[knob].target = value
        else throw new Error('Unknown parameter ' + path)
      } else if (keys[0] === 'drum') {
        const p = piece(keys[1] + '.' + keys[2])
        if (keys[3] === 'level') p.level.target = value
        else {
          // Tune and decay rebuild the sound; hits already ringing keep the old one.
          p.set = { ...p.set, [keys[3]]: value }
          p.buffer = sound(p.name, p.set)
        }
      } else if (path === 'sub.level') fx.subLevel.target = value
      else if (path === 'delay.level') fx.delayLevel.target = value
      else if (path === 'delay.feedback') fx.feedback.target = value
      else if (path === 'delay.steps') fx.delaySteps.target = value
      else if (path === 'reverb.level') fx.reverbLevel.target = value
      else if (path === 'master.gain') fx.gain.target = value
      else if (path === 'master.drive') fx.drive.target = db(value)
      else if (keys[0] === 'compressor' && keys[1] in squeezing) squeezing[keys[1]].target = value
      else if (path === 'pcf.steps') song.pcf = { ...song.pcf, steps: value }
      else if (path === 'perform.cutoff') for (const v of voices) v.synth.scale.target = value
      else if (path === 'perform.lowpass') perform.lowpass.target = Math.min(value, OPEN)
      else if (path === 'perform.level') perform.level.target = value
      else if (path === 'perform.lift') perform.lift = !!value
      else throw new Error('Unknown parameter ' + path)
    },
    /** Call after editing song.chain while playing. Pattern edits need no call. */
    refresh: remap,
    /** Fill left and right from index 0 with the next `frames` samples. */
    process(left, right, frames = left.length, stems, tap) {
      let done = 0
      while (done < frames) {
        const stepLength = (RATE * 60) / tempo.value / 4
        // Start every step that is due, with odd steps pushed late by the shuffle.
        let due = next + (next % 2 ? shuffle.value : 0)
        while (!held && position >= due - 1e-7) {
          if (pending !== null && next % 16 === 0) {
            position += pending - next
            next = due = pending
            pending = null
          }
          startStep(next, stepLength)
          next++
          due = next + (next % 2 ? shuffle.value : 0)
        }
        const n = held
          ? Math.min(CHUNK, frames - done)
          : Math.min(CHUNK, frames - done, Math.max(1, Math.ceil((due - position) * stepLength - 1e-6)))
        render(left, right, done, n, stems, tap)
        done += n
        if (held) continue
        position += n / stepLength
        // The end of the loop, or of the song when playing outside the loop.
        if ((next === region[1] || next === totalSteps) && position >= next - 1e-7) {
          position = Math.max(0, position - next) + region[0]
          next = region[0]
        }
      }
    },
  }
}

const WARM = 4 // bars played before the captured pass, so tails and filters are already running

/**
 * One pass of the song as a seamless loop: the rack first plays the last bars, then the whole
 * song. The limiter's latency is removed. With stems or tap, those buffers are filled too.
 */
export function renderLoop(song, { stems: wantStems = false, tap: wantTap = false } = {}) {
  const { step, length } = timing(song)
  const rack = createRack(song)
  const warm = Math.round(WARM * 16 * step)
  const total = warm + length + rack.latency
  rack.seek((songBars(song) - WARM) * 16)
  const all = stereo(total)
  const stems = wantStems ? Object.fromEntries(STEMS.map(k => [k, stereo(total)])) : undefined
  const tap = wantTap ? { left: new Float32Array(total), right: new Float32Array(total), gain: new Float32Array(total) } : undefined
  rack.process(all[0], all[1], total, stems, tap)
  const cut = (data, from) => data.slice(from, from + length)
  return {
    audio: all.map(c => cut(c, warm + rack.latency)),
    stems: stems && Object.fromEntries(STEMS.map(k => [k, stems[k].map(c => cut(c, warm))])),
    tap: tap && { bus: [cut(tap.left, warm), cut(tap.right, warm)], gain: cut(tap.gain, warm) },
  }
}
