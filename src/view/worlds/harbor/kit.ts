/*
 * assets/worlds/harbor.glb: Neon Harbor's kit (tools/models/worlds/harbor/), in metres, +Y up.
 * Unless said otherwise the pivot is the centre of the base and "forward" is -Z. A module is a
 * Group of at most six meshes, one per shared material (hb_concrete, hb_metal, hb_facade_a,
 * hb_facade_b, hb_facade_c, hb_signs), so instance() and modules() work on it and batch well.
 * Vertex colours carry tint and occlusion. "name (+far)" also has a light "name_far" for
 * distance. Sizes are X x Y x Z. Triangle counts are full / far.
 *
 * Track furniture
 *   Barrier (+far)        0.8 x 1.4 x 4      2298/26. Rail for the RIGHT side: chevron face toward
 *                                             -X, arrows forward. Vermilion LED cells. Every 4 m.
 *   BarrierLeft (+far)    0.8 x 1.4 x 4      the same for the LEFT side, face toward +X.
 *   Kerb                  0.8 x 0.1 x 4      784. Drain grating with a teal lip, road toward -X.
 *   StartGate            32.8 x 15.4 x 3.6   9.7k. 26 m clear between legs, 8.3 m below.
 *   PierHead               11 x 4.2 x 3      2.2k. Bracket under the deck; its top meets the deck.
 *   PierShaft             3.6 x 10 x 2.5     1.3k. Stack or scale in Y down to the ground.
 *
 * Stackable towers. Height comes from ADDING blocks, never from scaling Y: a storey is 3 m, a
 * base is 4 storeys (12 m), a middle block 8 (24 m). Use towerStack(kind, blocks) below, which
 * returns every module with its offset; 5 blocks make a 44 storey tower. Scale a whole tower
 * only uniformly and only within 0.85..1.15, or the windows change size.
 *   SlabBase (+far)      49.2 x 12 x 21.4    426/44
 *   SlabMid (+far)       47.6 x 24 x 16.4    222/34. Thin wide slab, blind end walls.
 *   SlabCrown (+far)     47.2 x 26.4 x 15.8  1.2k/56. Notched blades and a mast.
 *   ZigBase (+far)       53.2 x 12 x 53.4    426/44. Stepped ziggurat: tiers narrow as they rise.
 *   ZigLow (+far)        42.4 x 24 x 42.4    162/22
 *   ZigMid (+far)        32.4 x 24 x 32.4    162/22
 *   ZigHigh (+far)       22.4 x 24 x 22.4    162/22
 *   ZigCrown (+far)      19.2 x 36.8 x 19.2  204/90
 *   TwinBase (+far)      45.2 x 12 x 25.4    354/44
 *   TwinMid (+far)       38.6 x 24 x 19.6    264/80. Two shafts and a core.
 *   TwinLink             20.4 x 13.9 x 12.3  320. Sky bridge for TwinMid, at its origin + 12 m.
 *   TwinCrown (+far)       37 x 36.4 x 19    264/100
 *   LeanBase (+far)      56.9 x 49.3 x 35.1  1.8k/626. Raking buttresses, 48 m high (16 storeys).
 *   LeanMid (+far)       25.9 x 24.2 x 22.8  162/70. Sheared: each block sits 2.4 m further +X.
 *   LeanCrown (+far)     27.2 x 40.6 x 21.1  128/58
 *   BlockBase (+far)     85.2 x 12 x 41.4    714/44. Wide mega-block.
 *   BlockMid (+far)        82 x 24 x 36.3    524/58
 *   BlockCrown (+far)    83.6 x 35.4 x 38.6  1.4k/132
 *
 * Canyon walls: 96 m street walls that chain end to end along Z, pivot on the road face at the
 * middle of the length, street face toward -X (place for the right side at lane = halfWidth + 5
 * or more; turn by 180 degrees for the left side). Alternate A and B and vary the setback a few
 * metres to make 150-250 m canyons, then stop.
 *   CanyonA (+far)       24.7 x 44.8 x 96    6.6k/252
 *   CanyonB (+far)       24.7 x 84 x 96      6.7k/372
 *
 * The monument: ONE per course, on a straight and level piece of road. Pivot on the road centre
 * at DECK height, the road runs along Z through its foot. Clear inside: |x| <= 18, 0..14 m.
 * Keep other geometry out of |x| < 110, |z| < 80. Its foundations reach 60 m below the pivot.
 *   Monument (+far)       217 x 326 x 154    23.6k/5.9k. Vault z -42..42, needle to 262 m.
 *
 * Bridges: spans land on piers. Deck top is 0.5 above the pivot, both at the same height.
 * Span i has its pivot midway between pier i and pier i+1, which are 48 m apart. SpanBend is
 * the same span bent 12 degrees toward +X along a 229 m radius: its end centres are at
 * x = +1.26, z = +-23.97, with the headings turned 6 degrees either way.
 *   SpanArch (+far)      13.4 x 10 x 48.2    2.7k/376. Coffered soffit with recessed lamps.
 *   SpanBend (+far)      14.6 x 10 x 49.3    2.7k/376
 *   BridgePier (+far)    11.9 x 53 x 5.2     306/58. Cap top 7.4 below the pivot, foot 60 below.
 *
 * Covered gallery: GalleryBay every 12 m along Z (it covers -6..+6, its rib at z = +6), with a
 * GalleryEnd at both mouths (z = first bay + 6, and last bay - 6). Deck-centre pivot at deck
 * height. Ribs land on outriggers at |x| = 15; clear height above the rails is over 9 m.
 *   GalleryBay (+far)    31.8 x 16.9 x 12.6  2.7k/704. Louvred roof, two strip lamps at |x| = 8.6.
 *   GalleryEnd           32.1 x 18.2 x 2.3   2.5k. Heavy frame with a coral line.
 *
 * Lamp fixtures: give every lamp one. Pivot on the mounting face.
 *   FixtureStrip          2.5 x 0.2 x 0.3    576. Hangs below its pivot, lens down.
 *   FixtureSpot           0.6 x 0.7 x 0.6    332. Head on a yoke below its pivot, lens down.
 *   FixtureBracket        2.4 x 0.6 x 0.4    412. Arm along +X with a small lamp at the end.
 *
 * Older modules. DEPRECATED, still exported until nothing places them: TowerA-D (scaled, not
 * stacked; now without neon edges), Causeway (use SpanArch + BridgePier), Arch (use Monument),
 * Tank (now a cooling plant; prefer Vent).
 *   TowerA (+far)          30 x 118 x 29     stepped offices, roof 104 m.
 *   TowerB (+far)          31 x 89 x 18      balconied slab, 80 m, billboard faces +Z.
 *   TowerC (+far)          25 x 177 x 24     tapering tower with an antenna crown.
 *   TowerD (+far)          46 x 152 x 24     twin slabs with sky bridges.
 *   Arch (+far)           255 x 184 x 34     great arch in the XY plane, feet at x = +-104.
 *   Ring (+far)           177 x 97 x 177     stadium ring on raking legs, deck 62 m up.
 *   Causeway (+far)        13 x 15 x 60      bridge segment along Z, deck top y = 0.5.
 *   Spire (+far)          130 x 325 x 129    the fluted landmark with flying buttresses.
 *   Vent                  2.8 x 2.7 x 1.9    roof or roadside unit.
 *   Tank                  4.4 x 5.3 x 3.6    cooling plant.
 *   Billboard            12.4 x 10.2 x 2.9   framed hoarding, faces +Z.
 *   Crane                  46 x 58 x 3       tower crane, mast at the pivot, jib toward +X.
 *   SignBlade             3.5 x 16.4 x 0.5   free standing vertical sign, two sided (+-Z).
 *
 * Windows. Three 19.2 x 48 m atlases (16 bays of 1.2 m, 16 floors of 3 m, 4-6 thin panes a bay,
 * about 6.5% lit, 80% cold white and 20% amber; facts in assets/worlds/harbor.json) with the lights
 * in their own emissive maps. The colours are baked: keep the material's emissive white and
 * only scale emissiveIntensity (1 as loaded).
 *
 * Textures of its own are in assets/tex/harbor/. Tileable surface sets for other geometry are
 * listed in pbr.ts. The build packs all of this into data/world-harbor.js.
 */
