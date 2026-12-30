// The workstation's side of the song model: checking songs from outside, turning built-in tracks
// into the editable form, and every edit on patterns and chains. Plain data in, plain data out;
// no Node or browser APIs. The format is described in tools/music/README.md.
import { MACHINES, INSTRUMENTS } from './drums.mjs'
import { KNOBS } from './tb303.mjs'
import { randomSource } from './dsp.mjs'
import { automated } from './engine.mjs'
import { PIECES } from './pieces.mjs'

export const FORMAT = 'kent-338/1'
// The workstation's first name. Songs saved and exported under it still load, and are written anew.
const FORMERLY = 'vebirth-33ate/1'
export const BANKS = ['A', 'B', 'C', 'D']
export const PER_BANK = 8
export const SLOTS = BANKS.flatMap(bank => Array.from({ length: PER_BANK }, (_, i) => bank + (i + 1)))
export const DEVICES = ['a', 'b', 'd8', 'd9']
export const MACHINE_OF = { d8: '808', d9: '909' }
export const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
}
export const LIMITS = { bars: 256, patterns: 128, name: 40, tempo: [80, 160] }

/** Ranges of the parameters a song holds, as [lowest, highest, default]. */
export const RANGES = {
  tune: [-12, 12, 0],
  cutoff: [60, 5000, 500],
  resonance: [0, 1, 0.7],
  envMod: [0, 1, 0.5],
  decay: [0.2, 2, 0.4],
  accent: [0, 1, 0.7],
  dist: [0, 1, 0],
  level: [0, 1, 0.45],
  pan: [-1, 1, 0],
  delaySend: [0, 1, 0],
  reverbSend: [0, 1, 0.04],
  send: [0, 1, 0],
  drumTune: [-12, 12, 0],
  drumDecay: [0.25, 3, 1],
  drive: [1, 6, 2.2],
  bpm: [60, 200, 122],
  shuffle: [0, 0.2, 0],
  channel: [0, 1.5, 1],
  sub: [0, 1, 0.55],
  delayLevel: [0, 1, 0.3],
  feedback: [0, 0.9, 0.4],
  steps: [1, 8, 3],
  reverbLevel: [0, 1, 0.18],
  seconds: [0.2, 4, 1.4],
  pcfCutoff: [60, 4000, 220],
  pcfResonance: [0.5, 8, 3],
  threshold: [-30, 0, -10],
  ratio: [1, 10, 2],
  attack: [0.001, 0.5, 0.025],
  release: [0.01, 1, 0.2],
  gain: [0, 2, 0.42],
  masterDrive: [-12, 24, 4],
  volume: [0, 1.2, 1],
}

const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (value, [lo, hi, fallback]) => (Number.isFinite(value) ? Math.max(lo, Math.min(hi, value)) : fallback)
const int = (value, lo, hi, fallback) =>
  Number.isFinite(value) ? Math.max(lo, Math.min(hi, Math.round(value))) : fallback
const text = (value, max, fallback = '') =>
  typeof value === 'string' && value.trim() ? value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) : fallback
const NAME = /^[A-Za-z0-9][\w.:-]{0,23}$/
const RESERVED = new Set(['constructor', 'prototype', '__proto__', 'toString', 'valueOf', 'hasOwnProperty'])
const safeName = name => NAME.test(name) && !RESERVED.has(name)
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined)
export const copy = value => JSON.parse(JSON.stringify(value))

export const newId = () => 'u' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36)

export const rest = () => ({ gate: 'rest' })
export const emptySteps = (length = 16) => Array.from({ length }, rest)
export const isDrum = name => {
  const [machine, instrument, more] = String(name).split('.')
  return more === undefined && MACHINES.includes(machine) && INSTRUMENTS.includes(instrument)
}

/** A drum voice's settings as the built-in songs set them up. */
export function pieceDefaults(name) {
  const instrument = name.split('.')[1]
  const [level, pan, send] = PIECES[instrument] ?? [0.3, 0, 0]
  return { level, pan, send, tune: instrument === 'kick' ? -1 : 0, decay: instrument === 'kick' ? 1.15 : 1 }
}

function cleanStep(step) {
  if (!isObject(step) || (step.gate !== 'note' && step.gate !== 'tie')) return rest()
  if (step.gate === 'tie') return { gate: 'tie' }
  return {
    gate: 'note',
    note: int(step.note, 0, 12, 0),
    octave: int(step.octave, -2, 2, 0),
    accent: step.accent === true,
    slide: step.slide === true,
  }
}

