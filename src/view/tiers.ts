/*
 * The quality tiers, in one table. `Auto` starts on High and steps down as frames run long
 * (device.ts). All three draw with the same programs, so a step compiles nothing.
 */

export type TierName = 'low' | 'medium' | 'high'

export type Tier = {
  name: TierName
  /** The floating-point post chain: air, occlusion, temporal resolve, motion blur, bloom, grade. */
  post: boolean
  /** Sun shadows: the cached atlas and the cascades. */
  shadows: boolean
  /** Width of each of the two cascades in texels. */
  cascade: number
  /** The wet road's mirror: its width, 0 for none, and how many frames apart it is drawn. */
  mirror: number
  mirrorEvery: number
  /** Screen-space reflections past the mirror's plane. */
  reflections: boolean
  /** Frames between the faces of the probe that follows the player, 0 for the start line's only. */
  probe: number
  /** Samples of the air pass and of occlusion, as a share of High's. */
  samples: number
  /** Lit spray, falling drops and the like. Without it, plain streaks. */
  medium: boolean
  /** Internal resolution: the most pixels drawn, and the most a CSS pixel is scaled. */
  pixels: number
  scale: number
  /** Widest maps, in texels: the player's hull (base, normal, orm, mask), the others, the world. */
  hero: [number, number, number, number]
  rivals: number
  world: number
}

export const TIERS: Record<TierName, Tier> = {
  high: {
    name: 'high',
    post: true,
    shadows: true,
    cascade: 2048,
    mirror: 640,
    mirrorEvery: 1,
    reflections: true,
    probe: 4,
    samples: 1,
    medium: true,
    pixels: 3_800_000,
    scale: 2,
    // Full size. The hero's occlusion-roughness and mask carry only broad tone, so half does;
    // rivals are never close enough to show more than 1K. Together that is 280 MB.
    hero: [4096, 4096, 2048, 2048],
    rivals: 1024,
    world: 4096,
  },
  medium: {
    name: 'medium',
    post: true,
    shadows: true,
    cascade: 1024,
    mirror: 384,
    mirrorEvery: 2,
    reflections: false,
    probe: 0,
    samples: 0.5,
    medium: true,
    pixels: 1_600_000,
    scale: 1,
    hero: [2048, 2048, 1024, 1024],
    rivals: 1024,
    world: 1024,
  },
  low: {
    name: 'low',
    post: false,
    shadows: false,
    cascade: 1024,
    mirror: 0,
    mirrorEvery: 1,
    reflections: false,
    probe: 0,
    samples: 0.5,
    medium: false,
    pixels: 520_000,
    scale: 0.8,
    hero: [1024, 1024, 1024, 1024],
    rivals: 1024,
    world: 1024,
  },
}

export const tierOf = (tier: TierName | boolean) => TIERS[tier === true ? 'high' : tier === false ? 'low' : tier]
