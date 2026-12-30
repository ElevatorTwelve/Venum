/*
 * assets/worlds/rift.glb: Ember Rift's kit (tools/models/worlds/rift/), in metres, +Y up.
 * Unless said otherwise the pivot is the centre of the base and "forward" is -Z. A module is a
 * Group of at most four meshes, one per shared material (er_rock, er_steel, er_concrete,
 * er_lit). "name (+far)" also has a light "name_far" for distance. Sizes are X x Y x Z.
 * Triangle counts are full / far. Sandstone is mapped in world space, so strata stay level and
 * unstretched at any scale: rock may be scaled freely.
 *
 * Rock is built from beds and blocks, welded and decimated (rocks.py): solid masses with upright
 * slots, level beds and flat rounded crowns.
 *
 * Canyon walls: cliffs 52 m long (along Z), face toward -X, pivot on the face at the foot, which
 * stands 30 m under the deck. Set them 40 m apart so that they overlap.
 *   WallA (+far)         26 x 111 x 56      5.6k/489. Even crest.
 *   WallB (+far)         26 x 126 x 56      5.4k/468. Broken crest.
 *   WallC (+far)         30 x 124 x 56      5.0k/381. Benches under a second rank.
 *   Plinth (+far)        58 x 44 x 90       0.9k/137. The footing under a wall, to the valley floor.
 *   Chock (+far)         50 x 14 x 14       2.1k/185. Fallen blocks jammed across a slot; spans X.
 *
 * Free rock
 *   Mesa (+far)         200 x 100 x 190     6.6k/408
 *   Butte (+far)        130 x 102 x 130     4.9k/336. Two blades at a corner.
 *   Spire (+far)         60 x 62 x 60       1.9k/151. Pillar under its cap.
 *   Fin (+far)           60 x 70 x 100      3.2k/200. Thin blade, long along Z.
 *   Arch (+far)         120 x 126 x 20      6.8k/437. Pivot on the road centre at deck height;
 *                                           clear inside |x| <= 18 below 18 m.
 *   Ridge                90 x 107 x 420     1.0k. Far mesa country, long along Z.
 *   Boulder (+far)        7 x 4 x 6         185/63
 *   Rubble                3 x 1.5 x 2       61
 *
 * Track furniture
 *   Barrier (+far)        0.8 x 1.4 x 4     1.6k/14. Right side: ember chevrons toward -X.
 *   BarrierLeft (+far)    0.8 x 1.4 x 4     the same for the left side.
 *   Kerb                  0.8 x 0.1 x 4     628
 *   StartGate (+far)     34 x 21 x 4        8.0k/2.0k. Two derricks, 26 m clear, 8.3 m below.
 *   PierHead             11 x 4.2 x 3       1.7k
 *   PierShaft             3.6 x 10 x 2.5    1.2k
 *   GalleryBay (+far)    32 x 18 x 12       2.1k/600. Steel sets and a gapped roof, every 12 m;
 *                                           strip lamps at |x| = 8.6, height 11.
 *   GalleryEnd           37 x 19 x 2.4      2.3k. Portal at both mouths.
 *   FixtureStrip          2.5 x 0.2 x 0.3   200. Lens down.
 *   FixtureBracket        2.5 x 0.6 x 0.6   292. Arm along +X with a hooded lamp.
 *   Mast (+far)           2 x 23 x 3.4      2.6k/300. Floodlights facing -X at 21.7 m.
 *
 * The mine
 *   RefineryMesa (+far) 260 x 103 x 260     9.1k/652. Quarried benches.
 *   Refinery (+far)     220 x 190 x 190    27k/4.6k. Stands on the mesa at the same pivot,
 *                                           faces +Z. Flare tips at FLARES.
 *   Furnace (+far)       90 x 180 x 40       13k/2.1k. The great block and its stacks, same pivot,
 *                                           to 276 m above the mesa's foot.
 *   Pipeline (+far)       3.3 x 3.4 x 12    536/100. Two pipes on saddles, along Z.
 *   Conveyor (+far)       4.5 x 4.6 x 48    2.8k/392. Covered belt on a truss, along Z.
 *   Trestle (+far)        6.5 x 10 x 2.6    452/204. Scalable in height.
 *   FlareStack (+far)    12 x 47 x 8        2.8k/396. Flame tip at (0, 46, 0).
 *   Crawler (+far)        8.6 x 8.4 x 11.4  1.9k/580
 *
 * Carriers, one hidden triangle each, that the loader dresses with maps for the hooks:
 *   DeckMaps              0 x 0 x 0         1. The alloy deck's.
 *   DustMaps              0 x 0 x 0         1. The dust lying over the deck.
 *   SandstoneSample       0 x 0 x 0         1. The sandstone, for the valley floor.
 *
 * Textures of its own are in assets/tex/rift/; steel and concrete use the shared surface sets.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import { CONCRETE, PAINTED, type SurfaceSet } from '../../pbr.ts'
import { env, patch, surface } from '../../shading.ts'
import { sunlit } from './sunlit.ts'
import type { Quality } from '../types.ts'

/** Flame tips of the works' stacks: two on the furnace, two of the refinery's, in module space. */
export const FLARES: [number, number, number][] = [
  [-18, 276, -8],
  [-6, 254, -14],
  [58, 176, 26],
  [-66, 140, 30],
]
/** Metres of rock one repeat of the strata covers, across and up. */
const STRATA = 64

