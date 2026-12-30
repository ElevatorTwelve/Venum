/* Neon Harbor: the reference world. Canyon walls of a rain city, one monument, one sky break. */
import { wetDeck } from '../../skins.ts'
import { WATER } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { city } from './city.ts'
import { furniture, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'harbor',
  theme,
  shots,
  // The kit of stacked towers, spans and galleries has many modules, near and far.
  budget: { high: 400, low: 130, textureMB: 200 },
  models: kit,
  sites: { spacing: 55, clear: 57, share: 0.54 },
  scenery: city,
  track: {
    road: wetDeck,
    skirt,
    furniture,
    underside: true,
    gantries: false,
    // The pads keep their hues and give up the lead to the ship.
    pads: { decal: 1.1, ring: 1.3, flare: [3, 2.5] },
    dim: 0.45,
  },
  lamps,
  medium: WATER,
  probe: true,
  // Vermilion and white is the player's alone on this course.
  reserved: { paints: [0], swap: 7 },
}
