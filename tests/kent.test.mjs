// The workstation's data: checking songs from outside, the editable form, pattern and chain edits,
// undo, saving and backup, and the rack messages it sends.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SONGS, songFor } from '../src/music/songs.mjs'
import { STEMS, createRack, renderLoop } from '../src/music/engine.mjs'
import { createDeck } from '../src/music/deck.mjs'
import { createMeter } from '../src/music/meter.mjs'
import { stereo } from '../src/music/dsp.mjs'
import * as model from '../src/music/model.mjs'
import * as library from '../src/music/library.mjs'
import { backup, freshProfile, restore, restoreMusic } from '../src/race/progress.ts'
import { INSTRUMENTS, MACHINES } from '../src/music/drums.mjs'

const json = value => JSON.parse(JSON.stringify(value))
const bar = song => Math.round((44100 * 240) / song.bpm)
const play = (song, frames) => {
  const rack = createRack(json(song))
  const out = stereo(frames)
  rack.process(...out)
  return out
}
const energy = out => Math.sqrt(out[0].reduce((s, x) => s + x * x, 0) / out[0].length)
const from = (song, step, frames) => {
  const rack = createRack(json(song))
  rack.seek(step)
  const out = stereo(frames)
  rack.process(...out)
  return out
}

test('every built-in track opens in the editable form and sounds the same there', () => {
  for (const source of SONGS) {
    const song = model.studioSong(source)
    assert.equal(song.studio, 1)
    assert.equal(song.chain.length, source.chain.reduce((n, c) => n + c.bars, 0))
    assert.ok(song.chain.every(c => c.bars === 1 && c.a.length <= 1 && c.d9.length <= 1))
    for (const id of ['a', 'b']) assert.ok(Object.keys(song.tb303[id].patterns).every(n => model.SLOTS.includes(n)))
    for (const name of Object.keys(song.drums.patterns))
      assert.ok(name === 'lift' || /^d[89]\.[A-D][1-8]$/.test(name), source.id + ' ' + name)
    assert.deepEqual(model.studioSong(song), song, source.id + ' changes when opened again')
    assert.deepEqual(song.cues, source.cues)
    assert.deepEqual(song.loop, source.loop)
  }
  // Across a fill, a roll with its riser and a drop; a riser spanning several bars included.
  for (const id of ['01-pit-lane-acid', '09-final-lap', '13-hangar-light']) {
    const source = SONGS.find(s => s.id === id)
    const studio = model.studioSong(source)
    for (const step of [4 * 16, 36 * 16]) {
      const want = from(source, step, bar(source) * 5),
        got = from(studio, step, bar(source) * 5)
      let worst = 0
      for (let i = 0; i < want[0].length; i++) worst = Math.max(worst, Math.abs(want[0][i] - got[0][i]))
      assert.ok(worst < 1e-3, id + ' differs by ' + worst)
    }
  }
})

