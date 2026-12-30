// The soundtrack: original acid tracks, built here into the plain JSON song format that the
// rack plays (see tools/music/README.md). Strict 4/4: 16 steps to a bar, 8 bars to a block,
// the kick on every beat.
//
// Shorthand used below. A 303 bar is 16 tokens: a scale degree (7 = octave up), ~ slides into
// it, ! accents it, - ties, . rests. A drum lane is 16 characters: X accent, x hit, o soft.
// Knobs given as a list have one [from, to] pair per 8-bar block and become automation lanes.
// The tracks without `blocks` are in the dark style and are built by buildDark instead.
import { LEVELS } from './levels.mjs'
import { sanitizeSong } from './model.mjs'
import { PIECES } from './pieces.mjs'
import raceTron from './race-tron.json' with { type: 'json' }

export const BLOCK = 8
const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
}

export function bar(text, scale) {
  const tokens = text.trim().split(/\s+/)
  if (tokens.length !== 16) throw new Error('A bar has 16 steps: ' + text)
  return tokens.map(token => {
    if (token === '.') return { gate: 'rest' }
    if (token === '-') return { gate: 'tie' }
    const match = /^(~?)(-?\d+)(!?)$/.exec(token)
    if (!match) throw new Error('Unknown step ' + token)
    const degree = Number(match[2])
    return {
      gate: 'note',
      note: SCALES[scale][((degree % 7) + 7) % 7],
      octave: Math.floor(degree / 7),
      accent: !!match[3],
      slide: !!match[1],
    }
  })
}

const LANES = {
  kick: 'x...x...x...x...',
  clap: '....x.......x...',
  closed: 'o.x.o.x.o.x.o.x.',
  open: '..x...x...x...x.',
  ride: 'x.o.x.o.x.o.x.o.',
  rim: '...x......x..x..',
}
const BUSY = { closed: 'xoXoxoXoxoXoxoXo' }
// The kick holds the beat softly while the track builds or breaks down.
const SOFT_KICK = 'o...o...o...o...'
const FILL = { snare: '..........o.ooxx', high: '........x..x....', low: '..............x.' }
// Added to whatever is playing for the last lap.
const LIFT = { ride: 'x.o.x.o.x.o.x.o.' }

// Eight blocks: intro, then groove, call and answer, peak, breakdown, drop, variation and out.
// The intro plays once; the other seven repeat. Each spec is [303 A, 303 B] pattern names.
const arrange = ([intro, groove, call, peak, breakdown, drop, outro], extra = []) => [
  { a: intro[0], b: intro[1] ?? 'A', on: ['closed'], intro: true },
  { a: groove[0], b: groove[1] ?? 'A', on: ['closed', 'clap', ...extra], crash: true },
  { a: call[0], b: call[1], on: ['closed', 'clap', 'open', ...extra], crash: true },
  { a: peak[0], b: peak[1], on: ['closed', 'clap', 'open', 'ride', ...extra], busy: true },
  { a: breakdown[0], b: breakdown[1], on: ['rim', ...extra], soft: true, pcf: true, build: true },
  { a: drop[0], b: drop[1], on: ['closed', 'clap', 'open', 'ride', ...extra], busy: true, crash: true },
  { a: drop[0], b: call[1], on: ['closed', 'clap', 'open', 'rim', ...extra], busy: true },
  { a: outro[0], b: outro[1] ?? 'A', on: ['closed', 'clap'] },
]
// Automation has one [from, to] pair per arrangement spec; the variation turns the drop around.
const stretch = list => [...list.slice(0, 6), [list[5][1], list[5][0]], list[6]]
// Bar numbers the game steers by.
const CUES = { hold: 4, drop: BLOCK, peak: 5 * BLOCK }

// The usual filter journey: closed, opening, peak, shut for the breakdown, rising, wide, settling.
const journey = (low, middle, high, lo = low * 1.3, mid = middle * 1.4, hi = high * 1.5) => [
  [lo, lo * 1.3], [lo * 1.3, mid], [mid, mid * 1.15], [mid, hi],
  [hi * 0.7, lo * 0.8], [mid * 1.2, hi], [mid, lo],
]

const lanes = ['cutoff', 'resonance', 'envMod', 'decay', 'accent', 'dist']

