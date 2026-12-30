import { lap, pack, player, start, view } from '../shots.ts'
import type { Shot } from '../shots.ts'

export const shots: Shot[] = [
  // Low behind the gate's tower with the slit in frame, then out and up until the wheel crosses
  // the sun.
  {
    secs: 3.5,
    ease: 'out',
    fog: 0.3,
    from: view(start({ d: -44, lane: -5, up: 7 }), start({ ahead: 119, lane: -205, up: 74 }), 58),
    to: view(start({ ahead: 158, lane: -92, up: 50 }), start({ ahead: 168, lane: -350, up: 122 }), 46, -2),
  },
  // West along the middle bench, the floods going by, the storm coming down over the wheel.
  {
    secs: 3.4,
    ride: true,
    ease: 'linear',
    from: view(lap({ d: 812, lane: 6, up: 6 }), lap({ d: 882, up: 9 }), 62, -4),
    to: view(lap({ d: 902, lane: -4, up: 3.2 }), lap({ d: 972, up: 7 }), 62),
  },
  // Down in front of the field as it rolls up, until the leader fills the lens.
  {
    secs: 3,
    ease: 'linear',
    from: view(pack({ d: 34, lane: -8, up: 7.5 }), pack({ up: 1.2 }), 54),
    to: view(player({ ahead: 7.5, lane: 6.4, up: 2.3 }), player({ up: 1.1 }), 37),
  },
  // Low off the nose, the horizon tipped, held, then round the flank into the seat.
  {
    secs: 4.3,
    hold: 1.5,
    from: view(player({ ahead: 5.4, lane: 3.7, up: 1.9 }), player({ up: 1.3, ahead: 0.9 }), 41, -9),
    via: player({ ahead: -3, lane: 10.5, up: 3.6 }),
    to: 'race',
  },
]
