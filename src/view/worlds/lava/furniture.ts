/* Cinder Halo's track furniture and the structures that carry its features. */
import * as T from 'three'
import { basis } from '../../assets.ts'
import { railModules } from '../../lamps.ts'
import { inMouth, type Mouth } from '../../layout.ts'
import { facing, modules, stand } from '../../modules.ts'
import { barriers, gates, moduleSkirt, piers, shaft } from '../../skins.ts'
import type { SurfaceMaps } from '../../pbr.ts'
import { patch } from '../../shading.ts'
import { strip } from '../../strip.ts'
import { dressSurface } from '../../surfaces.ts'
import type { Build } from '../types.ts'
import { openRails } from './flanks.ts'
import { cages, loopRibs, secretArches, slickPosts, tubeFloods, tubes, SEGMENT, TUBE_KINDS } from './places.ts'

export function furniture(build: Build) {
  const { scene, track, assets } = build
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'ls_glow' })
  openRail(build, openRails(track))
  const shafts: T.Matrix4[] = []
  piers(build, 'PierHead', shafts, 42)
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: '#ff6a14', legs: 15 })

  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }
  /** A module stood on the road's own frame. */
  const onRoad = (name: string, d: number, branch = -1, scale = 1, turn = 0, high = scale) => {
    const f = track.at(d, undefined, branch)
    const m = basis(f, new T.Matrix4()).setPosition(f.pos)
    if (turn) m.multiply(new T.Matrix4().makeRotationY(turn))
    if (scale !== 1) m.scale(new T.Vector3(scale, high, scale))
    put(name, m)
  }

  for (const d of loopRibs(track)) onRoad('LoopRib', d)

  // The corkscrew turns inside a cage that does not turn with it.
  for (const d of cages(track)) {
    const f = track.at(d)
    const yaw = facing(f.forward)
    put('RollCage', stand(f.pos, yaw))
    put('RollLeg', stand(f.pos, yaw))
    for (const side of [-1, 1]) {
      const right = new T.Vector3(f.forward.x, 0, f.forward.z).normalize()
      right.set(-right.z, 0, right.x)
      const foot = f.pos.clone().addScaledVector(right, side * 16)
      foot.y -= 43
      shaft(shafts, track, foot, yaw, 0.9)
    }
  }

  tubes(track).forEach((tube, t) => {
    const kinds = TUBE_KINDS[t % TUBE_KINDS.length]
    tube.forEach((d, i) => {
      const name = kinds[i % kinds.length]
      // The open and the swollen ones keep their sides; the plain one turns about.
      onRoad(name, d, -1, 1, name === 'TubeA' && i % 4 === 2 ? Math.PI : 0)
    })
    onRoad('TubeMouth', tube[0] - SEGMENT / 2 - 1)
    onRoad('TubeMouth', tube.at(-1)! + SEGMENT / 2 + 1, -1, 1, Math.PI)
  })
  const arches = secretArches(track)
  arches.forEach(({ d, branch }, i) =>
    // Narrow as the way is, but no lower than a ship needs.
    onRoad(i === 0 || i === arches.length - 1 ? 'TubeMouth' : i % 5 === 2 ? 'TubeC' : 'TubeA', d, branch, 0.56, i % 2 ? Math.PI : 0, 0.78),
  )

  for (const { at, d, side } of tubeFloods(track)) put('Flood', stand(at, facing(track.at(d).forward) + (side > 0 ? 0 : Math.PI)))

  for (const gap of track.gaps) {
    const name = gap.need ? 'GapAbutment' : 'JumpAbutment'
    onRoad(name, gap.from - 0.2, gap.branch)
    onRoad(name, gap.to + 0.2, gap.branch, 1, Math.PI)
    // Each block stands on a pier of its own in the lake.
    for (const d of [gap.from - 6, gap.to + 6]) {
      const f = track.at(d, undefined, gap.branch)
      shaft(shafts, track, f.point(0, gap.need ? -10 : -5.5), facing(f.forward), gap.need ? 3.4 : 1.8)
    }
  }

  // The mass at each fork's nose, the lamps of the high road, and the secret way's one clue.
  track.branches.forEach((fork, branch) => {
    const w = track.route.halfWidth
    const along = (d: number, lane: number, height = 0, on = -1) => track.at(d, undefined, on).point(lane, height, new T.Vector3())
    const turned = (d: number) => facing(track.at(d).forward)
    if (!fork.secret) {
      onRoad('ForkProw', fork.split + 7, -1, 1, 0)
      const prow = lists.get('ForkProw')!.at(-1)!
      prow.setPosition(along(fork.split + 7, fork.side * (w + 2)))
      for (let d = fork.split + 40; d < fork.merge - 30; d += 34) {
        const f = track.at(d, undefined, branch)
        put('LampPost', stand(f.point(fork.side * (fork.halfWidth + 2.2), 0), facing(f.forward) + (fork.side < 0 ? Math.PI : 0)))
      }
      return
    }
    // A length of rail torn off and lying out over the drop, and fissures glowing inside.
    const fallen = stand(along(fork.from + 30, fork.side * (w + 2.2), -0.4), turned(fork.from + 30) + 0.5)
    fallen.multiply(new T.Matrix4().makeRotationZ(fork.side * -1.1)).multiply(new T.Matrix4().makeRotationX(0.2))
    put(fork.side > 0 ? 'Barrier' : 'BarrierLeft', fallen)
    for (let d = fork.split + 8; d < fork.from + 118; d += 11)
      put('Crack', stand(along(d, fork.side * (fork.halfWidth + 3.2), -0.2, branch), facing(track.at(d, undefined, branch).forward)))
  })

  // The vitrified patch: glass, a bright broken edge, matt ash beside it and a board ahead.
  for (const zone of track.zones) {
    if (zone.kind !== 'slick') continue
    const w = track.route.halfWidth - 0.6
    const lane0 = Math.max(-w, zone.lane0),
      lane1 = Math.min(w, zone.lane1)
    const { from, to, branch } = zone
    const lay = (x0: number, x1: number, height: number, a: number, b: number, material: T.Material, repeat = 8) =>
      scene.add(strip(track, [x0, height], [x1, height], material, repeat, a, b, { branch }))
    const ash = new T.MeshStandardMaterial({ color: 0x4a3f3a, roughness: 1, metalness: 0 })
    const edge = new T.MeshBasicMaterial({ color: new T.Color(0xffa030).multiplyScalar(1.7) })
    for (const m of [ash, edge]) {
      m.userData.flat = true
      m.polygonOffset = true
      m.polygonOffsetFactor = m.polygonOffsetUnits = -2
      m.side = T.DoubleSide
    }
    if (lane1 < w - 1) lay(lane1 + 0.3, w, 0.055, from - 34, to + 10, ash)
    for (const x of [lane0, lane1]) lay(x - 0.14, x + 0.14, 0.09, from, to, edge)
    lay(lane0, lane1, 0.095, from, from + 0.7, edge)
    lay(lane0, lane1, 0.095, to - 0.7, to, edge)
    for (let d = from + 2; d < to - 1; d += 3.4)
      for (const x of [lane0 + 0.45, lane1 - 0.45]) put('Shard', stand(track.at(d, undefined, branch).point(x, 0.04), facing(track.at(d).forward)))
    // Three amber bars across the lane, closing up: it comes before it is seen.
    for (const back of [42, 26, 13]) lay(lane0 + 0.6, lane1 - 0.6, 0.075, from - back, from - back + 0.8, edge)
    for (const side of [-1, 1]) {
      const d = from - 40
      put('SlickBoard', stand(track.at(d).point(side * (track.route.halfWidth + 4.8), 0), facing(track.at(d).forward)))
    }
  }

  // Over the roll and the loop a cold line runs along both rail caps, so that the road's edges
  // are never lost while it turns.
  const cold = new T.MeshBasicMaterial({ color: new T.Color(0xbfd6ff).multiplyScalar(0.9), side: T.DoubleSide })
  cold.userData.flat = true
  for (const range of [...(track.route.loops ?? []), ...(track.route.rolls ?? [])])
    for (const side of [-1, 1]) {
      const x = side * (track.route.halfWidth + 0.2)
      scene.add(strip(track, [x - 0.07, 1.92], [x + 0.07, 1.92], cold, 4, range.from - 12, range.to + 12))
    }

  // Beacons on islands between the two roads of the open fork.
  track.branches.forEach((fork, branch) => {
    if (fork.secret) return
    for (const share of [0.5, 0.64]) {
      const d = fork.from + (fork.to - fork.from) * share
      const main = track.at(d),
        off = track.at(d, undefined, branch)
      const inner = main.point(fork.side * track.route.halfWidth, 0),
        outer = off.point(-fork.side * fork.halfWidth, 0)
      if (inner.distanceTo(outer) < 9) continue
      const at = inner.lerp(outer, 0.5)
      at.y -= 6
      put('ForkPylon', stand(at, facing(main.forward), share === 0.5 ? 1 : 0.75))
      shaft(shafts, track, at, facing(main.forward), 1.6)
    }
  })

  for (const { at, d } of slickPosts(track)) put('Post', stand(at, facing(track.at(d).forward)))
  for (const [name, list] of lists) {
    const far = /^Tube/.test(name) ? 260 : undefined
    modules(scene, assets, name, list, { far, within: name === 'Flood' ? 260 : undefined })
  }
  modules(scene, assets, 'PierShaft', shafts)
}