/** Where the sandstone's maps sit, by the face's direction: `tri` blends three projections. */
const vertex = `
  vec4 triSpot = vec4(transformed, 1.);
  vec3 triN = objectNormal;
  #ifdef USE_INSTANCING
    triSpot = instanceMatrix*triSpot;
    mat3 triM = mat3(instanceMatrix);
    triN /= max(vec3(dot(triM[0],triM[0]), dot(triM[1],triM[1]), dot(triM[2],triM[2])), vec3(1e-6));
    triN = triM*triN;
  #endif
  triAt = (modelMatrix*triSpot).xyz;
  triFace = normalize(mat3(modelMatrix)*triN);
`
const weights = `
  vec3 face = normalize(triFace);
  vec3 tri = pow(abs(face), vec3(6.));
  tri /= tri.x + tri.y + tri.z;
  // Sand settles on what faces up; what faces down keeps its rock.
  float drifted = smoothstep(.6, .9, face.y);
  vec2 sideX = vec2(triAt.z, triAt.y)/${STRATA}. , sideZ = vec2(triAt.x, triAt.y)/${STRATA}. + vec2(.37, 0.);
  vec2 flat_ = triAt.xz/8.;
  float away = distance(triAt, cameraPosition);
`
const albedo = `
  ${weights}
  vec3 stone = texture2D(map, sideX).rgb*tri.x + texture2D(map, sideZ).rgb*tri.z
    + texture2D(map, triAt.xz/${STRATA * 1.7}).rgb*tri.y;
  // Far off, the beds give way to one tone and a rim: equal stripes at every distance shrink a mesa.
  stone = mix(stone, vec3(.27, .15, .105), smoothstep(110., 420., away)*.8);
  // Each stretch of the country has its own stone: rust, ochre, ash.
  vec2 country = texture2D(sandMap, triAt.xz/940. + .21).rg;
  float patch_ = smoothstep(.17, .3, country.r);
  stone *= mix(mix(vec3(1.13, .9, .83), vec3(1.1, 1.04, .84), patch_), vec3(.86, .88, 1.07), smoothstep(.24, .32, texture2D(sandMap, triAt.zx/610.).r));
  // A second look at the same beds, far larger, so that no wall repeats itself.
  stone *= .76 + 1.05*texture2D(sandMap, vec2(triAt.x + triAt.z, triAt.y*1.6)/173.).r;
  // Within a ship's reach, the stone itself.
  float close_ = 1. - smoothstep(30., 110., away);
  if (close_ > 0.) {
    float bit = texture2D(grainMap, vec2(triAt.z, triAt.y)/4.).r*tri.x + texture2D(grainMap, vec2(triAt.x, triAt.y)/4.).r*tri.z
      + texture2D(grainMap, triAt.xz/4.).r*tri.y;
    stone *= mix(1., bit*2., close_);
  }
  vec3 grit = texture2D(sandMap, flat_).rgb;
  stone = mix(stone, grit, drifted);
  // Bleached by the hour: the colour belongs to the sun, not to the rock.
  // Chroma is the sun's to give: what faces it keeps its rust, what turns away goes to slate.
  float sunward = smoothstep(-.15, .5, dot(face, envSun));
  stone = mix(vec3(dot(stone, vec3(.3, .55, .15))), stone, mix(.5, .7, sunward))*mix(.9, 1.02, sunward);
  diffuseColor.rgb *= stone;
`