const cleanSteps = steps =>
  Array.isArray(steps) && steps.length ? steps.slice(0, 16).map(cleanStep) : emptySteps()

const cleanLane = (lane, length) =>
  (typeof lane === 'string' ? lane.slice(0, length).replace(/[^Xxo.]/g, '.') : '').padEnd(length, '.')

function cleanKit(name, set) {
  const d = pieceDefaults(name)
  const s = isObject(set) ? set : {}
  const out = {
    level: num(s.level, [0, 1, d.level]),
    pan: num(s.pan, [-1, 1, d.pan]),
    send: num(s.send, [0, 1, d.send]),
    tune: num(s.tune, [-12, 12, d.tune]),
    decay: num(s.decay, [0.25, 3, d.decay]),
  }
  if (Number.isFinite(s.drive) && name.endsWith('.kick')) out.drive = num(s.drive, RANGES.drive)
  if (s.mute === true) out.mute = true
  if (s.solo === true) out.solo = true
  return out
}

function cleanMixer(mixer) {
  const out = {}
  for (const id of DEVICES) {
    const c = isObject(mixer) && isObject(mixer[id]) ? mixer[id] : {}
    out[id] = {
      level: num(c.level, RANGES.channel),
      pan: num(c.pan, RANGES.pan),
      delaySend: num(c.delaySend, RANGES.delaySend),
      dist: num(c.dist, RANGES.dist),
      distOn: c.distOn !== false,
      mute: c.mute === true,
      solo: c.solo === true,
    }
  }
  return out
}

/**
 * A song from storage or a file, rebuilt field by field with every value in range. Anything not
 * part of the format is dropped. Returns null when it is not a song at all.
 */
