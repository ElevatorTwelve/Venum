/*
 * The ice cap round the course: five canyons of swept glacier wall that open again on to the
 * shelf, ice tunnels, crevasses the road bridges, serac fields, a ring of black peaks and one
 * landmark, the drilling crown, against the low sun ahead of the grid, with two outposts of it.
 */
import * as T from 'three'
import { facing, modules, stand } from '../../modules.ts'
import type { Frame } from '../../../race/track.ts'
import type { SceneContext } from '../types.ts'
import { arch, calves, crevasses, inSlot, lips, slots } from './crevasse.ts'
import { drift } from './drift.ts'
import { distant } from './far.ts'
import { CROWN_AT, LAKE_AT } from './icemat.ts'
import { nunataks, outcrops } from './horizon.ts'
import { CROSSINGS, CROWN, crownAt, floodLane, floods, inCanyon, inGallery, LAKE, outposts, PYLONS } from './places.ts'
import { together } from './sweep.ts'
import { Ice } from './terrain.ts'
import { vault } from './vault.ts'
import { walls } from './walls.ts'

const AREA: [number, number, number, number] = [-960, 1920, -1440, 1440]
/** Shares of the lap where the station's outposts stand, and the side of the road. */
const OUTPOSTS = [
  [0.342, -1],
  [0.556, -1],
  [0.7, 1],
  [0.798, -1],
  [0.866, -1],
  [0.944, -1],
]
/**
 * A mast beside the road: upright, but on the low side of a bank square to the deck, where
 * upright it would hang its head and then itself over the lanes.
 */
function beside(f: Frame, side: number, at: T.Vector3, yaw: number) {
  if (side * f.right.y >= 0) return stand(at, yaw)
  const square = new T.Quaternion().setFromUnitVectors(UP, f.up)
  return stand({ x: 0, y: 0, z: 0 }, yaw).premultiply(new T.Matrix4().makeRotationFromQuaternion(square)).setPosition(at)
}
const UP = new T.Vector3(0, 1, 0)

/** A kit mesh in the form of the swept ice, so that the two can be welded into one. */
function plain(source: T.BufferGeometry) {
  const flat = source.index ? source.toNonIndexed() : source.clone()
  const geometry = new T.BufferGeometry()
  const n = flat.getAttribute('position').count
  // A stand-in model in the tests may carry fewer attributes: what is missing is white, or nought.
  for (const [name, size, rest] of [['position', 3, 0], ['normal', 3, 0], ['uv', 2, 0], ['color', 3, 1]] as const) {
    const from = flat.getAttribute(name)
    const to = new Float32Array(n * size).fill(rest)
    if (from) for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) to[i * size + k] = from.getComponent(i, k)
    geometry.setAttribute(name, new T.BufferAttribute(to, size))
  }
  geometry.setAttribute('thin', new T.BufferAttribute(new Float32Array(n), 1))
  geometry.setAttribute('tube', new T.BufferAttribute(new Float32Array(n * 3), 3))
  flat.dispose()
  return geometry
}

