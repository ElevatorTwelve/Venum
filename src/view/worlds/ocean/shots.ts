import { lap, pack, player, start, view } from '../shots.ts'
import type { Shot } from '../shots.ts'

export const shots: Shot[] = [
  // Low over the swell beside the causeway, one rib of the last passage sliding by, then rising
  // clear of them all to the head, the moon and the sea gate.
  {
    secs: 3.5,
    ease: 'out',
    from: view(start({ d: -88, lane: -66, up: -1 }), start({ ahead: 780, lane: 110, up: 80 }), 52),
    to: view(start({ d: -55, lane: -52, up: 15 }), start({ ahead: 780, lane: 300, up: 100 }), 50, -2),
  },
  // Down the causeway through the ribs, the lighthouse burning at the far end.
  {
    secs: 3.4,
    ride: true,
    ease: 'linear',
    from: view(lap({ d: 1878, lane: 6, up: 2.4 }), lap({ d: 1945, up: 10 }), 64, -4),
    to: view(lap({ d: 1972, lane: -5, up: 4.5 }), lap({ d: 2040, up: 7 }), 64),
  },
  // Down in front of the field as it rolls up, the others falling away past the lens until the
  // leader fills it.
  {
    secs: 3,
    ease: 'linear',
    from: view(pack({ d: 34, lane: -8, up: 7.5 }), pack({ up: 1.2 }), 54),
    to: view(player({ ahead: 7.5, lane: 4.4, up: 2.3 }), player({ up: 1.1 }), 37),
  },
  // Low off the nose, the horizon tipped, held, then round the flank into the seat.
  {
    secs: 4.3,
    hold: 1.5,
    from: view(player({ ahead: 5.4, lane: 3.7, up: 1.9 }), player({ up: 1.3, ahead: 0.9 }), 41, -9),
    via: player({ ahead: -1.4, lane: 9, up: 3.4 }),
    to: 'race',
  },
]
