/*
 * assets/worlds/void.glb: Event Horizon's kit (tools/models/worlds/void/), in metres, +Y up.
 * Unless said otherwise the pivot is the centre of the base and "forward" is -Z. A module is a
 * Group of at most five meshes, one per shared material (vd_hull, vd_frame, vd_torn, vd_glow,
 * vd_lamp, and vd_trim, pale ceramic, on the sections). Vertex colours carry tint and occlusion. "(+far)" modules also have a light
 * "name_far" for distance. Sizes are X x Y x Z.
 *
 * Track furniture
 *   Barrier (+far)          0.8 x 1.5 x 4    Rail for the RIGHT side, chevron toward -X.
 *   BarrierLeft (+far)      0.8 x 1.5 x 4    The same for the LEFT side.
 *   Kerb                    0.9 x 0.1 x 4    Emergency strip behind slats, road at -X.
 *   Keel (+far)             28 x 7 x 8       The structure under 8 m of deck, pivot on the road.
 *   Pylon (+far)            7 x 24 x 2       Containment pylon, lights and bracket toward -X.
 *   CollarA-B (+far)        58 x 58 x 7      Containment rings the road passes through, pivot on
 *                                            the deck; clear inside 21 m about a point 6 m up.
 *   StartGate               40 x 32 x 8      Two towers and a bridge, 26 m clear between.
 *
 * The megastructure (pivots at their own middles). Sections are arcs of the parent ring lying
 * flat: armoured skin and windows toward +Z, decks open toward -Z.
 *   ArcA (+far)             760 x 94 x 160   The immense one, torn at one end.
 *   ArcB (+far)             520 x 74 x 94    Torn at both.
 *   HullA-C (+far)          84 to 230 m      Short cuts of the same structure.
 *   GirderA-B (+far)        84 and 130 long  Box trusses along Z, one end wrenched aside.
 *   Spire (+far)            68 x 200 x 68    A broken mast with its decks, standing.
 *   ChunkA-C (+far)         about 6 m        Small wreckage for the streams.
 *
 * Obstacles at radius 1: Wreck, Bollard, SentryDrone, Skid. Markings: RouteArch, ArrowPost,
 * JumpLip (see Markings.modules in types.ts). TornStub ends the rail at the secret way. DeckSample is never placed: it carries the deck's
 * material, vd_deck.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import { env, patch } from '../../shading.ts'
import type { Quality } from '../types.ts'

/**
 * The stand-in of the low setting: the disk's warm key a vertex at a time, a faint violet from
 * above, and deep shade everywhere else.
 */
function plain(source: T.MeshStandardMaterial) {
  // No speculars to carry it here: the albedo is raised, and the plate map's contrast eased.
  const simple = new T.MeshBasicMaterial({ color: source.color.clone().multiplyScalar(3.2), map: source.map, vertexColors: true })
  patch(simple, 'hole low', shader => {
    shader.uniforms.holeAt = env.sun
    shader.vertexShader =
      'varying vec3 tint;\nuniform vec3 holeAt;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec3 facing = normal;
        #ifdef USE_INSTANCING
          facing = mat3(instanceMatrix)*facing;
        #endif
        vec3 world = normalize(mat3(modelMatrix)*facing);
        tint = vec3(.14, .12, .2) + vec3(11., 6.4, 2.6)*max(0., dot(world, holeAt)) + vec3(.22, .18, .36)*max(0., world.y);`,
      )
    shader.fragmentShader =
      'varying vec3 tint;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n diffuseColor.rgb *= mix(vec3(.11), texture2D(map, vMapUv).rgb, .55);\n#endif').replace('#include <opaque_fragment>', 'outgoingLight = outgoingLight*tint + vec3(.0035, .003, .007);\n#include <opaque_fragment>')
  })
  return simple
}

export async function kit(pack: Pack, { anisotropy, limit }: Quality) {
  const set = (name: string) =>
    Promise.all(
      ['base', 'normal', 'orm'].map((k, i) => pack.map(`${name}_${k}.webp`, { anisotropy, limit, color: i === 0, flip: false })),
    )
  const [scene, hull, frame, torn, deck, glow] = await Promise.all([
    pack.model('model.glb'),
    set('hull'),
    set('frame'),
    set('torn'),
    set('deck'),
    pack.map('glow.webp', { anisotropy, limit, color: true }),
  ])
  const made = new Map<string, T.MeshStandardMaterial>()
  const surfaceOf = (name: string, [map, normalMap, orm]: T.Texture[], color: number, rough: number, metal = 1) => {
    const m = new T.MeshStandardMaterial({ color, map, normalMap, roughness: rough, metalness: metal })
    m.aoMap = m.roughnessMap = m.metalnessMap = orm
    m.normalScale.set(1, -1)
    m.userData.simple = plain(m)
    made.set(name, m)
  }
  // Dark graphite skin with tight glints, darker steel, soot inside and a little pale ceramic.
  surfaceOf('vd_hull', hull, 0x6e6e82, 0.66)
  surfaceOf('vd_frame', frame, 0x5a586a, 0.7)
  surfaceOf('vd_torn', torn, 0x3c3634, 1)
  surfaceOf('vd_trim', frame, 0xf4ece0, 0.8, 0.35)
  const lit = (name: string, power: number) => {
    const m = new T.MeshStandardMaterial({ color: 0x08070c, map: glow, roughness: 0.4, metalness: 0.2 })
    m.emissiveMap = glow
    m.emissive.set(0xffffff)
    m.emissiveIntensity = power
    made.set(name, m)
  }
  lit('vd_glow', 2.1)
  lit('vd_lamp', 2.4)
  for (const [name, m] of made) {
    m.name = name
    m.vertexColors = true
    m.userData.shared = true
  }
  const [map, normalMap, orm] = deck
  made.set('vd_deck', new T.MeshStandardMaterial({ map, normalMap, roughnessMap: orm }))
  made.get('vd_deck')!.userData.shared = true
  scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    o.geometry.userData.shared = true
    o.material = made.get((o.material as T.Material).name)!
  })
  return [...scene.children]
}
