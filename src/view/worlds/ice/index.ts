/* Glass Tide: a frozen ocean moon at twilight under its ringed giant. */
import type { MediumSpec } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { cap, deck, furniture, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { PLANET } from './places.ts'
import { scene } from './scene.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

/** Ice thrown up as powder and bright chips, and diamond dust that flashes toward the planet. */
const DIAMOND: MediumSpec = {
  color: [0.11, 0.18, 0.3],
  lamps: 0.4,
  sheet: { count: 34, opacity: 0.11, size: 0.85, height: 0.95 },
  wake: { rate: 36, opacity: 0.065, size: [1, 5], life: 0.9 },
  grains: { rate: 520, opacity: 0.95, size: 0.0021, life: 0.45, up: 6, out: 8, gravity: 8 },
  // Crystals in the air show only where they are backlit or cross a lamp's cone.
  falling: {
    velocity: [0.5, -0.7, 0.3],
    color: [0, 0, 0],
    backlit: [0.2, 0.3, 0.46],
    toward: [PLANET.x, PLANET.y, PLANET.z],
  },
}

export const world: WorldModule = {
  key: 'ice',
  theme,
  shots,
  budget: { high: 380, low: 190, textureMB: 170 },
  models: kit,
  sites: { spacing: 58, clear: 34, share: 0.8 },
  scenery: scene,
  track: {
    road: deck,
    skirt,
    furniture,
    underside: true,
    gantries: false,
    cap,
    pads: { decal: 1, ring: 1.4, flare: [2.6, 2.2], near: 0.45, cinematic: false },
    // The obstacle is a fallen plate of the shell with its own amber lamp frozen in.
    obstacles: { rock: 'Boulder', pylon: 'Beacon' },
    obstacleMarks: { rock: { collar: false, beacon: false, ring: 0xff8a1e }, pylon: { beacon: false, collar: false, ring: 0xff8a1e } },
    markings: {
      boost: 0xffa030,
      repair: 0x58c8c0,
      steel: 0x273140,
      modules: { lip: 'GapLip' },
      // The run-up fades out before the lip, so that the drop past it is the brightest thing.
      chevronFade: 30,
    },
    // Clear dark ice; its cracks and frosted edge are the world's own (scene.ts).
    slick: {
      material: material => {
        material.color.set(0x16324c)
        material.opacity = 0.7
      },
    },
    dim: 0.45,
  },
  lamps,
  medium: DIAMOND,
  probe: true,
  reserved: { paints: [0], swap: 7 },
}
