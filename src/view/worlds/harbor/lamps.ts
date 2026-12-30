import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { alongGalleries, chevronLamps, gateLamps, padLamps } from '../../lamps.ts'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import type { Theme } from '../types.ts'

const CHEVRON = 0xff2a0c

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  const at = new T.Vector3(),
    to = new T.Vector3()
  chevronLamps(grid, track, CHEVRON, theme.chevrons)
  alongGalleries(track, theme, 24, d => {
    const f = track.at(d)
    // The two strip lamps of the gallery's bays.
    for (const side of [-1, 1]) {
      f.point(side * 8.6, 11, at)
      track.at(d + 9).point(side * 8.6, 11, to)
      grid.add(aimed(lamp(at, 0xcfe8ff, 16, 15, to), 0, -1, 0, 0.1))
    }
  })
  padLamps(grid, track)
  gateLamps(grid, track, theme)
}
