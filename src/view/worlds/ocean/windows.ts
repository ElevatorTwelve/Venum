/*
 * Where the parapet stops and the sea shows: long windows on alternate sides, and the whole
 * outside of every bend. The barriers, their lamps and the posts that stand in their place all
 * ask here.
 */
import type { SkipModule } from '../../lamps.ts'
import type { Track } from '../../../race/track.ts'
import { wrap } from '../../../util.ts'

/** Metres of one window and the wall after it, on either side. */
const EVERY = 210
const OPEN = 135

export function openRail(track: Track): SkipModule {
  const lap = track.length
  const near = (d: number, at: number, reach: number) => Math.abs(wrap(d - at + lap / 2, lap) - lap / 2) < reach
  return ({ d, step, side, branch }) => {
    // Both roads of a fork are walled from end to end: ships are stopped at the rail there.
    const u = wrap(d + step / 2, lap)
    if (branch >= 0 || track.branches.some(b => u > b.from - 12 && u < b.to + 12)) return false
    // The wall stays about the gates, the jumps and the foot of the loop.
    if (near(u, 0, 14)) return false
    if (track.gaps.some(g => u > g.from - 24 && u < g.to + 24)) return false
    if ((track.route.loops ?? []).some(l => u > l.from - 16 && u < l.to + 16)) return false
    const turn = track.turn(u)
    if (Math.abs(turn) > 0.003) return Math.sign(turn) !== side
    return wrap(u + (side > 0 ? 40 : 40 + EVERY / 2), EVERY) < OPEN
  }
}
