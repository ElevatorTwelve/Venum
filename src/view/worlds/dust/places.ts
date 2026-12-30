/*
 * Where the big things of the mine stand, shared by the terrain, the scenery and the lamps.
 * The sun is low in the west: the excavator stands against it, the dragline faces it.
 */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import type { LaidModule } from '../../lamps.ts'

/** Rails left out on the outer side of the two upper legs, so that the road below shows. */
export function openRail({ d, step, side, branch }: LaidModule) {
  const at = d + step / 2
  return branch < 0 && OPEN_RUNS.some(([from, to, south]) => side === south && at > from && at < to)
}

/** [from, to, side] of the open runs, in metres of the main line. */
export const OPEN_RUNS: [number, number, -1 | 1][] = [
  [760, 820, -1],
  [880, 940, -1],
  [1220, 1280, 1],
  [1340, 1400, 1],
]

/** The rock gate: the first place on the secret way that stands well clear of the main road. */
export function portalAt(track: Track) {
  const branch = track.branches.findIndex(b => b.secret)
  const fork = track.branches[branch]
  const clear = track.route.halfWidth + 13.8
  let d = fork.split
  for (; d < fork.merge; d += 3) {
    const p = track.at(d, undefined, branch).pos
    let near = Infinity
    for (let m = fork.split - 40; m < fork.split + 260; m += 6) {
      const q = track.at(m).pos
      near = Math.min(near, Math.hypot(p.x - q.x, p.z - q.z))
    }
    if (near > clear) break
  }
  return { d, branch }
}

/** Toward the sun's slit: a little south of west. Radians from -Z toward +X. */
export const SUN_AZIMUTH = -1.78

export type Giant = {
  x: number
  /** Height of the pad it stands on. */
  y: number
  z: number
  yaw: number
  scale: number
  /** Metres about it that the pad is level. */
  pad: number
}

export const EXCAVATOR: Giant = { x: -300, y: 58, z: -330, yaw: Math.PI - 0.24, scale: 1.45, pad: 205 }
export const DRAGLINE: Giant = { x: 872, y: 22, z: 215, yaw: 0.35, scale: 1.45, pad: 100 }

/**
 * The belt bridge from the excavator across the pit, the second half of the landmark: from
 * `from` toward `to`, in the model along -Z, its deck at 140. The model holds its own heights.
 */
export const BRIDGE = { from: [-200, -340], to: [640, -420] } as const

export function bridgeMatrix() {
  const [x, z] = BRIDGE.from
  const [tx, tz] = BRIDGE.to
  return new T.Matrix4().makeRotationY(Math.atan2(x - tx, z - tz)).setPosition(x, 0, z)
}

/** Under the excavator's wheel: a cut face of the mesa that buries its foot. */
export const DIG = { x: -352, z: -119, y: 68, radius: 34 }

export function giantMatrix({ x, y, z, yaw, scale }: Giant) {
  return new T.Matrix4().makeRotationY(yaw).scale(new T.Vector3(scale, scale, scale)).setPosition(x, y, z)
}

export type Flood = { at: T.Vector3; aim: T.Vector3 }

/** The kit's own floodlights on a giant, in the world: where each bank is and what it looks at. */
export function giantFloods(giant: Giant, list: [number, number, number, number, number, number][]): Flood[] {
  const m = giantMatrix(giant)
  const turn = new T.Matrix3().setFromMatrix4(m)
  return list.map(([x, y, z, ax, ay, az]) => ({
    at: new T.Vector3(x, y, z).applyMatrix4(m),
    aim: new T.Vector3(ax, ay, az).applyMatrix3(turn).normalize(),
  }))
}

// In the model's frame once exported: +Y up, the wheel toward -Z. The wheel, mast head and cab.
export const EXCAVATOR_FLOODS = giantFloods(EXCAVATOR, [
  [0, 44, -137, 0, -0.84, -0.55],
  [0, 103, -1.4, 0, -0.7, -0.72],
  [0, 32, -17.6, 0, -0.7, -0.7],
])
export const DRAGLINE_FLOODS = giantFloods(DRAGLINE, [
  [0, 28, -15.4, 0, -0.66, -0.75],
  [0, 46, -56, 0, -0.95, -0.3],
  [0, 24, 31, 0, -0.7, 0.7],
])
