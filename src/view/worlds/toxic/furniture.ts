/* Vitriol Mire's track furniture and the structures that carry its features. */
import * as T from 'three'
import { basis } from '../../assets.ts'
import { facing, modules, stand } from '../../modules.ts'
import { forkModules, railModules } from '../../lamps.ts'
import { barriers, gates, moduleSkirt, piers, shaft, wetDeck } from '../../skins.ts'
import { strip } from '../../strip.ts'
import type { Build } from '../types.ts'
import { contacts, mireLit, poolMap } from './mire.ts'
import { bridges, crowded, footings, masts, opened, rings, washes, works } from './places.ts'

export function furniture(build: Build) {
  const { scene, track, assets } = build
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'tx_glow', high: 1.2, skip: opened })
  openRail(build)
  const shafts: T.Matrix4[] = []
  piers(build, 'PierHead', shafts, 40)
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: '#ff6414', legs: 15.2 })

  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }
  /** A module stood on the road's own frame. */
  const onRoad = (name: string, d: number, branch = -1, turn = 0) => {
    const f = track.at(d, undefined, branch)
    const m = basis(f, new T.Matrix4()).setPosition(f.pos)
    if (turn) m.multiply(new T.Matrix4().makeRotationY(turn))
    put(name, m)
  }
  const half = track.route.halfWidth

  for (const d of bridges(track)) {
    const f = track.at(d)
    put('PipeBridge', stand(f.pos, facing(f.forward)))
    for (const side of [-1, 1]) shaft(shafts, track, f.point(side * 16.6, 0), facing(f.forward), 1.1)
  }
  for (const { d, side, at } of masts(track)) {
    put('LampMast', stand(at, facing(track.at(d).forward) + (side > 0 ? 0 : Math.PI)))
    shaft(shafts, track, at, facing(track.at(d).forward), 0.4)
  }
  for (const { d, side, at } of washes(track)) {
    put('LampMast', stand(at, facing(track.at(d).forward) + (side > 0 ? Math.PI : 0)))
    shaft(shafts, track, at, facing(track.at(d).forward), 0.4)
  }
  for (const d of rings(track)) {
    const f = track.at(d)
    const yaw = facing(f.forward)
    put('RollRing', stand(f.pos, yaw))
    put('RollLeg', stand(f.pos, yaw))
  }

  for (const gap of track.gaps) {
    const name = gap.need ? 'GapAbutment' : 'JumpAbutment'
    onRoad(name, gap.from - 0.2, gap.branch)
    onRoad(name, gap.to + 0.2, gap.branch, Math.PI)
    for (const d of [gap.from - 6, gap.to + 6]) {
      const f = track.at(d, undefined, gap.branch)
      shaft(shafts, track, f.point(0, -5), facing(f.forward), 2.6)
    }
  }

  // The mass at each fork's nose and the lamps of the way that leaves.
  const left: T.Matrix4[] = []
  const noses: T.Vector3[] = []
  track.branches.forEach((fork, branch) => {
    // The wedge widens toward +X as built: a fork to the left has it mirrored. It is as large
    // as the ground between the two roads allows.
    const prow = track.at(fork.split + 7)
    for (const size of [1, 0.75, 0.55, 0.4]) {
      const m = stand(prow.point(fork.side * (half + 2.2), 0), facing(prow.forward), size)
      if (fork.side < 0) m.multiply(new T.Matrix4().makeScale(-1, 1, 1))
      const inRoad = [[0, 0], [1, 0], [10.5, 24], [8.5, 27], [0, 26], [-1, 14], [5, 12]].some(([x, z]) =>
        crowded(track, new T.Vector3(x, 0, -z).applyMatrix4(m), 0.4),
      )
      if (inRoad) continue
      if (fork.side < 0) left.push(m)
      else put('ForkProw', m)
      break
    }
    // One great arrow over the nose, to the way that leaves; turned over for one that goes left.
    // The first place along the wedge between the roads where the whole board clears both.
    arrow: for (const size of [0.9, 0.7, 0.55])
      for (let on = 8; on < 110; on += 4)
        for (const out of [2, 3.5, 5.5, 8]) {
          const f = track.at(fork.split + on)
          const nose = stand(f.point(fork.side * (half + out), 5.6 * size), facing(f.forward), size)
          const ends = [-4.7, -2.3, 0, 2.3, 4.7].map(x => new T.Vector3(x, 0, 0).applyMatrix4(nose))
          if (ends.some(p => crowded(track, p, 0.3))) continue
          if (fork.side < 0) nose.multiply(new T.Matrix4().makeRotationZ(Math.PI))
          put('ForkArrow', nose)
          noses[branch] = ends[2]
          break arrow
        }
    for (let d = fork.split + 60; d < fork.merge - 40; d += 58) {
      const f = track.at(d, undefined, branch)
      if (track.inGap(d, branch)) continue
      const at = f.point(fork.side * (fork.halfWidth + 3), -0.6, new T.Vector3())
      put('LampMast', stand(at, facing(f.forward) + (fork.side > 0 ? 0 : Math.PI)))
      shaft(shafts, track, at, facing(f.forward), 0.4)
    }
  })

  oil(build, put)
  for (let d = 4; d < track.length; d += 8) if (!track.inGap(d - 4) && !track.inGap(d + 4) && !track.inGap(d)) {
      onRoad('UnderRib', d)
      lists.get('UnderRib')!.at(-1)!.multiply(new T.Matrix4().makeTranslation(0, -3, 0))
    }

  // The far edge of each jump, lit from end to end.
  const lipLight = new T.MeshBasicMaterial({ color: new T.Color(0xffc060).multiplyScalar(1.5), side: T.DoubleSide })
  lipLight.userData.flat = true
  for (const gap of track.gaps) {
    const wide = (gap.branch < 0 ? half : track.branches[gap.branch].halfWidth) - 0.3
    scene.add(strip(track, [-wide, 0.07], [wide, 0.07], lipLight, 8, gap.to + 0.1, gap.to + 1.1, { branch: gap.branch }))
  }

  for (const [name, list] of lists) modules(scene, assets, name, list, { within: name === 'UnderRib' ? 260 : undefined })
  // Mirrored, its faces wind the other way: it draws both.
  for (const mesh of modules(scene, assets, 'ForkProw', left)) {
    const material = (mesh.material as T.Material).clone()
    material.userData.shared = false
    material.side = T.DoubleSide
    mesh.material = material
  }
  modules(scene, assets, 'PierShaft', shafts)
  let skin: T.Texture | null = null
  assets.model('tx_mire').traverse(o => {
    if (o instanceof T.Mesh) skin = (o.material as T.MeshStandardMaterial).map ?? skin
  })
  if (skin) scene.add(contacts(footings(shafts), skin))
}