test('a hostile or damaged song is rejected or repaired, never passed through', () => {
  for (const bad of [null, 0, 'x', [], {}, { format: 'other' }, { format: model.FORMAT, tb303: {}, drums: {} }])
    assert.equal(model.sanitizeSong(bad), null)
  const hostile = JSON.parse(
    `{"format":"${model.FORMAT}","id":"__proto__","name":"${'x'.repeat(500)}","bpm":1e99,"shuffle":-5,"seed":"a",
      "evil":"<script>","base":"constructor",
      "tb303":{"a":{"base":900,"level":"loud","knobs":{"cutoff":1e9,"resonance":50,"waveform":"noise","__proto__":1},
        "patterns":{"__proto__":[{"gate":"note"}],"constructor":[],"A1":[{"gate":"note","note":99,"octave":-9,"accent":"yes"},null,7],
        "A2":[],"A3":"no"}},"b":null},
      "drums":{"kit":{"999.kick":{},"909.kick":{"level":40,"tune":-99,"decay":0,"drive":99},"toString":{}},
        "patterns":{"p":{"909.kick":"xxzz","808.nothing":"x","909.closed":"${'x'.repeat(99)}"},"__proto__":{}}},
      "chain":[{"bars":1e9,"a":["A1","nope","__proto__","constructor"],"d9":["p",5],"rise":99},null,{"bars":999}],
      "automation":[{"target":"a.cutoff","points":[[5,1e9],[0,-1],["x",2]]},{"target":"a.__proto__","points":[[0,1]]},
        {"target":"c.cutoff","points":[[0,1]]},{"target":"a.cutoff","points":[[0,1]]}],
      "cues":{"hold":900,"drop":-4,"peak":"z"},"master":{"gain":900,"drive":900},"mixer":{"a":{"level":99,"solo":"x"}},
      "delay":{"steps":2.7,"feedback":5},"pcf":{"steps":"abc","cutoff":-1}}`,
  )
  const song = model.sanitizeSong(hostile)
  assert.notEqual(song.id, '__proto__')
  assert.equal(song.base, undefined)
  assert.equal(song.evil, undefined)
  assert.equal(song.name.length, model.LIMITS.name)
  assert.equal(song.bpm, 200)
  assert.equal(song.shuffle, 0)
  assert.equal(song.tb303.a.base, 96)
  assert.equal(song.tb303.a.knobs.cutoff, 5000)
  assert.equal(song.tb303.a.knobs.resonance, 1)
  assert.equal(song.tb303.a.knobs.waveform, 'saw')
  assert.deepEqual(Object.keys(song.tb303.a.patterns), ['A1', 'A2', 'A3'])
  assert.deepEqual(song.tb303.a.patterns.A1[0], { gate: 'note', note: 12, octave: -2, accent: false, slide: false })
  assert.deepEqual(song.tb303.a.patterns.A1.slice(1), [{ gate: 'rest' }, { gate: 'rest' }])
  assert.equal(song.tb303.a.patterns.A2.length, 16)
  assert.deepEqual(Object.keys(song.drums.patterns), ['p'])
  assert.deepEqual(song.drums.patterns.p, { '909.kick': 'xx..', '909.closed': 'xxxx' })
  assert.deepEqual(Object.keys(song.drums.kit).toSorted(), ['909.closed', '909.kick'])
  assert.deepEqual(
    [song.drums.kit['909.kick'].level, song.drums.kit['909.kick'].tune, song.drums.kit['909.kick'].decay],
    [1, -12, 0.25],
  )
  assert.ok(model.songLength(song) <= model.LIMITS.bars)
  assert.deepEqual(song.chain[0].a, ['A1'])
  assert.deepEqual(song.chain[0].d9, ['p'])
  assert.equal(song.automation.length, 1)
  assert.deepEqual(song.automation[0].points, [[0, 60], [5, 5000]])
  assert.equal(song.master.gain, 2)
  assert.equal(song.delay.steps, 3)
  assert.equal(song.delay.feedback, 0.9)
  assert.equal(song.pcf.steps, '9372946293729578')
  assert.equal(song.mixer.a.level, 1.5)
  assert.equal(song.mixer.a.solo, false)
  assert.equal({}.polluted, undefined)
  // Whatever survives can be played.
  const out = play(model.studioSong(hostile), 44100)
  assert.ok(out[0].every(Number.isFinite))
  // Sizes are capped before anything is parsed.
  assert.equal(library.importSong('{"a":"' + 'x'.repeat(library.MAX_IMPORT) + '"}'), null)
  assert.equal(library.importSong('{nonsense'), null)
  assert.equal(library.importSong('[]'), null)
})

test('pattern operations: shift, length, transpose, clear and musical randomise', () => {
  const steps = model.emptySteps()
  steps[0] = { gate: 'note', note: 0, octave: 0, accent: true, slide: false }
  steps[15] = { gate: 'note', note: 11, octave: 2, accent: false, slide: true }
  assert.deepEqual(model.shiftSteps(steps, 1)[1], steps[0])
  assert.deepEqual(model.shiftSteps(steps, 1)[0], steps[15])
  assert.deepEqual(model.shiftSteps(model.shiftSteps(steps, 1), -1), steps)
  assert.equal(model.resizeSteps(steps, 5).length, 5)
  assert.equal(model.resizeSteps(steps, 99).length, 16)
  const up = model.transposeSteps(steps, 1)
  assert.deepEqual([up[0].note, up[0].octave], [1, 0])
  assert.deepEqual([up[15].note, up[15].octave], [12, 2], "stays within two octaves")
  assert.deepEqual(model.shiftLanes({ '909.kick': 'x..' }, 1), { '909.kick': '.x.' })
  assert.deepEqual(model.resizeLanes({ '909.kick': 'x..' }, 5), { '909.kick': 'x....' })
  for (const key of ['D minor', 'E phrygian', 'C dorian'])
    for (let seed = 1; seed < 20; seed++) {
      const line = model.randomSteps(seed, key)
      assert.equal(line.length, 16)
      assert.equal(line[0].gate, 'note')
      assert.equal(line[0].note, 0, 'starts on the root')
      for (const step of line) if (step.gate === 'note') assert.ok(model.scaleOf(key).includes(step.note), key)
    }
  assert.deepEqual(model.randomSteps(7, 'D minor'), model.randomSteps(7, 'D minor'))
  const lanes = model.randomLanes(3, '808', 12)
  assert.ok(lanes['808.kick'].startsWith('x') || lanes['808.kick'].startsWith('X'))
  assert.ok(Object.entries(lanes).every(([name, lane]) => name.startsWith('808.') && /^[Xxo.]{12}$/.test(lane)))
})

