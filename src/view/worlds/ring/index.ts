/* Halo Station: a race round the outside and through the inside of a vast orbital ring. */
import { ION } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { cap, deck, furniture, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { scene } from './scene.ts'
import { air } from './layout.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'ring',
  theme,
  shots,
  budget: { high: 410, low: 190, textureMB: 70 },
  models: kit,
  scenery: scene,
  track: {
    road: deck,
    cap,
    skirt,
    furniture,
    underside: true,
    gantries: false,
    pads: { decal: 0.8, ring: 1.4, flare: [3, 2.5], near: 0.4, tint: { boost: 0xffa238, nova: 0xff9844 } },
    obstacles: { pylon: 'CargoPylon', drone: 'ServiceDrone', barrier: 'CrateBarrier' },
    obstacleMarks: {
      pylon: { ring: 0xffa020, outline: 0xffb050 },
      drone: { ring: 0xffa020, outline: 0xffc070 },
      barrier: { ring: 0xffa020, outline: 0xffb050 },
    },
    markings: {
      steel: 0x30343c,
      alt: 0xffc060,
      gore: 0xd8a060,
      boost: 0xff9418,
      warn: 0xff5a10,
      caution: 0xffb030,
      free: 0xffb050,
      repair: 0x46625c,
      chevronFade: 24,
      lip: { color: 0xff9418, bar: 1.3, withModule: true },
      modules: { boostGantry: 'RouteArch', altGantry: 'RouteArch', board: 'ArrowPost', lip: 'JumpLip' },
    },
    dim: 0.55,
  },
  lamps,
  air,
  medium: ION,
  probe: true,
  // White and orange is the player's alone on this course.
  reserved: { paints: [0], swap: 7 },
}
