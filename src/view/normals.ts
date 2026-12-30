/* Tangent-space normal maps from height fields. */
import * as T from 'three'

/**
 * Sobel slopes of a tileable height field. Row 0 is v = 0, the order of a data texture.
 * `strength` is the height in texels of a step of 1 in the field.
 */
export function heightToNormal(height: ArrayLike<number>, w: number, h: number, strength: number) {
  const out = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    const up = ((y + 1) % h) * w,
      at = y * w,
      down = ((y + h - 1) % h) * w
    for (let x = 0; x < w; x++) {
      const l = (x + w - 1) % w,
        r = (x + 1) % w
      const du = height[up + r] + 2 * height[at + r] + height[down + r]
      const nx = ((height[up + l] + 2 * height[at + l] + height[down + l] - du) / 8) * strength
      const dv = height[up + l] + 2 * height[up + x] + height[up + r]
      const ny = ((height[down + l] + 2 * height[down + x] + height[down + r] - dv) / 8) * strength
      const s = 127.5 / Math.hypot(nx, ny, 1)
      const k = (at + x) * 4
      out[k] = Math.round(127.5 + nx * s)
      out[k + 1] = Math.round(127.5 + ny * s)
      out[k + 2] = Math.round(127.5 + s)
      out[k + 3] = 255
    }
  }
  return out
}

export function normalMap(height: ArrayLike<number>, w: number, h: number, strength: number) {
  const map = new T.DataTexture(heightToNormal(height, w, h, strength), w, h)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

/** A canvas-style field, top row first, turned the way its texture samples it. */
export function flipRows(field: ArrayLike<number>, w: number, h: number) {
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) out[(h - 1 - y) * w + x] = field[y * w + x]
  return out
}