type Uniforms = Record<string, T.IUniform>

/** Lit sandstone: the strata, the grain and the sand mapped from three sides, with their relief. */
function sandstone(maps: T.Texture[]) {
  const [map, normalMap, sandMap, sandNormal, grainMap, grainNormal] = maps
  const material = new T.MeshStandardMaterial({ map, normalMap, roughness: 0.94, metalness: 0, vertexColors: true })
  material.name = 'er_rock'
  const uniforms: Uniforms = {
    sandMap: { value: sandMap },
    sandNormal: { value: sandNormal },
    grainMap: { value: grainMap },
    grainNormal: { value: grainNormal },
  }
  // Faces the sun misses take the sky's teal-violet, so that shadow is a colour and not a brown.
  surface(material, { baked: true, macro: { amount: 0.25 }, fill: { color: 0x5a7cae, strength: 0.6 } })
  patch(material, 'sandstone', shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader =
      'varying vec3 triAt, triFace;\n' +
      shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + vertex)
    shader.fragmentShader =
      'uniform sampler2D sandMap, sandNormal, grainMap, grainNormal;\nvarying vec3 triAt, triFace;\n' +
      shader.fragmentShader
        .replace('#include <map_fragment>', albedo)
        // In shadow it is the sky that models the rock: brighter on what faces its open side.
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight *= .7 + .62*max(0., dot(normalize((vec4(normal, 0.)*viewMatrix).xyz), vec3(-.53, .53, .66)));
          // A face turned from the sun gets a third less of the sky's fill, so that the two sides
          // of a slot differ and the eye knows where the light is.
          outgoingLight *= mix(.76, 1.05, smoothstep(-.45, .45, dot(normalize(face.xz + 1e-4), normalize(envSun.xz))));
          #include <opaque_fragment>`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `{
            vec2 a = texture2D(normalMap, sideX).xy*2. - 1.;
            vec2 b = texture2D(normalMap, sideZ).xy*2. - 1.;
            vec2 c = texture2D(sandNormal, flat_).xy*2. - 1.;
            float relief = mix(1., .4, smoothstep(150., 450., away));
            vec3 bent = face + (vec3(0., a.y, a.x)*tri.x + vec3(b.x, b.y, 0.)*tri.z)*relief
              + vec3(c.x, 0., c.y)*tri.y*mix(.35, 1., drifted);
            if (close_ > 0.) {
              vec2 x = texture2D(grainNormal, vec2(triAt.z, triAt.y)/4.).xy*2. - 1.;
              vec2 z = texture2D(grainNormal, vec2(triAt.x, triAt.y)/4.).xy*2. - 1.;
              vec2 y = texture2D(grainNormal, triAt.xz/4.).xy*2. - 1.;
              bent += (vec3(0., x.y, x.x)*tri.x + vec3(z.x, z.y, 0.)*tri.z + vec3(y.x, 0., y.y)*tri.y)*close_*(1. - drifted)*1.1;
            }
            normal = normalize(mat3(viewMatrix)*bent);
          }`,
        )
  })
  material.userData.simple = plainStone(map, uniforms)
  return material
}

/** The low setting's rock: the same stone under one sun and one sky, lost in the air far off. */
function plainStone(map: T.Texture, uniforms: Uniforms) {
  const material = new T.MeshBasicMaterial({ map, vertexColors: true })
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms, { sunAt: env.sun, envSun: env.sun })
    shader.vertexShader =
      'varying vec3 triAt, triFace;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>' + vertex.replace('objectNormal', 'normal'),
      )
    shader.fragmentShader =
      'uniform sampler2D sandMap, grainMap;\nuniform vec3 sunAt, envSun;\nvarying vec3 triAt, triFace;\n' +
      shader.fragmentShader
        .replace('#include <map_fragment>', albedo)
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight *= vec3(.075, .11, .23) + vec3(.05, .065, .12)*max(0., face.y)
            + vec3(1.05, .52, .22)*max(0., dot(face, sunAt));
          #include <opaque_fragment>`,
        )
  }
  material.customProgramCacheKey = () => 'er low stone'
  return material
}