/** The low rail that stands where `barriers` was told to leave its own out. */
function openRail({ scene, track, assets, theme }: Build) {
  const list: T.Matrix4[] = []
  const at = new T.Vector3(),
    to = new T.Vector3()
  const main = railModules(track, theme.chevrons).map(m => ({ ...m, branch: -1 }))
  for (const m of [...main, ...forkModules(track, theme.chevrons)]) {
    if (!opened(m)) continue
    const branch = m.branch
    const wide = (branch < 0 ? track.route.halfWidth : track.branches[branch].halfWidth) + 0.24
    const end = branch < 0 ? m.d + m.step : Math.min(m.d + m.step, track.branches[branch].to - 0.01)
    const f = track.at((m.d + end) / 2, undefined, branch)
    track.at(m.d, undefined, branch).point(m.side * wide, 0, at)
    track.at(end, undefined, branch).point(m.side * wide, 0, to)
    const way = to.clone().sub(at)
    const length = way.length()
    way.divideScalar(length)
    const right = new T.Vector3().crossVectors(way, f.up).normalize()
    const up = new T.Vector3().crossVectors(right, way)
    const matrix = new T.Matrix4()
      .makeBasis(right, up, way.clone().negate())
      .setPosition(at.clone().add(to).multiplyScalar(0.5))
      .scale(new T.Vector3(1, 1, length / 4))
    // As built its marker looks to -X, the road of the right-hand side.
    if (m.side < 0) matrix.multiply(new T.Matrix4().makeRotationY(Math.PI))
    list.push(matrix)
  }
  modules(scene, assets, 'RailOpen', list, { within: 340 })
}

/** The oil: a lit edge, amber bars that close up ahead of it, and boards beside the road. */
function oil({ scene, track }: Build, put: (name: string, m: T.Matrix4) => void) {
  const edge = new T.MeshBasicMaterial({ color: new T.Color(0xffa030).multiplyScalar(1.4), side: T.DoubleSide })
  edge.userData.flat = true
  edge.polygonOffset = true
  edge.polygonOffsetFactor = edge.polygonOffsetUnits = -4
  for (const zone of track.zones) {
    if (zone.kind !== 'slick') continue
    const w = track.route.halfWidth - 0.6
    const lane0 = Math.max(-w, zone.lane0),
      lane1 = Math.min(w, zone.lane1)
    const { from, to, branch } = zone
    const lay = (x0: number, x1: number, a: number, b: number) =>
      scene.add(strip(track, [x0, 0.012], [x1, 0.012], edge, 8, a, b, { branch }))
    for (const x of [lane0, lane1]) lay(x - 0.2, x + 0.2, from, to)
    lay(lane0, lane1, from, from + 0.6)
    for (const back of [40, 25, 13]) lay(lane0 + 0.6, lane1 - 0.6, from - back, from - back + 0.8)
    for (const side of [-1, 1])
      for (const back of [34, 46, 24, 58]) {
        const f = track.at(from - back)
        const at = f.point(side * (track.route.halfWidth + 6), -0.5, new T.Vector3())
        if (crowded(track, at, 4.9)) continue
        put('SlickBoard', stand(at, facing(f.forward)))
        break
      }
  }
}

export const skirt = ({ assets, theme, track }: Build) => {
  const material = moduleSkirt(assets, theme, 'Barrier', 'tx_rust')
  material.color.set(0x34302e)
  return mireLit(material, poolMap(works(track).pools, works(track).inflows))
}

/** The engine's underside and edge caps: dark steel, lit from below by the pools. */
export function cap(material: T.MeshStandardMaterial, { track }: Build) {
  // Matt dark steel: left as built it mirrored the sky and read as a pale blank.
  material.color.set(0x151312)
  material.metalness = 0
  material.roughness = 1
  material.envMapIntensity = 0.1
  mireLit(material, poolMap(works(track).pools, works(track).inflows), 1.4)
}

/** A wet, oily deck: the baked one under a darker colour. */
export const deck = (material: T.MeshStandardMaterial, build: Build) => wetDeck(material, build)

/** Spilt oil: black, near a mirror, with a sheen of its own. */
export function slick(material: T.MeshStandardMaterial) {
  material.color.set(0x17121f)
  material.roughness = 0.06
  material.metalness = 0.9
  material.envMapIntensity = 2.6
}