/**
 * The open rail beside the lava: a slotted frame between chevron panels that stand as ever, so
 * that the limit is as plain as anywhere and the river shows through.
 */
function openRail({ scene, track, assets, theme }: Build, open: Mouth[]) {
  const width = track.route.halfWidth
  const frames: [T.Matrix4[], T.Matrix4[]] = [[], []]
  const at = new T.Vector3(),
    to = new T.Vector3()
  /** Where the engine stood a plain module that the open rail takes the place of. */
  const replaced: T.Vector3[] = []
  for (const { d, step, side, chevron } of railModules(track, theme.chevrons)) {
    if (chevron || !inMouth(track, open, d + step / 2, side)) continue
    replaced.push(track.at(d + step / 2).point(side * (width + 0.24), 0, new T.Vector3()))
    const f = track.at(d + step / 2)
    track.at(d).point(side * (width + 0.24), 0, at)
    track.at(d + step).point(side * (width + 0.24), 0, to)
    const way = to.clone().sub(at)
    const length = way.length()
    way.divideScalar(length)
    const right = new T.Vector3().crossVectors(way, f.up).normalize()
    const up = new T.Vector3().crossVectors(right, way)
    const m = new T.Matrix4()
      .makeBasis(right, up, way.clone().negate())
      .setPosition(at.clone().add(to).multiplyScalar(0.5))
      .scale(new T.Vector3(1, 1.3, length / 4))
    frames[side < 0 ? 0 : 1].push(m)
  }
  takeOut(scene, assets, replaced)
  for (const side of [0, 1])
    modules(scene, assets, side ? 'RailOpen' : 'RailOpenLeft', frames[side], { within: 320 })
}

