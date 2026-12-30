/* Leviathan Causeway: a night sea on an ocean world, and a road over it through a giant's bones. */
import { WATER } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { cap, deck, furniture, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { scene } from './scene.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'ocean',
  theme,
  shots,
  budget: { high: 240, low: 95, textureMB: 70 },
  models: kit,
  scenery: scene,
  track: {
    road: deck,
    cap,
    skirt,
    furniture,
    underside: true,
    gantries: false,
    pads: { decal: 1.1, ring: 1.3, flare: [3, 2.5], near: 0.4, tint: { boost: 0xffa030, nova: 0xff7a20 } },
    // Oil off the wreck lies on the flags: a hard border of light round it, a sick sheen on it.
    slick: {
      border: true,
      material: material => {
        material.color.set(0x5fb8b0)
        material.emissive.set(0x1a4a48)
        material.emissiveMap = material.alphaMap
        material.emissiveIntensity = 0.5
      },
    },
    obstacles: { rock: 'Boulder', pylon: 'Bollard', drone: 'BuoyDrone', barrier: 'Skid' },
    obstacleMarks: {
      rock: { ring: 0xff9a20, outline: 0xffa040 },
      pylon: { ring: 0xff9a20, outline: 0xffa040 },
      drone: { ring: 0xff8a18, outline: 0xffc070 },
      barrier: { ring: 0xff9a20 },
    },
    markings: {
      steel: 0x22282e,
      alt: 0xbfe4e8,
      gore: 0x9ac8d0,
      boost: 0xff8a18,
      warn: 0xff5a10,
      caution: 0xffb030,
      free: 0xffa040,
      repair: 0x33545e,
      chevronFade: 24,
      lip: { color: 0xff8a18, brightness: 2.4, height: 0.5, bar: 1.5 },
      modules: { boostGantry: 'RouteArch', altGantry: 'RouteArch', board: 'ArrowPost', lip: 'JumpLip' },
    },
    dim: 0.45,
  },
  lamps,
  // Spray torn off a flooded deck, moon grey.
  medium: {
    ...WATER,
    color: [0.085, 0.13, 0.16],
    falling: undefined,
    rings: false,
    wake: { rate: 34, opacity: 0.12, size: [1.6, 5.8], life: 1.1 },
    grains: { rate: 420, opacity: 0.85, size: 0.0017, life: 0.34, up: 5.5, out: 7.5, gravity: 9 },
  },
  probe: true,
  // White and orange is the player's alone on this course.
  reserved: { paints: [0], swap: 7 },
}