export function sanitizeSong(input) {
  if (!isObject(input) || (input.format !== FORMAT && input.format !== FORMERLY)) return null
  if (!isObject(input.tb303) || !isObject(input.drums) || !Array.isArray(input.chain)) return null

  const tb303 = {}
  for (const id of ['a', 'b']) {
    const part = isObject(input.tb303[id]) ? input.tb303[id] : {}
    const knobs = isObject(part.knobs) ? part.knobs : {}
    const patterns = {}
    if (isObject(part.patterns))
      for (const name of Object.keys(part.patterns).filter(safeName).slice(0, LIMITS.patterns))
        patterns[name] = cleanSteps(part.patterns[name])
    tb303[id] = {
      base: int(part.base, 0, 96, 33),
      level: num(part.level, RANGES.level),
      pan: num(part.pan, RANGES.pan),
      delaySend: num(part.delaySend, RANGES.delaySend),
      reverbSend: num(part.reverbSend, RANGES.reverbSend),
      knobs: {
        waveform: knobs.waveform === 'square' ? 'square' : 'saw',
        ...Object.fromEntries(Object.keys(KNOBS).map(k => [k, num(knobs[k], RANGES[k])])),
      },
      patterns,
    }
  }

  const kit = {}
  if (isObject(input.drums.kit))
    for (const name of Object.keys(input.drums.kit).filter(isDrum)) kit[name] = cleanKit(name, input.drums.kit[name])
  const drums = {}
  const given = isObject(input.drums.patterns) ? input.drums.patterns : {}
  for (const id of Object.keys(given).filter(safeName).slice(0, LIMITS.patterns)) {
    if (!isObject(given[id])) continue
    const names = Object.keys(given[id]).filter(isDrum)
    const length = Math.max(1, Math.min(16, String(given[id][names[0]] ?? '').length || 16))
    drums[id] = {}
    for (const name of names) {
      drums[id][name] = cleanLane(given[id][name], length)
      kit[name] ??= cleanKit(name)
    }
  }

  const has = { a: tb303.a.patterns, b: tb303.b.patterns, drums, d8: drums, d9: drums }
  const chain = []
  let bars = 0
  for (const raw of input.chain.slice(0, LIMITS.bars)) {
    if (!isObject(raw) || bars >= LIMITS.bars) continue
    const entry = { bars: Math.min(int(raw.bars, 1, 64, 1), LIMITS.bars - bars) }
    for (const [key, set] of Object.entries(has)) {
      const list = Array.isArray(raw[key]) ? raw[key] : []
      entry[key] = list.slice(0, 64).filter(name => typeof name === 'string' && Object.hasOwn(set, name))
    }
    for (const flag of ['pcf', 'crash', 'bed', 'sweep']) entry[flag] = raw[flag] === true
    // The long form of a built-in track; the editable form has neither.
    if (!entry.drums.length) delete entry.drums
    const rise = int(raw.rise, 0, entry.bars, 0)
    if (rise) entry.rise = rise
    bars += entry.bars
    chain.push(entry)
  }
  if (!chain.length) {
    chain.push(emptyBar())
    bars = 1
  }

  const automation = []
  const targets = new Set()
  for (const lane of Array.isArray(input.automation) ? input.automation.slice(0, 14) : []) {
    const [id, knob, more] = String(lane?.target).split('.')
    if ((id !== 'a' && id !== 'b') || !Object.hasOwn(KNOBS, knob) || more !== undefined) continue
    if (targets.has(lane.target) || !Array.isArray(lane.points)) continue
    const points = lane.points
      .slice(0, 512)
      .filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .map(p => [num(p[0], [0, LIMITS.bars, 0]), num(p[1], RANGES[knob])])
      .sort((x, y) => x[0] - y[0])
    if (!points.length) continue
    targets.add(lane.target)
    automation.push({ target: id + '.' + knob, points })
  }

  const block = (name, fields) => {
    const source = isObject(input[name]) ? input[name] : {}
    return Object.fromEntries(Object.entries(fields).map(([k, range]) => [k, num(source[k], RANGES[range])]))
  }
  const pcfIn = isObject(input.pcf) ? input.pcf : {}
  const pcf = {
    steps: typeof pcfIn.steps === 'string' && /^\d{16}$/.test(pcfIn.steps) ? pcfIn.steps : '9372946293729578',
    cutoff: num(pcfIn.cutoff, RANGES.pcfCutoff),
    resonance: num(pcfIn.resonance, RANGES.pcfResonance),
  }
  if (typeof pcfIn.on === 'boolean') pcf.on = pcfIn.on

  const song = {
    format: FORMAT,
    id: typeof input.id === 'string' && safeName(input.id) ? input.id : newId(),
    name: text(input.name, LIMITS.name, 'Untitled'),
    slot: text(input.slot, 16),
    key: text(input.key, 16, 'C minor'),
    bpm: num(input.bpm, RANGES.bpm),
    shuffle: num(input.shuffle, RANGES.shuffle),
    seed: int(input.seed, 0, 2 ** 31, 1),
    tb303,
    drums: { kit, patterns: drums },
    sub: block('sub', { level: 'sub' }),
    delay: block('delay', { steps: 'steps', feedback: 'feedback', level: 'delayLevel' }),
    reverb: block('reverb', { level: 'reverbLevel', seconds: 'seconds' }),
    pcf,
    compressor: block('compressor', { threshold: 'threshold', ratio: 'ratio', attack: 'attack', release: 'release' }),
    master: block('master', { gain: 'gain', drive: 'masterDrive', volume: 'volume' }),
    mixer: cleanMixer(input.mixer),
    automation,
    chain,
  }
  song.delay.steps = Math.round(song.delay.steps)
  if (input.studio === 1) song.studio = 1
  if (typeof input.base === 'string' && safeName(input.base)) song.base = input.base
  if (isObject(input.cues)) {
    const hold = int(input.cues.hold, 0, bars - 1, 0)
    const drop = int(input.cues.drop, 0, bars - 1, 0)
    song.cues = { hold: Math.min(hold, drop), drop, peak: int(input.cues.peak, 0, bars - 1, 0) }
  }
  song.loop = [song.cues?.drop ?? 0, bars]
  return song
}

export const emptyBar = () => ({
  bars: 1,
  a: [],
  b: [],
  d8: [],
  d9: [],
  pcf: false,
  crash: false,
  bed: false,
  sweep: false,
})

/**
 * A stored snapshot of a song, as the draft keeps of what was last saved, written as songs are
 * written now, so that an old one still compares equal to the same song.
 */
export function upgradeSnapshot(text) {
  if (!text.includes(FORMERLY)) return text
  try {
    const song = studioSong(JSON.parse(text))
    return song ? JSON.stringify(song) : ''
  } catch {
    return ''
  }
}

