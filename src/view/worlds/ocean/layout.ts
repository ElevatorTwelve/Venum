/*
 * Where everything of Leviathan Causeway stands, worked out once from the track: the piers and
 * arches under the road, the bones of the leviathan, the sea stacks and the lighthouse. The
 * scenery places its modules from this; the sea and the spray read the same list.
 */
import * as T from 'three'
import { randomSource } from '../../../util.ts'
import type { Track } from '../../../race/track.ts'
import { Clearance } from '../../layout.ts'
import { SEA } from './moon.ts'

export type Placed = { name: string; at: T.Matrix4 }
/** What breaks the water, for the foam round it. */
export type Foot = { x: number; z: number; radius: number }

/** Metres between two piers. */
const BAY = 36
/** The deck's underside, below the road. */
const UNDER = 1.75
/** The rib passages the causeway runs through, as metres of the lap. */
export const PASSAGES: [number, number, number][] = [
  [1868, 2130, 22],
  [3356, 3540, 23],
]

export const LIGHTHOUSE = { x: 790, z: 530, scale: 1.15 }
/** A lesser light standing in the wedge of the fork, so that the split is seen from far. */
export const BEACON = { x: 459, z: -287, scale: 0.24 }
/** Metres of the lap where the split arrow stands and where the left way's gate spans it. */
const MARKER = 1176
const MOUTH = 1193
const GATE_LIFT = 0.6

const up = new T.Vector3(0, 1, 0)

export function stand(x: number, y: number, z: number, yaw: number, sx = 1, sy = sx, sz = sx) {
  return new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(up, yaw), new T.Vector3(sx, sy, sz))
}

