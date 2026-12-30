// TR-909 and TR-808 style drum voices, synthesized. Each returns a mono Float32Array.
import { RATE, TAU, samples, biquad, randomSource } from './dsp.mjs'

export const MACHINES = ['808', '909']
export const INSTRUMENTS = ['kick', 'snare', 'clap', 'closed', 'open', 'ride', 'crash', 'rim', 'clave', 'low', 'high', 'cowbell']

const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800]

function build(seconds, fn) {
  const out = new Float32Array(samples(seconds))
  const fade = Math.min(out.length / 4, samples(0.008))
  for (let i = 0; i < out.length; i++) out[i] = fn(i / RATE, i) * Math.min(1, (out.length - i) / fade)
  return out
}

/** Swept sine: the body of both kicks and the toms. */
function drum(seconds, { from, to, sweep, decay, hold = 0, drive = 1, click = 0, seed = 1 }) {
  const random = randomSource(seed)
  const norm = Math.tanh(drive)
  let phase = 0
  return build(seconds, t => {
    phase += (to + (from - to) * Math.exp(-t / sweep)) / RATE
    const env = Math.min(1, t / 0.0008) * Math.exp(-Math.max(0, t - hold) / decay)
    const tick = (random() * 2 - 1) * Math.exp(-t / 0.0018) * click
    return Math.tanh(Math.sin(TAU * phase) * env * drive) / norm + tick
  })
}

export const KICK909 = { from: 215, to: 49, sweep: 0.016, hold: 0.03, decay: 0.12, drive: 2.2, click: 0.35 }
export const KICK808 = { from: 130, to: 47, sweep: 0.007, hold: 0.02, decay: 0.24, drive: 1.3, click: 0.12 }

/** Square cluster plus noise: hats and cymbals. */
function metal(seed, seconds, { decay, scale, low, high, noise }) {
  const random = randomSource(seed)
  const phase = METAL.map(() => random())
  const band = biquad('bandpass', low, 0.9)
  const cut = [biquad('highpass', high, 0.8), biquad('highpass', high, 0.8)]
  return build(seconds, t => {
    let sum = 0
    for (let k = 0; k < METAL.length; k++) {
      phase[k] = (phase[k] + (METAL[k] * scale) / RATE) % 1
      sum += phase[k] < 0.5 ? 1 : -1
    }
    const x = (sum / 6) * (1 - noise) + (random() * 2 - 1) * noise
    const env = Math.min(1, t / 0.0006) * Math.exp(-t / decay)
    return cut[1](cut[0](band(x) * 2 + x * 0.6)) * env
  })
}

function snare(seed, { tones, decay, tail, cut, snap }) {
  const random = randomSource(seed)
  const high = biquad('highpass', cut, 0.7)
  const low = biquad('lowpass', 9000, 0.7)
  return build(0.35, t => {
    const bend = 1 + 0.6 * Math.exp(-t / 0.008)
    const body = tones.reduce((s, f) => s + Math.sin(TAU * f * bend * t), 0) * Math.exp(-t / decay) * 0.45
    const wires = low(high(random() * 2 - 1)) * Math.exp(-t / tail) * snap
    return Math.tanh((body + wires) * 1.5) * Math.min(1, t / 0.0005)
  })
}

function clap(seed, { tone, tail }) {
  const random = randomSource(seed)
  const band = biquad('bandpass', tone, 1.4)
  return build(0.4, t => {
    const hands = t < 0.03 ? Math.exp(-(t % 0.01) / 0.0035) : Math.exp(-(t - 0.03) / tail)
    return Math.tanh(band(random() * 2 - 1) * hands * 3.2)
  })
}

const tone = (seconds, freqs, decay) =>
  build(seconds, t => freqs.reduce((s, f) => s + Math.sin(TAU * f * t), 0) * Math.exp(-t / decay) * 0.6)

function cowbell() {
  const band = biquad('bandpass', 850, 2)
  let a = 0,
    b = 0
  return build(0.3, t => {
    a = (a + 540 / RATE) % 1
    b = (b + 800 / RATE) % 1
    const x = (a < 0.5 ? 1 : -1) + (b < 0.5 ? 1 : -1)
    return Math.tanh(band(x) * (0.5 * Math.exp(-t / 0.012) + 0.5 * Math.exp(-t / 0.09)) * 1.5)
  })
}

/**
 * One sound as a mono buffer. tune is in semitones, decay multiplies the decay time and drive
 * (kick only) sets the overdrive: the front-panel knobs.
 */
export function drumSound(machine, name, { tune = 0, decay = 1, drive } = {}) {
  const old = machine === '808'
  const f = 2 ** (tune / 12)
  switch (name) {
    case 'kick': {
      const base = old ? KICK808 : KICK909
      return drum(old ? 0.6 : 0.5, {
        ...base,
        from: base.from * f,
        to: base.to * f,
        decay: base.decay * decay,
        drive: drive ?? base.drive,
      })
    }
    case 'snare':
      return old
        ? snare(81, { tones: [180 * f, 330 * f], decay: 0.06 * decay, tail: 0.07 * decay, cut: 1800, snap: 0.55 })
        : snare(91, { tones: [185 * f, 332 * f], decay: 0.075 * decay, tail: 0.11 * decay, cut: 1100, snap: 0.75 })
    case 'clap':
      return old ? clap(82, { tone: 1000 * f, tail: 0.07 * decay }) : clap(92, { tone: 1150 * f, tail: 0.095 * decay })
    case 'closed':
      return old
        ? metal(83, 0.16 * Math.max(1, decay), { decay: 0.028 * decay, scale: f, low: 10000, high: 7200, noise: 0.1 })
        : metal(93, 0.2 * Math.max(1, decay), { decay: 0.034 * decay, scale: 1.55 * f, low: 9500, high: 6800, noise: 0.55 })
    case 'open':
      return old
        ? metal(84, 0.55 * Math.max(1, decay), { decay: 0.16 * decay, scale: f, low: 10000, high: 6800, noise: 0.1 })
        : metal(94, 0.6 * Math.max(1, decay), { decay: 0.19 * decay, scale: 1.55 * f, low: 9000, high: 6000, noise: 0.55 })
    case 'ride':
      return old
        ? metal(85, 1.1, { decay: 0.35 * decay, scale: 1.8 * f, low: 6000, high: 3500, noise: 0.15 })
        : metal(95, 1.2, { decay: 0.4 * decay, scale: 2.2 * f, low: 5600, high: 3800, noise: 0.25 })
    case 'crash':
      return old
        ? metal(86, 2.2, { decay: 0.6 * decay, scale: 2.3 * f, low: 7000, high: 3000, noise: 0.5 })
        : metal(96, 2.5, { decay: 0.7 * decay, scale: 2.7 * f, low: 8000, high: 3200, noise: 0.65 })
    case 'rim':
      return tone(0.07, old ? [1667 * f, 455 * f] : [1750 * f, 420 * f], (old ? 0.007 : 0.008) * decay)
    case 'clave':
      return tone(0.09, [2500 * f], 0.018 * decay)
    case 'low':
    case 'high': {
      const pitch = (name === 'low' ? (old ? 95 : 100) : old ? 190 : 200) * f
      return drum(0.3, { from: pitch * 1.7, to: pitch, sweep: 0.02, decay: 0.09 * decay, drive: 1.4, seed: old ? 87 : 97 })
    }
    case 'cowbell':
      return cowbell()
  }
  throw new Error('Unknown drum: ' + machine + '.' + name)
}