/**
 * The editable form of a song: one chain entry for each bar, naming one pattern for each device,
 * with patterns in banks and each drum machine's lanes in patterns of its own. A built-in track
 * sounds the same in this form. Returns a new object.
 */
export function studioSong(source) {
  const song = sanitizeSong(copy(source))
  if (!song || song.studio) return song
  const bars = []
  const slots = { a: new Map(), b: new Map(), d8: new Map(), d9: new Map() }
  const patterns = { a: {}, b: {}, drums: {} }
  // The bank slot holding this content, taking the next free one for something new.
  const slot = (device, content) => {
    const key = JSON.stringify(content)
    let name = slots[device].get(key)
    if (!name) {
      name = SLOTS[slots[device].size]
      if (!name) return null
      slots[device].set(key, name)
      if (device === 'a' || device === 'b') patterns[device][name] = content
      else patterns.drums[device + '.' + name] = content
    }
    return device === 'a' || device === 'b' ? name : device + '.' + name
  }
  for (const entry of song.chain) {
    for (let bar = 0; bar < entry.bars && bars.length < LIMITS.bars; bar++) {
      const out = emptyBar()
      for (const id of ['a', 'b']) {
        const list = entry[id]
        const name = list.length && slot(id, song.tb303[id].patterns[list[bar % list.length]])
        if (name) out[id] = [name]
      }
      const played = [entry.drums, entry.d8, entry.d9]
        .filter(list => list?.length)
        .map(list => song.drums.patterns[list[bar % list.length]])
      for (const device of ['d8', 'd9']) {
        const lanes = Object.fromEntries(
          played.flatMap(p => Object.entries(p).filter(([name]) => name.startsWith(MACHINE_OF[device] + '.'))),
        )
        const name = Object.keys(lanes).length && slot(device, lanes)
        if (name) out[device] = [name]
      }
      out.pcf = entry.pcf
      out.bed = entry.bed
      out.crash = entry.crash && bar === 0
      out.sweep = entry.sweep || (entry.rise > 0 && bar >= entry.bars - entry.rise)
      bars.push(out)
    }
  }
  if (song.drums.patterns.lift) patterns.drums.lift = song.drums.patterns.lift
  song.tb303.a.patterns = patterns.a
  song.tb303.b.patterns = patterns.b
  song.drums.patterns = patterns.drums
  song.chain = bars
  song.studio = 1
  return song
}

/** A blank song: one bar, a kick on the beat, ready to build on. */
export function blankSong(name = 'New song') {
  const part = (base, level, wave) => ({
    base,
    level,
    pan: 0,
    delaySend: 0,
    reverbSend: 0.04,
    knobs: { waveform: wave, tune: 0, cutoff: 420, resonance: 0.7, envMod: 0.5, decay: 0.4, accent: 0.65, dist: 0 },
    patterns: { A1: emptySteps() },
  })
  return studioSong({
    format: FORMAT,
    id: newId(),
    name,
    key: 'D minor',
    bpm: 122,
    seed: 1,
    studio: 1,
    tb303: { a: part(26, 0.46, 'saw'), b: part(50, 0.24, 'square') },
    drums: {
      kit: {},
      patterns: { 'd8.A1': { '808.kick': '................' }, 'd9.A1': { '909.kick': 'x...x...x...x...' } },
    },
    sub: { level: 0.5 },
    delay: { steps: 3, feedback: 0.4, level: 0.3 },
    master: { gain: 0.42, drive: 4.5 },
    chain: [{ ...emptyBar(), a: ['A1'], b: ['A1'], d8: ['d8.A1'], d9: ['d9.A1'] }],
  })
}

/** The knob values a song has at a bar, automation included. */
export function knobsAt(song, id, bar) {
  const knobs = { ...song.tb303[id].knobs }
  for (const { target, points } of song.automation) {
    const [voice, knob] = target.split('.')
    if (voice === id) knobs[knob] = automated(points, bar, knob === 'cutoff')
  }
  return knobs
}

/**
 * What the rack should play: the whole chain in song mode, or in pattern mode one bar of the
 * selected patterns, with the knobs as they stand at `bar`.
 */