test('the chain plays bar by bar in order, short patterns start over within the bar', () => {
  const song = model.blankSong()
  model.setPattern(song, 'd9', 'A2', { '909.clap': 'x...' })
  song.chain = [['A1'], ['A2'], []].map(([slot]) => ({ ...model.emptyBar(), d9: slot ? ['d9.' + slot] : [] }))
  song.studio = 1
  const out = play(song, bar(song) * 3)
  const loud = (beat, of) => {
    const at = Math.round((beat * bar(song)) / 4 + of)
    return energy([out[0].subarray(at, at + 1500)])
  }
  // Bar 1 is the kick on the beats, bar 2 a clap every four steps, bar 3 nothing new.
  for (let beat = 0; beat < 8; beat++) assert.ok(loud(beat, 0) > 0.05, 'beat ' + beat)
  assert.ok(loud(9, 2000) < 0.01, 'the third bar is silent')
  // Insert, copy and delete keep the sections inside the song.
  song.cues = { hold: 0, drop: 1, peak: 2 }
  assert.ok(model.insertBar(song, 1, song.chain[0]))
  assert.equal(song.chain.length, 4)
  assert.deepEqual(song.chain[1], song.chain[0])
  assert.ok(model.deleteBar(song, 3) && model.deleteBar(song, 2) && model.deleteBar(song, 1))
  assert.equal(model.deleteBar(song, 0), false, 'a song keeps one bar')
  assert.deepEqual(song.cues, { hold: 0, drop: 0, peak: 0 })
  assert.deepEqual(song.loop, [0, 1])
})

test('pattern mode loops the selected patterns with the knobs of the chosen bar', () => {
  const song = model.studioSong(songFor('polar'))
  const one = model.playable(song, { mode: 'pattern', select: { a: 'A1', b: 'A1', d8: 'A1', d9: 'A2' }, bar: 40 })
  assert.equal(one.chain.length, 1)
  assert.deepEqual(one.chain[0].d9, ['d9.A2'])
  assert.deepEqual(one.automation, [])
  assert.equal(one.tb303.a.knobs.cutoff, model.knobsAt(song, 'a', 40).cutoff)
  assert.notEqual(one.tb303.a.knobs.cutoff, song.tb303.a.knobs.cutoff)
  assert.deepEqual(model.playable(song), song)
})

test('a song without named sections races by the stated rules', () => {
  const song = model.blankSong()
  for (let i = 0; i < 9; i++) model.insertBar(song, 0, song.chain[0])
  const raced = model.raceSong(song)
  assert.deepEqual(raced.cues, { hold: 0, drop: 0, peak: 0 })
  assert.deepEqual(raced.loop, [0, 10])
  assert.ok(raced.drums.patterns.lift['909.ride'])
  assert.equal(song.cues, undefined, 'the saved song is not touched')
})

test('undo and redo walk back through edits, at least fifty of them', () => {
  const doc = { n: 0 }
  const history = model.createHistory(doc)
  assert.equal(history.undo(), null)
  assert.equal(history.commit(doc), false, 'no change, no entry')
  for (let n = 1; n <= 80; n++) history.commit({ n })
  let back
  for (let i = 0; i < 80; i++) back = history.undo()
  assert.equal(back.n, 0)
  assert.equal(history.redo().n, 1)
  history.commit({ n: 500 })
  assert.equal(history.redo(), null, 'a new edit drops the redo branch')
  assert.equal(history.undo().n, 1)
})

