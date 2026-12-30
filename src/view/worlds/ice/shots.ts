import { start, gap, player, view, sky, track } from '../shots.ts'
import type { Shot } from '../shots.ts'

export const shots: Shot[] = [
  // Down the last canyon, its walls black to either side, and out of its mouth: the giant, its
  // rings and the harvester standing across them.
  {
    secs: 3.4,
    ease: 'out',
    // Thinner air, so that the harvester stands out against the rings.
    fog: 0.55,
    from: view(start({ d: -235, lane: -3, up: 3.2 }), sky(0.05, 0.12, -1), 62),
    to: view(start({ d: -104, lane: -5, up: 7 }), sky(0.4, 0.21, -1), 62),
  },
  // The boost gap: the deck broken over open water, lit from below.
  {
    secs: 3.2,
    ease: 'linear',
    focus: { of: 'gap', n: 1 },
    from: view(gap({ n: 1, u: 0.62, lane: -88, up: 5 }), gap({ n: 1, u: 0.45, lane: 10, up: -7 }), 56),
    to: view(gap({ n: 1, u: 0.42, lane: -48, up: -7 }), gap({ n: 1, u: 0.52, lane: 30, up: -3 }), 62),
  },
  // Low behind the field as it slides up to the line.
  track(3.2, { d: -38, lane: -10, up: 4.2 }, { d: -31, lane: 1, up: 5 }, [{ d: 4, up: 3 }, { d: 14, up: 4.5 }], 52),
  // The cover of the box: low off the nose, the horizon tipped, held, then round the flank
  // into the seat.
  {
    secs: 4.8,
    hold: 1.5,
    from: view(player({ ahead: 5.8, lane: 3.8, up: 1.3 }), player({ up: 1.25, ahead: 0.7 }), 42, -9),
    via: player({ ahead: -1.5, lane: 8.5, up: 3 }),
    to: 'race',
  },
]
