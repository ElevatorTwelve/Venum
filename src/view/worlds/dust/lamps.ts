/* Every light of Redwall that reaches a surface, each with what makes it. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { chevronLamps, gateStations, padLamps } from '../../lamps.ts'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import type { Theme } from '../types.ts'
import { masts, trucks } from './layout.ts'
import { DRAGLINE_FLOODS, EXCAVATOR_FLOODS, openRail, portalAt } from './places.ts'

const COLD = 0xb8d0ff

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  const at = new T.Vector3(),
    to = new T.Vector3()
  const width = track.route.halfWidth
  chevronLamps(grid, track, 0x7ea6ff, theme.chevrons, openRail)
  padLamps(grid, track, { boost: 0x9cc4ff, nova: 0xff6a28 })

  // Each mast's six lamps, down onto the road.
  for (const { head, toward, share } of masts(track)) {
    const flood = aimed(lamp(head, COLD, 900 * share, 48), toward.x * 0.55, -0.8, toward.z * 0.55, 0.55)
    flood.glow = 0.16
    flood.soft = true
    grid.add(flood)
  }
  // Inside the rock gate of the secret way, its mast washes the left jamb: the mouth's one sign.
  const gate = portalAt(track)
  const frame = track.at(gate.d, undefined, gate.branch)
  const wash = aimed(lamp(frame.point(5, 9), COLD, 240, 30), -frame.right.x, -0.15, -frame.right.z, 0.2)
  wash.glow = 0.1
  grid.add(wash)
  // The gate's banks of lamps over the grid.
  for (const { d } of gateStations(track, theme)) {
    const f = track.at(d - 3)
    f.point(-width * 0.7, 10.5, at)
    f.point(width * 0.7, 10.5, to)
    const over = aimed(lamp(at, COLD, 12, 22, to), 0, -1, 0, 0.2)
    over.eased = true
    grid.add(over)
  }
  for (const { lamps: from, ahead } of trucks(track)) grid.add(aimed(lamp(from, COLD, 70, 30), ahead.x, -0.14, ahead.z, 0.7))
  // The giants' floods on the land under them; on their own steel they are worked out apart.
  for (const { at: from, aim } of [...EXCAVATOR_FLOODS, ...DRAGLINE_FLOODS]) {
    const flood = aimed(lamp(from, COLD, 900, 90), aim.x, aim.y, aim.z, 0.6)
    flood.glow = 0.05
    grid.add(flood)
  }
  // The lamp on each survey marker lying on the road.
  for (const o of track.obstacles) {
    if (o.kind !== 'pylon') continue
    track.at(o.at, undefined, o.branch).point(o.lane, 4.6, at)
    grid.add(lamp(at, COLD, 9, 9))
  }
  // A work lamp behind each broken end, so that the girders under the lip are seen.
  for (const gap of track.gaps)
    for (const [d, dir] of [
      [gap.from, 1],
      [gap.to, -1],
    ]) {
      track.at(d + dir * 2, undefined, gap.branch).point(-width * 0.7, -5.5, at)
      track.at(d + dir * 2, undefined, gap.branch).point(width * 0.7, -5.5, to)
      grid.add({ ...lamp(at, COLD, 16, 14, to), dry: true })
    }
}