function build(track) {
  const blocks = track.blocks
  const automation = []
  const tb303 = {}
  for (const id of ['a', 'b']) {
    const source = track[id]
    const knobs = { waveform: source.wave, tune: 0, accent: 0.7, dist: 0 }
    for (const name of lanes) {
      const value = source[name]
      if (value === undefined) continue
      if (!Array.isArray(value)) knobs[name] = value
      else {
        const pairs = stretch(value)
        knobs[name] = pairs[0][0]
        automation.push({
          target: id + '.' + name,
          // Both ends of every block, a hair apart, so a block may jump.
          points: pairs.flatMap(([from, to], i) => [[i * BLOCK, from], [(i + 1) * BLOCK - 0.01, to]]),
        })
      }
    }
    const patterns = {}
    for (const [name, bars] of Object.entries(source.patterns))
      bars.forEach((text, i) => (patterns[name + (i + 1)] = bar(text, track.scale)))
    tb303[id] = {
      base: track.root + source.octave,
      level: source.level,
      pan: id === 'b' ? 0.18 : 0,
      delaySend: source.delay ? 1 : 0,
      reverbSend: source.space ?? 0.04,
      knobs,
      patterns,
    }
  }

  const groove = { ...LANES, ...track.drums }
  const drumKit = {}
  const drumPatterns = {}
  const machine = name => (name === 'kick' ? track.kit.kick : name === 'snare' || name === 'clap' ? track.kit.snare : track.kit.hats)
  const key = name => (name === 'crash' ? '909' : machine(name)) + '.' + name
  const use = name => {
    const [level, pan, send] = PIECES[name]
    // The kick is tuned down a semitone and left to ring a little, for weight below 80 Hz.
    drumKit[key(name)] ??= { level, pan, send, tune: 0, decay: 1, ...(name === 'kick' ? { tune: -1, decay: 1.15, ...track.kick } : {}) }
    return key(name)
  }
  const lay = set => Object.fromEntries(Object.entries(set).map(([name, lane]) => [use(name), lane]))
  use('crash')
  drumPatterns.lift = lay(LIFT)

  const chain = []
  const patternList = (id, name) =>
    name ? track[id].patterns[name].map((_, i) => name + (i + 1)) : []
  blocks.forEach((block, index) => {
    const source = block.busy ? { ...groove, ...BUSY } : groove
    const soft = block.soft || block.intro
    const base = lay({ kick: soft ? SOFT_KICK : source.kick })
    for (const name of block.on) base[use(name)] = source[name]
    const pattern = (id, extra = {}) => ((drumPatterns[id] = { ...base, ...lay(extra) }), id)
    const entry = (bars, b, drums, flags = {}) =>
      chain.push({ bars, a: patternList('a', block.a), b: patternList('b', b), drums, pcf: !!block.pcf, ...flags })
    const roll = [
      ...Array(2).fill(pattern('roll8-' + index, { snare: 'o.o.o.o.o.o.o.o.', open: LANES.open })),
      ...Array(2).fill(pattern('roll16-' + index, { snare: 'ooooooooooooxxxx', open: LANES.open })),
    ]
    if (block.intro) {
      // Sparse first, then a roll and rising noise that can repeat for as long as the grid waits.
      entry(4, null, [pattern('intro')])
      entry(4, block.b, roll, { rise: 4 })
    } else if (block.build) {
      entry(4, block.b, [pattern('break')], { bed: true })
      entry(4, block.b, roll, { rise: 4 })
    } else {
      const main = pattern('block' + index)
      entry(BLOCK, block.b, [...Array(7).fill(main), pattern('fill' + index, FILL)], { crash: !!block.crash })
    }
  })
  const bars = chain.reduce((sum, c) => sum + c.bars, 0)

  const delay = track.b.delay ?? { feedback: 0.4, level: 0 }
  return {
    format: 'kent-338/1',
    id: track.id,
    name: track.name,
    slot: track.slot,
    style: track.style,
    key: track.key,
    hook: track.hook,
    bpm: track.bpm,
    shuffle: track.swing ?? 0,
    seed: track.seed,
    tb303,
    drums: { kit: drumKit, patterns: drumPatterns },
    sub: { level: track.sub ?? 0.55 },
    delay: { steps: 3, feedback: delay.feedback, level: delay.level },
    reverb: { level: 0.18, seconds: 1.4 },
    pcf: { steps: '9372946293729578' },
    compressor: { threshold: -10, ratio: 2, attack: 0.025, release: 0.2 },
    master: { target: -10.3, ...(LEVELS[track.id] ?? { gain: 1, drive: 0 }) },
    automation,
    chain,
    cues: CUES,
    loop: [CUES.drop, bars],
  }
}

// The dark style (see "Race-Tron style sheet" in tools/music/README.md): two sparse square-wave
// lines that answer each other, an echoing kick, and one element added or taken away per phrase.
const DARK_KIT = { closed: '808', open: '808', low: '808', snare: '808', pickup: '808', crash: '909' }
// Bars, what plays with the basses, and which pair of 303 B bars answers.
const DARK_FORM = [
  [4, [], 'A'],
  [4, ['kick'], 'A'],
  [8, ['kick', 'closed'], 'A', { crash: true }],
  [8, ['kick', 'closed', 'low'], 'A'],
  [8, ['kick', 'closed', 'low', 'open'], 'A', { fill: ['snare'] }],
  [4, [], 'A'],
  [4, ['kick'], 'A'],
  [8, ['kick', 'closed', 'low', 'open'], 'B', { crash: true, fill: ['pickup', 'snare'] }],
  [8, ['kick', 'closed', 'low'], 'B', { fill: ['pickup'] }],
  [8, ['kick', 'closed'], 'A'],
]
// Where the slow filter moves turn: intro start, the drop rising to bar 24, the break, the peak, home.
const darkSweep = ([start, rise, dip, peak, home]) => [
  [0, start], [8, start], [24, rise], [32, start], [36, dip], [40, peak], [48, peak], [64, home],
]

