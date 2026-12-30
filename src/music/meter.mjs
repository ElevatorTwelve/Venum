// Loudness and peak measurement, shared by the workstation's meters and the Node tools.
// No Node or browser APIs.
import { RATE, biquad, peakAt } from './dsp.mjs'

/** ITU-R BS.1770 K-weighting, derived for the current sample rate. */
export function kWeight() {
  const shelf = (() => {
    const K = Math.tan((Math.PI * 1681.974450955533) / RATE)
    const Q = 0.7071752369554196
    const Vh = 10 ** (3.999843853973347 / 20),
      Vb = Vh ** 0.4996667741545416
    const a0 = 1 + K / Q + K * K
    return [
      (Vh + (Vb * K) / Q + K * K) / a0,
      (2 * (K * K - Vh)) / a0,
      (Vh - (Vb * K) / Q + K * K) / a0,
      (2 * (K * K - 1)) / a0,
      (1 - K / Q + K * K) / a0,
    ]
  })()
  const high = (() => {
    const K = Math.tan((Math.PI * 38.13547087602444) / RATE)
    const Q = 0.5003270373238773
    const a0 = 1 + K / Q + K * K
    return [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]
  })()
  const stage = ([b0, b1, b2, a1, a2]) => {
    let x1 = 0,
      x2 = 0,
      y1 = 0,
      y2 = 0
    return x => {
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
      x2 = x1
      x1 = x
      y2 = y1
      y1 = y
      return y
    }
  }
  const a = stage(shelf),
    b = stage(high)
  return x => b(a(x))
}

export const lufs = power => -0.691 + 10 * Math.log10(power + 1e-12)

/** Gated integrated loudness of a list of 400 ms block powers, taken every 100 ms. */
export function gated(blocks) {
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length
  const loud = blocks.filter(z => lufs(z) > -70)
  if (!loud.length) return -Infinity
  const gate = lufs(mean(loud)) - 10
  return lufs(mean(loud.filter(z => lufs(z) > gate)))
}

// Enough 100 ms blocks for an hour; older ones then drop out of the integrated reading.
const KEEP = 36000

/**
 * A running meter for stereo blocks: true peak with a hold, momentary (400 ms), short-term (3 s)
 * and integrated loudness since the last reset.
 */
export function createMeter() {
  const weight = [kWeight(), kWeight()]
  const recent = [new Float32Array(16), new Float32Array(16)]
  const size = Math.round(RATE * 0.1)
  let at = 0,
    filled = 0,
    sum = 0,
    peak = 0,
    hold = 0,
    tenths = [],
    blocks = []
  const mean = count => {
    const n = Math.min(count, tenths.length)
    let total = 0
    for (let i = tenths.length - n; i < tenths.length; i++) total += tenths[i]
    return n ? total / n : 0
  }
  return {
    add(left, right, frames = left.length) {
      for (let i = 0; i < frames; i++) {
        for (let c = 0; c < 2; c++) {
          const x = c ? right[i] : left[i]
          recent[c][at % 16] = x
          const p = peakAt(recent[c], (at + 8) % 16)
          if (p > peak) peak = p
          const k = weight[c](x)
          sum += k * k
        }
        at++
        if (++filled === size) {
          tenths.push(sum / size)
          if (tenths.length > 30) tenths.shift()
          if (tenths.length >= 4) {
            blocks.push(mean(4))
            if (blocks.length > KEEP) blocks.shift()
          }
          sum = filled = 0
        }
      }
    },
    /** Reading since the last call for `peak`; `hold` stays until reset. */
    read() {
      hold = Math.max(hold, peak)
      const out = {
        peak,
        hold,
        momentary: lufs(mean(4)),
        short: lufs(mean(30)),
        integrated: gated(blocks),
      }
      peak = 0
      return out
    },
    reset() {
      peak = hold = sum = filled = 0
      tenths = []
      blocks = []
    },
  }
}