test('the library saves, reloads, assigns songs to places and prefers the override', () => {
  const lib = library.emptyLibrary()
  assert.equal(library.songAt(lib, 'harbor'), songFor('harbor'))
  const mine = model.studioSong(songFor('harbor'))
  Object.assign(mine, { id: 'u1', base: songFor('harbor').id, name: 'Mine', bpm: 100 })
  assert.ok(library.putSong(lib, mine))
  const other = model.blankSong('Other')
  other.id = 'u2'
  assert.ok(library.putSong(lib, other))
  lib.race.assign = { harbor: 'mine', lava: 'song:u2' }
  assert.equal(library.songAt(lib, 'harbor').name, 'Mine')
  assert.equal(library.songAt(lib, 'harbor'), library.songAt(lib, 'harbor'), 'the same object until saved again')
  assert.equal(library.songAt(lib, 'lava').name, 'Other')
  assert.equal(library.songAt(lib, 'ice'), songFor('ice'))
  lib.race.override = 'u2'
  assert.equal(library.songAt(lib, 'ice').name, 'Other')

  const loaded = library.readLibrary(JSON.stringify(lib))
  assert.deepEqual(loaded, lib)
  assert.deepEqual(library.readLibrary('{bad'), library.emptyLibrary())
  assert.deepEqual(library.readLibrary(null), library.emptyLibrary())
  const dangling = library.sanitizeLibrary({
    version: 1,
    songs: [mine, mine, 'junk'],
    race: { assign: { harbor: 'song:gone', nowhere: 'mine', ice: 'x' }, override: 'gone', reactive: false },
  })
  assert.equal(dangling.songs.length, 1)
  assert.deepEqual(dangling.race, { assign: {}, override: null, reactive: false })

  library.removeSong(lib, 'u2')
  assert.equal(lib.race.override, null)
  assert.deepEqual(lib.race.assign, { harbor: 'mine' })
  library.removeSong(lib, 'u1')
  assert.deepEqual(lib.race.assign, {})
  for (let i = 0; i < library.MAX_SONGS; i++) library.putSong(lib, { ...other, id: 'n' + i })
  assert.equal(library.putSong(lib, { ...other, id: 'over' }), false)
})

test('a choice made for the menus still wins over the main theme', () => {
  const version = (base, id) => Object.assign(model.studioSong(SONGS.find(s => s.id === base)), { id, base, name: id })
  const lib = library.emptyLibrary()
  assert.equal(library.songAt(lib, 'menu'), songFor('menu'))
  // Saved while Hangar Light had the menus.
  library.putSong(lib, version('13-hangar-light', 'old'))
  lib.race.assign.menu = 'mine'
  assert.equal(library.songAt(lib, 'menu').name, 'old')
  library.putSong(lib, version('15-race-tron', 'new'))
  assert.equal(library.songAt(lib, 'menu').name, 'new')
  library.removeSong(lib, 'new')
  assert.deepEqual(lib.race.assign, { menu: 'mine' })
  lib.race.assign.menu = 'song:old'
  assert.equal(library.songAt(lib, 'menu').name, 'old')
  library.removeSong(lib, 'old')
  assert.deepEqual(lib.race.assign, {})
  assert.equal(library.songAt(lib, 'menu'), songFor('menu'))
})

test('a backup carries the songs, and one without songs still restores', () => {
  const profile = freshProfile()
  const lib = library.emptyLibrary()
  assert.equal(backup(profile, lib), backup(profile), 'an empty library adds nothing')
  assert.equal(restoreMusic(backup(profile)), null)
  for (let i = 0; i < 8; i++) {
    const song = model.studioSong(SONGS[i])
    Object.assign(song, { id: 'u' + i, base: SONGS[i].id })
    library.putSong(lib, song)
  }
  lib.race.assign = { [SONGS[0].slot]: 'mine' }
  const raw = backup(profile, lib)
  assert.ok(raw.length > 65536)
  assert.deepEqual(restore(raw), profile)
  assert.deepEqual(restoreMusic(raw), lib)
  assert.equal(restoreMusic('{bad'), null)
  assert.equal(restoreMusic(raw.replace('venum.profile.1', 'other')), null)
})