export function playable(song, { mode = 'song', select = {}, bar = 0 } = {}) {
  const out = copy(song)
  if (mode !== 'pattern') return out
  for (const id of ['a', 'b']) out.tb303[id].knobs = knobsAt(song, id, bar)
  out.automation = []
  const at = song.chain[Math.min(bar, song.chain.length - 1)] ?? emptyBar()
  const pick = (set, name) => (Object.hasOwn(set, name) ? [name] : [])
  out.chain = [
    {
      ...emptyBar(),
      a: pick(song.tb303.a.patterns, select.a ?? 'A1'),
      b: pick(song.tb303.b.patterns, select.b ?? 'A1'),
      d8: pick(song.drums.patterns, 'd8.' + (select.d8 ?? 'A1')),
      d9: pick(song.drums.patterns, 'd9.' + (select.d9 ?? 'A1')),
      pcf: at.pcf,
    },
  ]
  out.cues = { hold: 0, drop: 0, peak: 0 }
  out.loop = [0, 1]
  return out
}

/**
 * The song as a race plays it. A song without named sections loops its first four bars on the
 * grid, plays the whole chain from GO, and gets an extra ride on the last lap.
 */
export function raceSong(song) {
  const out = copy(song)
  const bars = out.chain.reduce((sum, c) => sum + c.bars, 0)
  out.cues ??= { hold: 0, drop: 0, peak: 0 }
  out.loop = [out.cues.drop, bars]
  if (!out.drums.patterns.lift) {
    out.drums.patterns.lift = { '909.ride': 'x.o.x.o.x.o.x.o.' }
    out.drums.kit['909.ride'] ??= pieceDefaults('909.ride')
  }
  return out
}

// ---- Patterns ----

const rotate = (list, by) => {
  const n = list.length
  const k = ((by % n) + n) % n
  return [...list.slice(n - k), ...list.slice(0, n - k)]
}

export const shiftSteps = (steps, by) => rotate(steps, by)
export const shiftLanes = (lanes, by) =>
  Object.fromEntries(Object.entries(lanes).map(([name, lane]) => [name, rotate([...lane], by).join('')]))

export const resizeSteps = (steps, length) => {
  const n = int(length, 1, 16, 16)
  return Array.from({ length: n }, (_, i) => (steps[i] ? { ...steps[i] } : rest()))
}
export const resizeLanes = (lanes, length) => {
  const n = int(length, 1, 16, 16)
  return Object.fromEntries(Object.entries(lanes).map(([name, lane]) => [name, lane.slice(0, n).padEnd(n, '.')]))
}

/** Move every note by semitones, within two octaves either way. */
export function transposeSteps(steps, by) {
  return steps.map(step => {
    if (step.gate !== 'note') return { ...step }
    const value = Math.max(-24, Math.min(36, step.note + 12 * step.octave + by))
    const octave = Math.max(-2, Math.min(2, Math.floor(value / 12)))
    return { ...step, note: value - 12 * octave, octave }
  })
}

export const scaleOf = key => SCALES[/minor|phrygian|dorian/.exec(key)?.[0] ?? 'minor']

/** A random line in the song's key that leans on the root and fifth. */
export function randomSteps(seed, key, length = 16) {
  const random = randomSource(seed)
  const scale = scaleOf(key)
  const degrees = [0, 0, 0, 0, 4, 4, 2, 6, 3, 1]
  const out = []
  for (let i = 0; i < length; i++) {
    const previous = out[i - 1]
    if (i && random() > 0.68) {
      out.push(previous?.gate === 'note' && random() > 0.7 ? { gate: 'tie' } : rest())
      continue
    }
    const octave = random()
    out.push({
      gate: 'note',
      note: i ? scale[degrees[Math.floor(random() * degrees.length)]] : 0,
      octave: octave > 0.85 ? 1 : octave < 0.08 ? -1 : 0,
      accent: random() < (i % 4 ? 0.18 : 0.45),
      slide: previous?.gate === 'note' && random() < 0.2,
    })
  }
  return out
}

// For each instrument: the chance of a hit on each sixteenth of a beat, on the beats in `on`.
const GROOVES = {
  kick: { base: [1, 0, 0.04, 0.06] },
  snare: { base: [0, 0, 0, 0], on: { 4: 0.5, 12: 0.5 } },
  clap: { base: [0, 0, 0, 0], on: { 4: 0.95, 12: 0.95 } },
  closed: { base: [0.55, 0.45, 0.9, 0.45] },
  open: { base: [0, 0, 0.6, 0] },
  ride: { base: [0.2, 0, 0.3, 0] },
  rim: { base: [0, 0.08, 0.05, 0.18] },
  clave: { base: [0, 0.05, 0.08, 0.08] },
  low: { base: [0, 0.03, 0.05, 0.12] },
  high: { base: [0, 0.03, 0.05, 0.1] },
  cowbell: { base: [0, 0.04, 0.1, 0.06] },
  crash: { base: [0, 0, 0, 0] },
}

