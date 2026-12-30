/*
 * The lamps of the course: ember chevrons on the rails, the cutting's work lamps and the gates.
 * The flare stacks and floodlight masts are listed by the scene, where they stand.
 */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { alongGalleries, chevronLamps, gateStations, padLamps } from '../../lamps.ts'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import type { Theme } from '../types.ts'

export const EMBER = 0xff5c0a

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  const at = new T.Vector3(),
    to = new T.Vector3()
  chevronLamps(grid, track, EMBER, theme.chevrons)
  alongGalleries(track, theme, 12, d => {
    const f = track.at(d)
    // The strip lamps of the cutting's bays.
    for (const side of [-1, 1]) {
      f.point(side * 8.6, 11, at)
      track.at(d + 5).point(side * 8.6, 11, to)
      grid.add(aimed(lamp(at, 0xffc080, 32, 19, to), 0, -1, 0, -0.1))
      // What spills back up from the lamp's own tray, so that the roof's plates and ribs read.
      f.point(side * 8.6, 11.9, at)
      grid.add(aimed(lamp(at, 0xff9444, 5, 7), 0, 1, 0, -0.1, true))
    }
  })
  padLamps(grid, track)
  // The work lamps on the derricks' inner faces.
  for (const { d } of gateStations(track, theme)) {
    const f = track.at(d)
    for (const side of [-1, 1]) {
      f.point(side * 13.4, 6.4, at)
      grid.add(aimed(lamp(at, 0xffa648, 34, 17), -side * f.right.x, -0.7, -side * f.right.z, 0.2, true))
    }
  }
}
