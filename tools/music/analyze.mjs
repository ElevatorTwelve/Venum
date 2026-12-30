// Numbers standing in for ears: loudness, peaks, spectrum, stereo, tempo and the loop point.
import { RATE, TAU, toDb, biquad, circular, truePeak } from '../../src/music/dsp.mjs'
import { kWeight, lufs, gated } from '../../src/music/meter.mjs'

// Every 400 ms or 3 s window of a loop, 100 ms apart, K-weighted, as powers.
function windows(bus, seconds) {
  const weighted = bus.map(c => circular(Float32Array.from(c), kWeight()))
  const size = Math.round(RATE * seconds),
    hop = Math.round(RATE * 0.1),
    n = weighted[0].length
  const squares = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) squares[i + 1] = squares[i] + weighted[0][i] ** 2 + weighted[1][i] ** 2
  const out = []
  for (let at = 0; at + size <= n; at += hop) out.push((squares[at + size] - squares[at]) / size)
  return out
}

const percentile = (list, share) =>
  list.toSorted((a, b) => a - b)[Math.min(list.length - 1, Math.floor(share * list.length))]

/** Gated integrated loudness in LUFS. */
export const loudness = bus => gated(windows(bus, 0.4))

// The band where rides, open hats, snare wires and 303 resonance turn harsh.
const harshBand = bus =>
  bus.map(c => {
    const filters = [
      biquad('highpass', 2000, 0.54),
      biquad('highpass', 2000, 1.31),
      biquad('lowpass', 6000, 0.54),
      biquad('lowpass', 6000, 1.31),
    ]
    return circular(Float32Array.from(c), x => filters.reduce((v, f) => f(v), x))
  })

/** How far 2-6 kHz may sit under the whole, in dB, before brightness counts against a track's level. */
export const BRIGHTNESS = -11

/**
 * What the soundtrack is levelled on, because tracks of equal integrated loudness still differ to
 * the ear. `short` and `momentary` are the loudest, `level` the 95th percentile short-term figure,
 * `harsh` the same for 2-6 kHz, `brightness` their difference, and `perceived` the level with half
 * of any excess of brightness added. A dark track is not turned up to make up for it.
 */
export function perception(bus) {
  const short = windows(bus, 3).map(lufs),
    momentary = windows(bus, 0.4).map(lufs)
  const integrated = loudness(bus)
  const level = percentile(short, 0.95)
  const harsh = percentile(windows(harshBand(bus), 3).map(lufs), 0.95)
  const active = short.filter(v => v > integrated - 20)
  const brightness = harsh - level
  return {
    integrated,
    level,
    short: Math.max(...short),
    momentary: Math.max(...momentary),
    range: percentile(active, 0.95) - percentile(active, 0.1),
    harsh,
    brightness,
    perceived: level + 0.5 * Math.max(0, Math.min(3, brightness - BRIGHTNESS)),
  }
}

export function fft(re, im) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const wr = Math.cos(-TAU / len),
      wi = Math.sin(-TAU / len)
    for (let i = 0; i < n; i += len) {
      let cr = 1,
        ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k,
          b = a + len / 2
        const tr = re[b] * cr - im[b] * ci,
          ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr
        im[b] = im[a] - ti
        re[a] += tr
        im[a] += ti
        ;[cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr]
      }
    }
  }
}

/** Averaged power spectrum of a mono signal. */
export function spectrum(mono, size = 8192) {
  const power = new Float64Array(size / 2)
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / size))
  for (let at = 0; at + size <= mono.length; at += size / 2) {
    const re = Float64Array.from(window, (w, i) => w * mono[at + i]),
      im = new Float64Array(size)
    fft(re, im)
    for (let i = 0; i < size / 2; i++) power[i] += re[i] * re[i] + im[i] * im[i]
  }
  return { power, bin: RATE / size }
}

export const BANDS = [
  ['sub 40-90', 40, 90],
  ['low 90-250', 90, 250],
  ['mid 250-800', 250, 800],
  ['high-mid 0.8-3k', 800, 3000],
  ['pres 3-8k', 3000, 8000],
  ['air 8k+', 8000, 20000],
]

function bands(mono) {
  const { power, bin } = spectrum(mono)
  const within = (lo, hi) => {
    let sum = 0
    for (let i = Math.ceil(lo / bin); i < Math.min(power.length, hi / bin); i++) sum += power[i]
    return sum
  }
  const total = within(20, 22000)
  return {
    bands: BANDS.map(([, lo, hi]) => 10 * Math.log10(within(lo, hi) / total)),
    below80: (100 * within(20, 80)) / total,
    share2to6: (100 * within(2000, 6000)) / total,
  }
}

/**
 * Where the kicks really are. Onsets are found by matching the kick's first 70 ms against the
 * rendered kick stem, so an off-beat kick would be found too. Each is then looked for again in
 * the finished mix. Deviations are from the nearest quarter note at the written tempo.
 */