import * as T from 'three'
import type { Pack } from '../../packs.ts'
import { CONCRETE, PAINTED, type SurfaceSet } from '../../pbr.ts'
import type { Quality } from '../types.ts'

/** The stackable tower families: modules, their heights and the lean of each block. */
const STACKS = {
  slab: { base: 'SlabBase', from: 12, tiers: ['SlabMid'], crown: 'SlabCrown', top: 26.4, lean: 0 },
  zig: { base: 'ZigBase', from: 12, tiers: ['ZigLow', 'ZigMid', 'ZigHigh'], crown: 'ZigCrown', top: 36.8, lean: 0 },
  twin: { base: 'TwinBase', from: 12, tiers: ['TwinMid'], crown: 'TwinCrown', top: 36.4, lean: 0 },
  lean: { base: 'LeanBase', from: 48, tiers: ['LeanMid'], crown: 'LeanCrown', top: 40.6, lean: 2.4 },
  block: { base: 'BlockBase', from: 12, tiers: ['BlockMid'], crown: 'BlockCrown', top: 35.4, lean: 0 },
}
export type StackKind = keyof typeof STACKS
export const STACK_KINDS = Object.keys(STACKS) as StackKind[]

/**
 * A tower of `blocks` middle blocks: each module with its height above the foot and its offset
 * along the module's +X, both to be turned (and uniformly scaled) with the tower. `height` is
 * the top of the crown, masts included.
 */
