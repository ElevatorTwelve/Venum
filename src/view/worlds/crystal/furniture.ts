/* Prism Hollow's track furniture and the structures that carry its features. */
import * as T from 'three'
import { basis } from '../../assets.ts'
import { facing, modules, stand } from '../../modules.ts'
import { patch } from '../../shading.ts'
import { sane } from '../../layout.ts'
import { barriers, gates, moduleSkirt, piers, shaft } from '../../skins.ts'
import type { SurfaceMaps } from '../../pbr.ts'
import { dressSurface } from '../../surfaces.ts'
import type { Build } from '../types.ts'
import { loopRibs, masts } from './places.ts'

export function furniture(build: Build) {
  const { scene, track, assets, clear } = build
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'cy_glow' })
  const shafts: T.Matrix4[] = []
  piers(build, 'PierHead', shafts, 44)
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: '#a860ff', legs: 15 })

  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }
  /** A module stood on the road's own frame. */
  const onRoad = (name: string, d: number, branch = -1, turn = 0, scale = 1, high = scale) => {
    const f = track.at(d, undefined, branch)
    const m = basis(f, new T.Matrix4()).setPosition(f.pos)
    if (turn) m.multiply(new T.Matrix4().makeRotationY(turn))
    if (scale !== 1) m.scale(new T.Vector3(scale, high, scale))
    put(name, m)
  }

  for (const d of loopRibs(track)) onRoad('LoopRib', d)
  for (const gap of track.gaps) {
    onRoad('JumpLip', gap.from - 0.2, gap.branch)
    onRoad('JumpLip', gap.to + 0.2, gap.branch, Math.PI)
  }
  for (const { d, side, at } of masts(track, clear))
    put('LampMast', stand(at, facing(track.at(d).forward) + (side > 0 ? 0 : Math.PI)))

  track.branches.forEach((fork, branch) => {
    // How far a branch's frame stands from the main road.
    const apart = (d: number) => {
      const p = track.at(d, undefined, branch).pos
      let least = Infinity
      for (let i = 0; i < track.frames.length; i += 3) least = Math.min(least, p.distanceTo(track.frames[i].pos))
      return least
    }
    if (!fork.secret) {
      // The geode gallery: ring after ring of crystal closing over the side road.
      for (let d = fork.from + 30; d < fork.to - 30; d += 17)
        {
          const room = apart(d)
          if (room <= 29) continue
          // Where the two roads draw together the rings close in to fit between them.
          const size = room > 38 ? 1 : 0.72
          onRoad('GeodeRib', d, branch, (d % 2) * Math.PI, size)
          // Each foot of the ring stands on a pier of its own.
          const g = track.at(d, undefined, branch)
          for (const side of [-1, 1]) shaft(shafts, track, g.point(side * 18 * size, -4.5), facing(g.forward), 1.3)
        }
      return
    }
    // The fissure: narrow rock, low bridges and walls pressed close.
    let n = 0
    for (let d = fork.from + 40; d < fork.to - 40; d += 30, n++) {
      if (apart(d) < 30) continue
      const f = track.at(d, undefined, branch)
      if (n % 3 === 1) onRoad(n % 2 ? 'ArchA' : 'ArchB', d, branch, 0, 0.56, 0.8)
      if (n % 2) continue
      for (const side of [-1, 1]) {
        const p = f.point(side * (fork.halfWidth + 9), -3, new T.Vector3())
        if (track.frames.some((g, i) => !(i % 3) && g.pos.distanceTo(p) < 30)) continue
        put(side > 0 ? 'WallA' : 'WallB', stand(p, facing(f.forward) + (side < 0 ? Math.PI : 0), 1, 0.7, 0.95))
      }
    }
    // The one crystal that watches it.
    const d = (fork.from + fork.to) / 2
    const f = track.at(d, undefined, branch)
    put('ClusterB', stand(f.point(fork.side * (fork.halfWidth + 22), -12, new T.Vector3()), 1.2, 0.75))
  })

  // Crystal breaking out under the two ends of the jump.
  for (const gap of track.gaps)
    for (const [d, side] of [
      [gap.from - 4, -1],
      [gap.to + 4, 1],
    ]) {
      if (!sane(track, d + side * 20, 2)) continue
      const f = track.at(d)
      put('ClusterA', stand(f.point(side * 24, -26, new T.Vector3()), d, 0.7))
    }

  for (const [name, list] of lists) {
    const far = /^Wall[ABC]|^Arch|^Geode|^Cluster/.test(name) ? 210 : undefined
    modules(scene, assets, name, list, { far })
  }
  modules(scene, assets, 'PierShaft', shafts)
}

/** On Low, where nothing lifts the blacks, the deck's walls and caps are the colour of the air. */
const flat = (material: T.Material) => {
  const low = new T.MeshBasicMaterial({ color: 0x252c40, side: T.DoubleSide })
  low.userData.shared = false
  material.userData.simple = low
  return material
}

export const skirt = ({ assets, theme }: Build) => flat(moduleSkirt(assets, theme, 'Barrier', 'cy_metal')) as T.MeshStandardMaterial

export function cap(material: T.MeshStandardMaterial) {
  material.color.set(0x141418)
  flat(material)
}

/** The deck: sawn basalt paving, 8 m to a repeat, damp. */
export function deck(road: T.MeshStandardMaterial, { assets, theme, track, tier }: Build) {
  let source: T.MeshStandardMaterial | undefined
  assets.model('cy_deck').traverse(o => {
    if (o instanceof T.Mesh && (o.material as T.Material).name === 'cy_deck') source = o.material
  })
  road.color.set(theme.road.color)
  // Low has no mirror and no lamps to streak: the paving lifts a little, or it is a black hole.
  patch(road, 'cy deck', shader => {
    shader.uniforms.deckTier = tier.live
    shader.fragmentShader =
      'uniform float deckTier;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'outgoingLight += (1. - min(deckTier, 1.))*vec3(.04,.046,.066);\n#include <opaque_fragment>',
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
