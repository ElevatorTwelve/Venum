// Streaming effects. Each keeps its own state and takes one sample at a time.
import { RATE, db, biquad, peakAt } from './dsp.mjs'

/** Ping-pong delay with a band-limited repeat. The time may change while it runs. */
export function createDelay(maxSeconds = 2.5) {
  const size = Math.ceil(maxSeconds * RATE)
  const lines = [new Float32Array(size), new Float32Array(size)]
  const tone = [biquad('highpass', 350, 0.7), biquad('lowpass', 3800, 0.7)]
  const out = [0, 0]
  let at = 0
  const read = (line, delay) => {
    const p = (at - delay + size * 2) % size
    const j = Math.floor(p)
    return line[j] + (line[(j + 1) % size] - line[j]) * (p - j)
  }
  return (x, time, feedback) => {
    out[0] = read(lines[0], time)
    out[1] = read(lines[1], time)
    lines[0][at] = tone[1](tone[0](x + out[1] * feedback))
    lines[1][at] = out[0]
    at = (at + 1) % size
    return out
  }
}

export function createReverb(seconds = 1.4, damp = 0.35) {
  const scale = RATE / 44100
  const sides = [
    [1116, 1277, 1422, 1557],
    [1139, 1300, 1445, 1580],
  ].map((combs, c) => ({
    combs: combs.map(length => {
      const n = Math.round(length * scale)
      return { buf: new Float32Array(n), at: 0, low: 0, feedback: 10 ** ((-3 * n) / RATE / seconds) }
    }),
    passes: [556, 341, 225].map(length => ({ buf: new Float32Array(Math.round((length + c * 23) * scale)), at: 0 })),
  }))
  const out = [0, 0]
  return x => {
    for (let c = 0; c < 2; c++) {
      let sum = 0
      for (const line of sides[c].combs) {
        const y = line.buf[line.at]
        line.low = y * (1 - damp) + line.low * damp
        line.buf[line.at] = x + line.low * line.feedback
        if (++line.at === line.buf.length) line.at = 0
        sum += y
      }
      for (const p of sides[c].passes) {
        const d = p.buf[p.at]
        p.buf[p.at] = sum + d * 0.5
        if (++p.at === p.buf.length) p.at = 0
        sum = d - sum * 0.5
      }
      out[c] = sum * 0.25
    }
    return out
  }
}

/** Feed-forward peak compressor. Returns the gain to apply. */
export function createCompressor() {
  let env = 0
  const coef = seconds => Math.exp(-1 / (seconds * RATE))
  return (peak, { threshold = -10, ratio = 3, attack = 0.012, release = 0.13 }) => {
    const c = coef(peak > env ? attack : release)
    env = peak + (env - peak) * c
    const t = db(threshold)
    return env > t ? (env / t) ** (1 / ratio - 1) : 1
  }
}

/** Linear at low level, rounding off only the top. */
export function saturate(v) {
  const a = Math.abs(v)
  return a < 0.6 ? v : Math.sign(v) * (0.6 + 0.4 * Math.tanh((a - 0.6) / 0.4))
}

/**
 * The end of the master chain: drive into the saturator, remove DC, then a look-ahead limiter
 * that also watches the peaks between samples. Output is `latency` samples behind the input.
 */
export function createOutput(ceiling = db(-1.4)) {
  const look = Math.round(RATE * 0.0015)
  const latency = look - 1 + 8
  const lines = [new Float32Array(latency + 1), new Float32Array(latency + 1)]
  const recent = [new Float32Array(16), new Float32Array(16)]
  const block = [biquad('highpass', 20, 0.6), biquad('highpass', 20, 0.6)]
  const held = new Float32Array(look).fill(1)
  const average = new Float32Array(look).fill(1)
  const release = Math.exp(-1 / (0.08 * RATE))
  const out = [0, 0]
  let i = 0,
    g = 1,
    sum = look
  const run = (left, right, drive) => {
    const at = i % (latency + 1)
    let peak = 0
    for (let c = 0; c < 2; c++) {
      const y = block[c](saturate((c ? right : left) * drive))
      lines[c][at] = y
      recent[c][i % 16] = y
      // peakAt reads 7 samples behind and 8 ahead of its index in the ring.
      peak = Math.max(peak, peakAt(recent[c], (i + 8) % 16))
    }
    held[i % look] = peak > ceiling ? ceiling / peak : 1
    let low = 1
    for (let j = 0; j < look; j++) if (held[j] < low) low = held[j]
    g = Math.min(low, 1 - (1 - g) * release)
    sum += g - average[i % look]
    average[i % look] = g
    const gain = Math.min(1, sum / look)
    const read = (i + 1) % (latency + 1)
    out[0] = Math.max(-ceiling, Math.min(ceiling, lines[0][read] * gain))
    out[1] = Math.max(-ceiling, Math.min(ceiling, lines[1][read] * gain))
    i++
    return out
  }
  run.latency = latency
  return run
}
