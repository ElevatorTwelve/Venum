import test from 'node:test'
import assert from 'node:assert/strict'
import { Sound, VOICES } from '../src/audio.ts'
import { songFor } from '../src/music/songs.mjs'
import { ROUTES } from '../src/race/routes.ts'
import { Race, STEP } from '../src/race/race.ts'
import { idle } from '../src/race/pilot.ts'

// Just enough WebAudio to record what gets scheduled.
let sources = []
let audio
const finite = (...values) => assert.ok(values.every(Number.isFinite), 'bad AudioParam value: ' + values)
class Param {
  set value(v) {
    finite(v)
    this.current = v
  }
  get value() {
    return this.current ?? 0
  }
  setValueAtTime(v, t) {
    finite(v, t)
  }
  linearRampToValueAtTime(v, t) {
    finite(v, t)
  }
  exponentialRampToValueAtTime(v, t) {
    finite(v, t)
    assert.ok(v > 0, 'exponential ramp to ' + v)
  }
  setTargetAtTime(v, t, constant) {
    finite(v, t, constant)
    this.target = v
  }
}
class Node {
  gain = new Param()
  frequency = new Param()
  detune = new Param()
  Q = new Param()
  pan = new Param()
  threshold = new Param()
  ratio = new Param()
  connect(dest) {
    assert.ok(dest instanceof Node)
    return dest
  }
  disconnect() {}
}
class Source extends Node {
  start(time = audio.currentTime) {
    finite(time)
    this.from = time
    sources.push(this)
  }
  stop(time) {
    finite(time)
    assert.ok(time > this.from)
    this.to = time
  }
}
class Context {
  currentTime = 0
  sampleRate = 8000
  destination = new Node()
  constructor() {
    audio = this
  }
  createGain = () => new Node()
  createBiquadFilter = () => new Node()
  createStereoPanner = () => new Node()
  createWaveShaper = () => new Node()
  createDynamicsCompressor = () => new Node()
  createOscillator = () => new Source()
  createBufferSource = () => new Source()
  createBuffer = (_, length) => ({ getChannelData: () => new Float32Array(length) })
  audioWorklet = { addModule: async () => {} }
}

// What the game tells the soundtrack.
let sent = []
class Worklet extends Node {
  port = { postMessage: message => sent.push(message) }
}

const config = {
  track: 0,
  reverse: false,
  laps: 2,
  difficulty: 1,
  seed: 42,
  hull: 0,
  paint: 0,
  levels: [0, 0, 0, 0],
}

function rig() {
  globalThis.AudioContext = Context
  globalThis.AudioWorkletNode = Worklet
  globalThis.__RACK_WORKLET__ = ''
  globalThis.window = { AudioContext: Context }
  globalThis.document = { hidden: false }
  sources = []
  sent = []
  const sound = new Sound({ music: 100, effects: 100, muted: false })
  sound.unlock()
  const persistent = sources.length
  const run = (seconds, race = null) => {
    for (let t = 0; t < seconds; t += 0.06) {
      audio.currentTime += 0.06
      sound.drive(race)
    }
  }
  // The messages since the last call, once the worklet module has loaded.
  const heard = async () => (await new Promise(setImmediate), sent.splice(0))
  return { sound, run, heard, transient: () => sources.slice(persistent) }
}

function peak(list) {
  const edges = list.flatMap(s => [
    [s.from, 1],
    [s.to, -1],
  ])
  let live = 0,
    most = 0
  for (const [, change] of edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]))
    most = Math.max(most, (live += change))
  return most
}

