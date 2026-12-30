import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'
import { build } from 'esbuild'
import { SONGS, songFor } from '../src/music/songs.mjs'
import { readFileSync } from 'node:fs'
import { createRack, songBars } from '../src/music/engine.mjs'
import { createDeck } from '../src/music/deck.mjs'
import { db, stereo } from '../src/music/dsp.mjs'
import { MACHINES, INSTRUMENTS } from '../src/music/drums.mjs'
import { KNOBS } from '../src/music/tb303.mjs'
import { ROUTES } from '../src/race/routes.ts'

const slots = [...ROUTES.map(r => r.world), 'menu', 'results']
const copy = song => JSON.parse(JSON.stringify(song))
const byId = id => SONGS.find(s => s.id === id)
// The tracks written in code follow the house rules; the owner's workstation song follows its own.
const HOUSE = SONGS.filter(s => !s.studio)
const median = list => list.toSorted((a, b) => a - b)[list.length >> 1]
// Every note a 303 plays over the whole arrangement.
const notes = (song, id) =>
  song.chain.flatMap(entry =>
    Array.from({ length: entry[id].length ? entry.bars : 0 }, (_, bar) =>
      song.tb303[id].patterns[entry[id][bar % entry[id].length]]
        .filter(step => step.gate === 'note')
        .map(step => song.tb303[id].base + step.note + 12 * step.octave),
    ).flat(),
  )
const cutoffs = (song, id) => [
  song.tb303[id].knobs.cutoff,
  ...song.automation.filter(a => a.target === id + '.cutoff').flatMap(a => a.points.map(p => p[1])),
]
const render = (song, frames, block = 128) => {
  const rack = createRack(copy(song))
  const out = stereo(frames)
  for (let at = 0; at < frames; at += block) {
    const [l, r] = out.map(side => side.subarray(at, at + block))
    rack.process(l, r, l.length)
  }
  return out
}

test('every world, the menus and the results have a track of their own', () => {
  assert.deepEqual(SONGS.map(s => s.slot).filter(Boolean).toSorted(), slots.toSorted())
  for (const key of ['id', 'name']) assert.equal(new Set(SONGS.map(s => s[key])).size, SONGS.length, key)
  const lines = SONGS.map(s => JSON.stringify(s.tb303.a.patterns))
  assert.equal(new Set(lines).size, SONGS.length, 'two songs share a bass line')
  assert.equal(songFor('nowhere'), songFor('harbor'))
  assert.equal(songFor('constructor'), songFor('harbor'))
})

test('every song fits the song model and survives JSON', () => {
  for (const song of SONGS) {
    const fail = what => `${song.id}: ${what}`
    assert.deepEqual(copy(song), song, fail('not plain JSON'))
    assert.equal(song.format, 'kent-338/1')
    for (const id of ['a', 'b']) {
      const part = song.tb303[id]
      assert.ok(Number.isInteger(part.base), fail('base'))
      for (const [name, value] of Object.entries(part.knobs))
        if (name === 'waveform') assert.ok(['saw', 'square'].includes(value), fail(value))
        else assert.ok(name in KNOBS && Number.isFinite(value), fail(name))
      for (const [name, steps] of Object.entries(part.patterns)) {
        assert.equal(steps.length, 16, fail(name))
        for (const step of steps) {
          assert.ok(['note', 'tie', 'rest'].includes(step.gate), fail(name))
          if (step.gate !== 'note') continue
          assert.ok(step.note >= 0 && step.note <= 12 && Math.abs(step.octave) <= 2, fail(name))
        }
      }
    }
    for (const name of Object.keys(song.drums.kit)) {
      const [machine, instrument] = name.split('.')
      assert.ok(MACHINES.includes(machine) && INSTRUMENTS.includes(instrument), fail(name))
    }
    for (const pattern of Object.values(song.drums.patterns))
      for (const [name, lane] of Object.entries(pattern)) {
        assert.ok(name in song.drums.kit, fail(name + ' is not in the kit'))
        assert.match(lane, /^[Xxo.]{16}$/, fail(name))
      }
    for (const entry of song.chain) {
      for (const id of ['a', 'b'])
        for (const name of entry[id]) assert.ok(name in song.tb303[id].patterns, fail(name))
      for (const name of [entry.drums, entry.d8, entry.d9].flatMap(list => list ?? []))
        assert.ok(name in song.drums.patterns, fail(name))
    }
    for (const { target, points } of song.automation) {
      assert.match(target, /^[ab]\./)
      assert.ok(target.slice(2) in KNOBS, fail(target))
      points.forEach(([bar, value], i) => {
        assert.ok(Number.isFinite(value) && (!i || bar >= points[i - 1][0]), fail(target))
      })
    }
    const bars = songBars(song)
    const { hold, drop, peak } = song.cues
    assert.ok(0 <= hold && hold <= drop && drop <= peak && peak < bars, fail('cues'))
    // Only a workstation song may do without a named intro.
    assert.ok(hold < drop || song.studio, fail('intro'))
    assert.deepEqual(song.loop, [drop, bars])
  }
})

