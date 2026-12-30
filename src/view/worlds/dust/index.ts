/* Redwall Switchbacks: a strip mine climbing a red mesa in the last minutes before the storm. */
import { DUST } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { deck, furniture, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { scene } from './scene.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'dust',
  theme,
  shots,
  budget: { high: 220, low: 180, textureMB: 120 },
  models: kit,
  scenery: scene,
  track: {
    road: deck,
    skirt,
    cap: material => {
      material.color.set(0x8a6a58)
      material.metalness = 0.2
      material.emissive.set(0x0c0807)
    },
    furniture,
    underside: true,
    gantries: false,
    pads: { decal: 0.9, ring: 1.3, flare: [3, 2.5], near: 0.25, tint: { boost: 0x5f8ee0, nova: 0xff7a30 } },
    slick: { border: true },
    obstacles: { rock: 'Boulder', pylon: 'SurveyPylon' },
    obstacleMarks: {
      rock: { ring: 0xd8e6ff, outline: 0xb8d0ff },
      pylon: { ring: 0xd8e6ff },
    },
    markings: {
      steel: 0x6a524a,
      alt: 0xcfe0ff,
      gore: 0xb8ccee,
      boost: 0x3f68b8,
      warn: 0xff3a18,
      caution: 0xffc9a0,
      free: 0xa8c8ff,
      lip: { color: 0xcfe0ff, brightness: 1.7, depth: 1.8, height: 0.5, bar: 3 },
      modules: { boostGantry: 'RouteArch', altGantry: 'RouteArch', board: 'ArrowPost', lip: 'JumpLip' },
    },
    dim: 0.6,
  },
  lamps,
  // Red grit torn off a dry deck, and the plume of it behind.
  medium: {
    ...DUST,
    color: [0.2, 0.08, 0.045],
    lamps: 0.16,
    sheet: { count: 36, opacity: 0.17, size: 1.05, height: 0.7 },
    wake: { rate: 34, opacity: 0.09, size: [1.5, 5.5], life: 1.1 },
    grains: { rate: 240, opacity: 0.8, size: 0.0019, life: 0.45, up: 3.4, out: 6, gravity: 6 },
  },
  probe: true,
  reserved: { paints: [0], swap: 6 },
}