export function towerStack(kind: StackKind, blocks: number) {
  const { base, from, tiers, crown, top, lean } = STACKS[kind]
  const parts = [{ name: base, x: 0, y: 0 }]
  for (let i = 0; i < blocks; i++) {
    const y = from + i * 24
    parts.push({ name: tiers[Math.floor((i * tiers.length) / blocks)], x: i * lean, y })
    if (kind === 'twin' && i % 2 === 1) parts.push({ name: 'TwinLink', x: 0, y: y + 12 })
  }
  parts.push({ name: crown, x: blocks * lean, y: from + blocks * 24 })
  return { parts, height: from + blocks * 24 + top }
}

/** The kit's five materials over its shared textures. */
async function materials(pack: Pack, { anisotropy, limit, core }: Quality) {
  const set = (from: Pack, files: string[]) =>
    Promise.all(files.map((file, i) => from.map(file, { anisotropy, limit, color: i === 0 || i === 3 })))
  const surfaces = (s: SurfaceSet) => set(core, [s.base, s.normal, s.orm])
  const facade = (n: string) => set(pack, ['base', 'normal', 'orm', 'emissive'].map(k => `facade_${n}_${k}.webp`))
  const [signs, ...sets] = await Promise.all([
    pack.map('signs.webp', { anisotropy, limit, color: true }),
    surfaces(CONCRETE),
    surfaces(PAINTED),
    facade('a'),
    facade('b'),
    facade('c'),
  ])
  const made = new Map<string, T.MeshStandardMaterial>()
  const names = ['hb_concrete', 'hb_metal', 'hb_facade_a', 'hb_facade_b', 'hb_facade_c']
  for (const [i, [map, normalMap, orm, emissiveMap]] of sets.entries()) {
    const m = new T.MeshStandardMaterial({ map, normalMap, roughness: 1, metalness: 1 })
    m.aoMap = m.roughnessMap = m.metalnessMap = orm
    if (emissiveMap) {
      m.emissiveMap = emissiveMap
      m.emissive.set(0xffffff)
      m.emissiveIntensity = 1
    }
    m.normalScale.set(1, -1)
    made.set(names[i], m)
  }
  const lit = new T.MeshStandardMaterial({ color: 0x1a1a1a, map: signs, roughness: 0.35, metalness: 0.2 })
  lit.emissiveMap = signs
  lit.emissive.set(0xffffff)
  lit.emissiveIntensity = 2.4
  made.set('hb_signs', lit)
  for (const [name, m] of made) {
    m.name = name
    m.vertexColors = true
    m.userData.shared = true
  }
  return made
}

export async function kit(pack: Pack, quality: Quality) {
  const [scene, made] = await Promise.all([pack.model('model.glb'), materials(pack, quality)])
  scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    o.geometry.userData.shared = true
    o.material = made.get((o.material as T.Material).name)!
  })
  return [...scene.children]
}
