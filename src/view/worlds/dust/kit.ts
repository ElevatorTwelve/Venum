/*
 * assets/worlds/dust.glb: Redwall Switchbacks' kit (tools/models/worlds/dust/), in metres, +Y up.
 * Unless said otherwise the pivot is the centre of the base and "forward" is -Z. A module is a
 * Group of at most two meshes, one per shared material (rw_steel, rw_rock, rw_glow). Vertex
 * colours carry tint, occlusion and the dust on what faces up. "(+far)" modules also have a
 * light "name_far" for distance. Sizes are X x Y x Z.
 *
 * Track furniture
 *   Barrier (+far)        0.8 x 1.3 x 4      Mine rail for the RIGHT side, chevrons toward -X.
 *   BarrierLeft (+far)    0.8 x 1.3 x 4      The same for the LEFT side, face toward +X.
 *   Kerb                  0.8 x 0.1 x 4      Sand-choked grating, road at -X.
 *   StartGate              34 x 24 x 3.4     Two lattice towers, truss and sign wall.
 *   RouteArch              28 x 20 x 1.7     Gantry for the BOOST and ALT ROUTE boards.
 *   ArrowPost               6 x 6.3 x 1.3    Mast and back plate of a fork's arrow board.
 *   JumpLip                27 x 5.3 x 2.5    Girders and torn rebar hung under a broken end.
 *   SurveyPylon             2 x 3.5 x 2      Obstacle, radius 1.
 *   Boulder               2.2 x 1.8 x 2      Obstacle, radius 1: a joint block, broken.
 *
 * Sandstone
 *   Fin (+far)             20 x 30 x 36      A split blade with a jagged crest.
 *   Hoodoo (+far)          24 x 28 x 24      Three leaning needles.
 *   Blocks (+far)          24 x 11 x 21      A fall of house sized blocks.
 *   Slab (+far)            30 x 30 x 40      A cuesta of tipped beds.
 *   Butte (+far)          130 x 62 x 110     A mesa: cap, steps, apron, a corner fallen.
 *   Ridge (+far)           60 x 66 x 170     A comb of seven pinnacles.
 *   Cuesta (+far)         160 x 60 x 90      A tipped table with a needle at its end.
 *   Escarpment (+far)     120 x 70 x 540     500 m of unbroken wall along Z.
 *   Talus (+far)            5 x 1.7 x 11     Rubble along the foot of a wall.
 *
 * The mine
 *   FloodMast (+far)      2.2 x 23 x 4.6     Six lamps looking down toward -X, heads at 21.4 up.
 *   Excavator             125 x 122 x 295    Bucket wheel excavator, wheel forward, pivot under
 *                                            the turntable.
 *   Dragline               54 x 90 x 137     Walking dragline, boom forward.
 *   Portal                 36 x 38 x 16      Rock gate over the secret way, clear inside |x| 6.5.
 *   Bridge                 34 x 164 x 950    The belt bridge and its four towers, deck at 132 to
 *                                            149 up, from the pivot toward -Z.
 *   Conveyor (+far)         6 x 13 x 24      A length of belt on a trestle, along Z.
 *   HaulTruck (+far)       10 x 9 x 16       A parked haul truck, headlamps forward.
 *
 *   rw_deck, rw_sand      Never placed: the loader hangs the maps of the deck and the sand on
 *                         them.
 *
 * Textures of its own are in assets/tex/dust/.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import type { Quality } from '../types.ts'
import { rockMaterial } from './rock.ts'

export async function kit(pack: Pack, { anisotropy, limit }: Quality) {
  const map = (name: string, color = false, flip = false) => pack.map(`${name}.webp`, { anisotropy, limit, color, flip })
  const [scene, rockBase, rockNormal, sandBase, sandNormal, steelBase, steelNormal, steelOrm, deckBase, deckNormal, deckOrm, glow] =
    await Promise.all([
      pack.model('model.glb'),
      map('rock_base', true),
      map('rock_normal'),
      map('sand_base', true),
      map('sand_normal'),
      map('steel_base', true),
      map('steel_normal'),
      map('steel_orm'),
      map('deck_base', true, true),
      map('deck_normal', false, true),
      map('deck_orm', false, true),
      map('glow', true),
    ])
  const made = new Map<string, T.Material>()
  const steel = new T.MeshStandardMaterial({ map: steelBase, normalMap: steelNormal, roughness: 1, metalness: 1 })
  steel.aoMap = steel.roughnessMap = steel.metalnessMap = steelOrm
  steel.normalScale.set(1, -1)
  made.set('rw_steel', steel)
  made.set('rw_rock', rockMaterial({ rock: rockBase, rockNormal, sand: sandBase, sandNormal }))
  const lit = new T.MeshStandardMaterial({ color: 0x101012, map: glow, roughness: 0.4, metalness: 0.2 })
  lit.emissiveMap = glow
  lit.emissive.set(0xffffff)
  lit.emissiveIntensity = 2.4
  made.set('rw_glow', lit)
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
  // Maps with nowhere else to live ride on two scraps of the kit, released with the world.
  const carry = (name: string, maps: T.MeshStandardMaterialParameters) => {
    const material = new T.MeshStandardMaterial(maps)
    material.name = name
    material.userData.shared = true
    scene.getObjectByName(name)!.traverse(o => {
      if (o instanceof T.Mesh) o.material = material
    })
  }
  carry('rw_deck', { map: deckBase, normalMap: deckNormal, roughnessMap: deckOrm })
  carry('rw_sand', { map: sandBase })
  return [...scene.children]
}
