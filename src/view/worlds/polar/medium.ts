/* What the ships tear off the ice, and the spindrift that streams past the lens. */
import { SNOW, type MediumSpec } from '../../medium.ts'

export const spindrift: MediumSpec = {
  ...SNOW,
  color: [0.03, 0.05, 0.1],
  lamps: 0.6,
  sheet: { count: 56, opacity: 0.2, size: 1.05, height: 1.2 },
  // The roostertail: tall, soft and long.
  wake: { rate: 52, opacity: 0.09, size: [1.5, 7.5], life: 1.25 },
  grains: { rate: 260, opacity: 0.7, size: 0.0016, life: 0.6, up: 5.5, out: 6, gravity: 5 },
  // Wind-blown snow, nearly level, seen only where it crosses a light.
  falling: { velocity: [11, -1.6, 4], color: [0.008, 0.012, 0.022], backlit: [0, 0, 0], toward: [0.29, 0.14, -0.95] },
}
