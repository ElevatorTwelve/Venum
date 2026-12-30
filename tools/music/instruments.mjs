// Measurements of the instruments themselves, to hold against how the hardware behaves.
import { RATE, toDb, samples } from '../../src/music/dsp.mjs'
import { diodeLadder, createVoice, OVER } from '../../src/music/tb303.mjs'
import { drumSound, KICK808, KICK909 } from '../../src/music/drums.mjs'
import { fft, spectrum } from './analyze.mjs'

/** Small-signal response of the filter: resonance frequency, height and roll-off. */
export function filterResponse(cutoff, knob) {
  const filter = diodeLadder(RATE * OVER)
  filter.set(cutoff, Math.min(0.96, knob * 1.08))
  const size = 1 << 17
  const re = new Float64Array(size),
    im = new Float64Array(size)
  for (let i = 0; i < size; i++) re[i] = filter.run(i ? 0 : 0.001) / 0.001
  fft(re, im)
  const bin = (RATE * OVER) / size
  const mag = f => toDb(Math.hypot(re[Math.round(f / bin)], im[Math.round(f / bin)]))
  let peak = cutoff / 2
  for (let f = cutoff / 2; f <= cutoff * 2; f += bin) if (mag(f) > mag(peak)) peak = f
  return {
    cutoff,
    knob,
    peakHz: knob ? Math.round(peak) : null,
    atCutoff: mag(cutoff),
    height: knob ? mag(peak) - mag(cutoff / 4) : null,
    slope: mag(cutoff * 4) - mag(cutoff * 8),
  }
}

const settings = over => ({ cutoff: 500, resonance: 0.75, envMod: 0.5, decay: 0.4, accent: 0.75, dist: 0, ...over })

// Drive a voice from a list of timed notes, recording its internal pitch, cutoff and envelope.
function play(notes, seconds, over, wave) {
  const trace = []
  const synth = createVoice({ ...settings(over), waveform: wave })
  const audio = new Float32Array(samples(seconds))
  const events = [...notes].sort((a, b) => a.at - b.at)
  let at = 0
  for (const event of events) {
    synth.process(audio, at, event.at, p => trace.push(p))
    at = event.at
    synth.noteOn(event.note, event.gate, { accented: event.accent, slide: event.slide })
  }
  synth.process(audio, at, audio.length, p => trace.push(p))
  return { audio, trace }
}

export function sequencer() {
  const second = samples(1)
  const note = (at, midi, extra) => ({ at, gate: samples(0.4), note: midi, slide: false, accent: false, ...extra })

  const slid = play([note(0, 33, { gate: samples(0.6) }), note(samples(0.5), 45, { slide: true })], 1)
  const reached = slid.trace.find(p => p.at >= samples(0.5) && p.pitch >= 33 + 12 * 0.9)
  const slideMs = ((reached.at - samples(0.5)) / RATE) * 1000
  const retriggered = slid.trace.some(p => p.at > samples(0.5) && p.env > 0.9)

  const decayMs = (decay, accent) => {
    const { trace } = play([note(0, 33, { gate: second * 3, accent })], 3, { decay })
    return (trace.find(p => p.env < Math.exp(-1)).at / RATE) * 1000
  }
  const level = accent => {
    const { audio } = play([note(0, 45, { gate: samples(0.12), accent })], 0.3)
    let peak = 0,
      sum = 0
    for (const x of audio) (peak = Math.max(peak, Math.abs(x))), (sum += x * x)
    return [toDb(peak), toDb(Math.sqrt(sum / audio.length))]
  }
  const plain = level(false),
    loud = level(true)

  const run = [0, 1, 2, 3].map(i => note(i * samples(0.117), 33, { gate: samples(0.08), accent: true }))
  const { trace } = play(run, 0.5)
  const climb = run.map((e, i) =>
    Math.round(Math.max(...trace.filter(p => p.at >= e.at && p.at < e.at + samples(0.117)).map(p => p.cutoff))),
  )
  return {
    slideMs,
    retriggered,
    decayShort: decayMs(0.2, false),
    decayLong: decayMs(2, false),
    decayAccent: decayMs(2, true),
    accentPeakDb: loud[0] - plain[0],
    accentRmsDb: loud[1] - plain[1],
    climb,
  }
}

/** Frequency of a kick over time, from the spacing of its zero crossings. */
export function kickSweep(machine) {
  // Without the click, whose noise would add crossings of its own.
  const base = machine === '808' ? KICK808 : KICK909
  const click = base.click
  base.click = 0
  const x = drumSound(machine, 'kick')
  base.click = click
  const crossings = []
  for (let i = 1; i < x.length; i++)
    if (x[i - 1] < 0 !== x[i] < 0) crossings.push((i - 1 + x[i - 1] / (x[i - 1] - x[i])) / RATE)
  const half = crossings.map((t, i) => ({ t: (t + (crossings[i - 1] ?? 0)) / 2, f: 0.5 / (t - (crossings[i - 1] ?? 0)) }))
  const at = time => Math.round(half.reduce((a, b) => (Math.abs(b.t - time) < Math.abs(a.t - time) ? b : a)).f)
  let energy = 0
  for (const v of x) energy += v * v
  let sum = 0,
    end = 0
  while (sum < energy * 0.99) sum += x[end] * x[end++]
  return { first: at(0.003), ms20: at(0.02), ms50: at(0.05), ms120: at(0.12), tailMs: (end / RATE) * 1000 }
}

export function hats(machine) {
  const look = x => {
    const { power, bin } = spectrum(x, 1024)
    let high = 0,
      all = 0
    power.forEach((p, i) => {
      all += p
      if (i * bin >= 6000) high += p
    })
    let peak = 0
    for (const v of x) peak = Math.max(peak, Math.abs(v))
    let last = 0
    for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > peak * 0.1) last = i
    return { above6k: (100 * high) / all, ms: (last / RATE) * 1000 }
  }
  return { closed: look(drumSound(machine, 'closed')), open: look(drumSound(machine, 'open')) }
}

