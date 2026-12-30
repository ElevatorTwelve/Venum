/*
 * Where everything of Halo Station stands, worked out from the track: the ring, the station
 * masses along the course, the gantries, the three halls and the collars of the narrow ways.
 */
import * as T from 'three'
import { randomSource } from '../../../util.ts'
import type { Track } from '../../../race/track.ts'
import { basis } from '../../assets.ts'
import { Clearance } from '../../layout.ts'
import { around, AXIS, HUB, RADIUS } from './station.ts'

export type Placed = { name: string; at: T.Matrix4 }

/** Metres of one bay of a hall, matching BAY in the kit. */
export const BAY = 12.6
/** How far below the road the station's main runs. */
const UNDER = 34
/** The pressurised halls, in metres of the lap. */
export const HALLS = [
  { kind: 'hangar', from: 712, to: 1054 },
  { kind: 'hydro', from: 2352, to: 2537 },
  { kind: 'glaze', from: 3736, to: 3988 },
] as const
/** Stretches walled in by station masses on both sides, between which the ring opens up. */
const CANYONS: [number, number][] = [
  [200, 265],
  [1090, 1300],
  [1720, 1880],
  [2140, 2300],
  [2720, 2900],
  [4010, 4075],
]
/** Air is held in the halls alone: the share of it at lap distance `d`, ramped over 30 m at each door. */
export const air = (d: number) =>
  // The glazed gallery holds less, so that the planet stays clear beyond its frames.
  Math.max(0, ...HALLS.map(h => (h.kind === 'glaze' ? 0.4 : 1) * Math.min(1, (d - h.from + 30) / 30, (h.to + 30 - d) / 30)))
export const SUN = new T.Vector3(-0.76, 0.6, 0.24).normalize()

const up = new T.Vector3(0, 1, 0)

/** A module stood upright, its -X turned against `out`. */
export function facing(at: T.Vector3, out: T.Vector3, size = 1) {
  const x = new T.Vector3(out.x, 0, out.z).normalize()
  return new T.Matrix4()
    .makeBasis(x, up, new T.Vector3().crossVectors(x, up))
    .scale(new T.Vector3(size, size, size))
    .setPosition(at)
}

function compose(x: T.Vector3, y: T.Vector3, z: T.Vector3, at: T.Vector3) {
  return new T.Matrix4().makeBasis(x, y, z).setPosition(at)
}

/** The ring, its spokes and hub, and the ships and mirrors standing off it. */
export function sky() {
  const placed: Placed[] = []
  const add = (name: string, at: T.Matrix4) => placed.push({ name, at })
  const names = ['ArcA', 'ArcB', 'ArcC', 'ArcD', 'ArcB', 'ArcE', 'ArcA', 'ArcC', 'ArcE', 'ArcD', 'ArcB']
  for (let i = 0; i < 48; i++) {
    const { at, along, inward } = around(((i + 0.5) / 48) * Math.PI * 2)
    add(names[(i * 3 + (i >> 3)) % names.length], compose(along, inward, AXIS, at))
  }
  // The hub turns about the ring's axis: its own Y is the model's.
  const side = around(Math.PI / 2).inward
  add('Hub', compose(side, new T.Vector3().crossVectors(AXIS, side), AXIS, HUB))
  for (let k = 0; k < 6; k++) {
    const { inward } = around(((k + 0.5) / 6) * Math.PI * 2)
    const out = inward.clone().negate()
    const across = new T.Vector3().crossVectors(out, AXIS).normalize()
    for (let r = 250; r < RADIUS - 60; r += 240)
      add('Spoke', compose(across, new T.Vector3().crossVectors(AXIS, across), AXIS, HUB.clone()).multiply(
        new T.Matrix4().makeRotationFromQuaternion(
          new T.Quaternion().setFromUnitVectors(
            up,
            new T.Vector3(out.dot(across), out.dot(new T.Vector3().crossVectors(AXIS, across)), 0).normalize(),
          ),
        ),
      ).multiply(new T.Matrix4().makeTranslation(0, r, 0)))
  }
  const ship = (at: T.Vector3, yaw: number, pitch: number, size = 1) =>
    new T.Matrix4().compose(at, new T.Quaternion().setFromEuler(new T.Euler(pitch, yaw, 0, 'YXZ')), new T.Vector3(size, size, size))
  // The carrier, moored ahead of the western straight and banked toward it, so that the sun
  // lies along its back and its bridge throws a shadow down it.
  const bow = new T.Vector3(-0.42, 0.04, 0.91).normalize()
  const back = new T.Vector3(0.5, 0.72, 0.42)
  back.addScaledVector(bow, -back.dot(bow)).normalize()
  add(
    'CapShip',
    compose(new T.Vector3().crossVectors(bow, back), back, bow.clone().negate(), new T.Vector3(-430, 128, 250)).scale(
      new T.Vector3(1.15, 1.15, 1.15),
    ),
  )
  add('MirrorArray', ship(new T.Vector3(1620, 330, 420), -1.85, -0.25, 1.3))
  add('MirrorArray', ship(new T.Vector3(1500, 460, -980), -0.9, -0.2))
  return placed
}

