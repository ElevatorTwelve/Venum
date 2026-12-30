/* Event Horizon: the last course, on the wreck of a ring in orbit about a black hole. */
import type * as T from 'three'
import { ION } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { cap, deck, furniture, outline, skirt } from './furniture.ts'
import { kit } from './kit.ts'
import { lamps } from './lamps.ts'
import { scene } from './scene.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'void',
  theme,
  shots,
  budget: { high: 390, low: 180, textureMB: 130 },
  models: kit,
  scenery: scene,
  track: {
    road: deck,
    cap,
    skirt,
    furniture,
    underside: true,
    gantries: false,
    pads: { decal: 1, ring: 1.1, flare: [2.5, 2], near: 0.2, style: 'outline', tint: { boost: 0x8a70e0, nova: 0xffa860, power: 0x9a80ff, credit: 0xd8ccff }, pickup: { color: 0x9a80ff, scale: 0.7 } },
    // Coolant spilled from the containment: a border of light round it and a violet skin.
    slick: {
      border: true,
      material: material => {
        material.color.set(0x8a70d0)
        material.emissive.set(0x2a1a60)
        material.emissiveMap = material.alphaMap
        material.emissiveIntensity = 0.6
      },
    },
    obstacles: { rock: 'Wreck', pylon: 'Bollard', drone: 'SentryDrone', barrier: 'Skid' },
    obstacleMarks: {
      rock: { ring: 0xffa030 },
      pylon: { ring: 0xffa030 },
      drone: { ring: 0xffa030 },
      barrier: { ring: 0xffa030 },
    },
    // Violet for the way, the disk's amber for danger only.
    markings: {
      steel: 0x2a2836,
      hazard: 0xff8a30,
      alt: 0xd8d0ff,
      gore: 0xa898e8,
      boost: 0x6a54c8,
      // Thin chevrons in outline: the deck stays dark between them.
      material: (material, part) => {
        if (part === 'chevron-boost') outline(material as T.MeshBasicMaterial)
      },
      warn: 0xff8a30,
      caution: 0xffb860,
      free: 0xd8d0ff,
      repair: 0x566890,
      chevronFade: 38,
      lip: { color: 0xff8a30, brightness: 3, depth: 2.4, height: 0.6, bar: 2.2 },
      modules: { boostGantry: 'RouteArch', altGantry: 'RouteArch', board: 'ArrowPost', lip: 'JumpLip' },
    },
    dim: 0.85,
  },
  lamps,
  // No air and no water: only grit and ion haze torn off the plates close to the hulls.
  medium: {
    ...ION,
    ion: { color: 0xb8a8f0, power: 9, reach: 11 },
    color: [0.1, 0.075, 0.12],
    falling: undefined,
    rings: false,
    wake: { rate: 30, opacity: 0.17, size: [1.2, 4.5], life: 0.8 },
    grains: { rate: 180, opacity: 0.6, size: 0.0013, life: 0.3, up: 3, out: 5, gravity: 2 },
  },
  probe: true,
}
