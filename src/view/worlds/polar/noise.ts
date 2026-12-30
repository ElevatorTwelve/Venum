/* Seeded value noise for what is shaped at run time: ice sheet, walls, vaults and crevasses. */

function hash(x: number, z: number) {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** 0..1 in the plane. */
export function noise(x: number, z: number) {
  const ix = Math.floor(x),
    iz = Math.floor(z)
  let fx = x - ix,
    fz = z - iz
  fx *= fx * (3 - 2 * fx)
  fz *= fz * (3 - 2 * fz)
  const a = hash(ix, iz),
    b = hash(ix + 1, iz),
    c = hash(ix, iz + 1),
    d = hash(ix + 1, iz + 1)
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz
}
export const fbm = (x: number, z: number) =>
  noise(x, z) * 0.6 + noise(x * 2.7 + 9, z * 2.7) * 0.28 + noise(x * 7.1, z * 7.1 + 3) * 0.12
export const ridged = (x: number, z: number) => 1 - Math.abs(2 * noise(x, z) - 1)
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