test('the deck takes edits while playing, without restarting or clicking', () => {
  const song = model.studioSong(songFor('harbor'))
  const deck = createDeck()
  const block = () => {
    const out = stereo(512)
    deck.render(...out)
    return out[0]
  }
  const run = n => {
    const all = []
    for (let i = 0; i < n; i++) all.push(...block())
    return all
  }
  deck.apply({ type: 'transport', playing: false })
  deck.apply({ type: 'load', song: json(song), loop: [0, 64], seek: 8 })
  assert.ok(run(20).every(x => x === 0), 'stopped is silent')
  assert.equal(deck.position, 0)
  deck.apply({ type: 'audition', name: '909.kick' })
  assert.ok(Math.max(...run(10).map(Math.abs)) > 0.1, 'a drum can be heard while stopped')
  deck.apply({ type: 'audition', name: 'a', note: 3 })
  assert.ok(Math.max(...run(10).map(Math.abs)) > 0.01, 'and a bass note')
  assert.equal(deck.position, 0)

  deck.apply({ type: 'transport', playing: true })
  deck.apply({ type: 'cue', seek: 8 })
  deck.apply({ type: 'meters', on: true, reset: true })
  run(200)
  const reading = deck.readings()
  assert.ok(reading.peak > 0.3 && reading.momentary > -20 && reading.reduction >= 0)
  const before = deck.position
  const edited = json(song)
  edited.tb303.a.knobs.cutoff = 3000
  edited.automation = []
  edited.bpm = 140
  edited.mixer.d9.dist = 0.8
  edited.mixer.d9.delaySend = 0.5
  edited.drums.kit['909.kick'].tune = 4
  deck.apply({ type: 'update', song: edited, loop: [0, 64] })
  const after = run(100)
  assert.ok(deck.position > before && deck.position < before + 30, 'carries on from where it was')
  let jump = 0
  for (let i = 1; i < after.length; i++) jump = Math.max(jump, Math.abs(after[i] - after[i - 1]))
  assert.ok(jump < 0.9, 'no click: ' + jump)
  assert.ok(Math.abs(deck.bpm - 140) < 0.5)

  for (const id of ['a', 'b', 'd8', 'd9']) edited.mixer[id].mute = true
  edited.delay.level = edited.reverb.level = 0
  deck.apply({ type: 'update', song: json(edited) })
  run(400)
  assert.ok(Math.max(...run(100).map(Math.abs)) < 0.03, 'everything muted')
  edited.mixer.a = { ...edited.mixer.a, mute: false, solo: true }
  edited.mixer.d9.mute = false
  deck.apply({ type: 'update', song: json(edited) })
  run(100)
  assert.ok(Math.max(...run(200).map(Math.abs)) > 0.05, 'the soloed bass is heard')
  // The song shortens under the playhead.
  edited.chain = edited.chain.slice(0, 2)
  deck.apply({ type: 'update', song: json(edited), loop: [0, 2] })
  run(50)
  assert.ok(deck.position < 32)
})

test('soloing one drum voice silences the rest', () => {
  const song = model.blankSong()
  model.setPattern(song, 'd9', 'A1', { '909.kick': 'x...x...x...x...', '909.clap': '................' })
  const all = energy(play(song, 44100))
  song.drums.kit['909.clap'].solo = true
  assert.ok(energy(play(song, 44100)) < all / 20)
})

test('the meter reads a known tone as BS.1770 does', () => {
  const meter = createMeter()
  const side = Float32Array.from({ length: 44100 * 4 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 997 * i) / 44100))
  meter.add(side, side)
  const m = meter.read()
  // A 997 Hz sine at -20 dBFS in both channels reads -20 LUFS.
  for (const key of ['momentary', 'short', 'integrated']) assert.ok(Math.abs(m[key] + 20) < 0.2, key + ' ' + m[key])
  assert.ok(Math.abs(m.peak - 0.1) < 0.002 && m.hold === m.peak)
  meter.reset()
  assert.equal(meter.read().integrated, -Infinity)
})

const DEVICE = { 808: 'd8', 909: 'd9' }
const basses = ['a', 'b']

