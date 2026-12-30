/*
 * The fixed lamps every course shares: what rails, covered stretches, pads and gates light.
 * A world lists its own in WorldModule.lamps, from these or from lights.ts directly.
 */
import * as T from 'three'
import type { Track } from '../race/track.ts'
import { aimed, lamp, type LightGrid } from './lights.ts'
import { overlap, sane } from './layout.ts'
import type { Chevrons, Theme } from './worlds/types.ts'

/** Metres of one barrier module of a kit. */
export const MODULE = 4

export type RailModule = { d: number; step: number; side: -1 | 1; chevron: boolean }

/** A barrier module as laid: of the main line (`branch` -1) or of a fork, `d` its near end. */
export type LaidModule = RailModule & { branch: number }

/** Leaves a module out of a rail, and its lamp with it: see `barriers` and `chevronLamps`. */
export type SkipModule = (module: LaidModule) => boolean

/**
 * The barrier modules along the main line. A lit chevron panel is set in every third, and in
 * every other one round the outside of a bend, so that dark concrete shows between them,
 * unless the theme's `chevrons` says otherwise.
 */
export function railModules(track: Track, { every = [3, 2], lit }: Chevrons = {}) {
  const count = Math.round(track.length / MODULE)
  const step = track.length / count
  const list: RailModule[] = []
  for (let i = 0; i < count; i++) {
    const d = i * step
    if (track.inGap(d + step / 2)) continue
    const turn = track.turn(d + 27)
    for (const side of [-1, 1] as const) {
      const outer = Math.abs(turn) > 0.0033 && Math.sign(turn) !== side
      const chevron = lit ? lit({ d, side, turn, index: i, branch: -1 }) : i % every[outer ? 1 : 0] === 0
      list.push({ d, step, side, chevron })
    }
  }
  return list
}

/** Where a branch's rail starts or stops inside [a, b]: at the cushion nose, on its inner side. */
function standing(height: (d: number) => number, a: number, b: number): [number, number] {
  const edge = (out: number, into: number) => {
    for (let i = 0; i < 8; i++) {
      const mid = (out + into) / 2
      if (height(mid)) into = mid
      else out = mid
    }
    return into
  }
  const first = height(a),
    last = height(b)
  if (first && last) return [a, b]
  if (first) return [a, edge(b, a)]
  return last ? [edge(a, b), b] : [a, a]
}

/**
 * The barrier modules of every fork, on the same rules as the engine's swept rails: in the
 * shared stretches only the outer one, and the divider from the cushion nose on. `d` and
 * `step` are what is left of each module, `tall` the share of its height it stands at.
 */
export function forkModules(track: Track, { every = [3, 2], lit }: Chevrons = {}) {
  const list: (LaidModule & { tall: number })[] = []
  for (const [branch, fork] of track.branches.entries()) {
    const cut = overlap(track, branch)
    const count = Math.round((fork.to - fork.from) / fork.rate / 4)
    const step = (fork.to - fork.from) / count
    for (const side of [-1, 1] as const)
      for (let i = 0; i < count; i++) {
        const d = fork.from + i * step
        const [a, b] = standing(at => cut.height(side, at), d, i === count - 1 ? fork.to - 0.01 : d + step)
        if (b - a < 0.5 || track.inGap((a + b) / 2, branch)) continue
        const turn = track.at(Math.min(fork.to - 0.01, d + 27 * fork.rate), undefined, branch).turn
        const outer = Math.abs(turn) > 0.0033 && Math.sign(turn) !== side
        const chevron = lit ? lit({ d, side, turn, index: i, branch }) : i % every[outer ? 1 : 0] === 0
        list.push({ d: a, step: b - a, side, branch, chevron, tall: cut.height(side, (a + b) / 2) })
      }
  }
  return list
}

/**
 * The lamps of the lit chevron panels of module rails, on the main line and every fork. Pass the
 * theme's `chevrons`, and the `skip` given to `barriers`.
 */
export function chevronLamps(grid: LightGrid, track: Track, color: number, spec: Chevrons = {}, skip?: SkipModule) {
  const { power = 12, reach = 11, edge = 0.05 } = spec
  const width = track.route.halfWidth
  const at = new T.Vector3(),
    to = new T.Vector3()
  for (const m of railModules(track, spec)) {
    if (!m.chevron || skip?.({ ...m, branch: -1 })) continue
    const x = m.side * (width - 0.35)
    const d = m.d + m.step / 2
    track.at(d - 1.3).point(x, 0.62, at)
    track.at(d + 1.3).point(x, 0.62, to)
    // The panel faces the road: its light never washes the concrete behind it.
    const f = track.at(d)
    grid.add(aimed(lamp(at, color, power, reach, to), -m.side * f.right.x, -0.55, -m.side * f.right.z, edge))
  }
  for (const m of forkModules(track, spec)) {
    if (!m.chevron || skip?.(m)) continue
    const { branch } = m
    const fork = track.branches[branch]
    const x = m.side * (fork.halfWidth - 0.35)
    const d = m.d + m.step / 2
    // A branch's frames are half open at the far end; `d` runs at the fork's own rate.
    const on = (d: number) => track.at(Math.min(d, fork.to - 0.01), undefined, branch)
    on(d - 1.3 * fork.rate).point(x, 0.62 * m.tall, at)
    on(d + 1.3 * fork.rate).point(x, 0.62 * m.tall, to)
    const f = on(d)
    grid.add(aimed(lamp(at, color, power, reach, to), -m.side * f.right.x, -0.55, -m.side * f.right.z, edge))
  }
}

