/* The wall's sodium lamps, the gates and the lighthouse: every warm light on the course. */
import * as T from 'three'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import { chevronLamps, gateStations, padLamps } from '../../lamps.ts'
import type { Track } from '../../../race/track.ts'
import type { Theme } from '../types.ts'
import { BEACON, layout } from './layout.ts'
import { SEA, SODIUM } from './moon.ts'
import { openRail } from './windows.ts'

/** Metres between two posts, which take the sides in turn. */
const EVERY = 46

/** Where the wall's lamp posts stand: each module's place, and where its lantern hangs. */
export function lampPosts(track: Track) {
  const posts: { at: T.Matrix4; head: T.Vector3; down: T.Vector3 }[] = []
  const width = track.route.halfWidth
  const up = new T.Vector3(0, 1, 0)
  for (let d = 26, i = 0; d < track.length; d += EVERY, i++) {
    const f = track.at(d)
    if (f.up.y < 0.9 || [-12, 0, 12].some(a => track.inGap(d + a))) continue
    const side = i % 2 ? 1 : -1
    // Not where a fork leaves or joins on that side.
    if (track.branches.some(b => b.side === side && d > b.from - 10 && d < b.to + 10)) continue
    const foot = f.point(side * (width + 1.25), -0.3)
    // Upright, but on the low side of a bank the post stands square to the deck: upright there,
    // its head and then its mast would hang over the lanes.
    const rise = side * f.right.y < 0 ? f.up : up
    const inward = f.right.clone().multiplyScalar(-side)
    inward.addScaledVector(rise, -inward.dot(rise)).normalize()
    const forward = new T.Vector3().crossVectors(rise, inward)
    // The module's head reaches toward its -X.
    const at = new T.Matrix4().makeBasis(inward.clone().negate(), rise, forward.negate()).setPosition(foot)
    const head = foot.clone().addScaledVector(inward, 2.5).addScaledVector(rise, 6.6)
    posts.push({ at, head, down: inward })
  }
  return posts
}

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  for (const { head, down } of lampPosts(track)) {
    const pool = aimed(lamp(head, SODIUM, 46, 17), down.x * 0.25, -1, down.z * 0.25, 0.42)
    pool.glow = 0.25
    pool.soft = true
    grid.add(pool)
  }
  const lantern = { x: BEACON.x, y: SEA + 136 * BEACON.scale, z: BEACON.z }
  const beacon = lamp(lantern, SODIUM, 60, 30)
  beacon.glow = 0.5
  grid.add(beacon)
  // The lanterns of the drowned towers, the fork, the jump and the oil: each on its fixture.
  for (const at of layout(track).lit) {
    const own = lamp(at, SODIUM, 16, 15)
    own.glow = 0.35
    grid.add(own)
  }
  chevronLamps(grid, track, 0xff8a18, theme.chevrons, openRail(track))
  const at = new T.Vector3(),
    to = new T.Vector3()
  // A boost or nova pad lights the flags round it in the one warm colour.
  padLamps(grid, track, { boost: SODIUM, nova: SODIUM })
  const width = track.route.halfWidth
  for (const { d } of gateStations(track, theme)) {
    const f = track.at(d + 1.6)
    f.point(-width * 0.7, 8, at)
    f.point(width * 0.7, 8, to)
    const over = aimed(lamp(at, SODIUM, 20, 19, to), 0, -1, 0, 0.2)
    over.eased = true
    over.glow = 0.2
    grid.add(over)
  }
}