export function scene(world: SceneContext) {
  const { scene, track, assets, theme, random, level, clear, center } = world

  /** The kit's ice and snow, which the swept forms share. */
  const material = (module: string, name: string) => {
    let found: T.Material | undefined, any: T.Material | undefined
    assets.model(module)?.traverse(o => {
      if (!(o instanceof T.Mesh)) return
      any ??= o.material as T.Material
      if ((o.material as T.Material).name === name) found ??= o.material as T.Material
    })
    // A stand-in kit in the tests may not name its materials.
    return (found ?? any)!
  }
  const ice_ = material('SeracA', 'po_ice')
  const snow = material('Ridge', 'po_snow')

  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }

  const { at: crown, ahead, start } = crownAt(track)
  const aside = new T.Vector3(-ahead.z, 0, ahead.x)
  /** The way from the grid to the crown. */
  const to = new T.Vector3(crown.x - start.pos.x, 0, crown.z - start.pos.z)
  const distance = to.length()
  to.divideScalar(distance)
  /** The crown's ground, and the line of sight to it from the grid. */
  const sacred = (x: number, z: number, radius: number) => {
    const dx = x - start.pos.x,
      dz = z - start.pos.z
    const along = dx * to.x + dz * to.z,
      side = dx * to.z - dz * to.x
    return (
      Math.hypot(x - crown.x, z - crown.z) < 320 + radius ||
      (along > 40 && along < distance && Math.abs(side) < 60 + along * 0.12 + radius)
    )
  }

  const ice = new Ice(track, level)
  ice.flatten(crown.x, crown.z, 260, crown.y)
  const lake = { x: start.pos.x + LAKE.x, z: start.pos.z + LAKE.z, r: LAKE.r }
  ice.flatten(lake.x, lake.z, lake.r, level + 1)
  LAKE_AT.value.set(lake.x, lake.z, lake.r)
  put('Derrick', stand(crown, facing(to), CROWN.scale))

  const cracks = slots(track)

  // The outposts, on ground levelled for them, their fronts to the road.
  const stations: { at: T.Vector3; yaw: number }[] = []
  outposts.set(track, stations)
  for (const [share, side] of OUTPOSTS) {
    const f = track.at(share * track.length)
    const right = new T.Vector3(f.right.x, 0, f.right.z).normalize()
    let lane = track.route.halfWidth + 30
    const p = f.pos.clone()
    for (; lane < 120; lane += 6) {
      p.copy(f.pos).addScaledVector(right, side * lane)
      if (!clear.hits(p.x, p.z, 30) && !inSlot(cracks, p.x, p.z, 24)) break
    }
    p.y = f.pos.y - 4
    ice.flatten(p.x, p.z, 34, p.y)
    const yaw = Math.atan2(-side * right.x, -side * right.z)
    put('Outpost', stand(p, yaw, 1.4))
    stations.push({ at: p.clone(), yaw })
  }

  ice.build(scene, snow, AREA, (x, z) => inSlot(cracks, x, z, 4))
  // Blocks broken from the lips are welded into the crevasse's own mesh: no draws of their own.
  const shapes = ['Calf', 'Calf_far'].map(name => {
    const parts: T.BufferGeometry[] = []
    assets.model(name)?.traverse(o => {
      if (o instanceof T.Mesh) parts.push(plain(o.geometry))
    })
    return parts
  })
  for (const [n, slot] of cracks.entries())
    together(scene, ice_, group => {
      crevasses(group, [slot], ice, ice_, n)
      const bridge = arch(group, track, slot, CROSSINGS[n], ice_, n)
      // The cluster's pivot is its top, a little inside the ice.
      for (const p of bridge.hang) put('Icicles', stand({ x: p.x, y: p.y + 0.4, z: p.z }, bridge.yaw, 0.55, 0.55, 0.9))
      for (const c of calves([slot], ice)) {
        if (clear.hits(c.x, c.z, 8 * c.size, c.y - 2, c.y + 10 * c.size)) continue
        const m = stand(c, c.yaw, c.size)
        for (const part of shapes[Number(c.far)]) group.add(new T.Mesh(part.clone().applyMatrix4(m), ice_))
      }
    })
  for (const part of shapes.flat()) part.dispose()
  walls(scene, track, clear, ice_)
  const horn = nunataks(scene, center, level, ice_)
  distant(scene, track, horn, level)
  outcrops(scene, track, ice, cracks, clear, ice_)
  for (const [a, b] of theme.galleries) {
    const from = a * track.length,
      to = b * track.length
    together(scene, ice_, group => vault(group, track, from, to, ice_))
    // A ring of light every 12 m, and icicles in groups at the slot and the mouths.
    for (let s = from + 6, i = 0; s < to; s += 12, i++) {
      const f = track.at(s)
      const m = new T.Matrix4().makeBasis(f.right, f.up, f.forward.clone().negate()).setPosition(f.pos)
      put('GalleryRib', m)
      if (i % 4 === 1) put('Icicles', stand(f.point(-11.4, 14.6), facing(f.forward)))
    }
    for (const [s, back] of [
      [from - 1.5, 0],
      [to + 1.5, Math.PI],
    ]) {
      const f = track.at(s)
      for (const lane of [-9, -3, 7]) put('Icicles', stand(f.point(lane, 17 - (lane * lane) / 40), facing(f.forward) + back + Math.PI / 2))
    }
  }

  /** The lowest ice under a footprint: what stands there is sunk to it. */
  const ground = (x: number, z: number, radius: number) => {
    let y = ice.height(x, z)
    for (let i = 0; i < 6; i++)
      y = Math.min(y, ice.height(x + radius * Math.cos(i * 1.05), z + radius * Math.sin(i * 1.05)))
    return y
  }
  const free = (x: number, z: number, radius: number) => {
    if (Math.hypot(x - lake.x, z - lake.z) < lake.r + radius) return false
    if (sacred(x, z, radius) || inSlot(cracks, x, z, radius + 6)) return false
    const y = ice.height(x, z)
    return !clear.hits(x, z, radius + 6, y - 10, y + 60)
  }

  // Serac fields: one broad parent and its broken children, falling in size away from it.
  for (let s = 0.02 * track.length, n = 0; s < track.length; s += 260, n++) {
    const share = s / track.length
    if (inCanyon(share, 0.02) || inGallery(theme.galleries, share, 0.02)) continue
    const f = track.at(s)
    const side = n % 2 ? 1 : -1
    const lane = side * (50 + random() * 58)
    const cx = f.pos.x + f.right.x * lane,
      cz = f.pos.z + f.right.z * lane
    if (!free(cx, cz, 30)) continue
    for (let i = 0; i < 12; i++) {
      const far = i ? 12 + random() * 32 : 0,
        angle = random() * 6.28
      const x = cx + Math.cos(angle) * far,
        z = cz + Math.sin(angle) * far
      const size = i ? (1 - far / 62) * (0.3 + random() * 0.55) : 1.05
      if (!free(x, z, 17 * size)) continue
      const y = ground(x, z, 12 * size)
      put(random() < 0.5 ? 'SeracA' : 'SeracB', stand({ x, y: y - 2 * size, z }, random() * 6.28, size * 1.15, size, size * 1.15))
      if (i % 2) put('Ridge', stand({ x: x + 6, y: ground(x + 6, z, 14) - 1, z }, random() * 6.28, 0.6 + random() * 0.5))
    }
  }
  // Rubble at the foot of the collapsed canyon, and pressure ridges out on the open sheet.
  for (let s = 26; s < track.length; s += 47) {
    const share = s / track.length
    if (inGallery(theme.galleries, share, 0.02) || inCanyon(share, 0.01)) continue
    const f = track.at(s + random() * 20)
    const lane = (random() < 0.5 ? -1 : 1) * (44 + random() ** 2 * 110)
    const x = f.pos.x + f.right.x * lane,
      z = f.pos.z + f.right.z * lane
    if (free(x, z, 24)) put('Ridge', stand({ x, y: ground(x, z, 18) - 1, z }, random() * 6.28, 0.7 + random() * 0.8))
  }
  for (let i = 0; i < 90; i++) {
    const x = center.x + (random() - 0.5) * 1600,
      z = center.z + (random() - 0.5) * 1600
    if (ice.near(x, z).away < 150 || !free(x, z, 30)) continue
    put('Ridge', stand({ x, y: ground(x, z, 20) - 1.5, z }, random() * 6.28, 1 + random() * 1.4))
  }
  // The masts that mark the road, and the work lights.
  for (let s = 14; s < track.length; s += 72) {
    const share = s / track.length
    if (inCanyon(share, 0.012) || inGallery(theme.galleries, share, 0.01)) continue
    const f = track.at(s)
    for (const side of [-1, 1]) {
      const p = f.point(side * (track.route.halfWidth + 2.6), 0)
      if (f.up.y > 0.75 && !clear.hits(p.x, p.z, 0.5, p.y - 1, p.y + 6)) put('Marker', beside(f, side, p, facing(f.forward)))
    }
  }
  const stood = (d: number, side: number, lane: number, name: string, turn = 0) => {
    const f = track.at(d)
    const p = f.point(side * lane, 0)
    if (!clear.hits(p.x, p.z, 0.8, p.y - 1, p.y + 9)) put(name, beside(f, side, p, facing(f.forward) + (side < 0 ? Math.PI : 0) + turn))
  }
  /**
   * A bridge mast, whose stays run 22 m each way along the road. On a bend it is turned a
   * little, and if need be set a step further out, so that neither comes down inside the deck.
   */
  const mast = (d: number, side: number) => {
    const f = track.at(d)
    for (const lane of [3.2, 3.5].map(out => track.route.halfWidth + out)) {
      const foot = f.point(side * lane, 0)
      const turn = [0, 0.01, -0.01, 0.02, -0.02, 0.03, -0.03, 0.04, -0.04].find(turn => {
        const yaw = facing(f.forward) + turn
        return [-22, 22].every(reach => {
          const end = new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(reach).add(foot)
          // The mast faces back along the road: `reach` in its frame is that far behind here.
          const g = track.at(d - reach)
          return side * end.sub(g.pos).dot(g.right) > track.route.halfWidth + 0.1
        })
      })
      if (turn !== undefined) return stood(d, side, lane, 'Pylon', turn)
    }
    stood(d, side, track.route.halfWidth + 3.5, 'Pylon')
  }
  for (const { d, side } of floods(track, theme.galleries)) stood(d, side, floodLane(track), 'FloodPole')
  // Survey masts along the lips of each crevasse: two lines of red running away.
  for (const { x, z } of lips(cracks)) {
    const y = ice.height(x, z)
    if (ice.near(x, z).away > 20 && !clear.hits(x, z, 1, y - 1, y + 9)) put('Marker', stand({ x, y: y + 0.5, z }, 0, 1, 0.8, 1))
  }
  // Masts and stays at both ends of each bridge.
  for (const share of CROSSINGS)
    for (const end of [-PYLONS, PYLONS])
      for (const side of [-1, 1]) mast(share * track.length + end, side)

  // The station's cabins and dishes, beside the grid.
  const station = (name: string, along: number, lane: number, yaw: number, size = 1) => {
    const p = start.pos.clone().addScaledVector(ahead, along).addScaledVector(aside, lane)
    const y = ice.height(p.x, p.z)
    if (!clear.hits(p.x, p.z, 8 * size, y - 4, y + 16)) put(name, stand({ x: p.x, y, z: p.z }, facing(ahead) + yaw, size))
  }
  station('Cabin', 30, 40, 0.3, 1.2)
  station('Cabin', 56, 52, -0.2, 1.2)
  station('Dish', 92, 46, -0.6, 1.5)
  // The mass the first shot slides out from behind.
  station('SeracB', -131, -52, 2.2, 0.85)

  for (const [name, list] of lists) {
    const far = /^Serac/.test(name) ? 120 : name === 'Ridge' ? 140 : name === 'Derrick' ? 1700 : name === 'Outpost' ? 420
      : name === 'GalleryRib' ? 200 : name === 'Cabin' || name === 'Dish' ? 260 : undefined
    const within = name === 'Marker' ? 420 : name === 'Icicles' ? 300 : undefined
    const made = modules(scene, assets, name, list, { far, within })
    for (const mesh of made) if (!/^(Marker|Pylon)$/.test(name)) mesh.userData.atlasOnly = true
  }
  drift(scene, track)
  CROWN_AT.value.set(crown.x, crown.y, crown.z, 270 * CROWN.scale)
}