export function layout(track: Track) {
  const random = randomSource(2611)
  const clear = new Clearance(track)
  const placed: Placed[] = []
  const add = (name: string, at: T.Matrix4) => placed.push({ name, at })
  const width = track.route.halfWidth
  const length = track.length
  const inHall = (d: number, margin = 0) => HALLS.some(h => d > h.from - margin && d < h.to + margin)
  const looped = (d: number) => (track.route.loops ?? []).some(l => d > l.from - 20 && d < l.to + 20)

  // The girder under the deck, all round the course and under the forks' shared mouths.
  for (let d = 0; d < length - 6; d += BAY) {
    if (track.inGap(d) || track.inGap(d + BAY) || inHall(d + BAY / 2)) continue
    const f = track.at(d)
    // A straight length of girder would stand through a deck that twists, or a fork beside it.
    if (f.up.angleTo(track.at(d + BAY).up) > 0.025) continue
    if (track.branches[1].frames.some(o => o.pos.distanceTo(f.pos) < width + 11)) continue
    add('Keel', basis(f).setPosition(f.pos))
  }

  // The main under it all, which the masses are boomed out from.
  for (let d = 0; d < length - 6; d += BAY) {
    const f = track.at(d + BAY / 2)
    if (f.up.y < 0.9 || [0, BAY].some(a => track.inGap(d + a))) continue
    const at = f.pos.clone().setY(f.pos.y - UNDER)
    // Not through a road that passes below.
    if (clear.hits(at.x, at.z, 9, at.y - 8, f.pos.y - 8)) continue
    const forward = f.forward.clone().setY(0).normalize()
    const right = new T.Vector3().crossVectors(forward, up)
    add('Trunk', compose(right, up, forward.clone().negate(), at).multiply(new T.Matrix4().makeTranslation(0, 0, -BAY / 2)))
  }

  // The halls, bay by bay, their long windows turned to the sun.
  for (const hall of HALLS) {
    const count = Math.round((hall.to - hall.from) / BAY)
    for (let i = 0; i < count; i++) {
      const d = hall.from + (i + 0.5) * BAY
      const f = track.at(d)
      const turn = basis(f).setPosition(f.pos)
      if (hall.kind === 'hangar') {
        if (f.right.dot(SUN) < 0) turn.multiply(new T.Matrix4().makeRotationY(Math.PI))
        add(i % 3 === 1 ? 'HangarBay' : 'HangarWindow', turn)
      } else add(hall.kind === 'hydro' ? 'HydroBay' : 'GlazeBay', turn)
    }
    // A pressure frame at each mouth, its face toward whoever comes to it.
    for (const [d, out] of [[hall.from - 2, false], [hall.from + count * BAY + 2, true]] as const) {
      const f = track.at(d)
      const at = basis(f).setPosition(f.pos)
      if (out) at.multiply(new T.Matrix4().makeRotationY(Math.PI))
      add('Portal', at)
    }
  }

  // Station masses beside the road. In a canyon they stand close and high on both sides;
  // elsewhere they stay low, so that the ring is seen over them.
  const footprint: Record<string, { wide: number; long: number; top: number; bottom: number }> = {
    BlockA: { wide: 34, long: 58, top: 60, bottom: -46 },
    BlockB: { wide: 36, long: 32, top: 70, bottom: -46 },
    BlockC: { wide: 42, long: 62, top: 28, bottom: -46 },
    BlockD: { wide: 36, long: 82, top: 42, bottom: -46 },
    BlockF: { wide: 34, long: 54, top: 38, bottom: -44 },
    BlockG: { wide: 30, long: 84, top: 20, bottom: -40 },
    BlockH: { wide: 16, long: 80, top: 58, bottom: -44 },
    BlockI: { wide: 38, long: 58, top: 36, bottom: -44 },
    Tower: { wide: 12, long: 12, top: 94, bottom: -60 },
  }
  const taken: { x: number; z: number; r: number }[] = []
  /** A boom from the trunk out to a mass standing `reach` metres to one side. */
  const link = (d: number, side: number, reach: number) => {
    const f = track.at(d)
    if (f.up.y < 0.9) return
    const out = f.right.clone().setY(0).normalize().multiplyScalar(side)
    const along = new T.Vector3().crossVectors(out, up)
    for (let r = 5; r < reach - 4; r += 10) {
      const p = new T.Vector3(f.pos.x, f.pos.y - UNDER, f.pos.z).addScaledVector(out, r)
      if (clear.hits(p.x, p.z, 8, p.y - 6, p.y + 8)) return
      add('Link', compose(out, up, along, p))
    }
  }
  const stand = (name: string, d: number, side: number, lateral: number, drop: number) => {
    const f = track.at(d)
    const out = f.right.clone().setY(0).normalize().multiplyScalar(side)
    const along = new T.Vector3().crossVectors(up, out)
    const { wide, long, top, bottom } = footprint[name]
    const at = new T.Vector3(f.pos.x, f.pos.y + drop, f.pos.z).addScaledVector(out, lateral + wide / 2)
    const reach = wide / 2 + 3
    for (let u = -long / 2 + reach; ; u += reach) {
      const p = at.clone().addScaledVector(along, Math.min(u, long / 2 - reach))
      if (clear.hits(p.x, p.z, reach, at.y + bottom, at.y + top + 6)) return false
      if (u >= long / 2 - reach) break
    }
    const r = Math.max(wide, long) * 0.42
    if (taken.some(t => (t.x - at.x) ** 2 + (t.z - at.z) ** 2 < (t.r + r) ** 2)) return false
    taken.push({ x: at.x, z: at.z, r })
    add(name, facing(at, out))
    link(d, side, lateral + wide / 2)
    return true
  }
  const tall = ['BlockA', 'BlockH', 'BlockF', 'BlockB', 'BlockD', 'BlockI', 'BlockA', 'BlockG', 'Tower', 'BlockH', 'BlockF']
  let n = 0
  for (const [from, to] of CANYONS)
    for (let d = from; d < to; d += 52, n++)
      for (const side of [-1, 1]) {
        const k = n * 2 + (side > 0 ? 1 : 0)
        const name = tall[(k * 4 + (k >> 3)) % tall.length]
        const lift = name === 'BlockA' || name === 'BlockD' ? -8 - random() * 14 : name === 'BlockH' ? -10 - random() * 14 : -random() * 16
        const near = 19 - width + 13 + random() * 7
        if (!stand(name, d + random() * 16, side, near, lift)) stand('BlockC', d, side, near + 14, lift)
      }
  // Low decks and the odd mast between, always under the eye.
  const low = ['BlockC', 'BlockG', 'BlockF', 'BlockI', 'BlockC', 'Tower', 'BlockH', 'BlockD']
  for (let d = 40, i = 0; d < length; d += 74, i++) {
    if (CANYONS.some(([a, b]) => d > a - 40 && d < b + 40) || inHall(d, 50)) continue
    const side = random() < 0.5 ? -1 : 1
    const name = low[(i * 2 + (i >> 1)) % low.length]
    const drop = name === 'BlockC' || name === 'BlockG' ? -10 - random() * 22 : name === 'Tower' ? -8 : -34 - random() * 22
    stand(name, d, side, 22 - width + 13 + random() * 30, drop)
  }
  // Further out, a second rank along its own truss, of uneven height and with gaps.
  const RANK = 112
  for (const side of [-1, 1])
    for (let d = 0; d < length - 20; d += 40) {
      const f = track.at(d + 20)
      if (f.up.y < 0.9 || looped(d)) continue
      const forward = f.forward.clone().setY(0).normalize()
      const right = new T.Vector3().crossVectors(forward, up)
      const at = f.pos.clone().addScaledVector(right, side * RANK)
      at.y -= 66
      if (clear.hits(at.x, at.z, 24, at.y - 10, at.y + 14)) continue
      add('Spine', compose(right, up, forward.negate(), at))
    }
  const rank = ['BlockH', 'BlockA', 'BlockI', 'BlockF', 'BlockB', 'BlockG', 'BlockD', 'BlockC']
  for (let d = 0, i = 0; d < length; d += 96 + random() * 110, i++) {
    const side = (i * 5) % 3 === 0 ? -1 : 1
    const name = rank[(i * 4 + (i >> 2)) % rank.length]
    const drop = -56 + random() * 58
    if (!stand(name, d, side, RANK - footprint[name].wide / 2 + (random() - 0.5) * 36, drop)) continue
    // Where one stands high of the truss, a riser carries it.
    const f = track.at(d)
    const out = f.right.clone().setY(0).normalize().multiplyScalar(side)
    for (let y = f.pos.y - 66; y < f.pos.y + drop + footprint[name].bottom + 4; y += 10) {
      const at = new T.Vector3(f.pos.x, y, f.pos.z).addScaledVector(out, RANK)
      add('Link', compose(up, out, new T.Vector3().crossVectors(up, out), at))
    }
  }

  // Gantries and cranes over the open road.
  const level = (d: number) =>
    !inHall(d, 40) && !looped(d) && !track.inGap(d - 30) && !track.inGap(d + 30) && track.at(d).up.y > 0.96 && !track.branches.some(b => d > b.from - 20 && d < b.to + 20)
  const overhead: { d: number; name: 'Gantry' | 'Crane' }[] = []
  for (const d of [215, 640, 1120, 1210, 1800, 2160, 2270, 2760, 2870, 3420, 3530, 4040]) {
    if (track.inGap(d) || track.at(d).up.y < 0.9) continue
    const name = d === 640 || d === 2270 || d === 3420 ? 'Crane' : 'Gantry'
    if (!level(d) && !track.branches.every(b => d < b.from - 20 || d > b.to + 20)) continue
    overhead.push({ d, name })
    const f = track.at(d)
    add(name, basis(f).setPosition(f.pos))
  }

  // Work lamps on masts, the sides in turn.
  const masts: T.Matrix4[] = []
  for (let d = 30, i = 0; d < length; d += 46, i++) {
    if (inHall(d, 10) || looped(d) || track.inGap(d) || track.at(d).up.y < 0.9) continue
    const side = i % 2 ? 1 : -1
    if (track.branches.some(b => b.side === side && d > b.from - 12 && d < b.to + 12)) continue
    const f = track.at(d)
    const at = basis(f).setPosition(f.point(side * (width + 1.5), 0))
    if (side < 0) at.multiply(new T.Matrix4().makeRotationY(Math.PI))
    masts.push(at)
    add('Mast', at)
  }

  // Docking towers at both lips of the jump.
  for (const gap of track.gaps)
    for (const d of [gap.from - 3, gap.to + 3]) {
      const f = track.at(d)
      for (const side of [-1, 1]) {
        const at = f.point(side * (width + 6.5), 0)
        add('DockTower', facing(at, f.right.clone().multiplyScalar(side)))
      }
    }

  // The mouth of the service tube: studs of light along the divide while the two roads are one
  // deck, a blade at the head of the divider and a lit frame over the way in.
  {
    const b = track.branches[0]
    const inner = (d: number) => track.offset(b, d) - b.halfWidth
    for (let d = b.from + 8; inner(d) < width + 0.6; d += 5) {
      if (inner(d) < 1) continue
      const f = track.at(d)
      add('Stud', basis(f).setPosition(f.point(inner(d), 0)))
    }
    let head = b.from
    while (inner(head) < width + 2) head++
    const f = track.at(head)
    add('MouthNose', basis(f).setPosition(f.point(width + 0.8, 0)))
    for (const d of [head + 4, head + 26]) {
      const way = track.at(d, undefined, 0)
      add('MouthFrame', basis(way).setPosition(way.pos))
    }
  }

  // Collars round the two narrow ways, where they have left the road behind them.
  for (const [i, b] of track.branches.entries()) {
    const name = b.halfWidth > 5 ? 'TubeRing' : 'SpokeRing'
    const every = b.halfWidth > 5 ? 17 : 34
    for (let d = b.from + 30; d < b.to - 30; d += every) {
      const f = track.at(d, undefined, i)
      if (Math.abs(track.offset(track.branches[i], d)) < width + b.halfWidth + 17) continue
      // Nor where it would stand across the main road, which the way passes again further on.
      if (track.frames.some(o => o.pos.distanceTo(f.pos) < width + 14)) continue
      add(name, basis(f).setPosition(f.pos))
    }
  }

  // Yard tugs: some at work beside the course, some standing off it.
  const tugs = [180, 470, 690, 1330, 1620, 1950, 2090, 2480, 2660, 3120, 3360, 3680, 4180]
  for (const [i, d] of tugs.entries()) {
    const f = track.at(d)
    const side = i % 2 ? 1 : -1
    const at = f.pos.clone().addScaledVector(f.right.clone().setY(0).normalize(), side * (30 + random() * 40))
    at.y += 6 + random() * 24
    if (clear.hits(at.x, at.z, 12, at.y - 12, at.y + 8)) continue
    add('Tug', new T.Matrix4().compose(at, new T.Quaternion().setFromEuler(new T.Euler(random() * 0.3 - 0.15, random() * 6.28, random() * 0.3 - 0.15, 'YXZ')), new T.Vector3(1, 1, 1)))
  }
  return { placed, masts, overhead }
}
