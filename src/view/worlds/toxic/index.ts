/* Vitriol Mire: a chemical works drowned in an acid swamp, under a clouded moon. */
import { WATER } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { cap, deck, furniture, skirt, slick } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { scene } from './scene.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'toxic',
  theme,
  shots,
  budget: { high: 400, low: 200, textureMB: 80 },
  models: kit,
  sites: { spacing: 62, clear: 34, share: 0.7 },
  scenery: scene,
  track: {
    road: deck,
    skirt,
    furniture,
    underside: true,
    gantries: false,
    pads: { decal: 1.2, ring: 1.6, flare: [3.5, 3], near: 0.4, cinematic: false },
    cap,
    slick: { border: false, material: slick },
    obstacles: { rock: 'Boulder', drone: 'WorkDrone', barrier: 'Drums' },
    obstacleMarks: {
      rock: { ring: 0xff8a14, outline: 0xff8a14 },
      drone: { ring: 0xff6a10, outline: 0xffa040 },
      barrier: { ring: 0xffa012, outline: 0xc87820 },
    },
    // Orange and amber warn, cold white points the other way: no cyan, no mint, no green.
    markings: {
      steel: 0x2a2624,
      alt: 0xcfe0ff,
      gore: 0xbfd0f0,
      boost: 0xff7a1a,
      warn: 0xff4a10,
      caution: 0xffb012,
      free: 0xffa040,
      repair: 0x5a9cc8,
      chevronFade: 26,
      lip: { brightness: 2.2, bar: 1.3 },
      modules: { boostGantry: 'RouteArch', altGantry: 'RouteArch', board: 'ArrowPost', lip: 'JumpLip' },
    },
    dim: 0.5,
  },
  lamps,
  // Spray off a wet deck, grey in the lamps' light.
  medium: {
    ...WATER,
    color: [0.06, 0.075, 0.095],
    lamps: 0.3,
    sheet: { count: 44, opacity: 0.22, size: 0.95, height: 1.1 },
    wake: { rate: 28, opacity: 0.09, size: [1.5, 5.5], life: 1.1 },
    grains: { rate: 260, opacity: 0.7, size: 0.0016, life: 0.3, up: 4, out: 6, gravity: 9 },
    falling: undefined,
    rings: false,
  },
  probe: true,
  // White and orange is the player's alone on this course.
  reserved: { paints: [0], swap: 7 },
}
