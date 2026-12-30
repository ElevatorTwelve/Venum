import { player, sky, start, track, view } from '../shots.ts'
import type { Shot } from '../shots.ts'
import { TO_HOLE } from './hole.ts'

const [x, y, z] = TO_HOLE

export const shots: Shot[] = [
  // Out past the gate's tower and up: the course on its wreckage, and what it is falling into.
  {
    secs: 3.6,
    from: view(start({ d: 6, lane: -10, up: 4 }), sky(x - 0.16, y - 0.04, z), 56),
    to: view(start({ d: 64, lane: -4, up: 19 }), sky(x - 0.08, y - 0.08, z), 64),
  },
  // A long lens up the grid: the field small under the disk.
  {
    secs: 3.4,
    ease: 'linear',
    from: view(start({ d: -94, lane: -9, up: 4.6 }), sky(x - 0.05, y - 0.13, z), 47),
    to: view(start({ d: -84, lane: -8, up: 4 }), sky(x, y - 0.12, z), 44),
  },
  // Alongside from the left, the field crossing the disk.
  track(3, { d: -25, lane: -13, up: 4.2 }, { d: -11, lane: -16, up: 3 }, [{ d: 2, up: 1 }, { d: 9, up: 1.6 }], 46),
  // Low off the flank, the disk behind the ship, the horizon tipped; held, then round into the seat.
  {
    secs: 4.2,
    hold: 1.5,
    from: view(player({ ahead: -1.6, lane: 6.4, up: 1.35 }), player({ up: 1.75, ahead: 0.7 }), 46, 8),
    via: player({ ahead: -8, lane: 4.5, up: 3 }),
    to: 'race',
  },
]