function buildDark(track) {
  const tb303 = {}
  for (const id of ['a', 'b']) {
    const source = track[id]
    tb303[id] = {
      base: track.root + (id === 'b' ? 24 : 0),
      level: source.level,
      pan: 0,
      delaySend: source.delaySend ?? 0,
      reverbSend: source.reverbSend ?? 0.04,
      knobs: { waveform: 'square', tune: 0, dist: 0, ...source.knobs },
      patterns: Object.fromEntries(Object.entries(source.patterns).map(([name, text]) => [name, bar(text, track.scale)])),
    }
  }

  const kit = {}
  const kickSound = { tune: -1, decay: 1.15, ...track.kick }
  const piece = (name, instrument, set) => {
    const [level, pan, send] = PIECES[instrument]
    kit[name] ??= { level: track.levels?.[instrument] ?? level, pan, send, tune: 0, decay: 1, ...set }
    return name
  }
  const { level, send, echo, tune, decay, drive } = kickSound
  // Each element by name, as [drum, lane].
  const element = part => {
    if (part === 'kick') return [piece('909.kick', 'kick', { level, send, tune, decay, ...(drive && { drive }) }), LANES.kick]
    const lane = track.drums[part]
    if (!lane) return null
    if (part === 'pickup') return [piece('808.kick', 'kick', { tune: -1, decay: 1.15 }), lane]
    return [piece(DARK_KIT[part] + '.' + part, part), lane]
  }
  const lay = parts => Object.fromEntries(parts.map(element).filter(Boolean))
  piece('909.crash', 'crash')
  const patterns = { lift: { [piece('808.open', 'open')]: '..o...o...o...o.' } }

  const chain = DARK_FORM.map(([bars, parts, answer, flags = {}], index) => {
    let drums = []
    if (parts.length) {
      const main = 'block' + index
      patterns[main] = lay(parts)
      drums = [main]
      if (flags.fill) {
        patterns['fill' + index] = lay([...parts, ...flags.fill])
        drums = [...Array(bars - 1).fill(main), 'fill' + index]
      }
    }
    return { bars, a: ['A1', 'A2'], b: [answer + '1', answer + '2'], drums, pcf: false, crash: !!flags.crash }
  })
  const bars = chain.reduce((sum, c) => sum + c.bars, 0)

  return {
    format: 'kent-338/1',
    id: track.id,
    name: track.name,
    slot: track.slot,
    style: track.style,
    key: track.key,
    hook: track.hook,
    bpm: track.bpm,
    shuffle: 0,
    seed: track.seed,
    tb303,
    drums: { kit, patterns },
    sub: { level: track.sub ?? 0.5 },
    delay: { steps: 3, feedback: 0.4, level: 0.3, ...track.delay },
    reverb: { level: 0.18, seconds: 1.4, ...track.reverb },
    // The echo on the kick drum is the 909 channel's delay send, as on the workstation's mixer.
    mixer: { d9: { delaySend: echo } },
    pcf: { steps: '9372946293729578' },
    compressor: { threshold: -10, ratio: 2, attack: 0.025, release: 0.2 },
    // Set a quarter of a dB under the others, where Race-Tron itself measures.
    master: { target: -10.55, ...(LEVELS[track.id] ?? { gain: 1, drive: 0 }) },
    automation: ['a', 'b'].map(id => ({ target: id + '.cutoff', points: darkSweep(track.sweep[id]) })),
    chain,
    cues: CUES,
    loop: [CUES.drop, bars],
  }
}