/** The light strip at the foot of the swept walls. */
export function stripLamps(grid: LightGrid, track: Track, theme: Theme) {
  const width = track.route.halfWidth
  const panels = Math.max(1, Math.round(track.length / 20)) * 2
  const step = track.length / panels
  const at = new T.Vector3(),
    to = new T.Vector3()
  for (let i = 0; i < panels; i++) {
    const d = (i + 0.4) * step
    if (track.inGap(d)) continue
    for (const side of [-1, 1]) {
      track.at(d + 3).point(side * (width - 0.7), 0.5, at)
      track.at(d + 9).point(side * (width - 0.7), 0.5, to)
      grid.add(lamp(at, theme.accent.ribbon, 0.8, 5, to))
    }
  }
}

/** Every `spacing` metres of each covered stretch. */
export function alongGalleries(track: Track, theme: Theme, spacing: number, place: (d: number) => void) {
  for (const [from, end] of theme.galleries)
    for (let d = from * track.length; d < end * track.length; d += spacing) place(d)
}

/** The lamps of the procedural galleries: both walls and the roof. */
export function galleryLamps(grid: LightGrid, track: Track, theme: Theme) {
  const width = track.route.halfWidth
  const at = new T.Vector3(),
    to = new T.Vector3()
  alongGalleries(track, theme, 22, d => {
    const f = track.at(d)
    for (const side of [-1, 1]) {
      f.point(side * (width + 0.6), 2, at)
      f.point(side * (width + 0.6), 10, to)
      grid.add(lamp(at, theme.accent.edge, 6, 13, to))
    }
    f.point(-6, 12, at)
    f.point(6, 12, to)
    grid.add(lamp(at, 0xcfe8ff, 9, 16, to))
  })
}

/** Colours of the lamps over boost and nova pads, each the engine's own unless given. */
export type PadTint = Partial<Record<'boost' | 'nova', number>>

export function padLamps(grid: LightGrid, track: Track, { boost: teal = 0x30e8ff, nova = 0xff6425 }: PadTint = {}) {
  const at = new T.Vector3(),
    to = new T.Vector3()
  for (const pad of track.pads) {
    if (pad.kind !== 'boost' && pad.kind !== 'nova') continue
    const boost = pad.kind === 'boost'
    track.at(pad.at - 4, undefined, pad.branch).point(pad.lane, 0.6, at)
    track.at(pad.at + 4, undefined, pad.branch).point(pad.lane, 0.6, to)
    grid.add(lamp(at, boost ? teal : nova, 4, 7, to))
  }
}

/**
 * The gates that stand: `theme.gates` of them spread over the lap, the grid's always, another
 * only where the road is sane and open to the sky, not in a gallery. `i` is its number, `d` its
 * distance.
 */
export function gateStations(track: Track, theme: Theme) {
  return Array.from({ length: theme.gates }, (_, i) => ({ i, d: (i / theme.gates) * track.length })).filter(
    ({ i, d }) =>
      !i ||
      (sane(track, d, 10) &&
        !theme.galleries.some(([from, to]) => d > from * track.length - 8 && d < to * track.length + 8)),
  )
}

export function gateLamps(grid: LightGrid, track: Track, theme: Theme) {
  const width = track.route.halfWidth
  const at = new T.Vector3(),
    to = new T.Vector3()
  for (const { i, d } of gateStations(track, theme)) {
    const f = track.at(d + 2)
    f.point(-width * 0.6, 8, at)
    f.point(width * 0.6, 8, to)
    const over = aimed(lamp(at, i ? 0x9fdcff : 0xff6030, 25, 20, to), 0, -1, 0, 0.15)
    // Its hood's edge runs level across the sky ahead of the grid.
    over.eased = true
    grid.add(over)
  }
}

export function trackLamps(grid: LightGrid, track: Track, theme: Theme, pads?: PadTint) {
  stripLamps(grid, track, theme)
  galleryLamps(grid, track, theme)
  padLamps(grid, track, pads)
  gateLamps(grid, track, theme)
}
