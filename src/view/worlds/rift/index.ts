/* Ember Rift: slot canyons at sunset, and one great works on its mesa where the sun goes down. */
import { DUST } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { furniture, road, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { scene } from './scene.ts'
import { shots } from './shots.ts'
import { sunlit } from './sunlit.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'rift',
  theme,
  shots,
  budget: { high: 250, low: 110, textureMB: 130 },
  models: kit,
  sites: { spacing: 68, clear: 46, share: 0.62 },
  scenery: scene,
  track: {
    road,
    skirt,
    furniture,
    underside: true,
    // The deck's edges and belly: scorched iron, not the engine's blue steel.
    cap: material => sunlit(material).color.set(0x3a2b28),
    gantries: false,
    // Thin frames in the works' own amber, faint under the lens and gone from the cinematic.
    pads: { decal: 1.0, ring: 1.3, flare: [3, 2.5], near: 0.3, style: 'outline', cinematic: false, tint: { boost: 0xffb45a } },
    markings: { repair: 0x62809c },
    dim: 0.45,
  },
  lamps,
  // Dust in two tails: the sheets torn off the flanks are thick for a ship's length, the plume
  // behind is brief, and clear road shows between them. Lit by the lamps it passes, so that it
  // has a light side and a dark one.
  medium: {
    ...DUST,
    color: [0.27, 0.12, 0.045],
    lamps: 0.3,
    sheet: { count: 60, opacity: 0.3, size: 0.7, height: 0.95 },
    wake: { rate: 46, opacity: 0.17, size: [1, 5.2], life: 1.2 },
    grains: { rate: 420, opacity: 0.9, size: 0.0021, life: 0.5, up: 4.5, out: 5, gravity: 8 },
  },
  probe: true,
}
