/*
 * The racers. assets/ships/<hull>.glb holds a group of three levels of detail (_L0, _L1, _L2)
 * that share one texture set in assets/tex/ (see tools/models/bake.py). Each hull is its own
 * chunk, data/ship-<hull>.js.
 */
import * as T from 'three'
import { THEMES } from '../race/catalog.ts'
import { LAMPS, skins, type Mark } from './damage.ts'
import type { Pack } from './packs.ts'

/** Distances in metres at which each level of detail takes over. */
export const SHIP_LODS = [0, 11, 45]

/** The finish each part ships with: the Factory theme, except for a calmer metallic sheen on paint. */
const stock = (name: string) => {
  const factory = THEMES[0].parts
  const at = ['Ceramic', 'Livery', 'Carbon', 'Alloy', 'Visor'].indexOf(name)
  if (name === 'Steel') return { color: '#404854', roughness: 0.75, metalness: 0.8 }
  const part = factory[at]
  const metalness = name === 'Ceramic' ? 0.14 : name === 'Livery' ? 0.24 : part.metalness
  return { color: part.color, roughness: part.roughness, metalness }
}

function shipMaterial(source: T.MeshStandardMaterial, hull: number): T.MeshStandardMaterial {
  const name = source.name
  if (LAMPS.includes(name)) {
    const lamp = new T.MeshStandardMaterial({ color: source.color, roughness: 0.2, metalness: 0.1 })
    lamp.name = name
    lamp.emissive.copy(source.color)
    lamp.emissiveIntensity = name === 'Hot' ? 3.1 : name === 'Ion' ? 1.7 : 2.2
    return lamp
  }
  // Paint and canopy sit under a clear coat.
  const coated = name === 'Ceramic' || name === 'Livery' || name === 'Visor'
  const m = coated
    ? new T.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.05 })
    : new T.MeshStandardMaterial()
  m.name = name
  const { color, roughness, metalness } = stock(name)
  m.color.set(color)
  m.roughness = roughness
  m.metalness = metalness
  // Without tangents, a glTF normal map's green channel runs against the UVs.
  m.normalScale.set(1, -1)
  m.vertexColors = true
  m.userData.skin = hull
  return m
}

const MAPS = ['base', 'normal', 'orm', 'mask']

/** One hull's maps, each capped at its own width. */
export const shipMaps = (pack: Pack, anisotropy: number, limits: number[]) =>
  Promise.all(MAPS.map((name, i) => pack.map(name + '.webp', { anisotropy, limit: limits[i], color: !i })))

/** Put a set of maps on a hull's materials, in place of any it wore. */
export function wear(group: T.Object3D, hull: number, [map, normalMap, orm, mask]: T.Texture[]) {
  skins[hull] = mask
  group.traverse(o => {
    const m = (o as T.Mesh).material as T.MeshStandardMaterial | undefined
    if (!m || m.userData.skin === undefined) return
    m.map = map
    m.aoMap = m.roughnessMap = m.metalnessMap = orm
    m.normalMap = normalMap
  })
}

/** Turn a hull's group into a T.LOD with its own materials, its maps still to be worn. */
export async function loadShip(pack: Pack, name: string, hull: number) {
  const scene = await pack.model('model.glb')
  const marks = pack.has('marks.json') ? pack.json<{ decals: Mark[] }>('marks.json').decals : []
  const group = scene.getObjectByName(name)!
  const made = new Map<string, T.Material>()
  group.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    o.geometry.userData.shared = true
    const source = o.material as T.MeshStandardMaterial
    let m = made.get(source.name)
    if (!m) {
      m = shipMaterial(source, hull)
      m.userData.shared = true
      m.userData.marks = marks
      made.set(source.name, m)
    }
    o.material = m
  })
  const lod = new T.LOD()
  lod.name = name
  SHIP_LODS.forEach((distance, i) => lod.addLevel(group.getObjectByName(name + '_L' + i)!, distance))
  return lod
}
