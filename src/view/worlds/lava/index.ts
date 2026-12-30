/* Cinder Halo: a lava moon in eruption, and the heat harvesting citadel the loop runs through. */
import { EMBERS } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { deck, furniture, glass, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { cap, scene } from './scene.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'lava',
  theme,
  shots,
  budget: { high: 390, low: 190, textureMB: 140 },
  models: kit,
  sites: { spacing: 80, clear: 52, share: 0.62 },
  scenery: scene,
  track: {
    road: deck,
    skirt,
    furniture,
    underside: true,
    gantries: false,
    pads: { decal: 1.1, ring: 1.4, flare: [3, 2.5], near: 0.4, cinematic: false },
    cap,
    slick: { material: glass },
    // The rocks have just come down, the rest is the works' own gear.
    obstacles: { rock: 'Boulder', pylon: 'Bollard', drone: 'WorkDrone', barrier: 'Skid' },
    obstacleMarks: {
      rock: { ring: 0xff6a14, outline: 0xff6a14 },
      pylon: { ring: 0xffa012 },
      drone: { ring: 0xff5a10, outline: 0xffa040 },
      barrier: { ring: 0xffa012 },
    },
    // One accent and a cold relief: no cyan boards, no mint.
    markings: {
      steel: 0x2a262e,
      alt: 0xcfe0ff,
      gore: 0xbfd0f0,
      boost: 0xff7a1a,
      warn: 0xff4a10,
      caution: 0xffb012,
      free: 0xffa040,
      repair: 0x1f8a66,
      // The run-up gives way near the break, so that the pod is not swamped by its own warning.
      chevronFade: 26,
      modules: { boostGantry: 'RouteArch', altGantry: 'RouteArch', board: 'ArrowPost', lip: 'JumpLip' },
    },
    dim: 0.45,
  },
  lamps,
  // Ash, not spray: grey-brown rolled up behind the ships, lit warm by the flows and by the
  // engines only close in. Flakes and embers are the world's own (lavaflow.ts).
  medium: {
    ...EMBERS,
    color: [0.075, 0.05, 0.036],
    lamps: 0.16,
    bright: [2.8, 0.75, 0.1],
    sheet: { count: 44, opacity: 0.24, size: 1.15, height: 0.8 },
    wake: { rate: 30, opacity: 0.24, size: [1.8, 7.5], life: 1.6 },
    grains: { rate: 90, opacity: 0.9, size: 0.0022, life: 0.6, up: 2.4, out: 4, gravity: -1.2, carry: [0.92, 0.09] },
  },
  probe: true,
  // White and orange is the player's alone on this course.
  reserved: { paints: [0], swap: 7 },
}