/** Both basses holding a note, and every voice of a drum machine on a step of its own. */
function everything(machine, { kickOnly = false } = {}) {
  const song = model.blankSong()
  for (const id of basses)
    model.setPattern(song, id, 'A1', [{ gate: 'note', note: 0, octave: 0 }, ...Array(15).fill({ gate: 'tie' })])
  song.drums.patterns = {}
  song.drums.kit = {}
  for (const m of MACHINES) {
    if (machine && m !== machine) continue
    const lanes = {}
    INSTRUMENTS.forEach((name, i) => {
      if (!kickOnly || name === 'kick') lanes[m + '.' + name] = ('.'.repeat(i) + 'x').padEnd(16, '.')
    })
    model.setPattern(song, DEVICE[m], 'A1', lanes)
  }
  return song
}
const without = (song, name) => {
  const out = json(song)
  for (const lanes of Object.values(out.drums.patterns)) delete lanes[name]
  delete out.drums.kit[name]
  return out
}
const apart = (x, y) => {
  let worst = 0
  for (const c of [0, 1]) for (let i = 0; i < x[c].length; i++) worst = Math.max(worst, Math.abs(x[c][i] - y[c][i]))
  return worst
}
const oneBar = song => play(song, bar(song))

test('a muted voice, any of twelve on either machine, sounds exactly as if it were not there', () => {
  for (const machine of MACHINES) {
    const song = everything(machine)
    const all = oneBar(song)
    for (const instrument of INSTRUMENTS) {
      const name = machine + '.' + instrument
      const muted = json(song)
      muted.drums.kit[name].mute = true
      const got = oneBar(muted)
      assert.ok(apart(got, all) > 0.001, name + ' was not heard to begin with')
      assert.equal(apart(got, oneBar(without(song, name))), 0, name + ' still has an effect when muted')
    }
  }
})

test('a soloed voice plays alone, also while its machine is soloed', () => {
  for (const machine of MACHINES)
    for (const instrument of INSTRUMENTS) {
      const name = machine + '.' + instrument
      const song = everything(machine)
      const alone = json(song)
      for (const id of basses) alone.mixer[id].mute = true
      for (const other of Object.keys(song.drums.kit))
        if (other !== name) for (const lanes of Object.values(alone.drums.patterns)) delete lanes[other]
      const want = oneBar(alone)
      assert.ok(energy(want) > 0.001, name)
      song.drums.kit[name].solo = true
      assert.ok(apart(oneBar(song), want) < 1e-6, name + ' solo')
      song.mixer[DEVICE[machine]].solo = true
      assert.ok(apart(oneBar(song), want) < 1e-6, name + ' solo under channel solo')
    }
})

test('every voice knob changes what is playing, on both machines', () => {
  const to = { level: 0.9, pan: 0.9, tune: 7, decay: 2.5, send: 0.9, drive: 5 }
  for (const machine of MACHINES)
    for (const instrument of INSTRUMENTS) {
      const name = machine + '.' + instrument
      const song = everything(machine)
      for (const id of basses) song.mixer[id].mute = true
      for (const other of Object.keys(song.drums.kit))
        if (other !== name) song.drums.kit[other].mute = true
      const knobs = ['level', 'pan', 'tune', 'decay', 'send', ...(instrument === 'kick' ? ['drive'] : [])]
      const after = settings => {
        const rack = createRack(json(song))
        const edited = json(song)
        Object.assign(edited.drums.kit[name], settings)
        rack.update(edited)
        const out = stereo(bar(song))
        rack.process(...out)
        return out
      }
      const before = after({})
      for (const knob of knobs) {
        // Cowbell and clave have nothing for some knobs to move.
        if (instrument === 'cowbell' && (knob === 'tune' || knob === 'decay')) continue
        assert.ok(apart(after({ [knob]: to[knob] }), before) > 0.001, name + ' ' + knob)
      }
    }
})

test('mute and solo on each of the four channels', () => {
  const song = everything()
  const silence = (from, id) => {
    const out = json(from)
    if (basses.includes(id)) out.tb303[id].patterns.A1 = model.emptySteps()
    else delete out.drums.patterns[id + '.A1']
    return out
  }
  const all = oneBar(song)
  for (const id of model.DEVICES) {
    const muted = json(song)
    muted.mixer[id].mute = true
    const got = oneBar(muted)
    assert.ok(apart(got, all) > 0.01, id)
    assert.ok(apart(got, oneBar(silence(song, id))) < 1e-4, id + ' still has an effect when muted')
    const solo = json(song)
    solo.mixer[id].solo = true
    const want = model.DEVICES.filter(other => other !== id).reduce(silence, song)
    assert.ok(apart(oneBar(solo), oneBar(want)) < 1e-4, id + ' is not alone when soloed')
  }
})

