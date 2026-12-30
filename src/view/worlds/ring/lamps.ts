/* Every warm light on the course, each on a fixture the kit models. */
import * as T from 'three'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import { chevronLamps, gateStations, padLamps } from '../../lamps.ts'
import type { Track } from '../../../race/track.ts'
import type { Theme } from '../types.ts'
import { BAY, HALLS, layout } from './layout.ts'

export const AMBER = 0xffa238
const WARM = 0xffcf8a

/** Lamps a station mass carries, in the module's own frame: x, y, z. */
const ON_MASS: Record<string, [number, number, number][]> = {
  BlockA: [[-17.3, 9.6, 21.8], [-17.3, 9.6, -7.2]],
  BlockB: [[-19.7, 23.4, -8], [-19.7, 23.4, 8]],
  BlockC: [[-19.6, 5.8, 26], [-19.6, 5.8, -14]],
  BlockF: [[-18, 12.6, 16], [-18, 12.6, -10]],
  BlockG: [[-14.5, -4, 22], [-14.5, -4, -16]],
  BlockH: [[-5.8, 2, -7], [-5.8, 2, 7]],
  BlockI: [[-13.3, -1, 18], [-13.3, -1, 0], [-13.3, -1, -18]],
}

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  const { placed, masts, overhead } = layout(track)
  const at = new T.Vector3(),
    to = new T.Vector3()
  // Vacuum outside: these light what they fall on and hardly show in the air.
  const bare = (p: T.Vector3, color: number, power: number, reach: number, down: T.Vector3, edge: number) => {
    const l = aimed(lamp(p, color, power, reach), down.x, down.y, down.z, edge)
    l.glow = 0.06
    grid.add(l)
  }
  const local = (m: T.Matrix4, x: number, y: number, z: number) => new T.Vector3(x, y, z).applyMatrix4(m)
  const turned = (m: T.Matrix4, x: number, y: number, z: number) => new T.Vector3(x, y, z).transformDirection(m)
  for (const m of masts) bare(local(m, -2.85, 7.6, 0), AMBER, 60, 19, turned(m, -0.3, -1, 0), 0.45)
  for (const { name, at: m } of placed) {
    for (const [x, y, z] of ON_MASS[name] ?? []) bare(local(m, x, y, z), AMBER, 40, 19, turned(m, 0.15, -1, 0), 0.2)
  }
  for (const { d, name } of overhead) {
    const f = track.at(d)
    for (const x of name === 'Gantry' ? [-6.8, 6.8] : [14]) bare(f.point(x, name === 'Gantry' ? 13.4 : 28), AMBER, 55, 22, f.up.clone().negate(), 0.55)
  }
  // Inside, the air carries the light: each fitting stands in a soft cone of it.
  for (const hall of HALLS) {
    const count = Math.round((hall.to - hall.from) / BAY)
    for (let i = 0; i < count; i++) {
      const d = hall.from + i * BAY + 0.6
      const f = track.at(d)
      const down = f.up.clone().negate()
      // `lean` tips the hood toward the middle of the road, negative toward the wall.
      const hood = (x: number, y: number, color: number, power: number, reach: number, edge: number, glow: number, lean = 0.45) => {
        const l = aimed(lamp(f.point(x, y), color, power, reach), down.x - f.right.x * Math.sign(x) * lean, down.y, down.z - f.right.z * Math.sign(x) * lean, edge)
        l.glow = glow
        l.soft = true
        grid.add(l)
      }
      if (hall.kind === 'hangar') {
        for (const side of [-1, 1]) hood(side * 16.6, 10.6, AMBER, 60, 20, 0.3, 0.55)
        if (i % 2 === 0) hood(0, 16.4, WARM, 75, 24, 0.45, 0.45)
      } else if (hall.kind === 'hydro') {
        for (const side of [-1, 1]) {
          hood(side * 16.4, 8.4, WARM, 45, 12, 0.05, 0.4, -0.5)
          hood(side * 16.4, 4, WARM, 26, 9, 0.05, 0.2, -0.5)
        }
        if (i % 2 === 0) for (const side of [-1, 1]) hood(side * 14, 12, WARM, 55, 20, 0.4, 0.55)
      } else {
        hood(0.01, 16.4, WARM, 70, 23, 0.5, 0.45)
        for (const side of [-1, 1]) grid.add(lamp(f.point(side * 16.8, 1), AMBER, 3, 6))
      }
    }
  }
  for (const { name, at: m } of placed) {
    if (name === 'MouthNose') bare(local(m, 0, 5, 1.6), AMBER, 40, 14, turned(m, 0, -1, 0.3), 0.1)
    if (name === 'MouthFrame') bare(local(m, 0, 9.4, 1.2), AMBER, 60, 17, turned(m, 0, -1, 0), 0.2)
  }
  chevronLamps(grid, track, 0xff9420, theme.chevrons)
  padLamps(grid, track, { boost: AMBER, nova: AMBER })
  const width = track.route.halfWidth
  for (const { d } of gateStations(track, theme)) {
    const f = track.at(d + 1.6)
    f.point(-width * 0.7, 7.4, at)
    f.point(width * 0.7, 7.4, to)
    const over = aimed(lamp(at, AMBER, 26, 19, to), 0, -1, 0, 0.2)
    over.eased = true
    over.glow = 0.1
    grid.add(over)
  }
}
