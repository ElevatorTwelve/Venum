import { start, player, pack, view, sky, gallery } from '../shots.ts'
import type { Shot } from '../shots.ts'

/** Between the works and the sun, the same from either end of the course. */
const EVENING = sky(0.64, 0.05, -0.77)

export const shots: Shot[] = [
  // High over the closing straight, craning forward to the works with the sun at their
  // shoulder, the field coming through underneath.
  {
    secs: 3.5,
    ease: 'out',
    from: view(start({ d: -188, lane: -31, up: 17 }), EVENING, 40),
    to: view(start({ d: -130, lane: -21, up: 15 }), EVENING, 46),
  },
  // Down through the shored cutting, bars of the low sun across the deck.
  {
    secs: 3,
    ride: true,
    ease: 'linear',
    from: view(gallery({ d: 6, lane: -5, up: 3 }), gallery({ d: 52, up: 4 }), 64),
    to: view(gallery({ d: 52, lane: 3, up: 4.4 }), gallery({ d: 110, up: 3.4 }), 64),
  },
  // A longer lens, low behind the field as it rolls up into the sun.
  {
    secs: 3.5,
    ease: 'out',
    from: view(pack({ d: -38, lane: -7.5, up: 1.3 }), pack({ d: 16, lane: 1, up: 2.2 }), 31),
    to: view(pack({ d: -33, lane: -5.5, up: 1.6 }), pack({ d: 20, lane: 1.5, up: 2.3 }), 31),
  },
  // Low off the rear quarter: the white and orange hull against the works and the sun, the long
  // light on the deck running under it. Held, then in behind to the seat.
  {
    secs: 5,
    hold: 1.7,
    from: view(player({ ahead: -6.4, lane: 2.7, up: 1.32 }), player({ up: 1.45, ahead: 4, lane: -2.2 }), 46, -7),
    via: player({ ahead: -7.6, lane: 1.6, up: 2.3 }),
    to: 'race',
  },
]