test('a kick nobody hears ducks nothing, and the sub plays on', () => {
  for (const machine of MACHINES) {
    const song = everything(machine, { kickOnly: true })
    const name = machine + '.kick'
    const none = oneBar(without(song, name))
    assert.ok(energy(none) > 0.05, 'the basses and sub are still there')
    assert.ok(apart(oneBar(song), none) > 0.05)
    for (const silent of [
      s => (s.drums.kit[name].mute = true),
      s => (s.drums.kit[name].level = 0),
      s => (s.mixer[DEVICE[machine]].mute = true),
      s => (s.mixer[DEVICE[machine]].level = 0),
    ]) {
      const quiet = json(song)
      silent(quiet)
      assert.equal(apart(oneBar(quiet), none), 0, machine + ' ' + silent)
    }
    const elsewhere = json(song)
    elsewhere.mixer.a.solo = true
    const alone = without(song, name)
    alone.mixer.a.solo = true
    assert.equal(apart(oneBar(elsewhere), oneBar(alone)), 0, 'soloed away')
  }
})

test('a muted closed hat leaves the open hat ringing', () => {
  for (const machine of MACHINES) {
    const song = model.blankSong()
    song.drums.patterns = {}
    model.setPattern(song, DEVICE[machine], 'A1', {
      [machine + '.open']: 'x'.padEnd(16, '.'),
      [machine + '.closed']: '.x'.padEnd(16, '.'),
    })
    const open = oneBar(without(song, machine + '.closed'))
    assert.ok(apart(oneBar(song), open) > 0.01, 'the closed hat chokes it')
    song.drums.kit[machine + '.closed'].mute = true
    assert.equal(apart(oneBar(song), open), 0)
  }
})

test('mute holds through stop, start and edits; Hear is heard all the same', () => {
  for (const machine of MACHINES) {
    const song = everything(machine, { kickOnly: true })
    for (const id of basses) song.mixer[id].mute = true
    const name = machine + '.kick'
    const deck = createDeck()
    const loudest = n => {
      let top = 0
      for (let i = 0; i < n; i++) {
        const out = stereo(512)
        deck.render(...out)
        for (const x of out[0]) top = Math.max(top, Math.abs(x))
      }
      return top
    }
    deck.apply({ type: 'load', song: json(song), loop: [0, 1] })
    assert.ok(loudest(200) > 0.1)
    deck.apply({ type: 'transport', playing: false })
    loudest(100)
    song.drums.kit[name].mute = true
    deck.apply({ type: 'update', song: json(song) })
    deck.apply({ type: 'transport', playing: true })
    loudest(20)
    assert.ok(loudest(400) < 0.001, name + ' after stop and start')
    deck.apply({ type: 'transport', playing: false })
    loudest(100)
    for (const silenced of [
      () => {},
      () => (song.mixer[DEVICE[machine]].mute = true),
      () => (song.mixer.a = { ...song.mixer.a, mute: false, solo: true }),
    ]) {
      silenced()
      deck.apply({ type: 'update', song: json(song) })
      loudest(100)
      deck.apply({ type: 'audition', name, through: true })
      assert.ok(loudest(20) > 0.1, name + ' Hear')
      loudest(100)
      deck.apply({ type: 'audition', name })
      assert.ok(loudest(20) < 0.001, name + ' a plain audition stays muted')
    }
  }
})

test('songs saved and exported under the earlier name still load, and are written anew', () => {
  const old = 'vebirth-33ate/1'
  const song = model.studioSong(songFor('harbor'))
  Object.assign(song, { id: 'u1', name: 'Race-tron', format: old })
  const saved = JSON.stringify(song)

  const lib = library.readLibrary(
    JSON.stringify({ version: 1, songs: [song], race: { assign: { harbor: 'song:u1' }, override: 'u1' } }),
  )
  assert.equal(lib.songs[0].name, 'Race-tron')
  assert.equal(lib.songs[0].format, model.FORMAT)
  assert.equal(library.songAt(lib, 'harbor').name, 'Race-tron')

  const imported = library.importSong(saved)
  assert.equal(imported.name, 'Race-tron')
  assert.equal(imported.format, 'kent-338/1')
  assert.deepEqual(imported.chain, song.chain)

  // The draft compares the song in hand with what was last saved, as text.
  assert.equal(model.upgradeSnapshot(saved), JSON.stringify(model.studioSong(JSON.parse(saved))))
  assert.equal(model.upgradeSnapshot(''), '')
  const current = JSON.stringify(imported)
  assert.equal(model.upgradeSnapshot(current), current)
})

