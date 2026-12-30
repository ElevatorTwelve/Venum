/*
 * assets/worlds/polar.glb: Polar Crown's kit (tools/models/worlds/polar/), in metres, +Y up.
 * Unless said otherwise the pivot is the centre of the base and "forward" is -Z. A module is a
 * Group of at most four meshes, one per shared material (po_ice, po_snow, po_steel, po_lights),
 * so that instance() and modules() work on it and batch well. Vertex colours carry tint and
 * occlusion. "name (+far)" also has a light "name_far" for distance. Sizes are X x Y x Z.
 * Triangle counts are full / far.
 *
 * Track furniture
 *   Barrier (+far)        1.4 x 1.3 x 4      2.4k/22. Rail for the RIGHT side: amber chevrons
 *                                             toward -X, snow cap, drift behind. Every 4 m.
 *   BarrierLeft (+far)    1.4 x 1.3 x 4      the same for the LEFT side.
 *   Kerb                  0.8 x 0.1 x 4      288. Heated vent grating, road toward -X.
 *   StartGate            37.4 x 14.7 x 4.4   4.8k. 26 m clear between legs, 8.3 m below.
 *   PierHead               11 x 4.2 x 2.6    690. Steel bracket; its top meets the deck.
 *   PierShaft             3.4 x 10 x 2.4     1.1k. Stack or scale in Y down to the ice.
 *
 * The ice tunnels are swept at run time (vault.ts); the kit gives their steel and ice.
 *   GalleryRib (+far)      36 x 20 x 1.2     Rib, feet, brackets and a ring of strip.
 *   Icicles               0.8 x 4.6 x 6      40. A cluster hung from its pivot, along Z.
 *
 * Not placed: it carries the deck's maps to the road hook.
 *   PolarDeck            0.02 x 0.02 x 0.02  12.
 *
 * The station. The landmark, ONE per course, pivot on the ice under its middle; faces +Z.
 *   Derrick (+far)        200 x 270 x 120    6.9k/2.2k. Three decks on piles, a clad derrick,
 *                                             dome, second tower, dish and crane; hooded floods.
 *   Outpost (+far)         51 x 22 x 51      3.6k/667. Framed plates, lit door and stair, pipes, icicles.
 *
 * Fixtures and props. Every lamp has one.
 *   FloodPole             4.2 x 18 x 2       650. Sodium head at x = -2.3, 9 m up; mast to -9.
 *   Pylon                   4 x 65 x 44      116. Bridge mast and stays, flood at x = -2.4, 12 m.
 *   Marker                1.8 x 16 x 0.3     92. Mast with a red light on top.
 *   Cabin (+far)          7.3 x 10.8 x 12    564/152. Lit windows, drift toward -X.
 *   Dish (+far)           8.9 x 9.4 x 7.2    528/160
 *
 * The land. Walls, crevasses and ranges are swept at run time.
 *   SeracA (+far)          41 x 55 x 29      4.6k/686. Leaning towers of broken blocks, 10 m of foot.
 *   SeracB (+far)          37 x 45 x 29      4.9k/546
 *   Ridge (+far)           14 x 11 x 45      468/84. Pressure ridge of up-ended floe.
 *   Calf (+far)            15 x 11 x 9       401/164. Ice broken from a crevasse lip, merged with it.
 *
 * Textures of its own are in assets/tex/polar/: ice, snow, rock, steel and deck sets (base, normal,
 * orm), the deck's black ice mask, its grime and frost normals, and the light atlas. The build
 * packs all of this into data/world-polar.js.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import { patch } from '../../shading.ts'
import type { Quality } from '../types.ts'
import { iceMaterial, lowMaterial } from './icemat.ts'

export const MATERIALS = ['po_ice', 'po_snow', 'po_steel', 'po_lights']

/** The carrier of the deck's maps, which the road hook reads back by name. */
export const DECK = 'PolarDeck'

const maps = ([map, normalMap, orm]: (T.Texture | null)[]) => ({ map: map!, normalMap: normalMap!, orm: orm! })

export async function kit(pack: Pack, { anisotropy, limit }: Quality) {
  const load = (file: string, color = false, flip = false) => pack.map(file, { anisotropy, limit, color, flip })
  /** `color` false keeps a base map's values as stored, where the shader colours it itself. */
  const set = (name: string, flip = false, color = true) =>
    Promise.all([
      load(`${name}_base.webp`, color, flip),
      load(`${name}_normal.webp`, false, flip),
      load(`${name}_orm.webp`, false, flip),
    ])
  const [scene, ice, snow, rock, steel, deck, glow, mask, grime, frost] = await Promise.all([
    pack.model('model.glb'),
    set('ice', false, false),
    set('snow'),
    set('rock', false, false),
    set('steel'),
    set('deck', true),
    load('lights.webp', true),
    load('mask.webp', false, true),
    load('grime.webp', false, true),
    load('frost_normal.webp', false, true),
  ])
  const made = new Map<string, T.MeshStandardMaterial>()
  // Ice, snow and the black rock are one patched material (icemat.ts), shared by the kit and
  // the swept forms.
  const sets = { ice: maps(ice), snow: maps(snow), rock: maps(rock) }
  for (const name of ['po_ice', 'po_snow']) {
    const m = iceMaterial(sets, name === 'po_snow')
    m.userData.simple = lowMaterial(sets, name === 'po_snow')
    made.set(name, m)
  }
  const [map, normalMap, orm] = steel
  const painted = new T.MeshStandardMaterial({ map, normalMap, roughness: 1, metalness: 1 })
  painted.aoMap = painted.roughnessMap = painted.metalnessMap = orm
  painted.normalScale.set(1.8, -1.8)
  painted.aoMapIntensity = 1
  // The engine lays an AO map on indirect light alone, and here there is next to none: under
  // lamps the hollows must hold back the lamps' light too.
  patch(painted, 'polar steel', shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <aomap_fragment>',
      `#include <aomap_fragment>
      #ifdef USE_AOMAP
        float hollow = texture2D(aoMap, vAoMapUv).r;
        reflectedLight.directDiffuse *= hollow*hollow;
        reflectedLight.directSpecular *= hollow*hollow;
      #endif`,
    )
  })
  made.set('po_steel', painted)
  // The fixtures wear the steel's relief and hollows about their dark bezels.
  const lit = new T.MeshStandardMaterial({ color: 0x1a1a1a, map: glow, normalMap, roughness: 0.35, metalness: 0.2 })
  lit.normalScale.set(1, -1)
  lit.emissiveMap = glow
  lit.emissive.set(0xffffff)
  lit.emissiveIntensity = 2.1
  made.set('po_lights', lit)
  for (const [name, m] of made) {
    m.name = name
    m.vertexColors = true
    m.userData.shared = true
  }
  scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    o.geometry.userData.shared = true
    o.material = made.get((o.material as T.Material).name)!
  })
  // Three's own geometry runs V up, so the deck's maps were flipped as they were loaded.
  const road = new T.MeshStandardMaterial({ map: deck[0], normalMap: deck[1], roughnessMap: deck[2] })
  const extras = new T.MeshStandardMaterial({ map: grime, normalMap: frost, emissiveMap: mask })
  const carrier = scene.getObjectByName(DECK) as T.Mesh
  carrier.material = [road, extras]
  return [...scene.children]
}