/**
 * Remove the barrier instances standing at `places`. The engine's placer has no way to leave a
 * stretch out, so each batch of barriers is made again without them.
 */
function takeOut(scene: Build['scene'], assets: Build['assets'], places: T.Vector3[]) {
  if (!places.length) return
  const barrier = new Set<T.BufferGeometry>()
  for (const name of ['Barrier', 'BarrierLeft', 'Barrier_far', 'BarrierLeft_far'])
    assets.model(name).traverse(o => o instanceof T.Mesh && barrier.add(o.geometry))
  const batches = scene.children.filter(
    (o): o is T.InstancedMesh => o instanceof T.InstancedMesh && barrier.has(o.geometry) && !o.instanceColor,
  )
  const m = new T.Matrix4(),
    at = new T.Vector3()
  for (const batch of batches) {
    const kept: T.Matrix4[] = []
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, m)
      at.setFromMatrixPosition(m)
      if (places.every(p => p.distanceToSquared(at) > 2.5)) kept.push(m.clone())
    }
    if (kept.length === batch.count) continue
    scene.remove(batch)
    batch.dispose()
    if (!kept.length) continue
    const made = new T.InstancedMesh(batch.geometry, batch.material, kept.length)
    kept.forEach((k, i) => made.setMatrixAt(i, k))
    Object.assign(made.userData, batch.userData)
    scene.add(made)
  }
}

export const skirt = ({ assets, theme }: Build) => moduleSkirt(assets, theme, 'Barrier', 'ls_shield')

/** The deck: fused black glass, 8 m to a repeat, under films of ash. */
export function deck(road: T.MeshStandardMaterial, { assets, theme, track, tier }: Build) {
  let source: T.MeshStandardMaterial | undefined
  assets.model('ls_deck').traverse(o => {
    if (o instanceof T.Mesh && (o.material as T.Material).name === 'ls_deck') source = o.material
  })
  road.color.set(theme.road.color)
  // Low has no mirror and no lamps to streak: the glass goes matt and lifts a little, or the
  // one low sun would lay an orange glare down it and leave the rest black.
  patch(road, 'lava deck', shader => {
    shader.uniforms.deckTier = tier.live
    shader.fragmentShader =
      'uniform float deckTier;\n' +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\n  roughnessFactor = mix(max(roughnessFactor, .72), roughnessFactor, min(deckTier, 1.));',
        )
        .replace(
          '#include <opaque_fragment>',
          'outgoingLight += (1. - min(deckTier, 1.))*vec3(.022,.021,.036);\n#include <opaque_fragment>',
        )
  })
  if (!source?.map) return
  road.roughness = road.metalness = 1
  road.normalScale.set(0.9, 0.9)
  dressSurface(
    road,
    { map: source.map, normalMap: source.normalMap!, orm: source.roughnessMap!, metres: 8 } as SurfaceMaps,
    track.route.halfWidth * 2,
    24,
  )
}

/** The vitrified patch's own sheet: bottle green glass with a dull red deep in its fractures. */
export function glass(material: T.MeshStandardMaterial, { assets }: Build) {
  let map: T.Texture | null = null
  assets.model('ls_slick').traverse(o => {
    if (o instanceof T.Mesh) map = (o.material as T.MeshStandardMaterial).map ?? map
  })
  material.color.set(0x10261d)
  material.alphaMap = null
  material.transparent = false
  material.opacity = 1
  material.depthWrite = true
  material.metalness = 0.92
  material.envMapIntensity = 3
  const cracks = map as T.Texture | null
  if (!cracks) return
  // One repeat of the fractures to 8 m or so of the sheet.
  const tiled = cracks.clone()
  tiled.userData.shared = false
  tiled.wrapS = tiled.wrapT = T.RepeatWrapping
  tiled.repeat.set(2, 4)
  tiled.needsUpdate = true
  material.emissive.set(0xffffff)
  material.emissiveMap = tiled
  material.emissiveIntensity = 1.5
}