export function kickGrid(stem, mix, template, bpm) {
  const by = 8
  const shrink = data => {
    const filter = [biquad('lowpass', 300, 0.7), biquad('lowpass', 300, 0.7)]
    const out = new Float32Array(Math.floor(data.length / by))
    for (let i = 0; i < out.length * by; i++) {
      const y = filter[1](filter[0](data[i]))
      if (i % by === 0) out[i / by] = y
    }
    return out
  }
  const mono = bus => shrink(Float32Array.from(bus[0], (x, i) => (x + bus[1][i]) / 2))
  const shape = shrink(template.subarray(0, Math.round(RATE * 0.07)))
  let norm = 0
  for (const v of shape) norm += v * v
  const match = (data, at) => {
    let dot = 0,
      own = 0
    for (let i = 0; i < shape.length; i++) {
      const x = data[(at + i + data.length) % data.length]
      dot += x * shape[i]
      own += x * x
    }
    return dot / Math.sqrt(own * norm || 1)
  }
  const clean = mono(stem),
    full = mono(mix)
  const n = clean.length
  let loudest = 0
  for (const v of clean) loudest = Math.max(loudest, Math.abs(v))
  const score = new Float32Array(n)
  for (let at = 0; at < n; at++) {
    // Skip silence, where a match score means nothing.
    let near = 0
    for (let i = 0; i < 40; i += 4) near = Math.max(near, Math.abs(clean[(at + i) % n]))
    if (near <= loudest * 0.15) continue
    // A kick starts with a jump in level; the tail of a long one does not.
    let before = 0,
      after = 0
    for (let i = 0; i < 80; i++) {
      after += clean[(at + i) % n] ** 2
      before += clean[(at - 80 + i + n) % n] ** 2
    }
    if (after > before * 2) score[at] = match(clean, at)
  }
  const apart = Math.round((RATE * 0.085) / by)
  const found = []
  for (let at = 0; at < n; at++) {
    if (score[at] < 0.8) continue
    let top = true
    for (let j = -apart; j <= apart && top; j++) if (score[(at + j + n) % n] > score[at]) top = false
    if (top) found.push(at)
  }
  const beat = 60 / bpm
  const deviation = at => {
    const t = (at * by) / RATE
    return (t - Math.round(t / beat) * beat) * 1000
  }
  const reach = Math.round((RATE * 0.04) / by)
  const inMix = found.map(at => {
    let best = at,
      top = -1
    for (let j = -reach; j <= reach; j++) {
      const s = match(full, at + j)
      if (s > top) [top, best] = [s, at + j]
    }
    return { at: best, score: top }
  })
  const worst = list => Math.max(0, ...list.map(at => Math.abs(deviation(at))))
  const scores = inMix.map(m => m.score).sort((a, b) => a - b)
  return {
    count: found.length,
    maxMs: worst(found),
    mixMaxMs: worst(inMix.map(m => m.at)),
    mixMatch: scores[Math.floor(scores.length / 2)],
  }
}

/** Largest step across the loop point, against the steps found everywhere else. */
function seam(bus) {
  let jump = 0,
    typical = 0
  for (const c of bus) {
    const n = c.length
    const diffs = []
    for (let i = 1; i < n; i += 7) diffs.push(Math.abs(c[i] - c[i - 1]))
    diffs.sort((a, b) => a - b)
    typical = Math.max(typical, diffs[Math.floor(diffs.length * 0.999)])
    jump = Math.max(jump, Math.abs(c[0] - c[n - 1]))
  }
  return { jump, typical }
}

export function measure(bus) {
  const n = bus[0].length
  const mono = Float32Array.from(bus[0], (x, i) => (x + bus[1][i]) / 2)
  let sum = 0,
    peak = 0,
    dc = 0
  for (const c of bus) {
    let mean = 0
    for (let i = 0; i < n; i++) {
      sum += c[i] * c[i]
      mean += c[i]
      peak = Math.max(peak, Math.abs(c[i]))
    }
    dc = Math.max(dc, Math.abs(mean / n))
  }
  const correlation = (l, r) => {
    let lr = 0,
      ll = 0,
      rr = 0
    for (let i = 0; i < n; i++) {
      lr += l[i] * r[i]
      ll += l[i] * l[i]
      rr += r[i] * r[i]
    }
    return lr / Math.sqrt(ll * rr || 1)
  }
  const lows = bus.map(c => circular(Float32Array.from(c), biquad('lowpass', 120, 0.7)))
  const rms = Math.sqrt(sum / (2 * n))
  const loop = seam(bus)
  return {
    lufs: loudness(bus),
    perception: perception(bus),
    crest: toDb(peak / rms),
    truePeak: toDb(truePeak(bus)),
    ...bands(mono),
    correlation: correlation(bus[0], bus[1]),
    bassCorrelation: correlation(lows[0], lows[1]),
    dc,
    seam: loop.jump / (loop.typical || 1),
  }
}