test('strict 4/4 in blocks, the kick on every beat, at 112 to 128 BPM', () => {
  for (const song of HOUSE) {
    assert.ok(song.bpm >= 112 && song.bpm <= 128, song.id + ' at ' + song.bpm)
    for (const entry of song.chain) {
      assert.ok([4, 8, 16].includes(entry.bars), song.id + ' block of ' + entry.bars)
      for (const id of entry.drums) {
        const pattern = song.drums.patterns[id]
        const kick = Object.entries(pattern).find(([name]) => name.endsWith('.kick'))?.[1]
        for (const beat of [0, 4, 8, 12]) assert.notEqual(kick?.[beat] ?? '.', '.', song.id + ' ' + id)
      }
    }
    // A race of 2 to 4 minutes hears many different blocks before anything comes round again.
    const [from, to] = song.loop
    assert.ok(((to - from) * 240) / song.bpm > 100, song.id + ' loops too soon')
  }
})

test('the menus and the hangar play Race-Tron as the owner made it', () => {
  const theme = songFor('menu')
  assert.equal(theme.name, 'Race-Tron')
  assert.equal(theme.id, '15-race-tron')
  const made = JSON.parse(readFileSync(new URL('./fixtures/race-tron.vebirth.json', import.meta.url), 'utf8'))
  const music = ['key', 'bpm', 'shuffle', 'seed', 'tb303', 'drums', 'sub', 'delay', 'reverb', 'pcf', 'compressor',
    'mixer', 'automation', 'chain', 'loop']
  for (const key of music) assert.deepEqual(theme[key], made[key], key)
  const { target, ...master } = theme.master
  assert.deepEqual(master, made.master)
})

test('the menu theme repeats from its last bar to its first without a stop', () => {
  const song = songFor('menu')
  const rack = createRack(copy(song))
  rack.loop(...song.loop)
  rack.seek((songBars(song) - 1) * 16)
  const bar = Math.round((44100 * 240) / song.bpm)
  const out = stereo(bar * 2)
  rack.process(...out)
  assert.equal(Math.floor(rack.position / 16), 1)
  // The first bar is back on the very next beat. (Later quiet moments are the basses' own rests.)
  assert.ok(out[0].subarray(bar, bar + 2205).some(x => Math.abs(x) > 0.05), 'no downbeat after the seam')
})

// The three tracks restyled after Race-Tron (see the style sheet in tools/music/README.md).
const DARK = ['01-pit-lane-acid', '09-final-lap', '13-hangar-light']

test('the dark style tracks stay sparse, square, clean and in tempo', () => {
  for (const song of DARK.map(byId)) {
    const fail = what => `${song.id}: ${what}`
    assert.ok(song.bpm >= 114 && song.bpm <= 124, fail(song.bpm + ' BPM'))
    for (const id of ['a', 'b']) {
      const { knobs } = song.tb303[id]
      assert.equal(knobs.waveform, 'square', fail(id))
      assert.equal(knobs.dist, 0, fail(id + ' distortion'))
    }
    // Race-Tron plays 7 notes a bar on A and 5 on B; within 30 % of that.
    for (const [id, target] of [['a', 7], ['b', 5]]) {
      const bars = song.chain.reduce((n, entry) => n + (entry[id].length ? entry.bars : 0), 0)
      const density = notes(song, id).length / bars
      assert.ok(density >= target * 0.7 && density <= target * 1.3, fail(id + ' plays ' + density + ' notes a bar'))
    }
    // The lines answer each other: they rarely start a note on the same step.
    for (const entry of song.chain)
      for (let bar = 0; bar < entry.bars; bar++) {
        const [a, b] = ['a', 'b'].map(id => song.tb303[id].patterns[entry[id][bar % entry[id].length]])
        const both = a.filter((step, i) => step.gate === 'note' && b[i].gate === 'note').length
        assert.ok(both <= 1, fail('both lines on ' + both + ' steps of a bar'))
      }
    assert.ok(song.mixer.d9.delaySend >= 0.5, fail('the kick has no echo'))
    assert.deepEqual(song.chain[0].drums, [], fail('the basses do not start alone'))
    assert.ok(Object.values(song.drums.patterns).every(p => !Object.keys(p).some(n => n.endsWith('.ride'))), fail('ride'))
  }
})

