/*
 * Tileable PBR surface sets, made by tools/models/surfaces.py. Every file repeats at its
 * edges. base is sRGB, normal is tangent space (+Y up), orm is occlusion (R), roughness (G)
 * and metalness (B). `metres` is what one repeat covers. They travel in data/core.js, and
 * only those a world asks for reach the graphics card.
 *
 * Load them with surfaceMaps() for ordinary three geometry (V up). For glTF geometry from
 * the kits use pack.map(), and a normalScale of (s, -s).
 */
import type { Pack } from './packs.ts'

export type SurfaceSet = { base: string; normal: string; orm: string; metres: number }

const set = (name: string, metres: number): SurfaceSet => ({
  base: `surf_${name}_base.webp`,
  normal: `surf_${name}_normal.webp`,
  orm: `surf_${name}_orm.webp`,
  metres,
})

/** Maglev deck, 8 x 8 m at 2048 px: U across with rail strips at .3 and .7, V along. */
export const ROAD = set('road', 8)
/** Painted precast concrete with form seams and tie holes, 2048 px. */
export const CONCRETE = set('concrete', 4)
/** Riveted painted steel panels, 2048 px. */
export const PAINTED = set('painted', 4)
/** Brushed bare metal, grain along V, 1024 px. */
export const BRUSHED = set('brushed', 2)
/** Carbon twill, 1024 px. */
export const CARBON = set('carbon', 0.4)
/** Grey leaks and blotches to multiply over any base colour, 1024 px, about 8 m. */
export const GRIME = 'surf_grime.webp'
/** For the road set, 1024 px: R where water stands, G surface height, B fine stone. */
export const PUDDLE = 'surf_puddle.webp'
/** Droplets and runs on wet surfaces as a normal map, 1024 px, about 0.6 m. */
export const DROPLETS = 'surf_droplets_normal.webp'

export async function surfaceMaps(pack: Pack, set: SurfaceSet, anisotropy = 8, limit = Infinity) {
  const [map, normalMap, orm] = await Promise.all(
    [set.base, set.normal, set.orm].map((file, i) => pack.map(file, { anisotropy, limit, color: !i, flip: true })),
  )
  return { map, normalMap, orm, metres: set.metres }
}

/** A set ready for a material. `orm` holds occlusion, roughness and metalness. */
export type SurfaceMaps = Awaited<ReturnType<typeof surfaceMaps>>
