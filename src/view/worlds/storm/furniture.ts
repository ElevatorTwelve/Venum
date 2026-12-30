/* Thunderhead Run's track furniture, the structures that carry its features, and its deck. */
import * as T from 'three'
import { basis } from '../../assets.ts'
import { facing, modules, stand } from '../../modules.ts'
import type { SurfaceMaps } from '../../pbr.ts'
import { wetSurface } from '../../reflection.ts'
import { barriers, galleries, gates, moduleSkirt } from '../../skins.ts'
import { strip } from '../../strip.ts'
import { dressSurface } from '../../surfaces.ts'
import type { Build } from '../types.ts'
import { coils, masts } from './places.ts'

export function furniture(build: Build) {
  const { scene, track, assets } = build
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'st_glow' })
  // Nothing here stands on the ground: the gates' shafts are not placed.
  gates(build, 'StartGate', [], { title: 'VENUM', accent: '#39d6e6', legs: 15 })
  galleries(build, 'Bay', 'Bay')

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

  // The corkscrew turns inside hoops that do not turn with it.
  for (const d of coils(track)) {
    const f = track.at(d)
    put('Coil', stand(f.pos, facing(f.forward)))
  }

  for (const gap of track.gaps) {
    const name = gap.need ? 'GapAbutment' : 'JumpAbutment'
    onRoad(name, gap.from - 0.2, gap.branch)
    onRoad(name, gap.to + 0.2, gap.branch, Math.PI)
  }

  // Outside the rail, the head reaching in over it.
  for (const { d, side } of masts(track)) {
    const f = track.at(d)
    const m = basis(f, new T.Matrix4()).setPosition(f.point(side * (track.route.halfWidth + 2.6), 0))
    if (side < 0) m.multiply(new T.Matrix4().makeRotationY(Math.PI))
    put('LampMast', m)
  }

  // Beacons on floats between the two roads of the open fork.
  track.branches.forEach((fork, branch) => {
    if (fork.secret) return
    for (const share of [0.3, 0.5, 0.7]) {
      const d = fork.from + (fork.to - fork.from) * share
      const main = track.at(d),
        off = track.at(d, undefined, branch)
      const inner = main.point(fork.side * track.route.halfWidth, 0),
        outer = off.point(-fork.side * fork.halfWidth, 0)
      if (inner.distanceTo(outer) < 9) continue
      const at = inner.lerp(outer, 0.5)
      at.y -= 6
      put('ForkPylon', stand(at, facing(main.forward), share === 0.5 ? 1 : 0.75))
    }
  })

  for (const [name, list] of lists) modules(scene, assets, name, list, { far: name === 'Coil' ? 240 : undefined })

  // Over the roll a cold line runs along both rail caps, so that the road's edges are never lost
  // while it turns.
  const cold = new T.MeshBasicMaterial({ color: new T.Color(0x9fe8f4).multiplyScalar(0.8), side: T.DoubleSide })
  cold.userData.flat = true
  for (const range of track.route.rolls ?? [])
    for (const side of [-1, 1]) {
      const x = side * (track.route.halfWidth + 0.2)
      scene.add(strip(track, [x - 0.07, 1.92], [x + 0.07, 1.92], cold, 4, range.from - 12, range.to + 12))
    }
}

export const skirt = ({ assets, theme }: Build) => moduleSkirt(assets, theme, 'Barrier', 'st_plate')

/** The deck: steel plate, 8 m to a repeat, running with rain. */
export function deck(road: T.MeshStandardMaterial, { assets, theme, track }: Build) {
  let source: T.MeshStandardMaterial | undefined
  assets.model('st_deck').traverse(o => {
    if (o instanceof T.Mesh && (o.material as T.Material).name === 'st_deck') source = o.material
  })
  road.color.set(theme.road.color)
  if (!source?.map) return
  road.roughness = road.metalness = 1
  road.normalScale.set(0.9, 0.9)
  dressSurface(
    road,
    { map: source.map, normalMap: source.normalMap!, orm: source.roughnessMap!, metres: 8 } as SurfaceMaps,
    track.route.halfWidth * 2,
    24,
  )
  const wet = assets.surfaces
  if (!wet) return
  wetSurface.puddles.value = wet.puddles
  return { grime: wet.grime, droplets: wet.droplets }
}

/** The engine's underside and edge caps: dark plate. */
export function cap(material: T.MeshStandardMaterial) {
  material.color.set(0x1b1f29)
}