test('the 303 lines stay low and their filters stay down', () => {
  for (const song of SONGS) {
    // MIDI 31 is G1, 49 Hz.
    assert.ok(median(notes(song, 'a')) <= 31, song.id + ' A median ' + median(notes(song, 'a')))
    assert.ok(Math.max(...notes(song, 'b')) <= 72, song.id + ' B top ' + Math.max(...notes(song, 'b')))
    assert.ok(Math.max(...cutoffs(song, 'a')) <= 1000, song.id + ' A cutoff')
    assert.ok(Math.max(...cutoffs(song, 'b')) <= 2000, song.id + ' B cutoff')
  }
})

// One whole pass of a song, measured off the main thread so that all of them run at once.
const CHECK = `
  const { parentPort, workerData } = require('node:worker_threads')
  const { music, tools, song } = workerData
  Promise.all([import(music + 'engine.mjs'), import(music + 'dsp.mjs'), import(tools + 'analyze.mjs')]).then(
    ([{ renderLoop }, { truePeak }, { perception, loudness }]) => {
      const { audio, stems } = renderLoop(song, { stems: true })
      let sum = 0, bad = 0
      for (const side of audio)
        for (const x of side) Number.isFinite(x) ? (sum += x * x) : bad++
      parentPort.postMessage({
        bad, rms: Math.sqrt(sum / (2 * audio[0].length)), peak: truePeak(audio), ...perception(audio),
        answer: loudness(stems['303b']) - loudness(stems['303a']),
      })
    },
  )`

// The levelling method is described in tools/music/README.md.
test('every song renders cleanly, and they match in loudness and brightness, not only on average', async () => {
  const music = new URL('../src/music/', import.meta.url).href
  const tools = new URL('../tools/music/', import.meta.url).href
  const queue = [...SONGS]
  const found = []
  const measure = song =>
    new Promise((resolve, reject) =>
      new Worker(CHECK, { eval: true, workerData: { music, tools, song } })
        .once('message', resolve)
        .once('error', reject),
    )
  const next = async () => {
    for (let song; (song = queue.pop());) {
      const m = await measure(song)
      assert.equal(m.bad, 0, song.id + ' has samples that are not numbers')
      assert.ok(m.rms > 0.1, song.id + ' is silent')
      assert.ok(m.peak < db(-1), song.id + ' peaks at ' + m.peak)
      assert.ok(Math.abs(m.perceived - song.master.target) < 0.4, song.id + ' perceived ' + m.perceived)
      assert.ok(m.brightness < -9.5, song.id + ' is too bright: ' + m.brightness)
      assert.ok(m.integrated > -12.5 && m.integrated < -9, song.id + ' integrated ' + m.integrated)
      // The second bass is heard as the answering line.
      assert.ok(m.answer > -7, song.id + ' 303 B is ' + m.answer + ' dB under 303 A')
      found.push({ id: song.id, ...m })
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, availableParallelism()) }, next))
  const spread = key => Math.max(...found.map(m => m[key])) - Math.min(...found.map(m => m[key]))
  assert.ok(spread('level') < 2.2, 'short-term loudness spread ' + spread('level'))
  assert.ok(spread('short') < 2.5, 'loudest 3 s spread ' + spread('short'))
})

test('the second bass answers in every section, and the snare sits under the kick', () => {
  for (const song of HOUSE) {
    // Only the sparse opening bars go without it.
    for (const entry of song.chain.slice(1)) assert.ok(entry.b.length, song.id + ' has a section without 303 B')
    const lines = song.chain.slice(1).flatMap(entry =>
      Array.from({ length: entry.bars }, (_, bar) => song.tb303.b.patterns[entry.b[bar % entry.b.length]]),
    )
    const notes = lines.reduce((n, line) => n + line.filter(step => step.gate === 'note').length, 0)
    assert.ok(notes / lines.length >= 2, song.id + ' 303 B plays ' + notes / lines.length + ' notes a bar')
    const level = instrument =>
      Object.entries(song.drums.kit).find(([name]) => name.endsWith('.' + instrument))?.[1].level
    if (level('snare')) assert.ok(level('snare') <= 0.55 * level('kick'), song.id + ' snare')
    if (level('clap')) assert.ok(level('clap') <= level('kick'), song.id + ' clap')
  }
})

test('the same song gives the same audio, whatever the block size', () => {
  const song = songFor('rift')
  const a = render(song, 100000),
    b = render(song, 100000),
    c = render(song, 100000, 4096)
  assert.deepEqual(a, b)
  for (let i = 0; i < a[0].length; i++) assert.ok(Math.abs(a[0][i] - c[0][i]) < 0.02, 'sample ' + i)
})

