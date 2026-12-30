/*
 * assets/worlds/toxic.glb: Vitriol Mire's kit (tools/models/worlds/toxic/), in metres, +Y up.
 * Unless said otherwise the pivot is the centre of the base and "forward" is -Z. A module is a
 * Group of at most four meshes, one per shared material (tx_rust, tx_concrete, tx_root,
 * tx_glow). Vertex colours carry tint and occlusion. "name (+far)" also has a light "name_far"
 * for distance. Sizes are X x Y x Z.
 *
 * Track furniture
 *   Barrier (+far)        0.7 x 1.3 x 4      Rail for the RIGHT side: chevron face toward -X.
 *   BarrierLeft (+far)    0.7 x 1.3 x 4      The same for the LEFT side.
 *   Kerb                  0.8 x 0.1 x 4      Drain under a grating, road at -X.
 *   RailOpen              0.3 x 0.6 x 4      Low rail where the mire is let in.
 *   StartGate            37.9 x 15.8 x 3.4   Pipe rack over the road on two braced masts.
 *   PierHead             11.2 x 3.9 x 3      Concrete cap under the deck.
 *   PierShaft             3.6 x 10 x 3.2     Caisson, scaled in Y down into the mire.
 *   PipeBridge             43 x 13.4 x 3.7   Mains over the road, 9.6 m clear.
 *   RollRing             43.4 x 43.4 x 29    Ring and mains about the corkscrew.
 *   RollLeg              35.2 x 29.5 x 2.8   Forked leg from 46 m below up to a ring.
 *   GapAbutment          40.5 x 48 x 9.8     Where the road breaks; the road is at +Z.
 *   JumpAbutment         30.5 x 5.3 x 9.9    The same without pylons.
 *   JumpLip              28.3 x 4.6 x 2.3    Lip at either end of a jump.
 *   RouteArch              28 x 11.3 x 1.6   Gantry for the BOOST and ALT ROUTE boards.
 *   ArrowPost               6 x 5.2 x 1      Mast of a fork's arrow board.
 *   ForkProw             11.5 x 36 x 27      Wedge of a fork, nose at the pivot.
 *   LampMast              3.2 x 9.8 x 1      Work lamp, head reaching toward -X.
 *   SlickBoard              5 x 10 x 0.5     Warning board ahead of the oil.
 *   ForkArrow             9.2 x 7.3 x 0.5    Cold chevrons pointing +X, pivot at the board's centre.
 *   UnderRib               24 x 2.5 x 8      Girder and mains under the deck, pivot 3 m under the deck.
 *
 * Obstacles, radius 1
 *   Boulder               2.1 x 2.8 x 1.7    Fallen concrete.
 *   Drums                 2.1 x 2.6 x 1.2    Chemical drums on a skid.
 *   WorkDrone             2.1 x 2.2 x 2.1    Sampling drone.
 *
 * The works
 *   Reactor (+far)        234 x 260 x 217    The broken cooling tower; its split faces +Z.
 *   ReactorNorth (+far)   234 x 260 x 217    Its sister, broken the other way.
 *   TankSphere (+far)      22 x 31 x 19      Sphere on legs.
 *   TankTall (+far)      18.6 x 37 x 17      Tank with a spiral stair.
 *   Vat (+far)             27 x 25 x 24      Open, brim 14.5 up, liquor at 13.6.
 *   PipeRack (+far)        12 x 27 x 44      Trestles and mains along Z.
 *   Shed (+far)            24 x 29 x 41      Derelict process hall.
 *   Chimney (+far)         12 x 74 x 10      Stack.
 *   Massif (+far)          76 x 90 x 45      A stepped mass of halls, tanks and two stacks, face +Z.
 *   Crane (+far)         50.5 x 62 x 8       Tower crane.
 *   Walkway (+far)       10.3 x 48 x 9.3     Catwalk tower with a tank.
 *   BrokenPipe (+far)      27 x 26 x 7.3     Torn main: mouth at (0, 12, 0), pouring toward -X.
 *
 * Mangroves and horizon
 *   RootA (+far)           24 x 33 x 24      Stilt roots and a dead trunk.
 *   RootB (+far)           26 x 20 x 33      Broad and low.
 *   RootC (+far)           26 x 50 x 22      Tall.
 *   Hummock (+far)         25 x 8 x 19       A low bank of tar and felled roots.
 *   Skyline               237 x 75 x 31      The far works along X.
 *
 *   tx_mire               0.1 x 0.1 x 0.1    Never placed: the loader hangs the mire's skin on it.
 *
 * Textures of its own are in assets/tex/toxic/.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import type { Quality } from '../types.ts'

/** The kit's four materials over its textures, and the mire's skin. */
export async function kit(pack: Pack, { anisotropy, limit }: Quality) {
  const set = (name: string) =>
    Promise.all(['base', 'normal', 'orm'].map((k, i) => pack.map(`${name}_${k}.webp`, { anisotropy, limit, color: i === 0, flip: false })))
  const [scene, rust, concrete, root, glow, mire] = await Promise.all([
    pack.model('model.glb'),
    set('rust'),
    set('concrete'),
    set('root'),
    pack.map('glow.webp', { anisotropy, limit, color: true }),
    pack.map('mire.webp', { anisotropy, limit }),
  ])
  const made = new Map<string, T.MeshStandardMaterial>()
  const surfaced = (name: string, [map, normalMap, orm]: T.Texture[]) => {
    const m = new T.MeshStandardMaterial({ map, normalMap, roughness: 1, metalness: 1 })
    m.aoMap = m.roughnessMap = m.metalnessMap = orm
    m.normalScale.set(1, -1)
    made.set(name, m)
  }
  surfaced('tx_rust', rust)
  surfaced('tx_concrete', concrete)
  surfaced('tx_root', root)
  const lit = new T.MeshStandardMaterial({ color: 0x101010, map: glow, roughness: 0.4, metalness: 0.2 })
  lit.emissiveMap = glow
  lit.emissive.set(0xffffff)
  lit.emissiveIntensity = 1.35
  made.set('tx_glow', lit)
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
  // The mire's skin has nowhere else to live: it rides on a scrap of the kit.
  const carrier = new T.MeshStandardMaterial({ map: mire })
  carrier.name = 'tx_mire'
  carrier.userData.shared = true
  scene.getObjectByName('tx_mire')!.traverse(o => {
    if (o instanceof T.Mesh) o.material = carrier
  })
  return [...scene.children]
}
