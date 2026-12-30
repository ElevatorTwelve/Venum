/*
 * The storm's one clock: when every flash and strike happens, as numbers that script and shader
 * work out alike, so that the lights on the world keep time with the light in the cloud. The
 * race's world clock starts at START, so the opening cinematic can be timed against it.
 */

/** The world clock when a race of this course begins. */
export const START = 50
/** A forked strike every EACH seconds from FIRST; every third one is on the collector spire. */
export const FIRST = START + 2.8
export const EACH = 4.7
/** Sheet flashes of the heart with no strike: the opening reveal, the pack and the hero frame. */
export const SCRIPT = [START + 1.2, START + 8, START + 11.6]

/** At most two pulses to a burst, the second a third of a second after the first. */
export function pulse(f: number) {
  return f < 0 || f > 1.4 ? 0 : Math.exp(-f * 6) + 0.8 * Math.exp(-Math.abs(f - 0.3) * 14)
}

/** The strike that is current at `time`: its number (-1 before the first) and seconds since. */
export function strike(time: number) {
  const n = time < FIRST ? -1 : Math.floor((time - FIRST) / EACH)
  return { n, since: n < 0 ? 9 : time - FIRST - n * EACH, spire: n % 3 === 0 }
}

/** The heart's bursts, 0 to about 1: the script's, and with every strike on the spire. */
export function heartBurst(time: number) {
  const { since, spire } = strike(time)
  return Math.max(spire ? pulse(since) : 0, ...SCRIPT.map(at => pulse(time - at)))
}

/**
 * The other cells: how long between chances, the offset, and which of 24 successive chances
 * flash. Kept as numbers in a bit field so that GLSL and script read the same ones.
 */
export const RANDOM = [
  [6.1, 1.3, 0b010010000100100001001000],
  [7.3, 4.1, 0b000100100001000010010001],
  [5.7, 2.2, 0b100001000100101000100010],
  [8.2, 6.5, 0b001000010010000100001001],
  [6.7, 0.4, 0b010000101000010010000100],
  [9.1, 3.3, 0b100100010001001001000101],
] as const

export function cellBurst(i: number, time: number) {
  if (!i) return heartBurst(time)
  const [per, offset, mask] = RANDOM[i - 1]
  const s = time + offset
  const k = Math.floor(s / per)
  return (mask >> (k % 24)) & 1 ? pulse(s - k * per) : 0
}

const float = (v: number) => v.toFixed(4)

/** `pulse`, inline: GLSL adds it to `into` for a burst that began `since` seconds ago. */
const pulseGLSL = (since: string, into: string) =>
  `{ float f_ = ${since}; if (f_ >= 0. && f_ <= 1.4) ${into} = max(${into}, exp(-f_*6.) + .8*exp(-abs(f_ - .3)*14.)); }`

/** A statement block that sets `a` to cell `i`'s burst at `time`, as `cellBurst` does. */
export function burstGLSL(i: number, a: string) {
  if (!i)
    return `{
    ${a} = 0.;
    float since = time - ${float(FIRST)};
    if (since >= 0.) ${pulseGLSL(`mod(since, ${float(EACH * 3)})`, a)}
    ${SCRIPT.map(at => pulseGLSL(`time - ${float(at)}`, a)).join('\n    ')}
  }`
  const [per, offset, mask] = RANDOM[i - 1]
  return `{
    ${a} = 0.;
    float s = time + ${float(offset)};
    float k = floor(s/${float(per)});
    if (mod(floor(${mask.toFixed(1)}/exp2(mod(k, 24.))), 2.) >= 1.) ${pulseGLSL(`s - k*${float(per)}`, a)}
  }`
}
