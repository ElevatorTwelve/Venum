/*
 * assets/worlds/crystal.glb: Prism Hollow's kit (tools/models/worlds/crystal/), in metres, +Y up.
 * Unless said otherwise the pivot is the centre of the base. A module is a Group of at most four
 * meshes, one per shared material (cy_rock, cy_gem, cy_metal, cy_glow). Rock carries no UVs: it
 * is mapped from three sides in world space. The colour of a crystal's vertices is data, not
 * paint. "(+far)" also has a light "name_far". Sizes are X x Y x Z.
 *
 * Cavern
 *   WallFlood            work lamp on an outrigger off the deck's edge, thrown up the rock.
 *   PillarA/B (+far)     about 40 x 112 x 40   A column from floor to roof, scaled to fit.
 *   SpikeA/B (+far)      about 22 x 38 x 22    Stalagmites; turned over they hang from the roof.
 *   DripA (+far)         the same without the fallen blocks, for the roof.
 *   RubbleA (+far)       about 20 x 10 x 20    Fallen blocks.
 *   WallA/B/C (+far)     about 25 x 75 x 68    Canyon wall along Z, face toward -X, pivot at the
 *                                              deck's height on the face.
 *   ArchA/B (+far)       about 56 x 55 x 18    A natural bridge over the road, pivot on the deck,
 *                                              clear inside |x| <= 16 and 12 m up.
 *   GeodeRib (+far)      about 50 x 40 x 9     A ring of rock lined with crystal over the road,
 *                                              clear inside |x| <= 13 and 11 m up.
 * Crystal
 *   ClusterA/B/C (+far)  about 30 x 45 x 30    Big clusters on their roots.
 *   Heart (+far)         about 150 x 265 x 150 The one great spire.
 *   Stumps, Prone (+far) A broken spire and a fallen prism.
 *   Shards               4 x 5 x 4             A small clump.
 * Track
 *   Barrier (+far), BarrierLeft (+far)         Rail for the right and the left, 4 m along Z.
 *   Kerb                 0.8 x 0.1 x 4
 *   StartGate            34 x 23 x 4           The headframe over the road.
 *   PierHead, PierShaft                        Under the deck; the shaft is 10 m, stacked in Y.
 *   LampMast             4 x 32 x 5            Mine lamp beside the road, head toward -X.
 *   Derrick (+far)       38 x 55 x 9           For scale, out in the cavern.
 *   MineDeck             24 x 29 x 14          Working platform on legs, floor at its pivot.
 *   Fallen, Beacon                             Obstacles of radius 1.
 *   RouteArch, ArrowPost, JumpLip, LoopRib     The track's own markings' structures.
 *   cy_deck              Never placed: the loader hangs the deck's maps on it.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import { patch } from '../../shading.ts'
import type { Quality } from '../types.ts'
import { gemMaterial, rockMaterial } from './materials.ts'

export async function kit(pack: Pack, { anisotropy, limit }: Quality) {
  const set = async (name: string, flip = false) => {
    const [map, normalMap, orm] = await Promise.all(
      ['base', 'normal', 'orm'].map((k, i) =>
        pack.map(`${name}_${k}.webp`, { anisotropy, limit, color: i === 0, flip }),
      ),
    )
    return { map, normalMap, orm }
  }
  const [scene, rock, steel, glow, deck] = await Promise.all([
    pack.model('model.glb'),
    set('rock'),
    set('steel'),
    pack.map('glow.webp', { anisotropy, limit, color: true }),
    set('deck', true),
  ])
  const metal = new T.MeshStandardMaterial({
    map: steel.map,
    normalMap: steel.normalMap,
    roughnessMap: steel.orm,
    roughness: 1,
    metalness: 0.55,
    vertexColors: true,
  })
  metal.normalScale.set(1, -1)
  metal.envMapIntensity = 0.7
  // Low has no grade to lift its blacks: the steel carries a little of the cavern's air.
  const low = new T.MeshBasicMaterial({ map: steel.map, color: 0x8c96b4, vertexColors: true })
  low.userData.shared = true
  patch(low, 'cy metal low', shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'outgoingLight += vec3(.024, .028, .042);\n#include <opaque_fragment>',
    )
  })
  metal.userData.simple = low
  const lit = new T.MeshStandardMaterial({
    color: 0x101010,
    map: glow,
    emissiveMap: glow,
    emissive: 0xffffff,
    emissiveIntensity: 2,
    roughness: 0.4,
    metalness: 0.2,
    vertexColors: true,
  })
  const made = new Map<string, T.MeshStandardMaterial>([
    ['cy_rock', rockMaterial(rock)],
    ['cy_gem', gemMaterial()],
    ['cy_metal', metal],
    ['cy_glow', lit],
  ])
  for (const [name, m] of made) {
    m.name = name
    m.userData.shared = true
  }
  scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    const name = (o.material as T.Material).name
    const geometry = o.geometry as T.BufferGeometry
    geometry.userData.shared = true
    if (name === 'cy_gem' && geometry.hasAttribute('color')) {
      geometry.setAttribute('gem', geometry.getAttribute('color'))
      geometry.deleteAttribute('color')
    }
    o.material = made.get(name)!
  })
  // Maps with nowhere else to live ride on scraps of the kit, released with the world.
  const carry = (name: string, maps: T.MeshStandardMaterialParameters) => {
    const material = new T.MeshStandardMaterial(maps)
    material.name = name
    material.userData.shared = true
    scene.getObjectByName(name)!.traverse(o => {
      if (o instanceof T.Mesh) o.material = material
    })
  }
  carry('cy_deck', { map: deck.map, normalMap: deck.normalMap, roughnessMap: deck.orm })
  return [...scene.children]
}
