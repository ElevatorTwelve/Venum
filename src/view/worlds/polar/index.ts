/* Polar Crown: an ice cap in the polar night, a viaduct of black ice and one drilling crown drawn in strip light. */
import type { WorldModule } from '../types.ts'
import { furniture, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { spindrift } from './medium.ts'
import { road } from './road.ts'
import { scene } from './scene.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'polar',
  theme,
  shots,
  budget: { high: 420, low: 175, textureMB: 160 },
  models: kit,
  sites: { spacing: 200, clear: 70, share: 0.1 },
  scenery: scene,
  track: {
    road,
    skirt,
    furniture,
    underside: true,
    gantries: false,
    // Lit panels on the black deck, dim close to the lens, and none in the opening.
    pads: {
      decal: 0.6,
      ring: 1,
      flare: [3, 2.5],
      near: 0.6,
      cinematic: false,
      // Ice white and glacier blue: no cyan, no green, no sodium.
      tint: { boost: 0x58a0ff, nova: 0xf2f6ff, power: 0x6c98ff },
    },
    markings: { alt: 0xbfdcff, gore: 0xbfdcff, boost: 0x8cc0ff, free: 0xdcecff, repair: 0x6f94d8, steel: 0x1a212e },
    dim: 0.45,
  },
  lamps,
  medium: spindrift,
  probe: true,
}
