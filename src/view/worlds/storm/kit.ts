/*
 * assets/worlds/storm.glb: Thunderhead Run's kit (tools/models/worlds/storm/), in metres, +Y up.
 * Unless said otherwise the pivot is the centre of the base and "forward" is -Z. A module is a
 * Group of at most four meshes, one per shared material (st_plate, st_pipe, st_metal, st_glow),
 * so that instance() and modules() work on it and batch well. Vertex colours carry tint and
 * occlusion. "name (+far)" also has a light "name_far" for distance. Sizes are X x Y x Z.
 *
 * Track furniture
 *   Barrier (+far)        0.9 x 1.4 x 4      Rail for the RIGHT side: chevron face toward -X.
 *   BarrierLeft (+far)    0.9 x 1.4 x 4      The same for the LEFT side, face toward +X.
 *   Kerb                  0.8 x 0.1 x 4      Drain grating, road at -X.
 *   StartGate              34 x 26 x 3.6     27 m clear between legs, lit truss 9 m up.
 *   LampMast              2.9 x 10.8 x 0.7   Hooded head reaching toward -X, lens at 9 m.
 *   Bay (+far)             37 x 16 x 12      A covered pass, pivot on the deck's centre.
 *   Coil (+far)            57 x 57 x 4.2     Hoop of the corkscrew, about its CENTRE, radius 22.
 *   GapAbutment            46 x 57 x 20      Where the causeway breaks, towers at |x| 19.5.
 *                                            The road is at +Z, the void at -Z.
 *   JumpAbutment           37 x 20 x 20      The same without towers.
 *   ForkPylon             7.6 x 50 x 7.6     Beacon between two roads.
 *   RouteArch              28 x 16 x 1.1     Gantry for the BOOST and ALT ROUTE boards.
 *   ArrowPost             6.1 x 6.2 x 0.4    Mast of a fork's arrow board.
 *   JumpLip                29 x 3.6 x 1.8    Lip at either end of a jump.
 *
 * Adrift
 *   Pontoon                27 x 34 x 27      Float under the causeway, pivot at its saddle.
 *   Refinery (+far)        50 x 79 x 39      Columns on a hull, pivot at deck height.
 *   Stacks (+far)          60 x 83 x 26      Flare stacks over a barge.
 *   Spheres (+far)         45 x 57 x 45      Gas spheres.
 *   Derrick (+far)         56 x 85 x 34      Drilling derrick and crane.
 *   Stores (+far)          56 x 53 x 35      Terraced plant house and tanks.
 *   Rod (+far)             17 x 137 x 17     Lightning rod, tip 120 m over the pivot.
 *   RackA (+far)          8.6 x 49 x 24      Pipe rack wall along Z, face toward -X.
 *   RackB (+far)          8.6 x 56 x 24
 *   RackC (+far)          8.6 x 39 x 24
 *
 * The collector
 *   Spire (+far)          263 x 768 x 263    The landmark, and its twin: 508 m above its pivot.
 *   Span (+far)           125 x 25 x 15      A span of the great ring along X, centred.
 *   Mooring                22 x 296 x 22     Mast hanging from the ring, pivot at its top.
 *
 * Small
 *   Arrester              1.9 x 3.8 x 1.9    Obstacle, radius 1: insulator post.
 *   SurveyDrone           2.3 x 2.1 x 1.2    Obstacle: a hovering drone.
 *   Barricade               2 x 1.6 x 1      Obstacle: a ballasted barrier.
 *
 *   st_deck               0.1 x 0.1 x 0.1    Never placed: the loader hangs the deck's maps on it.
 *
 * Textures of its own are in assets/tex/storm/.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import type { Quality } from '../types.ts'

const basic = ['base', 'normal', 'orm']

/** The kit's four materials over its textures, and the deck's maps. */
export async function kit(pack: Pack, { anisotropy, limit }: Quality) {
  const set = (name: string, flip = false) =>
    Promise.all(basic.map((k, i) => pack.map(`${name}_${k}.webp`, { anisotropy, limit, color: i === 0, flip })))
  const [scene, plate, pipe, glow, deck] = await Promise.all([
    pack.model('model.glb'),
    set('plate'),
    set('pipe'),
    pack.map('glow.webp', { anisotropy, limit, color: true }),
    set('deck', true),
  ])
  const made = new Map<string, T.MeshStandardMaterial>()
  const steel = (name: string, [map, normalMap, orm]: T.Texture[], color = 0xffffff) => {
    const m = new T.MeshStandardMaterial({ color, map, normalMap, roughness: 1, metalness: 1 })
    m.aoMap = m.roughnessMap = m.metalnessMap = orm
    m.normalScale.set(1, -1)
    made.set(name, m)
  }
  steel('st_plate', plate)
  steel('st_pipe', pipe)
  steel('st_metal', plate, 0x6a6e7a)
  const lit = new T.MeshStandardMaterial({ color: 0x101214, map: glow, roughness: 0.4, metalness: 0.2 })
  lit.emissiveMap = glow
  lit.emissive.set(0xffffff)
  lit.emissiveIntensity = 2.2
  made.set('st_glow', lit)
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
  // Maps with nowhere else to live ride on a scrap of the kit, released with the world.
  const [map, normalMap, orm] = deck
  const carrier = new T.MeshStandardMaterial({ map, normalMap, roughnessMap: orm })
  carrier.name = 'st_deck'
  carrier.userData.shared = true
  scene.getObjectByName('st_deck')!.traverse(o => {
    if (o instanceof T.Mesh) o.material = carrier
  })
  return [...scene.children]
}
