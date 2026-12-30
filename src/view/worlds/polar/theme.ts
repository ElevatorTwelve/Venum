/*
 * Deep polar night on an ice cap. The light is the station's: cold white LED strip, its glacier
 * blue where it passes through ice, and red on whatever stands tall. Black is the canvas.
 */
import { PLAIN } from '../base.ts'
import type { Theme } from '../types.ts'

/** The heading of the faint starlight that gives the ice its form, from -Z toward +X. */
export const MOON = 0.9

export const theme: Theme = {
  fog: { color: 0x050a14, density: 0.00058, far: 4600 },
  // The ring of peaks stands to three kilometres out.
  farPlane: 6000,
  sky: {
    zenith: 0x010206,
    sunY: 0.6,
    sun: { azimuth: MOON },
    // Near black, sharp sparse stars, and one thin band of very dark blue at the horizon against
    // which the far peaks stand black.
    body: `
      float up = max(h, 0.);
      sky = mix(vec3(.0085,.019,.044), vec3(.0014,.0029,.0085), smoothstep(0., .16, up));
      sky = mix(sky, vec3(.0004,.0008,.0024), smoothstep(.14, .7, up));
      vec3 star = stars(d);
      sky += star*smoothstep(.9, 1.7, star.b)*smoothstep(.02,.16,up);
    `,
  },
  light: {
    // Starlight only: enough that a face turned to it is told from one turned away.
    sun: 0x86a4e0,
    sky: 0x1c3260,
    power: 0.42,
    height: 0.6,
    ground: 0x02050c,
    ambient: 0.9,
    rim: 0x223358,
    rimDeck: 0,
    nearSun: true,
    environment: 0.5,
    lowShadows: [0.5, 0.56, 0.72],
    lowLift: 0x0b0e15,
    low: [
      [0.55, 0.7, 1.05],
      [0.5, 0.6, 0.85],
    ],
  },
  road: { color: '#5a6478', wall: '#10141d', roughness: 0.28, metalness: 0.5, mirror: 0.6, probeBlur: 0.5, streak: { length: 1.5, sharpness: 1.4 }, gutter: 0x16305a },
  accent: { ribbon: 0xbcdcff, edge: 0xc4e0ff, slick: 0x0c1220 },
  weather: { kind: 'snow', color: 0x7f9cc4, opacity: 0.22, count: 320 },
  ground: { kind: 'none' },
  rock: { bottom: 0x05080f, top: 0x3c5c80, lift: 1, snow: true, tint: 0xffffff },
  supports: true,
  gates: 4,
  galleries: [
    [0.176, 0.238, true],
    [0.718, 0.764, true],
  ],
  signs: 0,
  // The number stays white: the hero's key lights hulls only, and softly.
  heroKey: { shipOnly: true, specular: 0.35 },
  hull: { frost: 0.08 },
  chevrons: { every: [6, 3], power: 6, reach: 10 },
  area: [-960, 1920, -1440, 1440],
  mist: { density: 0.012, color: [0.003, 0.006, 0.014], lit: [0.035, 0.06, 0.11], toward: [Math.sin(MOON), 0.14, -Math.cos(MOON)] },
  hero: { key: [0xeef4fc, 36], bounce: [0x3c78ff, 16], fill: [0xc0d8f8, 16], head: [0xd4ecff, 8], lift: 0.47, tint: 0.2, rivals: 0.7 },
  post: {
    ...PLAIN,
    exposure: 1.05,
    bloom: 0.05,
    occlusion: 0.9,
    shutter: 0.0065,
    shaft: 0.012,
    glow: 0.15,
    haze: 0.0035,
    drift: 1,
    lamps: 1,
    lift: [0.044, 0.056, 0.082],
    gamma: [0.99, 0.99, 1],
    gain: [1, 1, 1.015],
    shade: [-0.002, 0, 0.008],
    saturation: 0.83,
    contrast: 1.07,
    vignette: 0.4,
    grain: 0.02,
    key: 0.13,
  },
  fx: {
    fill: { color: 0x1c2e58, strength: 0.25 },
    road: { grain: 0.35, grime: 0.45, wear: 0.45 },
    wet: 0.6,
    air: {
      ground: 0.25,
      fall: 24,
      banks: 0.3,
      scatter: 0x0c1830,
      sun: 0.2,
      focus: 5,
      glow: 0x01030a,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x2a6ad0, glow: 0x040c22, strength: 0.2 },
    rim: 0.18,
    streak: { color: 0xa8d0ff, strength: 0.3 },
  },
}
