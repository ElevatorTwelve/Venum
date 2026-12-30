// Small DSP primitives. No Node or browser APIs, so the same code runs offline or in an AudioWorklet.

export let RATE = 44100
/** Set before building a rack, for example to an AudioContext's rate. */
export function setRate(rate) {
  RATE = rate
}
export const TAU = Math.PI * 2
export const hz = note => 440 * 2 ** ((note - 69) / 12)
export const db = v => 10 ** (v / 20)
export const toDb = v => 20 * Math.log10(Math.max(v, 1e-12))
export const samples = seconds => Math.round(seconds * RATE)

export function randomSource(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const stereo = n => [new Float32Array(n), new Float32Array(n)]

/** A value that glides to its target, so a knob can move while audio runs. */
export function smooth(value, seconds, perUpdate) {
  const coef = 1 - Math.exp(-perUpdate / (seconds * RATE))
  return {
    value,
    target: value,
    next() {
      return (this.value += (this.target - this.value) * coef)
    },
  }
}

/** RBJ biquad as a stateful function. `tune` moves it while it runs. */
export function biquad(type, freq, q = 0.707, gain = 0) {
  let b0, b1, b2, a1, a2
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0
  const run = x => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  }
  run.tune = (f, res = q) => {
    const w = (TAU * Math.min(f, RATE * 0.47)) / RATE
    const cos = Math.cos(w),
      sin = Math.sin(w),
      alpha = sin / (2 * res),
      A = 10 ** (gain / 40)
    let c0, c1, c2, d0, d1, d2
    if (type === 'lowpass') {
      c0 = c2 = (1 - cos) / 2
      c1 = 1 - cos
    } else if (type === 'highpass') {
      c0 = c2 = (1 + cos) / 2
      c1 = -1 - cos
    } else if (type === 'bandpass') {
      c0 = alpha
      c1 = 0
      c2 = -alpha
    }
    d0 = 1 + alpha
    d1 = -2 * cos
    d2 = 1 - alpha
    if (type === 'peak') {
      c0 = 1 + alpha * A
      c1 = -2 * cos
      c2 = 1 - alpha * A
      d0 = 1 + alpha / A
      d2 = 1 - alpha / A
    } else if (type === 'lowshelf' || type === 'highshelf') {
      const s = type === 'lowshelf' ? 1 : -1
      const k = 2 * Math.sqrt(A) * alpha
      c0 = A * (A + 1 - s * (A - 1) * cos + k)
      c1 = s * 2 * A * (A - 1 - s * (A + 1) * cos)
      c2 = A * (A + 1 - s * (A - 1) * cos - k)
      d0 = A + 1 + s * (A - 1) * cos + k
      d1 = s * -2 * (A - 1 + s * (A + 1) * cos)
      d2 = A + 1 + s * (A - 1) * cos - k
    }
    b0 = c0 / d0
    b1 = c1 / d0
    b2 = c2 / d0
    a1 = d1 / d0
    a2 = d2 / d0
  }
  run.tune(freq, q)
  return run
}

/**
 * Run a stateful processor over a loop. It first runs over the last few seconds so the state
 * at sample 0 matches the state at the end, which keeps the loop point continuous.
 */
export function circular(data, process, warm = samples(3)) {
  const n = data.length
  const out = new Float32Array(n)
  for (let i = n - Math.min(warm, n); i < n; i++) process(data[i], i)
  for (let i = 0; i < n; i++) out[i] = process(data[i], i)
  data.set(out)
  return data
}

// Band-limited square and saw (polyBLEP). t is phase in 0..1, dt the phase step.
const blep = (t, dt) => {
  if (t < dt) {
    t /= dt
    return t + t - t * t - 1
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt
    return t * t + t + t + 1
  }
  return 0
}
export const saw = (t, dt) => 2 * t - 1 - blep(t, dt)
export const pulse = (t, dt, width = 0.5) =>
  (t < width ? 1 : -1) + blep(t, dt) - blep((t - width + 1) % 1, dt)

// Windowed-sinc fractional-delay taps for 4x oversampling.
const TAPS = 16
const phases = [0.25, 0.5, 0.75].map(frac => {
  const k = new Float64Array(TAPS)
  let sum = 0
  for (let j = 0; j < TAPS; j++) {
    const x = j - (TAPS / 2 - 1) - frac
    const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / (TAPS / 2))
    k[j] = (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w
    sum += k[j]
  }
  return k.map(v => v / sum)
})

/** Largest absolute value at or just after sample i, including the points between samples. */
export function peakAt(data, i) {
  const n = data.length
  let peak = Math.abs(data[i])
  for (const k of phases) {
    let y = 0
    for (let j = 0; j < TAPS; j++) y += k[j] * data[(i + j - (TAPS / 2 - 1) + n) % n]
    if (Math.abs(y) > peak) peak = Math.abs(y)
  }
  return peak
}

export function truePeak(bus) {
  let peak = 0
  for (const c of bus) for (let i = 0; i < c.length; i++) peak = Math.max(peak, peakAt(c, i))
  return peak
}
