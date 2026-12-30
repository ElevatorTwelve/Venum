/*
 * A cavern under an alien world. One light: cold daylight falling through breaches in the roof.
 * Near-black rock is the canvas; the one accent is the violet standing inside the crystal.
 */
import { PLAIN } from '../base.ts'
import type { Theme } from '../types.ts'
import { AZIMUTH, ELEVATION } from './places.ts'

export const theme: Theme = {
  // Thin, cold and a little paler than the near rock, so that the depths stand in layers.
  fog: { color: 0x2c3548, density: 0.00115, far: 1600 },
  sky: {
    zenith: 0x05060a,
    sunY: 0.82,
    sun: { azimuth: AZIMUTH, elevation: ELEVATION },
    full: true,
    // Seen only past the rim of the cavern's two surfaces: the dark of further galleries.
    body: `
      float a = atan(d.x, -d.z);
      float far_ = cloud(vec2(a*5., d.y*3.));
      float pillar = smoothstep(.56, .66, cloud(vec2(a*14., d.y*1.3 + 7.)));
      sky = mix(vec3(.012,.018,.032), vec3(.007,.009,.016), smoothstep(-.1, .5, d.y));
      sky *= .7 + .7*far_;
      sky *= 1. - .45*pillar;
      sky += vec3(.03,.008,.07)*smoothstep(.8, .95, cloud(vec2(a*23., d.y*19.)))*(1. - smoothstep(.0,.3,abs(d.y + .04)));
    `,
  },
  light: {
    sun: 0xaecbff,
    sky: 0x4a5c74,
    power: 3.4,
    height: 0.9,
    ground: 0x101218,
    ambient: 2.8,
    // The rim models the rock; it casts no shadow, so the deck is kept out of it.
    rim: 0x54688e,
    rimDeck: 0,
    environment: 0.6,
    low: [
      [1.15, 1.22, 1.45],
      [0.9, 1.0, 1.15],
    ],
    lowShadows: [0.7, 0.74, 0.85],
  },
  road: {
    color: '#a6a8b8',
    wall: '#16161c',
    roughness: 1.5,
    metalness: 0.4,
    mirror: 0.55,
    streak: { length: 1.2, sharpness: 1.5, strength: 0.8 },
  },
  accent: { ribbon: 0xa050ff, edge: 0x9a5cff, slick: 0x1c1030 },
  weather: { kind: 'dust', color: 0x8fa0c8, opacity: 0.3, count: 160 },
  // The cavern's floor is its own.
  ground: { kind: 'none' },
  rock: { bottom: 0x121218, top: 0x34343e, lift: 1, snow: false, tint: 0xffffff },
  supports: true,
  gates: 3,
  galleries: [],
  signs: 0,
  mist: { density: 0.008, color: [0.007, 0.009, 0.017], lit: [0.012, 0.018, 0.034], toward: [0.6, 0.5, -0.62] },
  hero: {
    // The lamps' share and tint, as tools/shiplight.mjs measures them.
    lift: 0.35,
    tint: 0.35,
    rivals: 0.7,
    key: [0xeef2ff, 40],
    bounce: [0x8a40ff, 16],
    fill: [0xbcd2ff, 14],
    head: [0xdfe8ff, 9],
  },
  heroKey: { shipOnly: true, specular: 0.4 },
  hull: { wet: 0, key: 0.4, low: 0.3 },
  chevrons: { every: [6, 2], power: 2, reach: 8 },
  post: {
    ...PLAIN,
    exposure: 1.27,
    bloom: 0.05,
    occlusion: 0.85,
    shaft: 0.012,
    shaftReach: 180,
    glow: 0.14,
    haze: 0.004,
    drift: 0.6,
    lamps: 1,
    lift: [0.036, 0.042, 0.056],
    gamma: [1.05, 1.05, 1.04],
    gain: [1.02, 1.01, 1.0],
    shade: [-0.002, 0.0, 0.006],
    saturation: 0.9,
    contrast: 1.05,
    vignette: 0.4,
    grain: 0.02,
    key: 0.14,
  },
  fx: {
    fill: { color: 0x3c4c80, strength: 0.5 },
    road: { grain: 0.4, grime: 0.55, wear: 0.45 },
    wet: 0.28,
    air: {
      ground: 0.35,
      fall: 40,
      banks: 0.35,
      scatter: 0x1c2c4c,
      sun: 0.4,
      focus: 4,
      glow: 0x070412,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x000000, glow: 0x000000, strength: 0 },
    rim: 0.4,
    streak: { color: 0x9a60ff, strength: 0.35 },
  },
}