// A player's own song, exported under the earlier name; the file is kept byte for byte.
const raceTron = readFileSync(new URL('./fixtures/race-tron.vebirth.json', import.meta.url), 'utf8')

test('a real exported song imports, round-trips and renders cleanly', () => {
  const original = JSON.parse(raceTron)
  const song = library.importSong(raceTron)
  assert.equal(song.name, 'Race-Tron')
  assert.equal(song.bpm, 120)
  assert.equal(song.key, 'D minor')
  assert.equal(song.chain.length, 21)
  assert.deepEqual(song.loop, [0, 21])
  assert.deepEqual(song, { ...original, format: model.FORMAT }, 'nothing is lost')
  assert.deepEqual(library.importSong(JSON.stringify(song)), song, 'and it exports and imports again')
  assert.equal(model.upgradeSnapshot(JSON.stringify(original)), JSON.stringify(model.studioSong(original)))
  const { audio } = renderLoop(song)
  for (const channel of audio) assert.ok(channel.every(x => Number.isFinite(x) && Math.abs(x) <= 1))
  assert.ok(energy(audio) > 0.05)
})

test('what the real song relies on behaves', () => {
  const song = library.importSong(raceTron)
  const at = (change, step = 8 * 16, bars = 2) => {
    const edited = json(song)
    change(edited)
    return from(edited, step, bar(song) * bars)
  }
  const plain = at(() => {})
  // Drum 9 keeps 87% drive with the switch off: none of it sounds.
  assert.equal(song.mixer.d9.distOn, false)
  assert.equal(apart(at(s => (s.mixer.d9.dist = 0)), plain), 0)
  assert.ok(apart(at(s => (s.mixer.d9.distOn = true)), plain) > 0.01)
  assert.ok(apart(at(s => (s.mixer.d9.delaySend = 0)), plain) > 0.01, 'the delay send is heard')
  assert.ok(apart(at(s => (s.drums.kit['909.kick'].send = 0)), plain) > 0.001, 'the kick reverb is heard')
  assert.ok(apart(at(s => (s.drums.patterns['d8.A1']['808.closed'] = 'x..xx.x..xx.....')), plain) > 0.001, 'X')

  // Bars 1 to 3 name no drum pattern.
  const rack = createRack(json(song))
  const out = stereo(bar(song) * 3)
  const stems = Object.fromEntries(STEMS.map(name => [name, stereo(bar(song) * 3)]))
  rack.process(...out, out[0].length, stems)
  for (const name of ['kick', 'drums']) assert.ok(stems[name][0].every(x => x === 0), name)

  // Both machines play a kick here, so muting Drum 8's leaves Drum 9's on the same beats.
  const muted = at(s => (s.drums.kit['808.kick'].mute = true))
  const none = at(s => {
    for (const lanes of Object.values(s.drums.patterns)) delete lanes['808.kick']
    delete s.drums.kit['808.kick']
  })
  assert.equal(apart(muted, none), 0, 'the 808 kick is wholly gone')
  const both = at(s => (s.drums.kit['808.kick'].mute = s.drums.kit['909.kick'].mute = true))
  assert.ok(apart(muted, both) > 0.1, 'the 909 kick plays on')
})

test('a trace of shuffle moves odd steps by the same two samples at most', () => {
  const onsets = shuffle => {
    const song = model.blankSong()
    song.shuffle = shuffle
    model.setPattern(song, 'd9', 'A1', { '909.clave': '.x'.repeat(8) })
    const rack = createRack(song)
    const out = stereo(bar(song) * 4)
    const stems = Object.fromEntries(STEMS.map(name => [name, stereo(out[0].length)]))
    rack.process(...out, out[0].length, stems)
    const found = []
    let quiet = 1000
    stems.drums[0].forEach((x, i) => {
      if (Math.abs(x) > 1e-4) {
        if (quiet > 500) found.push(i)
        quiet = 0
      } else quiet++
    })
    return found
  }
  const straight = onsets(0),
    swung = onsets(library.importSong(raceTron).shuffle)
  assert.equal(straight.length, 32)
  assert.equal(swung.length, 32)
  const late = swung.map((at, i) => at - straight[i])
  assert.ok(late.every(n => n >= 0 && n <= 2), late.join())
})