test('the bundled worklet plays exactly what Node plays', async () => {
  const { outputFiles } = await build({
    entryPoints: ['src/music/worklet.mjs'],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    minify: true,
    write: false,
  })
  let Processor
  const posted = []
  const scope = vm.createContext({
    sampleRate: 44100,
    AudioWorkletProcessor: class {
      port = { postMessage: m => posted.push(m) }
    },
    registerProcessor: (name, type) => (Processor = type),
  })
  vm.runInContext(outputFiles[0].text, scope)
  const node = new Processor()
  const song = songFor('harbor')
  node.port.onmessage({ data: { type: 'load', song: copy(song), loop: song.loop, seek: 8 } })
  const rack = createRack(copy(song))
  rack.loop(...song.loop)
  rack.seek(8 * 16)
  const blocks = 700
  for (let n = 0; n < blocks; n++) {
    const got = stereo(128),
      want = stereo(128)
    assert.equal(node.process([], [got]), true)
    rack.process(...want, 128)
    // The deck fades the first 20 ms in.
    if (n < 10) continue
    for (let i = 0; i < 128; i++) {
      assert.ok(
        Math.abs(got[0][i] - want[0][i]) < 1e-6 && Math.abs(got[1][i] - want[1][i]) < 1e-6,
        n + ':' + i,
      )
    }
  }
  assert.equal(posted.at(-1).song, song.id)
})

test('the rack loops a region, jumps on the bar line and takes live controls', () => {
  const song = copy(songFor('ice'))
  const rack = createRack(song)
  const bar = Math.round((44100 * 240) / song.bpm)
  const run = bars => rack.process(...stereo(Math.round(bars * bar)))
  const at = () => Math.floor(rack.position / 16)
  rack.loop(4, 8)
  run(9.5)
  assert.equal(at(), 5)
  rack.jump(40)
  run(0.25)
  assert.equal(at(), 5, 'jumped before the bar line')
  run(0.5)
  assert.equal(at(), 40)
  rack.loop(...song.loop)
  rack.seek((songBars(song) - 1) * 16)
  run(2.5)
  assert.equal(at(), song.loop[0] + 1)
  // Boost opens the filters; pause shuts them behind a low-pass.
  const high = out => {
    let sum = 0
    for (let i = 1; i < out[0].length; i++) sum += (out[0][i] - out[0][i - 1]) ** 2
    return sum
  }
  const listen = settings => {
    const r = createRack(copy(songFor('ice')))
    for (const [path, value] of Object.entries(settings)) r.setParam(path, value)
    r.seek(16 * 16)
    const out = stereo(bar * 2)
    r.process(...out)
    return out
  }
  const plain = high(listen({}))
  assert.ok(high(listen({ 'perform.cutoff': 2 })) > plain)
  assert.ok(high(listen({ 'perform.lowpass': 420 })) < plain / 4)
  assert.ok(high(listen({ 'perform.lift': 1 })) > plain)
  assert.deepEqual(listen({ 'perform.cutoff': 1, 'perform.lowpass': 20000, 'perform.level': 1 }), listen({}))
})

test('the deck fades between songs, pauses in place and swaps patterns while playing', () => {
  const deck = createDeck()
  const block = () => {
    const out = stereo(1024)
    deck.render(...out)
    return out[0].reduce((top, x) => Math.max(top, Math.abs(x)), 0)
  }
  const load = slot => {
    const song = copy(songFor(slot))
    deck.apply({ type: 'load', song, loop: song.loop, seek: 8 })
  }
  assert.equal(block(), 0)
  load('harbor')
  for (let i = 0; i < 40; i++) block()
  assert.ok(block() > 0.05)
  load('lava')
  // The next song waits for the old one to fade, and a cue sent meanwhile is for the new one.
  deck.apply({ type: 'cue', seek: 16 })
  assert.ok(block() > 0 && deck.song.slot === 'harbor')
  for (let i = 0; i < 20; i++) block()
  assert.equal(deck.song.slot, 'lava')
  assert.ok(deck.position >= 16 * 16 && deck.position < 17 * 16)
  deck.apply({ type: 'run', on: false })
  for (let i = 0; i < 20; i++) block()
  const held = deck.position
  assert.equal(block(), 0)
  assert.equal(deck.position, held)
  deck.apply({ type: 'run', on: true })
  assert.ok(block() > 0)
  const rest = Array(16).fill({ gate: 'rest' })
  deck.apply({ type: 'pattern', part: 'a', id: 'A1', value: rest })
  deck.apply({ type: 'pattern', part: 'drums', id: 'block1', value: { '909.kick': 'x...............' } })
  assert.equal(deck.song.tb303.a.patterns.A1, rest)
  assert.deepEqual(Object.keys(deck.song.drums.patterns.block1), ['909.kick'])
  assert.ok(block() >= 0)
})