/** A random but playable lane for one instrument. */
export function randomLane(seed, instrument, length = 16) {
  const random = randomSource(seed)
  const groove = GROOVES[instrument] ?? GROOVES.rim
  return Array.from({ length }, (_, i) => {
    const chance = groove.on?.[i] ?? groove.base[i % 4]
    if (random() >= chance) return '.'
    if (instrument === 'closed') return i % 4 === 2 ? 'x' : 'o'
    return i % 4 === 0 && random() < 0.15 ? 'X' : 'x'
  }).join('')
}

/** A whole random pattern for one drum machine. */
export function randomLanes(seed, machine, length = 16) {
  const random = randomSource(seed)
  const picked = ['kick', random() < 0.5 ? 'snare' : 'clap', 'closed', 'open']
  if (random() < 0.6) picked.push(['rim', 'clave', 'low', 'high', 'cowbell'][Math.floor(random() * 5)])
  return Object.fromEntries(
    picked.map((name, i) => [machine + '.' + name, randomLane(seed + 17 * (i + 1), name, length)]),
  )
}

// ---- The chain ----

export const songLength = song => song.chain.reduce((sum, c) => sum + c.bars, 0)

/** Keep the named sections inside the song after its length changes. */
function fitCues(song) {
  const bars = songLength(song)
  if (song.cues) {
    const { hold, drop, peak } = song.cues
    const d = Math.min(drop, bars - 1)
    song.cues = { hold: Math.min(hold, d), drop: d, peak: Math.min(peak, bars - 1) }
  }
  song.loop = [song.cues?.drop ?? 0, bars]
  return song
}

export function insertBar(song, at, entry) {
  if (song.chain.length >= LIMITS.bars) return false
  song.chain.splice(Math.max(0, Math.min(song.chain.length, at)), 0, entry ? copy(entry) : emptyBar())
  fitCues(song)
  return true
}

export function deleteBar(song, at) {
  if (song.chain.length <= 1 || !song.chain[at]) return false
  song.chain.splice(at, 1)
  fitCues(song)
  return true
}

/** The content of a device's pattern slot, or undefined while it is empty. */
export function patternOf(song, device, slot) {
  if (device === 'a' || device === 'b') return own(song.tb303[device].patterns, slot)
  return own(song.drums.patterns, device + '.' + slot)
}

export function setPattern(song, device, slot, content) {
  if (device === 'a' || device === 'b') song.tb303[device].patterns[slot] = content
  else {
    song.drums.patterns[device + '.' + slot] = content
    for (const name of Object.keys(content)) song.drums.kit[name] ??= pieceDefaults(name)
  }
}

/** A device's pattern ready for editing, creating an empty one on first use. */
export function editPattern(song, device, slot) {
  let pattern = patternOf(song, device, slot)
  if (!pattern) {
    pattern =
      device === 'a' || device === 'b'
        ? emptySteps()
        : { [MACHINE_OF[device] + '.kick']: '................' }
    setPattern(song, device, slot, pattern)
    pattern = patternOf(song, device, slot)
  }
  return pattern
}

export const lengthOfLanes = lanes => Object.values(lanes ?? {})[0]?.length ?? 16

// ---- Undo ----

/** Snapshots of a document for undo and redo. */
export function createHistory(initial, limit = 120) {
  let now = JSON.stringify(initial)
  const past = []
  let future = []
  const go = (from, to) => {
    if (!from.length) return null
    to.push(now)
    now = from.pop()
    return JSON.parse(now)
  }
  return {
    /** Record the document after an edit. An edit that changed nothing is not recorded. */
    commit(document) {
      const next = JSON.stringify(document)
      if (next === now) return false
      past.push(now)
      if (past.length > limit) past.shift()
      future = []
      now = next
      return true
    },
    undo: () => go(past, future),
    redo: () => go(future, past),
    get canUndo() {
      return past.length > 0
    },
    get canRedo() {
      return future.length > 0
    },
  }
}
