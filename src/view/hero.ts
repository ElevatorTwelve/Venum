/*
 * The player's ship carries its own lighting: four lamps, placed by world.ts. How strong they
 * are and what colour belongs to the world in hand (Theme.hero), so that the hull is lit like
 * its scene; tools/shiplight.mjs measures that. Rivals close by on the grid and in the opening
 * cinematic are lent the key and the fill, so that ships side by side are lit alike.
 */
import * as T from 'three'
import type { Hero, Theme } from './worlds/types.ts'

/** The hero's lamps on a cold night: what Theme.hero changes. */
export const HERO: Hero = { key: [0xcfe6ff, 46], bounce: [0xff6a2a, 15], fill: [0xdfe9ff, 17], head: [0xcfe6ff, 14] }
/** Where the key and the fill hang in the ship's frame, [right, up, back] metres, and their reach. */
export const KEY_AT: [number, number, number] = [-3.6, 4.4, -2.8]
export const FILL_AT: [number, number, number] = [1.4, 3.2, 4.2]
export const KEY_REACH = 12
export const FILL_REACH = 10

export type Held = { color: T.Color; power: number }
export type Lamps = Record<keyof Hero, Held>

const luminance = (c: T.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b

/**
 * The world's four lamps at full power. `tint` moves the key's and the fill's colour that share
 * of the way from white to the colour of the world's sun, at the same brightness.
 */
export function heroLamps({ hero, light }: Pick<Theme, 'hero' | 'light'>): Lamps {
  const set = { ...HERO, ...hero }
  const tint = hero?.tint ?? 0
  const lamp = ([color, power]: [number, number], share = 0): Held => {
    const own = new T.Color(color)
    if (!share) return { color: own, power }
    const sun = new T.Color(light.sun)
    sun.multiplyScalar(1 / Math.max(sun.r, sun.g, sun.b, 1e-6))
    const mixed = new T.Color(1, 1, 1).lerp(sun, share)
    return { color: mixed, power: (power * luminance(own)) / luminance(mixed) }
  }
  return { key: lamp(set.key, tint), bounce: lamp(set.bounce), fill: lamp(set.fill, tint), head: lamp(set.head) }
}

/** Seconds before the cinematic ends over which its own lift gives way to the race's. */
const HANDOVER = [0.8, 2.3] as const

/**
 * The share of the lamps' power in force. `left` is the seconds left of the opening cinematic,
 * nothing while racing.
 */
export function heroLift(hero: Theme['hero'], left?: number) {
  const race = hero?.lift ?? 1
  if (left === undefined) return race
  const cine = hero?.cine ?? race
  return race + (cine - race) * T.MathUtils.smoothstep(left, ...HANDOVER)
}

/**
 * The share of the hero's key and fill that a rival `away` metres from the player is lent:
 * all of it close by, none past 45 m, and none once the race is two seconds old.
 */
export function rivalShare(hero: Theme['hero'], away: number, raced: number, cinematic: boolean) {
  const here = cinematic ? 1 : 1 - T.MathUtils.clamp(raced / 2, 0, 1)
  return (hero?.rivals ?? 0) * here * (1 - T.MathUtils.smoothstep(away, 18, 45))
}

/** How much of a lamp's power reaches a surface `d` metres off, as the light grid fades it (lights.ts). */
export const falloff = (d: number, reach: number) => {
  const fade = Math.max(0, 1 - (d / reach) ** 4)
  return (fade * fade) / (d * d * 0.35 + 2)
}
