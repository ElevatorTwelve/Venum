/*
 * The opening: out from behind a face of ice to the drilling crown in the polar night as the field
 * comes up the straight; a run with the hero under the gantry toward it; the field drawing into
 * the grid under white work lights; and the hero held low off the nose before the camera takes
 * its seat.
 */
import { start, player, pack, view } from '../shots.ts'
import type { Shot } from '../shots.ts'

export const shots: Shot[] = [
  {
    secs: 3.6,
    // Low over the black ice as the field comes, then up: the crown stands whole, drawn in light.
    from: view(start({ d: -150, lane: -150, up: 5 }), start({ d: 80, lane: -6, up: 30 }), 60),
    to: view(start({ d: -96, lane: -92, up: 15 }), start({ d: 130, lane: 4, up: 62 }), 58, -2),
  },
  {
    secs: 3.3,
    ease: 'linear',
    from: view(player({ ahead: -17, lane: 4.5, up: 2.3 }), player({ ahead: 40, up: 9 }), 52, 3),
    to: view(player({ ahead: -10, lane: -3.5, up: 3.8 }), player({ ahead: 45, up: 13 }), 46, -2),
  },
  {
    secs: 3.1,
    ease: 'out',
    from: view(pack({ d: 40, lane: 6.5, up: 2 }), pack({ up: 1.4 }), 33),
    to: view(pack({ d: 29, lane: -7, up: 5 }), pack({ d: -2, up: 0.9 }), 38),
  },
  {
    secs: 4.8,
    hold: 1.5,
    from: view(player({ ahead: 6.6, lane: 4.4, up: 1.5 }), player({ up: 1.4, ahead: 0.2 }), 43, -9),
    via: player({ ahead: -1, lane: 9, up: 3.6 }),
    to: 'race',
  },
]
