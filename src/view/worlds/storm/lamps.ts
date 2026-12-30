/*
 * The fixed lamps: the lit chevron panels, the masts over the causeway, the covered passes, the
 * gates and the pads. Each stands at a fixture of the kit.
 */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { alongGalleries, chevronLamps, gateStations, padLamps } from '../../lamps.ts'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import type { Theme } from '../types.ts'
import { coils, masts } from './places.ts'

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  const width = track.route.halfWidth
  const at = new T.Vector3(),
    to = new T.Vector3()
  chevronLamps(grid, track, theme.accent.ribbon, theme.chevrons)
  padLamps(grid, track)

  for (const { d, side } of masts(track)) {
    const f = track.at(d)
    f.point(side * (width + 0.55), 8.9, at)
    const down = aimed(lamp(at, 0xcfe4ff, 46, 19), -side * f.right.x * 0.35, -1, -side * f.right.z * 0.35, 0.45)
    down.soft = true
    grid.add(down)
  }

  alongGalleries(track, theme, 12, d => {
    const f = track.at(d)
    for (const side of [-1, 1]) {
      f.point(side * 15.2, 6.2, at)
      track.at(d + 3).point(side * 15.2, 6.2, to)
      grid.add(lamp(at, theme.accent.edge, 7, 13, to))
    }
    f.point(-6, 12.6, at)
    f.point(6, 12.6, to)
    grid.add(aimed(lamp(at, 0xd6e4ff, 14, 17, to), 0, -1, 0, 0.1))
  })

  for (const { d } of gateStations(track, theme)) {
    const f = track.at(d + 2)
    f.point(-width * 0.6, 8, at)
    f.point(width * 0.6, 8, to)
    const over = aimed(lamp(at, 0xbfe2ff, 22, 20, to), 0, -1, 0, 0.15)
    over.eased = true
    grid.add(over)
  }

  // Each hoop of the corkscrew washes the deck it turns about.
  for (const d of coils(track)) {
    const f = track.at(d)
    f.point(0, 9, at)
    grid.add({ ...lamp(at, theme.accent.ribbon, 9, 24), dry: true })
  }
}
