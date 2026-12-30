/*
 * assets/worlds/ring.glb: Halo Station's kit (tools/models/worlds/ring/), in metres, +Y up.
 * Unless said otherwise the pivot is the centre of the base and "forward" is -Z. A module is a
 * Group of at most six meshes, one per shared material (rg_hull, rg_rib, rg_foil, rg_cells,
 * rg_glow, rg_leaf). Vertex colours carry tint and occlusion. "(+far)" modules also have a light
 * "name_far" for distance. Sizes are X x Y x Z.
 *
 * In the sky
 *   ArcA-E          340 x 210 x 164   A 48th of the ring, bent: X along it, +Y to the hub.
 *   Hub             896 x 1304 x 896  About the ring's axis, which is its Z.
 *   Spoke           88 x 242 x 88     Runs up +Y from its pivot.
 *   CapShip         250 x 260 x 800   The carrier, bow toward -Z, about its centre.
 *   MirrorArray     510 x 260 x 60    Panels in X-Y, mast toward -Y.
 *
 * Station (pivot at road height, -X the face turned to the road, reaching far below)
 *   BlockA-D (+far)  Slab tower, stepped rotundas, service deck, habitat drum.
 *   BlockF-I (+far)  Tank bay, moored freighter, radiator fan, hull on the stocks.
 *   Spine (+far)     40 m of the far rank's truss, about its middle.
 *   Tower (+far)     Antenna mast, 93 m up.
 *   Tug              Yard craft, 11 x 6 x 20.
 *
 * On the road's frame (pivot on the deck's centre)
 *   Gantry (+far), Crane (+far)   Over the road, clear for |x| < 17 up to 13 m.
 *   Keel (+far)                   The girder under the deck, from its pivot 12.6 m back (+Z).
 *   HangarBay, HangarWindow, HydroBay, GlazeBay (+far)   12.6 m bays of the halls, centred.
 *   Trunk (+far)                  The main the station hangs on, 34 m under the deck.
 *   Link                          10 m of boom toward +X, from the main out to a mass.
 *   Portal                        The frame at a hall's mouth, face toward +Z.
 *   TubeRing, SpokeRing           Collars round the two narrow ways.
 *
 * Track furniture
 *   Barrier, BarrierLeft (+far)   Parapet for the right and left side, chevron toward the road.
 *   Kerb, StartGate, RouteArch, ArrowPost, JumpLip, DockTower
 *   MouthFrame, MouthNose, Stud   The mouth of the wider fork and its divide.
 *   Mast (+far)                   Lamp mast for the right side, hood reaching 2.8 m toward -X.
 *
 * Obstacles at radius 1: CargoPylon, ServiceDrone, CrateBarrier.
 *
 * Textures of its own are in assets/tex/ring/.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import { env, patch } from '../../shading.ts'
import type { Quality } from '../types.ts'

/**
 * The stand-in of the low setting: the sun and the planet's light, a vertex at a time.
 */
function plain(source: T.MeshStandardMaterial, lift: number) {
  const simple = new T.MeshBasicMaterial({
    color: source.color.clone().multiplyScalar(lift),
    map: source.map,
    vertexColors: true,
  })
  patch(simple, 'hard sun low', shader => {
    shader.uniforms.sunAt = env.sun
    shader.vertexShader =
      'varying vec3 tint;\nuniform vec3 sunAt;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec3 facing = normal;
        #ifdef USE_INSTANCING
          facing = mat3(instanceMatrix)*facing;
        #endif
        vec3 world = normalize(mat3(modelMatrix)*facing);
        tint = vec3(.07, .09, .16) + vec3(2.1, 1.95, 1.7)*max(0., dot(world, sunAt)) + vec3(.03, .06, .14)*max(0., -world.y);`,
      )
    shader.fragmentShader =
      'varying vec3 tint;\n' +
      shader.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight *= tint;\n#include <opaque_fragment>')
  })
  return simple
}

export async function kit(pack: Pack, { anisotropy, limit }: Quality) {
  const set = (name: string) =>
    Promise.all(
      ['base', 'normal', 'orm'].map((k, i) => pack.map(`${name}_${k}.webp`, { anisotropy, limit, color: i === 0, flip: false })),
    )
  const [scene, hull, rib, foil, cells, glow] = await Promise.all([
    pack.model('model.glb'),
    set('hull'),
    set('rib'),
    set('foil'),
    set('cells'),
    pack.map('glow.webp', { anisotropy, limit, color: true, flip: false }),
  ])
  glow.wrapS = T.RepeatWrapping
  const made = new Map<string, T.MeshStandardMaterial>()
  const surfaceOf = (name: string, [map, normalMap, orm]: T.Texture[], color: number) => {
    const m = new T.MeshStandardMaterial({ color, map, normalMap, roughness: 1, metalness: 1 })
    m.aoMap = m.roughnessMap = m.metalnessMap = orm
    m.normalScale.set(1, -1)
    m.userData.simple = plain(m, 0.85)
    made.set(name, m)
  }
  surfaceOf('rg_hull', hull, 0xcdd0d6)
  surfaceOf('rg_rib', rib, 0xb0b6c0)
  surfaceOf('rg_foil', foil, 0xd8c498)
  surfaceOf('rg_cells', cells, 0xb0bcd8)
  const lit = new T.MeshStandardMaterial({ color: 0x0c0a08, map: glow, roughness: 0.4, metalness: 0.2 })
  lit.emissiveMap = glow
  lit.emissive.set(0xffffff)
  lit.emissiveIntensity = 2.6
  made.set('rg_glow', lit)
  const leaf = new T.MeshStandardMaterial({ color: 0x7c9c48, roughness: 0.7, metalness: 0 })
  leaf.userData.simple = plain(leaf, 1)
  made.set('rg_leaf', leaf)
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
  return [...scene.children]
}
