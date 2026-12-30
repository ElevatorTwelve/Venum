/*
 * Race numbers: heavy slanted digits drawn as polygons, one small texture a number. The same
 * figures as tools/models/bake.py, which decides where they go (assets/ships/<hull>.json).
 */
import * as T from 'three'

type Ring = [number, number][]
const box = (x0: number, y0: number, x1: number, y1: number): Ring => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
const round: Ring = [[0.18, 0], [0.82, 0], [1, 0.14], [1, 0.86], [0.82, 1], [0.18, 1], [0, 0.86], [0, 0.14]]
/** Outlines in a unit cell, y up. Rings after the first cut holes. */
const DIGITS: Ring[][] = [
  [round, box(0.32, 0.2, 0.68, 0.8)],
  [[[0.12, 0.8], [0.46, 1], [0.74, 1], [0.74, 0], [0.42, 0], [0.42, 0.72], [0.12, 0.6]]],
  [[[0, 1], [0.84, 1], [1, 0.86], [1, 0.52], [0.84, 0.4], [0.32, 0.4], [0.32, 0.2], [1, 0.2], [1, 0], [0, 0], [0, 0.48], [0.16, 0.6], [0.68, 0.6], [0.68, 0.8], [0, 0.8]]],
  [[[0, 1], [0.84, 1], [1, 0.86], [1, 0.62], [0.86, 0.5], [1, 0.38], [1, 0.14], [0.84, 0], [0, 0], [0, 0.2], [0.68, 0.2], [0.68, 0.4], [0.24, 0.4], [0.24, 0.6], [0.68, 0.6], [0.68, 0.8], [0, 0.8]]],
  [[[0.6, 1], [0.94, 1], [0.94, 0.42], [1, 0.42], [1, 0.22], [0.94, 0.22], [0.94, 0], [0.62, 0], [0.62, 0.22], [0, 0.22], [0, 0.42]], [[0.3, 0.42], [0.62, 0.42], [0.62, 0.78]]],
  [[[0, 1], [1, 1], [1, 0.8], [0.32, 0.8], [0.32, 0.6], [0.84, 0.6], [1, 0.46], [1, 0.14], [0.84, 0], [0, 0], [0, 0.2], [0.68, 0.2], [0.68, 0.4], [0, 0.4]]],
  [[[0.16, 1], [0.92, 1], [0.92, 0.8], [0.32, 0.8], [0.32, 0.6], [0.84, 0.6], [1, 0.46], [1, 0.14], [0.84, 0], [0.16, 0], [0, 0.14], [0, 0.86]], box(0.32, 0.2, 0.68, 0.4)],
  [[[0, 1], [1, 1], [1, 0.78], [0.56, 0], [0.2, 0], [0.66, 0.78], [0, 0.78]]],
  [
    [[0.16, 0], [0.84, 0], [1, 0.14], [1, 0.38], [0.88, 0.5], [1, 0.62], [1, 0.86], [0.84, 1], [0.16, 1], [0, 0.86], [0, 0.62], [0.12, 0.5], [0, 0.38], [0, 0.14]],
    box(0.32, 0.18, 0.68, 0.4),
    box(0.32, 0.6, 0.68, 0.82),
  ],
  [[[0.84, 0], [0.08, 0], [0.08, 0.2], [0.68, 0.2], [0.68, 0.4], [0.16, 0.4], [0, 0.54], [0, 0.86], [0.16, 1], [0.84, 1], [1, 0.86], [1, 0.14]], box(0.32, 0.6, 0.68, 0.8)],
]
const WIDE = 384,
  HIGH = 256
const made = new Map<string, T.Texture>()

/** White figures on black. Kept for the life of the page: there are a dozen at most. */
export function numberMap(text: string) {
  let map = made.get(text)
  if (map) return map
  const canvas = document.createElement('canvas')
  canvas.width = WIDE
  canvas.height = HIGH
  const c = canvas.getContext('2d')!
  c.fillStyle = '#000'
  c.fillRect(0, 0, WIDE, HIGH)
  c.fillStyle = '#fff'
  const slant = 0.16,
    gap = 0.07
  const each = (1 - slant - gap * (text.length - 1)) / text.length
  for (const [i, digit] of [...text].entries()) {
    c.beginPath()
    for (const ring of DIGITS[Number(digit)]) {
      ring.forEach(([x, y], k) => {
        const px = (x * each + i * (each + gap) + slant * y) * WIDE,
          py = (1 - y) * HIGH
        if (k) c.lineTo(px, py)
        else c.moveTo(px, py)
      })
      c.closePath()
    }
    c.fill('evenodd')
  }
  map = new T.CanvasTexture(canvas)
  map.anisotropy = 8
  map.userData.shared = true
  made.set(text, map)
  return map
}
