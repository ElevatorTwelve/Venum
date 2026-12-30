// A TB-303 style voice: one band-limited oscillator, a diode-ladder low-pass, the accent circuit,
// slide, and the ReBirth "DIST" overdrive. The filter and distortion run at 4x the output rate.
import { RATE, TAU, hz, pulse, saw, smooth, biquad } from './dsp.mjs'

export const OVER = 4
const TICK = 16 // oversampled samples between coefficient updates

export const SLIDE_TAU = 0.026 // 90% of a slide in 60 ms
export const ACCENT_DECAY = 0.2
const FEEDBACK_HP = 60 // Hz. Keeps the bass when resonance is high.

// Complex response of the linear ladder at w, with its pole frequency set to 1.
function ladder(w) {
  const mul = ([a, b], [c, d]) => [a * c - b * d, a * d + b * c]
  const div = ([a, b], [c, d]) => [(a * c + b * d) / (c * c + d * d), (b * c - a * d) / (c * c + d * d)]
  const r4 = div([1, 0], [2, w])
  const r3 = div([1, 0], [2 - r4[0], w - r4[1]])
  const r2 = div([1, 0], [2 - r3[0], w - r3[1]])
  const r1 = div([2, 0], [2 - 2 * r2[0], w - 2 * r2[1]])
  return mul(mul(mul(r1, r2), r3), r4)
}

// Where the ladder's phase reaches -180 degrees: the resonance sits there.
export const PEAK = (() => {
  let lo = 0.2,
    hi = 6
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    const [re, im] = ladder(mid)
    if (im < 0 || re > 0) lo = mid
    else hi = mid
  }
  return { w: lo, limit: 1 / Math.hypot(...ladder(lo)) }
})()

/** The diode ladder, solved without a delay in its loop (trapezoidal integrators). */
export function diodeLadder(rate = RATE * OVER) {
  let s1 = 0,
    s2 = 0,
    s3 = 0,
    s4 = 0,
    sf = 0
  let g = 0,
    k = 0,
    b1, b2, b3, b4, d1, d2, d3, d4, gain
  const h = Math.tan((Math.PI * FEEDBACK_HP) / rate)
  const hp = h / (1 + h)
  return {
    set(cutoff, resonance) {
      g = Math.tan((Math.PI * Math.min(cutoff, rate * 0.2)) / rate) / PEAK.w
      k = resonance * PEAK.limit
      d4 = 1 + 2 * g
      b4 = g / d4
      d3 = 1 + 2 * g - g * b4
      b3 = g / d3
      d2 = 1 + 2 * g - g * b3
      b2 = g / d2
      d1 = 1 + 2 * g - 2 * g * b2
      b1 = (2 * g) / d1
      gain = b1 * b2 * b3 * b4
    },
    run(x) {
      const a4 = s4 / d4
      const a3 = (s3 + g * a4) / d3
      const a2 = (s2 + g * a3) / d2
      const a1 = (s1 + 2 * g * a2) / d1
      const rest = a4 + b4 * (a3 + b3 * (a2 + b2 * a1))
      // Feedback is k * highpass(v4).
      const a = k * (1 - hp)
      const u = Math.tanh((x + a * (sf - rest)) / (1 + a * gain))
      const v1 = a1 + b1 * u
      const v2 = a2 + b2 * v1
      const v3 = a3 + b3 * v2
      const v4 = a4 + b4 * v3
      s1 = 2 * v1 - s1
      s2 = 2 * v2 - s2
      s3 = 2 * v3 - s3
      s4 = 2 * v4 - s4
      sf += 2 * hp * (v4 - sf)
      return v4
    },
  }
}

// Low-pass used to come back down from the oversampled rate.
const DECIMATE = (() => {
  const size = 48
  const k = new Float64Array(size)
  let sum = 0
  const fc = 0.45 / OVER
  for (let i = 0; i < size; i++) {
    const x = i - (size - 1) / 2
    const w = 0.42 - 0.5 * Math.cos((TAU * i) / (size - 1)) + 0.08 * Math.cos((2 * TAU * i) / (size - 1))
    k[i] = (Math.sin(TAU * fc * x) / (Math.PI * x)) * w
    sum += k[i]
  }
  return k.map(v => v / sum)
})()

export const KNOBS = { tune: 0, cutoff: 500, resonance: 0.7, envMod: 0.5, decay: 0.4, accent: 0.7, dist: 0 }

/**
 * One 303. noteOn and release are driven by the sequencer; knobs are targets that glide.
 * process() writes mono samples.
 */
