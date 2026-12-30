/* Prism Hollow: a cavern of near-black rock, daylight falling through its roof on to crystal. */
import { DUST } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { cap, deck, furniture, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { scene } from './scene.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'crystal',
  theme,
  shots,
  budget: { high: 390, low: 200, textureMB: 80 },
  models: kit,
  scenery: scene,
  track: {
    road: deck,
    skirt,
    furniture,
    underside: true,
    gantries: false,
    pads: { decal: 1.2, ring: 1.6, flare: [3, 2.5], near: 0.4, cinematic: false, tint: { boost: 0xb070ff } },
    cap,
    obstacles: { rock: 'Fallen', pylon: 'Beacon' },
    obstacleMarks: {
      rock: { ring: 0xc890ff, outline: 0x9c7ad8 },
      pylon: { ring: 0xdfe8ff, outline: 0x9fb4e0 },
    },
    // One accent and a cold relief: no cyan boards, no mint.
    markings: {
      steel: 0x262830,
      alt: 0xcfe0ff,
      gore: 0x9a80d0,
      boost: 0xa050ff,
      warn: 0xb060ff,
      caution: 0xdfe8ff,
      free: 0x9a60ff,
      repair: 0x4c3a86,
      chevronFade: 24,
      modules: { boostGantry: 'RouteArch', altGantry: 'RouteArch', board: 'ArrowPost', lip: 'JumpLip' },
    },
    dim: 0.5,
  },
  lamps,
  // Fine stone dust and glittering grit, lit cold.
  medium: {
    ...DUST,
    color: [0.04, 0.046, 0.066],
    bright: [0.9, 0.6, 1.9],
    lamps: 0.08,
    sheet: { count: 26, opacity: 0.13, size: 0.85, height: 0.55 },
  },
  probe: true,
}
