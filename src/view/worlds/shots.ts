/*
 * The grammar of the opening cinematics, as data for director.ts. Each world has its own list.
 *
 * A Spot is a place in track coordinates. `of` names what it is measured from, `n` which one,
 * and `u` how far through it (0..1). `d` adds metres along the road. `lane`, `up` and `ahead`
 * are offsets to the right, upward and straight on: level with the world, except on a `ride`
 * shot or next to a ship, where they follow the road. `on` flies the branch itself.
 * Beside the `player`, a positive lane is toward the nearer rail.
 */
export type Of = 'start' | 'lap' | 'loop' | 'roll' | 'gap' | 'branch' | 'repair' | 'gallery' | 'player' | 'pack'
export type Spot = {
  of: Of
  n?: number
  u?: number
  d?: number
  lane?: number
  up?: number
  ahead?: number
  on?: boolean
}
/** A direction in the world, for looking at what is painted on the sky. */
export type Sky = { sky: [number, number, number] }
export type View = { eye: Spot; look: Spot | Sky; fov: number; roll?: number }
export type Focus = { of: 'loop' | 'roll' | 'gap' | 'branch' | 'repair'; n?: number }
export type Shot = {
  secs: number
  from: View
  /** 'race' ends on the camera of the selected view. */
  to: View | 'race'
  /** A point the camera swings out toward on the way. */
  via?: Spot
  /** Travel along the road, keeping its up, rather than straight from one pose to the other. */
  ride?: boolean
  /** Share of the world's fog left in the air, where the haze would swallow the subject. */
  fog?: number
  ease?: 'out' | 'linear'
  /** Seconds the first pose is held before the move begins. */
  hold?: number
  /** The feature shown, named in a callout. */
  focus?: Focus
}

export type At = Omit<Spot, 'of'>
const spot =
  (of: Of) =>
  (at: At = {}): Spot => ({ of, ...at })
export const start = spot('start')
export const lap = spot('lap')
export const loop = spot('loop')
export const roll = spot('roll')
export const gap = spot('gap')
export const branch = spot('branch')
export const repair = spot('repair')
export const gallery = spot('gallery')
export const player = spot('player')
export const pack = spot('pack')
export const sky = (x: number, y: number, z: number): Sky => ({ sky: [x, y, z] })
export const view = (eye: Spot, look: Spot | Sky, fov: number, roll?: number): View => ({ eye, look, fov, roll })

/** Fly the road from `a` to `b` metres of a feature, looking down it. */
export function ride(
  secs: number,
  focus: Focus,
  a: number,
  b: number,
  { up = 5.5, lane = 0, fov = 68, u = [0, 1] as [number, number], on = false } = {},
): Shot {
  const make = of[focus.of]
  const at = (end: 0 | 1, d: number) => ({ n: focus.n, u: u[end], d, on })
  return {
    secs,
    ride: true,
    focus,
    ease: 'linear',
    from: view(make({ ...at(0, a), lane, up }), make({ ...at(0, a + 34), up: 1.5 }), fov),
    to: view(make({ ...at(1, b), lane: -lane, up }), make({ ...at(1, b + 34), up: 1.5 }), fov),
  }
}
const of = { loop, roll, gap, branch, repair }


/*
 * The field rolling up the final straight to the grid, one way of filming it each. Offsets are
 * from the middle of the field, in the frame of the road.
 */
export const track = (secs: number, from: At, to: At, look: [At, At], fov: number): Shot => ({
  secs,
  from: view(pack(from), pack(look[0]), fov),
  to: view(pack(to), pack(look[1]), fov),
})
/** Running alongside, from outside the rail. */
export const beside = (side: -1 | 1, fov = 48) => {
  const look: [At, At] = [{ d: -2 }, { d: 5 }]
  return track(3, { d: -14, lane: 17 * side, up: 5.5 }, { d: 14, lane: 14 * side, up: 3.6 }, look, fov)
}
/** Rising behind them, with the gantry ahead. */
export const chase = (side: -1 | 1, fov = 54) => {
  const look: [At, At] = [{ d: 6, up: 1 }, { d: 14, up: 1 }]
  return track(3, { d: -34, lane: -6 * side, up: 4.5 }, { d: -27, lane: 5 * side, up: 11 }, look, fov)
}
/** Straight down on the formation, drifting forward. */
export const above = (side: -1 | 1, fov = 50) => {
  const look: [At, At] = [{ d: 1 }, { d: 6 }]
  return track(3, { d: -16, lane: 3 * side, up: 30 }, { d: 0, lane: -3 * side, up: 21 }, look, fov)
}

/** The grid. Past the flank of the player's ship, from somewhere off it into the race camera. */
export const hero = (secs: number, eye: At, via: At, fov = 46): Shot => ({
  secs,
  from: view(player(eye), player({ up: 1.4, ahead: 0.4 }), fov),
  via: player(via),
  to: 'race',
})