export function createVoice(initial = {}) {
  const fast = RATE * OVER
  const filter = diodeLadder(fast)
  const history = new Float64Array(DECIMATE.length)
  const post = biquad('highpass', 25, 0.7)
  const knobs = {}
  for (const [name, fallback] of Object.entries(KNOBS))
    knobs[name] = smooth(initial[name] ?? fallback, 0.012, TICK / OVER)
  const wave = smooth(initial.waveform === 'square' ? 1 : 0, 0.008, TICK / OVER)
  // A live multiplier on the cutoff knob, on top of whatever the song does with it.
  const scale = smooth(1, 0.15, TICK / OVER)

  const glide = 1 - Math.exp(-TICK / (SLIDE_TAU * fast))
  const attack = 1 - Math.exp(-1 / (0.0025 * fast))
  const release = Math.exp(-1 / (0.009 * fast))
  const hold = Math.exp(-1 / (2.5 * fast))

  let head = 0,
    clock = 0,
    target = 33,
    pitch = 33,
    phase = 0,
    step = 0,
    env = 0,
    amp = 0,
    since = 0,
    charge = 0,
    accent = 0,
    gate = 0, // output samples left before the note is let go
    mix = 0,
    drive = 1,
    level = 1,
    cutoff = 500,
    dist = 0,
    res = 0.7

  return {
    knobs,
    wave,
    scale,
    get pitch() {
      return pitch
    },
    get sounding() {
      return gate > 0
    },
    /** note is a MIDI number; samples is how long the gate stays open. */
    noteOn(note, samples, { accented = false, slide = false } = {}) {
      if (!(slide && gate > 0)) {
        env = 1
        since = 0
        // A silent voice restarts its oscillator, so every pass of a loop is the same.
        // The amplifier carries on from where it is, so a retrigger does not click.
        if (amp < 0.001) phase = 0
        pitch = note
        accent = accented ? 1 : 0
      } else if (accented) accent = 1
      target = note
      gate = samples
    },
    process(out, from, to, trace) {
      for (let i = from; i < to; i++) {
        const open = gate > 0
        if (open) gate--
        for (let o = 0; o < OVER; o++) {
          if (clock++ % TICK === 0) {
            const t = TICK / fast
            const tune = knobs.tune.next()
            const base = knobs.cutoff.next() * scale.next()
            const q = knobs.resonance.next()
            const mod = knobs.envMod.next()
            const fall = knobs.decay.next()
            const push = knobs.accent.next()
            dist = knobs.dist.next()
            mix = wave.next()
            pitch += (target - pitch) * glide
            step = hz(pitch + tune) / fast
            env *= Math.exp(-t / (accent ? ACCENT_DECAY : fall))
            // Accent capacitor: charges from the envelope and drains slowly, so a run of
            // accented notes climbs higher each time.
            const goal = accent * env * push
            charge += (goal - charge) * (1 - Math.exp(-t / (goal > charge ? 0.03 : 0.16)))
            cutoff = Math.max(30, Math.min(9000, base * 2 ** (mod * 4.2 * (env - 0.25) + charge * (0.9 + q))))
            res = Math.min(0.96, q * (accent ? 1.13 : 1.08))
            filter.set(cutoff, res)
            drive = 1 + dist * 22
            level = 1 + accent * push * 1.1
            trace?.({ at: i, pitch, cutoff, env, accent })
          }
          phase += step
          if (phase >= 1) phase -= 1
          let osc = mix < 0.999 ? saw(phase, step) * (1 - mix) : 0
          if (mix > 0.001) osc += pulse(phase, step, 0.46) * 0.8 * mix
          if (open) amp += since++ < 0.012 * fast ? (1 - amp) * attack : amp * (hold - 1)
          else amp *= release
          // Resonance thins the passband, so give some of it back.
          let y = filter.run(osc * 0.8) * (3.2 + res * 3.5) * amp
          // The amplifier rounds off the loudest peaks. Accent comes after, so it stays louder.
          y = 0.6 * Math.tanh(y / 0.6) * level
          if (dist > 0.001) {
            const wet = Math.tanh(y * drive + 0.14) - Math.tanh(0.14)
            const amount = Math.min(1, dist * 3)
            y = y * (1 - amount) + wet * 0.55 * amount
          }
          head = (head + 1) % history.length
          history[head] = y
        }
        let y = 0
        for (let j = 0, at = head; j < DECIMATE.length; j++) {
          y += DECIMATE[j] * history[at]
          at = at ? at - 1 : history.length - 1
        }
        out[i] = post(y)
      }
    },
  }
}
