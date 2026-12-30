/*
 * Night inside a gas giant's storm band. One light: the lightning in the cloud, its heart
 * behind the collector spire ahead of the grid. Indigo black is the canvas; the lightning's
 * pale violet is the relief; the one accent of the works is a cold cyan.
 */
import { PLAIN } from '../base.ts'
import type { Theme } from '../types.ts'
import { HEART, HEART_AZIMUTH, SKY } from './weather.ts'

export const theme: Theme = {
  fog: { color: 0x0d0f1d, density: 0.00055, far: 4200 },
  // The cloud wall stands well past the race camera's own far plane.
  farPlane: 4200,
  sky: {
    zenith: 0x02030a,
    sunY: 0.3,
    // The heart of the storm: the air's glow, the key light and its shadows come from there.
    sun: { azimuth: HEART_AZIMUTH, elevation: 0.3 },
    full: true,
    body: SKY,
  },
  light: {
    sun: 0xbeb6ff,
    sky: 0x2c4272,
    power: 0.95,
    height: 0.34,
    ground: 0x0a1424,
    ambient: 1.05,
    rim: 0xa9a6ff,
    environment: 0.6,
    low: [
      [0.72, 0.82, 1.2],
      [0.75, 0.72, 1.0],
    ],
    lowShadows: [0.45, 0.5, 0.7],
    // The unshadowed rim light lays pale slabs on a smooth deck: it reaches the road only in a flash.
    rimDeck: 0,
  },
  road: { color: '#aeb6c8', wall: '#171a24', roughness: 0.3, metalness: 0.5, mirror: 0.55, streak: { length: 1.6, sharpness: 1.3 }, gutter: 0x0c3a46, probeBlur: 0.5 },
  accent: { ribbon: 0x35cfe6, edge: 0x4adcf0, slick: 0x1a1c30 },
  weather: { kind: 'rain', color: 0xb8c6ff, opacity: 0.13, count: 520 },
  // The cloud sea is the world's own.
  ground: { kind: 'none' },
  rock: { bottom: 0x10121c, top: 0x3a3e50, lift: 1, snow: false, tint: 0xffffff },
  supports: false,
  gates: 4,
  galleries: [
    [0.314, 0.346, true],
    [0.424, 0.455, true],
  ],
  signs: 0,
  area: [-600, 1500, -1300, 1000],
  mist: { density: 0.016, color: [0.012, 0.015, 0.032], lit: [0.07, 0.07, 0.16], toward: [HEART.x, 0.3, HEART.z] },
  hero: {
    // The lamps' share and tint, as tools/shiplight.mjs measures them.
    lift: 0.5,
    tint: 0.35,
    rivals: 0.7,
    // The key stays near neutral, so that a white ship reads white and its orange stays orange.
    key: [0xf1f2fb, 34],
    bounce: [0x5fc4e8, 12],
    fill: [0xb8b0ff, 14],
    head: [0xdfeaff, 8],
  },
  heroKey: { shipOnly: true, specular: 0.32 },
  hull: { key: 0.35 },
  // Dark rail between the lit panels, so that the accent stays an accent.
  chevrons: { every: [6, 3], power: 9 },
  post: {
    ...PLAIN,
    exposure: 1.06,
    bloom: 0.048,
    occlusion: 0.85,
    shutter: 0.0065,
    shaft: 0.012,
    shaftReach: 180,
    glow: 0.18,
    haze: 0.004,
    drift: 0.9,
    lamps: 1,
    lift: [0.05, 0.056, 0.084],
    gamma: [1, 1, 1],
    gain: [1, 1, 1.01],
    shade: [-0.002, 0.0, 0.008],
    saturation: 0.9,
    contrast: 1.07,
    vignette: 0.42,
    grain: 0.022,
    key: 0.13,
  },
  fx: {
    fill: { color: 0x44609a, strength: 0.45 },
    road: { grain: 0.35, grime: 0.5, wear: 0.4 },
    wet: 0.5,
    air: {
      ground: 0.12,
      fall: 40,
      banks: 0.3,
      scatter: 0x2c2860,
      sun: 0.45,
      focus: 5,
      glow: 0x040510,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x000000, glow: 0x000000, strength: 0 },
    rim: 0.14,
    streak: { color: 0x7fd8ff, strength: 0.2 },
  },
}
