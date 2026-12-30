/* The surviving structure's lights, all one cold white violet, each on its fixture. */
import * as T from 'three'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import { chevronLamps, gateStations, padLamps } from '../../lamps.ts'
import type { Track } from '../../../race/track.ts'
import type { Theme } from '../types.ts'
import { broken } from './furniture.ts'
import { VIOLET } from './hole.ts'
import { collars, pylons, stubs } from './layout.ts'

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  for (const { foot, inward, up } of pylons(track)) {
    const head = foot.clone().addScaledVector(up, 15).addScaledVector(inward, 1.8)
    const pool = aimed(lamp(head, VIOLET, 60, 30), inward.x * 0.55, -0.85, inward.z * 0.55, 0.55)
    pool.glow = 0.22
    pool.soft = true
    grid.add(pool)
  }
  const at = new T.Vector3()
  for (const { frame: f } of collars(track)) {
    // The strips inside a ring light the deck and whatever passes through.
    for (const side of [-1, 1]) {
      f.point(side * 15, 15, at)
      const inner = aimed(lamp(at, VIOLET, 34, 24), -side * f.right.x * 0.7, -0.7, -side * f.right.z * 0.7, 0.3)
      inner.glow = 0.12
      inner.soft = true
      grid.add(inner)
    }
  }
  // The lips of each jump burn amber: danger wears the disk's colour, not the structure's.
  for (const gap of track.gaps)
    for (const d of [gap.from - 0.6, gap.to + 0.6]) {
      const f = track.at(d, undefined, gap.branch)
      for (const side of [-1, 1]) {
        const beacon = lamp(f.point(side * 11.5, 1.2, new T.Vector3()), 0xff8a30, 30, 16)
        beacon.glow = 0.25
        grid.add(beacon)
      }
    }
  chevronLamps(grid, track, VIOLET, theme.chevrons, broken(track))
  // Each thing in the road stands in its own amber light; so do the stubs of the torn rail.
  for (const o of track.obstacles) {
    if (o.kind === 'drone') continue
    const own = lamp(track.at(o.at, undefined, o.branch).point(o.lane, o.radius * 3.4, new T.Vector3()), 0xff9a30, 22, 11)
    own.glow = 0.2
    grid.add(own)
  }
  for (const { lamp: at } of stubs(track)) {
    const own = lamp(at, 0xff9a30, 18, 10)
    own.glow = 0.4
    grid.add(own)
  }
  padLamps(grid, track, { boost: VIOLET, nova: 0xffa860 })
  const to = new T.Vector3()
  const width = track.route.halfWidth
  for (const { d } of gateStations(track, theme)) {
    const f = track.at(d + 1.6)
    f.point(-width * 0.7, 8, at)
    f.point(width * 0.7, 8, to)
    const over = aimed(lamp(at, VIOLET, 22, 19, to), 0, -1, 0, 0.2)
    over.eased = true
    over.glow = 0.2
    grid.add(over)
  }
}