test('the soundtrack follows the menus, the grid, GO, the last lap, pause and results', async () => {
  const { sound, run, heard } = rig()
  const loads = list => list.filter(m => m.type === 'load')
  const cues = list => list.filter(m => m.type === 'cue')
  const mood = list =>
    Object.fromEntries(list.filter(m => m.path?.startsWith('perform.')).map(m => [m.path.slice(8), m.value]))
  sound.menu()
  let got = await heard()
  assert.deepEqual(
    loads(got).map(m => m.song.slot),
    ['menu'],
  )

  const race = new Race(config)
  const song = songFor('harbor')
  run(1, race)
  got = await heard()
  assert.deepEqual(
    loads(got).map(m => [m.song.slot, m.loop, m.seek]),
    [['harbor', [4, 8], 0]],
  )
  run(1, race)
  assert.deepEqual(await heard(), [], 'the grid repeats its cue')

  race.time = 0.1
  run(0.1, race)
  got = await heard()
  assert.deepEqual(cues(got), [{ type: 'cue', loop: song.loop, seek: song.cues.drop }])

  race.player.boosting = true
  run(0.1, race)
  assert.ok(mood(await heard()).cutoff > 1, 'boost does not open the filter')
  race.player.boosting = false
  race.player.wrecked = 1
  run(0.1, race)
  got = await heard()
  assert.ok(mood(got).lowpass < 1000 && mood(got).level < 1, 'a wreck does not dip')
  race.player.wrecked = 0

  race.player.laps.push(30)
  run(0.5, race)
  got = await heard()
  assert.deepEqual(cues(got), [{ type: 'cue', jump: song.cues.peak }])
  assert.equal(mood(got).lift, 1)

  sound.drive(null)
  sound.pause()
  got = await heard()
  assert.ok(mood(got).lowpass < 1000 && !loads(got).length, 'pause changes the song')
  run(0.1, race)
  assert.equal(mood(await heard()).lowpass, 20000)

  // The same circuit again starts from the top without loading the song twice.
  run(0.1, new Race(config))
  got = await heard()
  assert.deepEqual([loads(got), cues(got)], [[], [{ type: 'cue', loop: [4, 8], seek: 0 }]])
  assert.equal(mood(got).lift, 0)

  sound.results()
  assert.deepEqual(
    loads(await heard()).map(m => m.song.slot),
    ['results'],
  )
  sound.menu()
  sound.menu()
  assert.deepEqual(
    loads(await heard()).map(m => m.song.slot),
    ['menu'],
  )
  sound.setOptions({ music: 100, effects: 100, muted: true })
  sound.setOptions({ music: 100, effects: 100, muted: false })
  assert.deepEqual(await heard(), [
    { type: 'run', on: false },
    { type: 'run', on: true },
  ])
})

test('every race event, rival bursts, drift and the hull alarm stay bounded', () => {
  const { sound, run, transient } = rig()
  const race = new Race({ ...config, track: ROUTES.length - 1 })
  for (let i = 0; i < 4 / STEP; i++) race.step({ ...idle(), throttle: 1 })
  sound.setOptions({ music: 0, effects: 100, muted: false })
  Object.assign(race.player, { integrity: 10, drifting: -1, speed: 100 })
  run(1.5, race)
  assert.ok(transient().length >= 2, 'no hull alarm')
  const kinds = `rail bump boost cell bolt nova hit guard block lap finish recover empty lock start tick
    launch fall crash wreck drift air land repair power credit expire beam gun tag mine blast goo life retire`
  for (const kind of kinds.split(/\s+/)) {
    run(2, race)
    const before = transient().length
    sound.event({ kind, from: 0, to: 0, value: 1 })
    assert.ok(transient().length > before, kind + ' is silent')
  }
  run(3, race)
  let before = transient().length
  for (let i = 0; i < 100; i++) sound.event({ kind: 'gun', from: 0, to: -1, value: 0 })
  assert.equal(transient().length - before, 2)
  run(3, race)
  const rival = race.pilots[1]
  rival.distance = race.player.distance + 10
  rival.lane = race.player.lane
  before = transient().length
  sound.event({ kind: 'wreck', from: 1, to: 1, value: 0 })
  assert.ok(transient().length > before, 'a nearby rival is silent')
  run(3, race)
  rival.distance = race.player.distance + 200
  before = transient().length
  sound.event({ kind: 'wreck', from: 1, to: 1, value: 0 })
  assert.equal(transient().filter(s => s.from >= audio.currentTime).length, 0)
  for (let i = 0; i < 200; i++) sound.event({ kind: 'nova', from: 0, to: 0, value: 0 })
  const played = transient()
  assert.ok(played.every(s => s.to > s.from))
  assert.ok(peak(played) <= VOICES, 'peaked at ' + peak(played))
})