export function layout(track: Track) {
  const random = randomSource(1907)
  const clear = new Clearance(track)
  const placed: Placed[] = []
  const feet: Foot[] = []
  /** Where the drowned towers' lamps burn. */
  const lit: T.Vector3[] = []
  const add = (name: string, at: T.Matrix4) => placed.push({ name, at })
  const width = track.route.halfWidth

  // The causeway: a pier every bay and an arch between, along the road and along the fork.
  const causeway = (from: number, to: number, branch: number, half: number) => {
    const count = Math.round((to - from) / BAY)
    const step = (to - from) / count
    const wide = half / width
    /** Where a pier's cap meets the deck at `d`, if one can stand there. */
    const cap = (d: number) => {
      const f = track.at(d, undefined, branch)
      if (f.up.y < 0.82 || [-7, 0, 7].some(a => track.inGap(d + a, branch))) return null
      // The fork shares the main line's piers until the two have drawn apart.
      if (branch >= 0 && Math.abs(track.offset(track.branches[branch], d)) < width + half + 4) return null
      const p = f.point(0, 0)
      // A banked deck is met under its lower edge.
      p.y = Math.min(p.y, f.point(-half, 0).y, f.point(half, 0).y) - UNDER
      // And on a steep grade, sunk so that its downhill end does not come up through the road.
      for (const a of [-7, 7]) {
        const near = track.at(d + a, undefined, branch)
        p.y = Math.min(p.y, near.point(-half, 0).y - 0.6, near.point(half, 0).y - 0.6)
      }
      return clear.hits(p.x, p.z, 8, -Infinity, p.y - 3) ? null : p
    }
    for (let i = 0; i < count; i++) {
      const d = from + i * step
      const a = cap(d)
      if (!a) continue
      const f = track.at(d, undefined, branch)
      const yaw = Math.atan2(-f.forward.x, -f.forward.z)
      add(['PierA', 'PierB', 'PierC'][(i * 7 + (i >> 2)) % 3], stand(a.x, a.y - 0.2, a.z, yaw, wide, 1, 1))
      for (const s of [-1, 1]) {
        const out = (16 + random() * 2) * wide * s
        const x = a.x + Math.cos(yaw) * out,
          z = a.z - Math.sin(yaw) * out
        if (clear.hits(x, z, 9, -Infinity, SEA + 12)) continue
        feet.push({ x, z, radius: 9 })
        add(random() < 0.5 ? 'BreakerA' : 'BreakerB', stand(x, SEA, z, random() * 6.28, 0.8 + random() * 0.45))
      }
      const b = cap(d + step)
      if (!b || !cap(d + step / 2)) continue
      const back = a.clone().sub(b)
      const length = back.length()
      back.divideScalar(length)
      const right = new T.Vector3().crossVectors(up, back).normalize()
      const lift = new T.Vector3().crossVectors(back, right)
      const middle = a.clone().add(b).multiplyScalar(0.5)
      if (clear.hits(middle.x, middle.z, 12, middle.y - 30, middle.y - 4)) continue
      add(
        ['SpanA', 'SpanB', 'SpanC'][(i + (i >> 1)) % 3],
        new T.Matrix4().makeBasis(right.multiplyScalar(wide), lift, back.multiplyScalar(length / BAY)).setPosition(middle),
      )
    }
  }
  causeway(0, track.length, -1, width)
  for (const [i, b] of track.branches.entries()) causeway(b.from, b.to, i, b.halfWidth)

  // Iron frames under the deck and up its edges, closer round the loop's bare outer face.
  const loops = track.route.loops ?? []
  const looping = (d: number) => loops.some(l => d > l.from - 20 && d < l.to + 20)
  for (let d = 4; d < track.length; d += looping(d) ? 7 : 12) {
    const f = track.at(d)
    if (track.inGap(d - 2) || track.inGap(d + 2) || track.branches.some(b => d > b.from - 5 && d < b.to + 5)) continue
    add('DeckRib', new T.Matrix4().makeBasis(f.right, f.up, f.forward.clone().negate()).setPosition(f.pos))
  }

  // The rib passages: the causeway runs through the leviathan's chest.
  for (const [n, [from, to, every]] of PASSAGES.entries())
    for (let d = from, i = 0; d <= to; d += every, i++) {
      const f = track.at(d)
      const yaw = Math.atan2(-f.forward.x, -f.forward.z) + (random() - 0.5) * 0.12
      const grow = 0.94 + 0.16 * Math.sin((Math.PI * (i + 0.6)) / ((to - from) / every + 1.2))
      add(['RibA', 'RibA', 'RibB', 'RibA', 'RibC'][(i + n * 2) % 5], stand(f.pos.x, f.pos.y, f.pos.z, yaw, grow))
      for (const side of [-1, 1]) feet.push({ x: f.pos.x + f.right.x * side * 22, z: f.pos.z + f.right.z * side * 22, radius: 7 })
    }

  /** Vertebrae strung along a curve, the blade of each turned outward from `centre`. */
  const chain = (curve: T.Curve<T.Vector3>, centre: T.Vector3, from: number, to: number, names: string[]) => {
    const length = curve.getLength()
    const p = new T.Vector3(),
      way = new T.Vector3(),
      out = new T.Vector3(),
      right = new T.Vector3()
    for (let s = 0, i = 0; s <= length; i++) {
      const t = s / length
      const size = from + (to - from) * t
      curve.getPointAt(t, p)
      curve.getTangentAt(t, way)
      out.subVectors(p, centre)
      out.addScaledVector(way, -out.dot(way)).normalize()
      right.crossVectors(way, out)
      add(
        names[i % names.length],
        new T.Matrix4().makeBasis(right, out, way.clone().negate()).scale(new T.Vector3(size, size, size)).setPosition(p),
      )
      if (Math.abs(p.y - SEA) < 6 * size) feet.push({ x: p.x, z: p.z, radius: 11 * size })
      s += 7.7 * size
    }
  }
  const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)

  // Round the outside of the loop runs the same spine: the road rides inside the animal's back.
  for (const loop of track.route.loops ?? [])
    for (let d = loop.from; d < loop.to; d += 11.6) {
      const f = track.at(d)
      // The foot of the loop stands on arches like the rest of the road.
      if (f.up.y > 0.82) continue
      const p = f.point(0, -(UNDER + 6.4))
      if (track.frames.some(o => o.pos.distanceToSquared(p) < 7.5 ** 2)) continue
      add(
        Math.round(d / 11.6) % 3 ? 'Vertebra' : 'VertebraFin',
        new T.Matrix4()
          .makeBasis(f.right, f.up.clone().negate(), f.forward.clone())
          .scale(new T.Vector3(1.4, 1.3, 1.45))
          .setPosition(p),
      )
    }

  // The head, reared out of the northern sea: the moon stands behind it from the grid.
  const neck = new T.CatmullRomCurve3([v(390, -35, -870), v(340, 45, -920), v(260, 120, -920), v(198, 152, -868), v(178, 160, -822)])
  chain(neck, v(290, 0, -780), 4.0, 2.8, ['VertebraFin', 'Vertebra', 'VertebraFin', 'VertebraLow'])
  add(
    'Skull',
    new T.Matrix4().compose(
      v(175, 164, -812),
      new T.Quaternion().setFromEuler(new T.Euler(-0.14, Math.PI + 0.5, 0.06, 'YXZ')),
      v(2.05, 2.05, 2.05),
    ),
  )
  // The same back breaks the surface again all round the course: one animal, coiled about it.
  const coil = (x: number, z: number, yaw: number, span: number, height: number, from: number, to: number) => {
    const ax = Math.cos(yaw),
      az = -Math.sin(yaw)
    const points = [-1.12, -0.9, -0.55, 0, 0.5, 0.9, 1.15].map(t =>
      v(x + ax * t * span, SEA + height * (1 - t * t) - (Math.abs(t) > 1 ? 10 : 0), z + az * t * span),
    )
    chain(new T.CatmullRomCurve3(points), v(x, SEA - height, z), from, to, ['VertebraFin', 'VertebraFin', 'Vertebra'])
  }
  // Three only, none like another: one broken in two, one huge and near the east straight,
  // one all but sunk.
  coil(-190, -520, 1.15, 95, 88, 2.4, 1.7)
  coil(1010, -10, 1.5, 135, 135, 3.6, 2.6)
  coil(-200, 540, -0.75, 130, 26, 2.4, 1.8)

  // The two pieces there is one of each of, for the half of the lap that cannot see the head.
  for (const [name, x, z, yaw, size] of [['Fluke', -125, 250, 1.15, 1.3], ['Pelvis', 610, 150, -0.62, 1.35]] as const) {
    add(name, stand(x, SEA, z, yaw, size))
    feet.push({ x, z, radius: name === 'Fluke' ? 14 * size : 52 * size })
  }

  // Fallen ribs standing about the coils and the head.
  const strays = [
    [60, -800, 0.3, 2.0], [290, -760, 2.8, 1.7], [-40, -860, 1.0, 1.3], [-260, -420, 2.2, 1.5], [-210, 420, 0.4, 1.2],
    [-60, 590, 2.6, 1.6], [1000, 90, 3.6, 1.6], [1140, -140, 0.2, 1.3], [180, 130, 1.9, 0.9], [300, 260, 4.4, 1.1], [-120, -200, 5.2, 1.2], [590, -520, 2.0, 1.1],
  ]
  for (const [x, z, yaw, size] of strays) {
    if (clear.hits(x, z, 24 * size)) continue
    add('RibStray', stand(x, SEA - 3 * random(), z, yaw, size))
    feet.push({ x, z, radius: 8 * size })
  }

  // Sea stacks: great ones out in the swell, small ones along the wall.
  const rock = (x: number, z: number, size: number) => {
    const name = ['RockA', 'RockB', 'RockC'][Math.floor(random() * 3)]
    const reach = (name === 'RockC' ? 30 : 17) * size
    if (clear.hits(x, z, reach + 5) || Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) < 80) return
    add(name, stand(x, SEA, z, random() * 6.28, size, size * (0.7 + random() * 0.7), size))
    feet.push({ x, z, radius: reach * 1.05 })
  }
  for (let d = 30; d < track.length; d += 95) {
    const f = track.at(d)
    const side = random() < 0.5 ? -1 : 1
    const out = 34 + random() ** 2 * 60
    rock(f.pos.x + f.right.x * side * out, f.pos.z + f.right.z * side * out, 0.25 + random() * 0.55)
  }
  for (let i = 0; i < 46; i++) {
    const x = -620 + random() * 2000,
      z = -1250 + random() * 2300
    if (x > -260 && x < 1060 && z > -760 && z < 560) continue
    rock(x, z, 0.7 + random() ** 2 * 1.9)
  }

  // The fork announces itself: a split arrow in the wedge and a gate over the way to the left.
  for (const fork of track.branches) {
    const f = track.at(MARKER)
    const edge = Math.sign(track.offset(fork, MARKER))
    const at = f.point(edge * (width + 3.6), 0)
    add('ForkMarker', new T.Matrix4().makeBasis(f.right, f.up, f.forward.clone().negate()).setPosition(at))
    lit.push(at.clone().addScaledVector(f.up, 10.2))
    const g = track.at(MOUTH, undefined, 0)
    // Stood a little high, so that its lintel clears what flies under it.
    const raised = g.point(0, GATE_LIFT)
    add('StartGate', new T.Matrix4().makeBasis(g.right, g.up, g.forward.clone().negate()).scale(new T.Vector3(0.82, 0.72, 0.72)).setPosition(raised))
    lit.push(g.point(-fork.halfWidth - 4.6, 14 + GATE_LIFT), g.point(fork.halfWidth + 4.6, 14 + GATE_LIFT))
  }
  // Both lips of each jump stand between towers that can be seen from far down the road.
  for (const gap of track.gaps)
    for (const d of [gap.from - 2, gap.to + 2]) {
      const f = track.at(d)
      for (const side of [-1, 1]) {
        const at = f.point(side * (width + 2.6), 0)
        add('GapTower', new T.Matrix4().makeBasis(f.right, f.up, f.forward.clone().negate()).setPosition(at))
        lit.push(at.clone().addScaledVector(f.up, 23.6))
      }
    }
  // A board and lamp before the oil and at its head, on the side it lies.
  for (const zone of track.zones) {
    if (zone.kind !== 'slick') continue
    const side = Math.sign(zone.lane0 + zone.lane1) || -1
    for (const d of [zone.from - 55, zone.from - 6, zone.to + 4]) {
      const f = track.at(d)
      const at = f.point(side * (width + 1.35), 0)
      const turn = new T.Matrix4().makeBasis(f.right, f.up, f.forward.clone().negate()).setPosition(at)
      add('WarnPost', turn)
      lit.push(at.clone().addScaledVector(f.up, 3.65))
    }
  }
  add('Lighthouse', stand(BEACON.x, SEA, BEACON.z, 2.1, BEACON.scale))
  feet.push({ x: BEACON.x, z: BEACON.z, radius: 11 })

  // Close masses on the stretches that look away from the moon: a drowned tower, a fallen rib
  // or a great stack within a few metres of the wall.
  const masses: [number, number, number, 'ruin' | 'rib' | 'stack'][] = [
    [930, 1, 34, 'ruin'], [1010, -1, 30, 'stack'], [1240, -1, 27, 'rib'], [1345, 1, 36, 'ruin'], [1560, -1, 30, 'stack'],
    [1700, 1, 32, 'ruin'], [2290, -1, 26, 'rib'], [2420, 1, 40, 'stack'], [2930, -1, 34, 'ruin'], [3040, 1, 27, 'rib'],
    [3160, -1, 30, 'stack'], [760, -1, 32, 'stack'],
  ]
  for (const [d, side, lateral, kind] of masses) {
    const f = track.at(d)
    const out = f.right.clone().setY(0).normalize().multiplyScalar(side)
    const x = f.pos.x + out.x * (width + lateral - 13),
      z = f.pos.z + out.z * (width + lateral - 13)
    // How high it must stand to hang over the road as it passes.
    const tall = f.pos.y - SEA + 24
    /** The turn that brings a module's -X round to the road. */
    const inward = Math.atan2(-out.z, out.x)
    if (kind === 'ruin') {
      if (clear.hits(x, z, 15)) continue
      add('Ruin', stand(x, SEA, z, inward, 1, tall / 56, 1))
      lit.push(new T.Vector3(x - out.x * 13.5, SEA + 37.6 * (tall / 56), z - out.z * 13.5))
      feet.push({ x, z, radius: 17 })
    } else if (kind === 'rib') {
      if (clear.hits(x, z, 9)) continue
      // Its curve leans in over the road, well above it.
      add('RibStray', stand(x, SEA, z, inward, 0.9, tall / 34, 1.2))
      feet.push({ x, z, radius: 9 })
    } else {
      if (clear.hits(x, z, 17)) continue
      add('RockB', stand(x, SEA, z, d, 1.3, tall / 44, 1.3))
      feet.push({ x, z, radius: 18 })
    }
  }

  // The lighthouse on its rock.
  const { x, z, scale } = LIGHTHOUSE
  add('Lighthouse', stand(x, SEA, z, 0.7, scale))
  feet.push({ x, z, radius: 56 })
  for (const [dx, dz, size] of [[-58, 26, 1.1], [44, 48, 0.8], [40, -52, 0.6]]) {
    if (clear.hits(x + dx, z + dz, 18 * size)) continue
    add('RockA', stand(x + dx, SEA, z + dz, dx, size))
    feet.push({ x: x + dx, z: z + dz, radius: 18 * size })
  }
  return { placed, feet, lit }
}