/** The kit's four materials and, apart from them, the deck's and the sand drift's maps. */
async function materials(pack: Pack, { anisotropy, limit, core }: Quality) {
  const own = (file: string, color = false, flip = true) => pack.map(file, { anisotropy, limit, color, flip })
  const set = (s: SurfaceSet) =>
    Promise.all([s.base, s.normal, s.orm].map((file, i) => core.map(file, { anisotropy, limit, color: !i })))
  const [rock, deck, dust, litMap, steel, concrete] = await Promise.all([
    Promise.all([own('strata_base.webp', true), own('strata_normal.webp'), own('sand_base.webp', true), own('sand_normal.webp'), own('grain_base.webp'), own('grain_normal.webp')]),
    Promise.all([own('deck_base.webp', true), own('deck_normal.webp'), own('deck_orm.webp')]),
    own('dust.webp'),
    own('lit.webp', true, false),
    set(PAINTED),
    set(CONCRETE),
  ])
  const made = new Map<string, T.MeshStandardMaterial>()
  made.set('er_rock', sandstone(rock))
  for (const [name, color, [map, normalMap, orm]] of [
    ['er_steel', 0x9a7a66, steel],
    ['er_concrete', 0xc09a7c, concrete],
  ] as const) {
    const m = new T.MeshStandardMaterial({ color, map, normalMap, roughness: 1, metalness: 1 })
    m.aoMap = m.roughnessMap = m.metalnessMap = orm
    m.normalScale.set(1, -1)
    made.set(name, m)
  }
  const lit = new T.MeshStandardMaterial({ color: 0x241c18, map: litMap, roughness: 0.4, metalness: 0.2 })
  lit.emissiveMap = litMap
  lit.emissive.set(0xffffff)
  lit.emissiveIntensity = 2.3
  made.set('er_lit', lit)
  for (const [name, m] of made) {
    sunlit(m)
    m.name = name
    m.vertexColors = true
    // The sandstone is dressed once, here: the engine's copy for shared kit materials would dress it twice.
    m.userData.shared = name !== 'er_rock'
  }
  return { made, deck, dust, sand: rock[2] }
}

/** The first material under a module: what the carriers of maps are read for. */
export function materialOf(module: T.Object3D) {
  let found: T.MeshStandardMaterial | undefined
  module.traverse(o => {
    if (o instanceof T.Mesh) found ??= o.material as T.MeshStandardMaterial
  })
  return found!
}

export async function kit(pack: Pack, quality: Quality) {
  const [scene, { made, deck, dust, sand }] = await Promise.all([pack.model('model.glb'), materials(pack, quality)])
  scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    o.geometry.userData.shared = true
    o.material = made.get((o.material as T.Material).name)!
  })
  // Three modules are no more than a token of geometry: they hand maps to the hooks that lay them.
  const carry = (name: string, material: T.Material) =>
    scene.getObjectByName(name)!.traverse(o => {
      if (o instanceof T.Mesh) o.material = material
    })
  const [map, normalMap, roughnessMap] = deck
  const plates = new T.MeshStandardMaterial({ map, normalMap, roughnessMap })
  const drifted = new T.MeshStandardMaterial({ alphaMap: dust, map: sand })
  plates.userData.shared = drifted.userData.shared = true
  carry('DeckMaps', plates)
  carry('DustMaps', drifted)
  carry('SandstoneSample', made.get('er_rock')!)
  return [...scene.children]
}
