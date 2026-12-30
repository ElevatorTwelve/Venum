/*
 * assets/worlds/ocean.glb: Leviathan Causeway's kit (tools/models/worlds/ocean/), in metres,
 * +Y up. Unless said otherwise the pivot is the centre of the base and "forward" is -Z. A module
 * is a Group of at most five meshes, one per shared material (lv_stone, lv_rock, lv_bone, lv_iron,
 * lv_glow). Vertex colours carry tint and occlusion. "(+far)" modules also have a light
 * "name_far" for distance. Sizes are X x Y x Z.
 *
 * Track furniture
 *   Barrier (+far)        0.9 x 1.4 x 4      Sea-wall parapet for the RIGHT side, chevron toward -X.
 *   BarrierLeft (+far)    0.9 x 1.4 x 4      The same for the LEFT side, face toward +X.
 *   Kerb                  0.9 x 0.1 x 4      Drain grating beside a granite set, road at -X.
 *   LampPost (+far)       3.1 x 10 x 1.4     Sodium lamp, head reaching 2.5 m toward -X at 6.7 up.
 *   StartGate             43 x 37 x 10       Two lantern towers and a lintel, 26 m clear between.
 *
 * The causeway (pivot on TOP, set under the deck)
 *   PierA-C (+far)       32 x 110 x 15       Cutwater piers, running far down into the sea.
 *   SpanA-C (+far)       26 x 16 x 36        Arched masonry between two piers, along Z.
 *   BreakerA-B (+far)    17 x 8 x 15         Tetrapods heaped at a pier's foot, pivot at the water.
 *   RockA-C (+far)                           Sea stacks, pivot at the water, 14 to 46 m high.
 *
 * The leviathan
 *   Skull (+far)          48 x 100 x 112     Pivot at the neck joint, it looks along -Z.
 *   Vertebra, VertebraFin, VertebraLow (+far)  23 x 26 x 10, about its own centre, along Z.
 *   RibA-C (+far)         57 x 143 x 12      Ribs over the road, pivot on the deck's centre;
 *                                             clear inside |x| 19 up to 16 m. B and C are broken.
 *   RibStray (+far)       31 x 56 x 9        A fallen rib standing in the sea, pivot at the water.
 *
 *   Lighthouse (+far)     92 x 172 x 92      Pivot at the water; lantern centre 136 m up.
 *
 * Obstacles at radius 1: Boulder, Bollard, BuoyDrone, Skid. Markings: RouteArch, ArrowPost,
 * JumpLip (see Markings.modules in types.ts).
 *
 * Textures of its own are in assets/tex/ocean/.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import { env, patch } from '../../shading.ts'
import type { Quality } from '../types.ts'
import { MOON } from './moon.ts'

/** A hard edge of moonlight on whatever turns away from the eye toward the moon. */
function rimmed(material: T.MeshStandardMaterial, strength: number) {
  patch(material, 'moon rim ' + strength, shader => {
    shader.uniforms.moonAt = env.sun
    shader.fragmentShader =
      'uniform vec3 moonAt;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          vec3 seen = normalize(vViewPosition);
          vec3 to = mat3(viewMatrix)*moonAt;
          float edge = pow(1. - clamp(dot(normal, seen), 0., 1.), 3.);
          // Strongest on the silhouettes that stand between the eye and the moon.
          float behind = .35 + .65*pow(max(0., -dot(seen, to)), 2.);
          outgoingLight += vec3(${MOON.map(v => (v * strength).toFixed(4)).join(',')})*edge*behind*smoothstep(-.35, .5, dot(normal, to));
        }
        #include <opaque_fragment>`,
      )
  })
}

/**
 * The stand-in of the low setting: the moon alone, lit a vertex at a time, with its edge of
 * light on whatever turns from the eye. `flat` is the albedo of a surface whose map would read
 * as camouflage without relief to carry it; without it the map is kept and lifted.
 */
function plain(source: T.MeshStandardMaterial, lift: number, flat?: number) {
  const simple = new T.MeshBasicMaterial({
    color: flat === undefined ? source.color.clone().multiplyScalar(lift) : new T.Color(flat),
    map: flat === undefined ? source.map : null,
    vertexColors: true,
  })
  patch(simple, flat === undefined ? 'moon low' : 'moon low flat', shader => {
    shader.uniforms.moonAt = env.sun
    shader.vertexShader =
      'varying vec3 tint;\nuniform vec3 moonAt;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec3 facing = normal;
        #ifdef USE_INSTANCING
          facing = mat3(instanceMatrix)*facing;
        #endif
        vec3 world = normalize(mat3(modelMatrix)*facing);
        vec3 shown = normalize((viewMatrix*vec4(world, 0.)).xyz);
        float edge = pow(1. - abs(dot(shown, normalize(mvPosition.xyz))), 3.);
        tint = vec3(.4, .64, .8) + vec3(.55, .75, .85)*max(0., dot(world, moonAt)) + vec3(.2, .3, .36)*max(0., world.y)
          + vec3(.5, .72, .82)*edge*1.6*smoothstep(-.3, .6, dot(world, moonAt));`,
      )
    shader.fragmentShader =
      'varying vec3 tint;\n' +
      shader.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = outgoingLight*tint + vec3(.009, .024, .033)*tint;\n#include <opaque_fragment>')
  })
  return simple
}

export async function kit(pack: Pack, { anisotropy, limit }: Quality) {
  const set = (name: string) =>
    Promise.all(
      ['base', 'normal', 'orm'].map((k, i) => pack.map(`${name}_${k}.webp`, { anisotropy, limit, color: i === 0, flip: false })),
    )
  const [scene, stone, rock, bone, iron, glow] = await Promise.all([
    pack.model('model.glb'),
    set('stone'),
    set('rock'),
    set('bone'),
    set('iron'),
    pack.map('glow.webp', { anisotropy, limit, color: true }),
  ])
  const made = new Map<string, T.MeshStandardMaterial>()
  const surfaceOf = (name: string, [map, normalMap, orm]: T.Texture[], color: number, rim: number) => {
    const m = new T.MeshStandardMaterial({ color, map, normalMap, roughness: 1, metalness: 1 })
    m.aoMap = m.roughnessMap = m.metalnessMap = orm
    m.normalScale.set(1, -1)
    rimmed(m, rim)
    // Bone and basalt go flat on the low setting; masonry and iron keep their joints.
    const flat = { lv_bone: 0x2b3033, lv_rock: 0x171b1f }[name]
    m.userData.simple = plain(m, 1.4, flat)
    made.set(name, m)
  }
  surfaceOf('lv_stone', stone, 0xc4ccd4, 0.09)
  surfaceOf('lv_rock', rock, 0xaab4bc, 0.12)
  surfaceOf('lv_bone', bone, 0x9aa0a2, 0.3)
  surfaceOf('lv_iron', iron, 0xaab2bc, 0.035)
  const lit = new T.MeshStandardMaterial({ color: 0x0c0a08, map: glow, roughness: 0.4, metalness: 0.2 })
  lit.emissiveMap = glow
  lit.emissive.set(0xffffff)
  lit.emissiveIntensity = 2.2
  made.set('lv_glow', lit)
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
