/*
 * Thunderhead Run: a sky causeway between refinery platforms adrift in a gas giant's storm, at
 * night, round a collector spire that drinks the lightning.
 */
import { WATER } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { flash } from './director.ts'
import { cap, deck, furniture, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { scene } from './scene.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'storm',
  theme,
  shots,
  budget: { high: 420, low: 210, textureMB: 96 },
  models: kit,
  scenery: scene,
  track: {
    road: deck,
    skirt,
    furniture,
    underside: true,
    gantries: false,
    pads: { decal: 1.1, ring: 1.8, near: 0.4, cinematic: false },
    cap,
    obstacles: { pylon: 'Arrester', drone: 'SurveyDrone', barrier: 'Barricade' },
    obstacleMarks: {
      pylon: { ring: 0xff8c1a, outline: 0xff8c1a },
      drone: { ring: 0xff8c1a, outline: 0xff8c1a },
      barrier: { ring: 0xff8c1a, outline: 0xff8c1a },
    },
    // One accent and the lightning's pale: warnings alone keep a safety orange.
    markings: {
      steel: 0x252a36,
      alt: 0xd4ccff,
      gore: 0xbcb4ee,
      boost: 0x35dcf4,
      warn: 0xff5a30,
      caution: 0xffb040,
      free: 0x7fe8f4,
      repair: 0x2a86a8,
      chevronFade: 26,
      modules: { boostGantry: 'RouteArch', altGantry: 'RouteArch', board: 'ArrowPost', lip: 'JumpLip' },
    },
    dim: 0.45,
  },
  lamps,
  medium: WATER,
  flash,
  probe: true,
}
