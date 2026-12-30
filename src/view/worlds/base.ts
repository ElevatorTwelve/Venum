/* What a new world starts from. World modules copy and change these; they never edit them. */
import type { PostLook, Theme } from './types.ts'

/** A neutral grade, which keeps a world as it was painted. */
export const PLAIN: PostLook = {
  exposure: 0.94,
  bloom: 0.045,
  occlusion: 0.75,
  shutter: 0.006,
  shaft: 0,
  glow: 0.6,
  haze: 0.004,
  drift: 0.4,
  lamps: 0.35,
  lift: [0, 0, 0],
  gamma: [1, 1, 1],
  gain: [1, 1, 1],
  shade: [0, 0, 0],
  saturation: 1.02,
  contrast: 1.09,
  vignette: 0.34,
  grain: 0.016,
  key: 0.17,
}

export const CLASSIC: [number, number, number, number] = [-650, 1330, -1110, 1060]
export const LOW: Theme['light']['low'] = [
  [0.47, 0.56, 0.7],
  [0.76, 0.65, 0.54],
]

