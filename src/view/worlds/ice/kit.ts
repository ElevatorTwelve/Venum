/*
 * assets/worlds/ice.glb: Glass Tide's kit (tools/models/worlds/ice/), in metres, +Y up. Unless
 * said otherwise the pivot is the centre of the base and "forward" is -Z. A module is a Group of
 * at most four meshes, one per shared material (ic_ice, ic_snow, ic_metal, ic_signs), so
 * modules() batches it. Vertex colours carry tint and occlusion. "name (+far)" also has a light
 * "name_far" for distance. Sizes are X x Y x Z; triangle counts are full / far.
 *
 * Track furniture
 *   Barrier (+far)        0.8 x 1.4 x 4      718/26. Heated cryogenic rail for the RIGHT side:
 *                                             vermilion chevron face toward -X. Every 4 m.
 *   BarrierLeft (+far)    0.8 x 1.4 x 4      the same for the LEFT side, face toward +X.
 *   Kerb                  0.8 x 0.1 x 4      520. Drain channel, road toward -X.
 *   StartGate            35.2 x 17.7 x 3.8   8.7k. 28.4 m clear between legs, 8.3 m below.
 *   PierHead               11 x 4.2 x 3.1    1.5k. Insulated cross-head under the deck.
 *   PierShaft             3.5 x 10 x 3       340. Scale in Y down to the ice.
 *   GapLip                 29 x 8.5 x 15.1   1.5k. Structure under a broken deck end; pivot at the
 *                                             deck's centre, face toward -Z (over the drop).
 *   Underdeck (+far)     28.4 x 1.4 x 12.3   6.4k/480. Beams, pipes and lamps under the main deck.
 *   ChannelRib (+far)    12.2 x 8.6 x 1.4    1.6k/164. Frame over the secret channel, 9.4 m clear.
 *   WorkLight (+far)      2.8 x 9.4 x 1.1    1.2k/122. Flood head on a lattice mast, arm toward +X.
 *   Marker                0.5 x 2.5 x 0.5    412. Survey post with an amber cap.
 *
 * Ice (the great forms are built by forms.ts, from the track)
 *   Floe (+far)           8.2 x 3.5 x 9.1    122/40. Rubble.
 *   Boulder (+far)        1.8 x 2.3 x 1.7    640/152. Obstacle of unit radius.
 *   Beacon (+far)         1.7 x 3.7 x 1.6    1.1k/190. Survey mast obstacle of unit radius.
 *
 * The works
 *   Tower (+far)          245 x 278 x 245    9.2k/3.2k. Drill tower, cable-stayed mast and drums;
 *                                             pivot at the melt pool's surface. ONE per course.
 *   Pylon (+far)           30 x 123 x 30      1.6k/412. Relay mast, crossarm along X.
 *   Drum (+far)          20.3 x 10.2 x 8     1.3k/280. Ice-processing drum.
 *   Pipe (+far)           2.6 x 2.6 x 16     776/200. Insulated line, along Z.
 *   Maps                  one small box, never placed: the loader hangs the ground's ('ground'),
 *                         the deck's ('deck') and the slick sheets' ('veins') maps on it.
 *
 * Textures of its own are in assets/tex/ice/: ice, snow, metal and deck sets, the sign atlas
 * and the vein mask. The build packs all of this into data/world-ice.js.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import { surface } from '../../shading.ts'
import type { Quality } from '../types.ts'
import { groundMaterial } from './terrain.ts'
import { theme } from './theme.ts'

export async function kit(pack: Pack, { anisotropy, limit }: Quality) {
  const load = (file: string, color = false) => pack.map(file + '.webp', { anisotropy, limit, color })
  const set = (name: string, orm = true) =>
    Promise.all([load(name + '_base', true), load(name + '_normal'), orm ? load(name + '_orm') : undefined])
  const [scene, ice, snow, metal, signs, veins] = await Promise.all([
    pack.model('model.glb'),
    set('ice'),
    set('snow', false),
    set('metal'),
    load('signs', true),
    load('veins'),
  ])
  const made = new Map<string, T.MeshStandardMaterial>()
  const dress = (name: string, maps: (T.Texture | undefined)[], look: T.MeshStandardMaterialParameters) => {
    const [map, normalMap, orm] = maps
    const m = new T.MeshStandardMaterial({ map, ...look })
    if (normalMap) m.normalMap = normalMap
    if (orm) m.aoMap = m.roughnessMap = m.metalnessMap = orm
    m.normalScale.set(1, -1)
    m.name = name
    m.vertexColors = true
    made.set(name, m)
    return m
  }
  const shared = { fill: theme.fx.fill, rim: { color: theme.light.rim, strength: theme.fx.rim } }
  surface(dress('ic_ice', ice, { roughness: 1, metalness: 0, envMapIntensity: 1.1 }), { ...shared, sss: theme.fx.sss })
  surface(dress('ic_snow', snow, { roughness: 0.82, metalness: 0 }), {
    ...shared,
    sss: { ...theme.fx.sss, strength: theme.fx.sss.strength * 0.4 },
  })
  surface(dress('ic_metal', metal, { roughness: 1, metalness: 1 }), shared)
  const lit = dress('ic_signs', [signs], { color: 0x1a1a1a, roughness: 0.35, metalness: 0.2 })
  lit.normalScale.set(1, 1)
  lit.emissiveMap = signs
  lit.emissive.set(0xffffff)
  lit.emissiveIntensity = 2.3
  for (const material of made.values()) material.userData.shared = true
  scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    o.geometry.userData.shared = true
    o.material = made.get((o.material as T.Material).name)!
  })

  // Maps for surfaces the world builds itself, hung on a module that is never placed.
  const maps = scene.getObjectByName('Maps')!
  const hold = (name: string, material: T.Material) => {
    material.userData.shared = true
    const mesh = new T.Mesh(new T.BufferGeometry(), material)
    mesh.name = name
    maps.add(mesh)
  }
  // The deck's maps run with three's own UVs, V up.
  const flipped = await Promise.all(
    ['deck_base', 'deck_normal', 'deck_orm'].map((f, i) => pack.map(f + '.webp', { anisotropy, limit, color: !i, flip: true })),
  )
  const road = new T.MeshStandardMaterial({ map: flipped[0], normalMap: flipped[1], roughnessMap: flipped[2] })
  road.metalnessMap = flipped[2]
  hold('deck', road)
  hold('ground', groundMaterial(made.get('ic_ice')!, made.get('ic_snow')!))
  hold('veins', new T.MeshStandardMaterial({ alphaMap: veins }))
  return [...scene.children]
}

/** One of the maps' materials. Undefined where the models are stand-ins, as under node. */
export const held = (model: T.Object3D, name: string) =>
  (model.getObjectByName(name) as T.Mesh | undefined)?.material as T.MeshStandardMaterial | undefined
