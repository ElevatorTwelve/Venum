/*
 * assets/worlds/lava.glb: Cinder Halo's kit (tools/models/worlds/lava/), in metres, +Y up.
 * Unless said otherwise the pivot is the centre of the base and "forward" is -Z. A module is a
 * Group of at most four meshes, one per shared material (ls_basalt, ls_shield, ls_metal,
 * ls_glow), so that instance() and modules() work on it and batch well. Vertex colours carry
 * tint and occlusion. "name (+far)" also has a light "name_far" for distance. Sizes are
 * X x Y x Z.
 *
 * Track furniture
 *   Barrier (+far)        0.9 x 1.4 x 4      Rail for the RIGHT side: chevron face toward -X.
 *   BarrierLeft (+far)    0.9 x 1.4 x 4      The same for the LEFT side, face toward +X.
 *   Kerb                  0.8 x 0.1 x 4      Heat vent with a glow under its grating, road at -X.
 *   RailOpen              0.4 x 1.1 x 4      Slotted rail beside lava, RIGHT side.
 *   RailOpenLeft          0.4 x 1.1 x 4      The same for the LEFT side.
 *   StartGate            34.4 x 16.7 x 3.6   27 m clear between legs, 8.3 m below.
 *   PierHead               11 x 4.0 x 3.1    Bracket under the deck; its top meets the deck.
 *   PierShaft             3.9 x 10 x 2.5     Stack or scale in Y down to the lava.
 *
 * Basalt
 *   ColumnsA (+far)      27.5 x 40 x 26      A cluster of columns.
 *   ColumnsB (+far)      21.4 x 59 x 21      A tall crag.
 *   ColumnsC (+far)      41.7 x 19 x 30      A broad low shelf: islands in the lava.
 *   Crag (+far)            96 x 80 x 90      A broken peak for the open lake.
 *   CliffA (+far)          23 x 53 x 101     96 m of columnar wall along Z, face toward -X.
 *   CliffB (+far)          23 x 70 x 101
 *   Rim (+far)            228 x 94 x 42      The caldera's rim, for the horizon.
 *
 * Lava tubes, every 12 m along Z with the deck's centre as pivot; clear inside |x| <= 16 and
 * 10 m up.
 *   TubeA (+far)           50 x 26 x 14      Closed overhead, a shelf of old flow along one wall.
 *   TubeB (+far)           43 x 24 x 14      Roof and right wall fallen in, open to the lake.
 *   TubeC (+far)           56 x 30 x 14      A swelling, ribbed with tide marks.
 *   TubeD (+far)           50 x 26 x 14      A skylight broken through the roof.
 *   TubeE (+far)           52 x 28 x 14      Shored with a steel arch and lamps.
 *   TubeMouth (+far)     63.1 x 34 x 8.8     The collar at either end.
 *
 * The Halo
 *   HaloRing (+far)       159 x 159 x 20     The Halo: lit, in the XY plane about its CENTRE,
 *                                            inner radius 62.
 *   HaloFrame (+far)      159 x 159 x 13     The same as dark structure, for the loop's own rings.
 *   HaloSpan             88.6 x 5.4 x 6      A tie along X, centred.
 *   HaloFoot               67 x 56 x 26      Buttress from the lava up to a ring's underside.
 *   CoolTower (+far)       70 x 132 x 70     Waisted shell, its mouth lit from inside.
 *   Foundry (+far)         55 x 88 x 34      A block of the works with stacks and tanks.
 *   Crucible               44 x 50 x 18      A ladle on a gantry, pouring. Feet at the pivot.
 *
 * Track structures, placed by the road's own frame (pivot on the deck's centre)
 *   LoopRib                33 x 5.7 x 2.6    Saddle under the deck, claws outside |x| 14.
 *   RollCage             42.4 x 43 x 29      Ring and stringers about the corkscrew, radius 19.6.
 *   RollLeg              33.4 x 26 x 2.4     Forked leg from 44 m below up to a cage ring.
 *   GapAbutment          43.6 x 45 x 16.6    Where the road breaks: block, pylons at |x| 19.5.
 *                                            The road is at +Z, the void at -Z.
 *   JumpAbutment           33 x 7 x 14       The same without pylons.
 *   ForkPylon             7.9 x 39 x 6.9     Beacon on an island between two roads.
 *   ForkProw               12 x 21 x 27      Ridge in the wedge of a fork, nose at the pivot,
 *                                            widening forward and toward +X.
 *   LampPost              2.8 x 10 x 1.3     Work lamp on a mast, head reaching toward -X.
 *   SlickBoard              5 x 10 x 0.5     Warning board ahead of the vitrified patch.
 *   Shard                 0.7 x 0.3 x 3.2    Broken glass along the patch's edges.
 *   Crack                 3 x 2 x 4.6        A glowing fissure.
 *
 * Small
 *   Flood                 1.1 x 0.8 x 0.6    Work lamp, hangs below its pivot, lens down.
 *   Post                  0.8 x 3.4 x 0.8    Warning post of the slick zone.
 *   Boulder               2.2 x 2.6 x 2.2    Obstacle, radius 1: a rock just down, split on its
 *                                            molten core.
 *   Bollard                 2 x 3.9 x 2      Obstacle: a cast bollard with one amber band.
 *   WorkDrone             2.2 x 3 x 1.2      Obstacle: a survey drone, hovering.
 *   Skid                  2.2 x 1.7 x 1.2    Obstacle: a ballasted barrier.
 *   RouteArch              30 x 11 x 1.7     Gantry for the BOOST and ALT ROUTE boards.
 *   ArrowPost             6.1 x 7.8 x 0.6    Mast of a fork's arrow board.
 *   JumpLip              28.4 x 5 x 1.8      Lip at either end of a jump.
 *
 *   ls_deck, ls_crust, ls_slick  0.1 x 0.1 x 0.1
 *                                            Never placed: the loader hangs maps of the deck,
 *                                            the lava and the glass on them.
 *
 * Textures of its own are in assets/tex/lava/.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import type { Quality } from '../types.ts'

const basic = ['base', 'normal', 'orm']

/** The kit's four materials over its textures, and the deck's maps. */
export async function kit(pack: Pack, { anisotropy, limit }: Quality) {
  const set = (name: string, flip = false) =>
    Promise.all(
      basic.map((k, i) => pack.map(`${name}_${k}.webp`, { anisotropy, limit, color: i === 0, flip })),
    )
  const [scene, basalt, shield, glow, crust, slick, deck] = await Promise.all([
    pack.model('model.glb'),
    set('basalt'),
    set('shield'),
    pack.map('glow.webp', { anisotropy, limit, color: true }),
    pack.map('crust.webp', { anisotropy, limit }),
    pack.map('slick.webp', { anisotropy, limit, color: true }),
    set('deck', true),
  ])
  const made = new Map<string, T.MeshStandardMaterial>()
  const stone = (name: string, [map, normalMap, orm]: T.Texture[], color = 0xffffff) => {
    const m = new T.MeshStandardMaterial({ color, map, normalMap, roughness: 1, metalness: 1 })
    m.aoMap = m.roughnessMap = m.metalnessMap = orm
    m.normalScale.set(1, -1)
    made.set(name, m)
    return m
  }
  stone('ls_basalt', basalt)
  stone('ls_shield', shield)
  const metal = stone('ls_metal', shield, 0x55555e)
  metal.metalnessMap = null
  metal.metalness = 0.65
  const lit = new T.MeshStandardMaterial({ color: 0x141414, map: glow, roughness: 0.4, metalness: 0.2 })
  lit.emissiveMap = glow
  lit.emissive.set(0xffffff)
  lit.emissiveIntensity = 2.1
  made.set('ls_glow', lit)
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
  const [map, normalMap, orm] = deck
  carry('ls_deck', { map, normalMap, roughnessMap: orm })
  carry('ls_crust', { map: crust })
  carry('ls_slick', { map: slick })
  return [...scene.children]
}