const TRACKS = [
  {
    id: '01-pit-lane-acid',
    slot: 'harbor',
    name: 'Pit Lane Acid',
    style: 'Dark echoing acid',
    bpm: 120,
    key: 'D minor',
    root: 26,
    scale: 'minor',
    seed: 101,
    hook: 'A low resonant bass with octave pops and a slide, answered from the gap by a mellow second line',
    a: {
      knobs: { cutoff: 165, resonance: 0.93, envMod: 0.42, decay: 0.55, accent: 0.6 },
      level: 0.6,
      patterns: {
        A1: '0 . . 0 . 0 7 . . . . . ~3 . 2 .',
        A2: '0 . . 0 . 0 7 . . . . . 6 . ~4 .',
      },
    },
    b: {
      knobs: { cutoff: 400, resonance: 0.12, envMod: 0.3, decay: 0.55, accent: 0.65 },
      level: 0.28,
      patterns: {
        A1: '. . 2 . . . . . 4 . 4 2 . 3 . .',
        A2: '. . 2 . . . . . 5 . 5 4 . 2 - .',
        B1: '. . 4 . . . . . 7 - . 6 . 4 . .',
        B2: '. . 4 . . . . . 6 - . 4 . 2 . .',
      },
    },
    kick: { level: 0.95, send: 0.45, echo: 0.6 },
    drums: {
      closed: '..X..ox...X..o.x',
      low: '...x..x....x..x.',
      open: '.......x.......x',
      pickup: '..............xx',
      snare: '............o...',
    },
    sweep: { a: [165, 200, 130, 215, 180], b: [400, 460, 370, 540, 400] },
  },
  {
    id: '02-redline',
    slot: 'lava',
    name: 'Redline',
    style: 'Driving acid techno',
    bpm: 126,
    key: 'F phrygian',
    root: 29,
    scale: 'phrygian',
    seed: 202,
    kit: { kick: '909', hats: '909', snare: '909' },
    hook: 'Relentless sixteenths, accents in pairs, the flat second grinding against the tonic',
    kick: { drive: 3.2, decay: 0.92 },
    a: {
      wave: 'saw', octave: 0, level: 0.42,
      patterns: {
        A: ['0! 0 ~7 0 0 1! 0 0 ~7! 0 0 1 0 ~8 0 0'],
        B: ['0! 0 ~7 0 0 1! 0 0 ~7! 0 0 1 0 ~8 0 0', '0! 0 ~7 0 0 1! 0 0 ~10! ~8 0 1! ~7! ~8 ~7 1'],
      },
      cutoff: journey(170, 320, 620), resonance: 0.74, envMod: 0.42, decay: 0.28, accent: 0.65,
      dist: [[0.2, 0.22], [0.22, 0.25], [0.25, 0.3], [0.3, 0.4], [0.3, 0.2], [0.4, 0.4], [0.25, 0.2]],
    },
    b: {
      wave: 'saw', octave: 12, level: 0.2,
      patterns: {
        A: ['7! - . . . . 8 . . . 8! - . . 7 .', '. . 7! . . 8 . . 7! - . . ~10! . ~8 .'],
        B: ['7! . . 7 . . ~8! . . . 10 . . ~8 . 7', '7! . . 7 . . ~11! . . . ~14! - - . ~11 .'],
      },
      cutoff: journey(300, 550, 1150), resonance: 0.76, envMod: 0.5, decay: 0.4, accent: 0.7, dist: 0.22,
      delay: { feedback: 0.5, level: 0.3 },
    },
    blocks: arrange([['A'], ['A'], ['B', 'A'], ['B', 'B'], ['A', 'A'], ['B', 'B'], ['A']]),
  },
  {
    id: '03-undercroft',
    slot: 'ocean',
    name: 'Undercroft',
    style: 'Deep low-bass roller',
    bpm: 116,
    key: 'G minor',
    root: 31,
    scale: 'minor',
    seed: 303,
    kit: { kick: '808', hats: '909', snare: '808' },
    hook: 'Dark square-wave bass that barely opens; long sliding notes over the sub',
    swing: 0.08,
    sub: 0.66,
    drums: { closed: '..x...x...x...xo', open: '..............x.' },
    a: {
      wave: 'square', octave: 0, level: 0.42,
      patterns: {
        A: ['0! - . 0 . . ~-2 - 0 . . 0 . ~3 - .'],
        B: ['0! - . 0 . . ~-2 - 0 . . 0 . ~3 - .', '0! - . 0 . . ~4! - ~3 . . -2 . ~0 - .'],
      },
      cutoff: journey(140, 230, 440), resonance: 0.68, envMod: 0.42, decay: 0.5, accent: 0.6, dist: 0.05,
    },
    b: {
      wave: 'saw', octave: 12, level: 0.17,
      patterns: {
        A: ['. . . . . . 4! - . . . . ~3 - . .', '. . . . . . 4! - . . 6 - ~4 - . .'],
        B: ['. . . . 7! - . . . . ~4 - . . 6 -', '. . . . 9! - . . ~6 - ~7 - - . . .'],
      },
      cutoff: journey(260, 420, 750), resonance: 0.74, envMod: 0.48, decay: 0.45, accent: 0.65, dist: 0.08,
      delay: { feedback: 0.55, level: 0.55 }, space: 0.12,
    },
    blocks: arrange([['A'], ['A'], ['A', 'A'], ['B', 'B'], ['A', 'A'], ['B', 'B'], ['A', 'A']]),
  },
  {
    id: '04-slipstream',
    slot: 'polar',
    name: 'Slipstream',
    style: 'Hypnotic minimal acid',
    bpm: 115,
    key: 'E phrygian',
    root: 28,
    scale: 'phrygian',
    seed: 404,
    kit: { kick: '909', hats: '808', snare: '808' },
    hook: 'One bar that never changes; the filter, resonance and decay do all the storytelling',
    drums: { closed: '..x...x...x...x.', open: '......x.......x.' },
    a: {
      wave: 'saw', octave: 0, level: 0.44,
      patterns: { A: ['0! . 0 0 ~7 . 0 . 1! ~0 . 0 7! . ~5 .'] },
      cutoff: [[130, 200], [200, 420], [420, 170], [170, 750], [750, 140], [140, 950], [520, 130]],
      resonance: [[0.56, 0.64], [0.64, 0.72], [0.72, 0.74], [0.74, 0.8], [0.8, 0.64], [0.76, 0.8], [0.72, 0.56]],
      envMod: [[0.3, 0.38], [0.38, 0.48], [0.48, 0.34], [0.34, 0.55], [0.55, 0.4], [0.45, 0.55], [0.4, 0.3]],
      decay: [[0.2, 0.25], [0.25, 0.5], [0.5, 0.2], [0.2, 0.7], [0.7, 0.2], [0.3, 0.9], [0.4, 0.2]],
      accent: 0.65, dist: 0.1,
    },
    b: {
      wave: 'square', octave: 24, level: 0.14,
      patterns: { A: ['. . . 7 . . . 7 . . . 8! . . ~7 .'] },
      cutoff: journey(250, 450, 850), resonance: 0.74, envMod: 0.5, decay: 0.25, accent: 0.7,
      delay: { feedback: 0.6, level: 0.5 }, space: 0.1,
    },
    blocks: arrange([['A'], ['A'], ['A', 'A'], ['A', 'A'], ['A', 'A'], ['A', 'A'], ['A']]),
  },
  {
    id: '05-sunrise-gate',
    slot: 'crystal',
    name: 'Sunrise Gate',
    style: 'Melodic uplifting acid',
    bpm: 118,
    key: 'C# minor',
    root: 25,
    scale: 'minor',
    seed: 505,
    kit: { kick: '909', hats: '909', snare: '909' },
    hook: 'A two-bar singing line with slides up to the octave, over an off-beat bass',
    a: {
      wave: 'saw', octave: 0, level: 0.44,
      patterns: {
        A: ['. . 0 0 . . 0 7 . . 0 0 . . ~7 0', '. . -2 -2 . . -2 5 . . -1 -1 . . ~6 -1'],
      },
      cutoff: journey(170, 300, 560), resonance: 0.65, envMod: 0.5, decay: 0.3, accent: 0.6, dist: 0.06,
    },
    b: {
      wave: 'saw', octave: 12, level: 0.24,
      patterns: {
        A: ['7! - . . 4 . ~7 - . . 9! - . . . .', '5! - . . 2 . ~5 - . . 6! - ~8 - . .'],
        B: ['7! . 9 . ~11 - . 9 . 7 . ~14! - . 11 .', '12! . 11 . ~9 - . 7 . 6 . ~8! - . 9 .'],
      },
      cutoff: journey(320, 580, 1150), resonance: 0.72, envMod: 0.55, decay: 0.55, accent: 0.65, dist: 0.04,
      delay: { feedback: 0.5, level: 0.45 }, space: 0.14,
    },
    blocks: arrange([['A'], ['A', 'A'], ['A', 'A'], ['A', 'B'], [null, 'A'], ['A', 'B'], ['A', 'A']]),
  },
  {
    id: '06-cold-start',
    slot: 'void',
    name: 'Cold Start',
    style: 'Menacing slow burn',
    bpm: 112,
    key: 'D phrygian',
    root: 38,
    scale: 'phrygian',
    seed: 606,
    kit: { kick: '808', hats: '808', snare: '808' },
    hook: 'A sparse, low, growling figure that leans on the flat second and waits',
    sub: 0.64,
    drums: { closed: 'o.x.o.x.o.x.o.x.', clave: '..........x.....', low: '.............x..' },
    a: {
      wave: 'square', octave: -12, level: 0.44,
      patterns: {
        A: ['0! - - . . . ~1 - 0 . . . . . . .', '0! - - . . . ~1 - ~0 . . . -2 - ~0 .'],
        B: ['0! - 0 . 7 . ~1! - 0 . . 0 . . 1 .', '0! - 0 . 7 . ~8! - ~7 . . 0 ~3 - ~1 .'],
      },
      cutoff: journey(130, 220, 440), resonance: 0.74, envMod: 0.45, decay: 0.6, accent: 0.68,
      dist: [[0.12, 0.15], [0.15, 0.2], [0.2, 0.2], [0.2, 0.35], [0.3, 0.15], [0.35, 0.35], [0.2, 0.12]],
    },
    b: {
      wave: 'saw', octave: 0, level: 0.19,
      patterns: {
        A: ['. . . . . . 7! - . . ~8 - . . . .', '. . . . . . 4! - . . 8! - ~7 - . .'],
        B: ['. . . 4 . . 7! - . . . . ~8 - - .', '. . . 4 . . 11! - . . ~8 - ~7 - - .'],
      },
      cutoff: journey(220, 400, 800), resonance: 0.78, envMod: 0.6, decay: 0.8, accent: 0.75, dist: 0.2,
      delay: { feedback: 0.6, level: 0.5 }, space: 0.16,
    },
    blocks: arrange([['A'], ['A'], ['A', 'A'], ['B', 'B'], ['A', 'A'], ['B', 'B'], ['A', 'A']]),
  },
  {
    id: '07-square-circuit',
    slot: 'dust',
    name: 'Square Circuit',
    style: 'Bouncy square-wave acid house',
    bpm: 119,
    key: 'D dorian',
    root: 38,
    scale: 'dorian',
    seed: 707,
    kit: { kick: '808', hats: '808', snare: '808' },
    hook: 'Hollow, rubbery square bass bouncing between octaves with a light shuffle',
    swing: 0.1,
    drums: { closed: 'xoxoxoxoxoxoxoxo', cowbell: '..........x..x..' },
    a: {
      wave: 'square', octave: -12, level: 0.44,
      patterns: {
        A: ['0! . 7 . 0 0 . ~7 . 0 7! . 3 . ~4 .'],
        B: ['0! . 7 . 0 0 . ~7 . 0 7! . 3 . ~4 .', '0! . 7 . 0 0 . ~9! . 7 ~5 . 4 3 ~2 .'],
      },
      cutoff: journey(150, 280, 560), resonance: 0.72, envMod: 0.48, decay: 0.25, accent: 0.7, dist: 0.08,
    },
    b: {
      wave: 'square', octave: 0, level: 0.2,
      patterns: {
        A: ['. . 4 . . . 9 . . . 7! . . . 11! .', '. . 4 . . . 9 . . . ~7 . 9! . 11! .'],
        B: ['. . 7! . . 9 . . ~11 . . 9 . . 7 .', '. . 7! . . 9 . . ~12! - . 11 . 9 . .'],
      },
      cutoff: journey(320, 550, 1000), resonance: 0.72, envMod: 0.5, decay: 0.2, accent: 0.8,
      delay: { feedback: 0.4, level: 0.35 },
    },
    blocks: arrange([['A'], ['A'], ['A', 'A'], ['B', 'B'], ['A', 'A'], ['B', 'B'], ['A', 'A']], ['cowbell']),
  },
  {
    id: '08-night-circuit',
    slot: 'rift',
    name: 'Night Circuit',
    style: 'Peak-time acid',
    bpm: 124,
    key: 'C minor',
    root: 36,
    scale: 'minor',
    seed: 808,
    kit: { kick: '909', hats: '909', snare: '808' },
    hook: 'Saw bass and square lead trading a bar each, both sliding into their accents',
    a: {
      wave: 'saw', octave: -12, level: 0.48,
      patterns: {
        A: ['0! 0 . ~7! . 0 0 . ~3 0 . 7! 0 . ~2 .'],
        B: ['0! 0 . ~7! . 0 0 . ~3 0 . 7! 0 . ~2 .', '0! . . 0 . . 0 . . . . . . . . .'],
      },
      cutoff: journey(160, 290, 600), resonance: 0.74, envMod: 0.45, decay: 0.3, accent: 0.65, dist: 0.15,
    },
    b: {
      wave: 'square', octave: 0, level: 0.25,
      patterns: {
        A: ['. . . . . . 4 . . . 7! - ~3 - . .', '7! . ~10 . 9 . 7 . ~14! - . 10 . ~9 . 7'],
        B: ['. . 4! . . . 7 . . . 9! . 11! ~10 ~9 ~7', '7! . ~10 . 9 . 7 . ~14! - . 10 . ~9 . 7'],
      },
      cutoff: journey(300, 520, 1000), resonance: 0.76, envMod: 0.48, decay: 0.35, accent: 0.7, dist: 0.12,
      delay: { feedback: 0.45, level: 0.3 },
    },
    blocks: arrange([['A'], ['A'], ['B', 'A'], ['B', 'B'], ['A', 'B'], ['B', 'B'], ['A']]),
  },
  {
    id: '09-final-lap',
    slot: 'storm',
    name: 'Thunderhead',
    style: 'Heavy, dark echoing acid',
    bpm: 117,
    key: 'E phrygian',
    root: 28,
    scale: 'phrygian',
    seed: 909,
    hook: 'Paired low hits on the root and flat second; the answer climbs through the echo',
    sub: 0.56,
    a: {
      knobs: { cutoff: 140, resonance: 0.95, envMod: 0.4, decay: 0.65, accent: 0.6 },
      level: 0.62,
      patterns: {
        A1: '0 0 . . 0 . . . 0 0 . . 1 . ~0 .',
        A2: '0 0 . . 0 . . . 0 0 . . -2 . ~-1 .',
      },
    },
    b: {
      knobs: { cutoff: 320, resonance: 0.1, envMod: 0.28, decay: 0.7, accent: 0.6 },
      level: 0.3,
      patterns: {
        A1: '. . 0 . . . 1 . . . . 2 . . . 4',
        A2: '. . 1 . . . 2 . . . . 4 . . . 1',
        B1: '. . 4 . . . 5 . . . . 7 . . . 8',
        B2: '. . 4 . . . 5 . . . . 4 . . . 1',
      },
    },
    kick: { level: 0.98, send: 0.52, echo: 0.68, tune: -2, decay: 1.3, drive: 2.5 },
    delay: { feedback: 0.48 },
    reverb: { seconds: 1.8 },
    levels: { closed: 0.3, open: 0.24, low: 0.42 },
    drums: {
      closed: '..x..o....x..oX.',
      low: '......x..x.x..x.',
      open: '...........x....',
      pickup: '...........x..xx',
      snare: '............o...',
    },
    sweep: { a: [140, 170, 112, 185, 150], b: [320, 370, 300, 430, 320] },
  },
  {
    id: '10-black-ice',
    slot: 'ice',
    name: 'Black Ice',
    style: 'Glassy slow acid',
    bpm: 114,
    key: 'C dorian',
    root: 24,
    scale: 'dorian',
    seed: 1010,
    kit: { kick: '909', hats: '808', snare: '808' },
    hook: 'A spaced-out bass that leaves air between the beats; single notes ring into the echo',
    drums: { closed: '..x...x...x...x.', clave: '......x.........' },
    a: {
      wave: 'saw', octave: 0, level: 0.45,
      patterns: {
        A: ['0! . . 0 . . 3 - ~4 . . 0 . . . .', '0! . . 0 . . 3 - ~4 . . 6! - ~5 . .'],
      },
      cutoff: journey(160, 260, 500), resonance: 0.76, envMod: 0.42, decay: 0.45, accent: 0.6, dist: 0.04,
    },
    b: {
      wave: 'square', octave: 24, level: 0.13,
      patterns: {
        A: ['. . . . 4 . . . 7! . . . . . ~6 -', '. . . . 4! . . . 7 . . . ~9 - . .'],
        B: ['7! . . . 6 . 4 . . . . . 9! . ~7 .', '6! . . . 4 . 3 . . . ~7 - - . . .'],
      },
      cutoff: journey(300, 520, 1000), resonance: 0.74, envMod: 0.45, decay: 0.3, accent: 0.65,
      delay: { feedback: 0.6, level: 0.55 }, space: 0.18,
    },
    blocks: arrange([['A'], ['A'], ['A', 'A'], ['A', 'B'], ['A', 'A'], ['A', 'B'], ['A', 'A']]),
  },
  {
    id: '11-caustic',
    slot: 'toxic',
    name: 'Caustic',
    style: 'Sour, distorted acid',
    bpm: 121,
    key: 'C# phrygian',
    root: 25,
    scale: 'phrygian',
    seed: 1111,
    kit: { kick: '909', hats: '909', snare: '808' },
    hook: 'A nagging square bass that keeps sliding onto the flat second',
    drums: { closed: 'x.o.x.oox.o.x.oo', low: '..........x.....' },
    a: {
      wave: 'square', octave: 0, level: 0.43,
      patterns: {
        A: ['0! ~1 . 0 0 . ~1! 0 . 0 ~3 . 1! . 0 ~-2'],
        B: ['0! ~1 . 0 0 . ~1! 0 . 0 ~3 . 1! . 0 ~-2', '0! ~1 . 0 0 . ~4! ~3 . 1 ~0 . 7! ~5 ~3 ~1'],
      },
      cutoff: journey(160, 300, 580), resonance: 0.76, envMod: 0.45, decay: 0.3, accent: 0.68,
      dist: [[0.2, 0.22], [0.22, 0.28], [0.28, 0.32], [0.32, 0.4], [0.3, 0.2], [0.4, 0.4], [0.3, 0.2]],
    },
    b: {
      wave: 'saw', octave: 24, level: 0.16,
      patterns: {
        A: ['. . . 8! ~7 . . . . . 8 . ~7 . . .', '. . . 8! ~7 . . . 4 . . . ~8! - ~7 .'],
        B: ['. . . 8! ~7 . . . 4 . . 8! ~10 . . .', '. . . 8! ~7 . . . 4 . 11! - ~8 . ~7 .'],
      },
      cutoff: journey(280, 480, 950), resonance: 0.76, envMod: 0.48, decay: 0.3, accent: 0.7, dist: 0.2,
      delay: { feedback: 0.5, level: 0.35 },
    },
    blocks: arrange([['A'], ['A'], ['B', 'A'], ['B', 'B'], ['A', 'A'], ['B', 'B'], ['A', 'A']]),
  },
  {
    id: '12-halo-lock',
    slot: 'ring',
    name: 'Halo Lock',
    style: 'Clean, precise acid',
    bpm: 125,
    key: 'G minor',
    root: 31,
    scale: 'minor',
    seed: 1212,
    kit: { kick: '909', hats: '909', snare: '909' },
    hook: 'Clipped eighth notes like a clock, answered by a steady arpeggio',
    a: {
      wave: 'saw', octave: 0, level: 0.46,
      patterns: {
        A: ['0! . 0 . 7 . 0 . 0! . 0 . -2 . 0 .'],
        B: ['0! . 0 . 7 . 0 . 0! . 0 . -2 . 0 .', '0! . 0 . 7 . 0 . 3! . 3 . 4 . ~6 .'],
      },
      cutoff: journey(180, 320, 620), resonance: 0.72, envMod: 0.45, decay: 0.22, accent: 0.65, dist: 0,
    },
    b: {
      wave: 'square', octave: 12, level: 0.17,
      patterns: {
        A: ['. . . . 7 . . . . . . . 9 . . .', '. . . . 7 . . . 7 . 9 . 11 . 9 .'],
        B: ['7! . 9 . 11 . 9 . 7! . 9 . 11 . 9 .', '6! . 8 . 10 . 8 . 6! . 9 . 11 . 8 .'],
      },
      cutoff: journey(320, 550, 1050), resonance: 0.72, envMod: 0.45, decay: 0.2, accent: 0.65,
      delay: { feedback: 0.35, level: 0.3 },
    },
    blocks: arrange([['A'], ['A'], ['A', 'A'], ['B', 'B'], ['A', 'A'], ['B', 'B'], ['A', 'A']]),
  },
  {
    id: '13-hangar-light',
    // No place of its own since Race-Tron took the menus; still open to load and assign.
    slot: '',
    name: 'Hangar Light',
    style: 'Calm, roomy acid',
    bpm: 114,
    key: 'D dorian',
    root: 26,
    scale: 'dorian',
    seed: 1313,
    hook: 'A slow, round bass phrase with a soft late answer, left to ring in a big room',
    a: {
      knobs: { cutoff: 175, resonance: 0.86, envMod: 0.36, decay: 0.75, accent: 0.5 },
      level: 0.56,
      patterns: {
        A1: '0 - . . . . 0 . . . 4 . ~3 . . 0',
        A2: '0 - . . . . 0 . . . 5 . ~4 . . 2',
      },
    },
    b: {
      knobs: { cutoff: 440, resonance: 0.08, envMod: 0.25, decay: 0.85, accent: 0.55 },
      level: 0.27,
      delaySend: 0.35,
      reverbSend: 0.2,
      patterns: {
        A1: '. . . 4 . . . . 2 2 . . . 1 - .',
        A2: '. . . 5 . . . . 4 4 . . . 2 - .',
        B1: '. . 6 . 7 - . . 6 . . . . ~4 - .',
        B2: '. . 4 . 5 - . . 4 . . . . ~2 - .',
      },
    },
    kick: { level: 0.82, send: 0.62, echo: 0.62 },
    delay: { feedback: 0.55 },
    reverb: { level: 0.24, seconds: 2.4 },
    levels: { closed: 0.3, open: 0.22, low: 0.26 },
    drums: {
      closed: '..x....o..x.....',
      low: '.......x......x.',
      open: '...........x....',
      snare: '............o...',
    },
    sweep: { a: [175, 215, 150, 230, 185], b: [440, 500, 400, 560, 440] },
  },
  {
    id: '14-afterglow',
    slot: 'results',
    name: 'Afterglow',
    style: 'Warm cool-down acid',
    bpm: 113,
    key: 'F minor',
    root: 29,
    scale: 'minor',
    seed: 1414,
    kit: { kick: '909', hats: '909', snare: '808' },
    hook: 'A relaxed two-bar bass under a line that rises and settles',
    a: {
      wave: 'saw', octave: 0, level: 0.43,
      patterns: {
        A: ['0! . . 0 . . ~-2 - 2 . . 3 . . ~1 -', '0! . . 0 . . ~-4 - -2 . . -1 . . ~0 -'],
      },
      cutoff: journey(170, 280, 500), resonance: 0.68, envMod: 0.45, decay: 0.35, accent: 0.55, dist: 0.04,
    },
    b: {
      wave: 'saw', octave: 12, level: 0.2,
      patterns: {
        A: ['4! - - . ~6 - . . 7! - . . ~6 - - .', '2! - - . ~4 - . . 6! - . . ~4 - - .'],
      },
      cutoff: journey(320, 560, 1050), resonance: 0.68, envMod: 0.45, decay: 0.55, accent: 0.6,
      delay: { feedback: 0.5, level: 0.45 }, space: 0.16,
    },
    blocks: arrange([['A'], ['A', 'A'], ['A', 'A'], ['A', 'A'], [null, 'A'], ['A', 'A'], ['A', 'A']]),
  },
]

// The main theme: composed by the owner in the workstation and kept in race-tron.json as it was
// exported. It keeps its own mix and master (calibrate.mjs leaves studio songs alone), which
// already measure the dark style's loudness target.
const theme = sanitizeSong(raceTron)
const THEME = {
  ...theme,
  id: '15-race-tron',
  slot: 'menu',
  style: 'Main theme',
  hook: 'The owner’s own track: sparse square basses, an echoing 909 kick, 808 toms and off-beat hats',
  master: { ...theme.master, target: -10.55 },
  // No named sections: it plays from the top and the whole of it repeats.
  cues: { hold: 0, drop: 0, peak: 0 },
}

export const SONGS = [...TRACKS.map(track => (track.blocks ? build(track) : buildDark(track))), THEME]

/** The song for a world key, 'menu' or 'results'. Unknown keys get the signature track. */
export const songFor = slot => SONGS.find(s => s.slot === slot) ?? SONGS[0]
