import { CatmullRomCurve3, Vector3 } from 'three'
import { ROUTES, reversible, type Route } from '../race/track.ts'
import harbor from '../../assets/thumbs/harbor.webp'
import rift from '../../assets/thumbs/rift.webp'
import polar from '../../assets/thumbs/polar.webp'
import lava from '../../assets/thumbs/lava.webp'
import ice from '../../assets/thumbs/ice.webp'
import storm from '../../assets/thumbs/storm.webp'
import crystal from '../../assets/thumbs/crystal.webp'
import ocean from '../../assets/thumbs/ocean.webp'
import toxic from '../../assets/thumbs/toxic.webp'
import dust from '../../assets/thumbs/dust.webp'
import ring from '../../assets/thumbs/ring.webp'
import singularity from '../../assets/thumbs/void.webp'

export const GROUPS = ['Circuit', 'Off-world'] as const
/** The first three tracks are the circuits, the rest are off-world. */
export const groupTracks = (group: number) =>
  ROUTES.map((_, i) => i).filter(i => Number(i >= 3) === group)

/** Card art per world: a frame from its opening (`npm run thumbs`) and the colour of its circuit's line. */
const art: Record<string, [string, string]> = {
  harbor: [harbor, '#ff8a7a'],
  rift: [rift, '#ffc27a'],
  polar: [polar, '#eef8ff'],
  lava: [lava, '#ffa347'],
  ice: [ice, '#dff8ff'],
  storm: [storm, '#d3b4ff'],
  crystal: [crystal, '#62fff0'],
  ocean: [ocean, '#5fffdc'],
  toxic: [toxic, '#c6ff4a'],
  dust: [dust, '#ffd063'],
  ring: [ring, '#9cccff'],
  void: [singularity, '#ff82dc'],
}

const lengths: string[] = []
const spline = (route: Route) =>
  new CatmullRomCurve3(
    route.points.map(p => new Vector3(...p)),
    true,
    'centripetal',
  )

/** Lap length in kilometres, without building the whole track. */
export function lengthOf(id: number) {
  if (!lengths[id]) {
    const curve = spline(ROUTES[id])
    curve.arcLengthDivisions = 6000
    lengths[id] = (curve.getLength() / 1000).toFixed(2)
  }
  return lengths[id]
}

const outlines: string[] = []
function outline(id: number) {
  if (outlines[id]) return outlines[id]
  const points = spline(ROUTES[id]).getPoints(220)
  const xs = points.map(p => p.x),
    zs = points.map(p => p.z)
  const x = Math.min(...xs),
    z = Math.min(...zs)
  const w = Math.max(...xs) - x,
    h = Math.max(...zs) - z
  const scale = 86 / Math.max(w, h)
  const xy = (p: Vector3) => [50 + (p.x - x - w / 2) * scale, 50 + (p.z - z - h / 2) * scale]
  const path = points.map(p => xy(p).map(n => n.toFixed(1))).join(' ')
  const [cx, cy] = xy(points[0])
  return (outlines[id] = `<svg viewBox="0 0 100 100" aria-hidden="true">
    <polygon points="${path}" fill="none" stroke="#0009" stroke-width="6" stroke-linejoin="round"/>
    <polygon points="${path}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/>
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.6" fill="#fff"/></svg>`)
}

/** The world's picture, muted by the style sheet, with the shape of the circuit over it. */
export function trackArt(id: number, cls = 'art') {
  const [picture, line] = art[ROUTES[id].world]
  return `<span class="${cls} track-art" style="color:${line}"><img width="720" height="405" src="${picture}" alt="">${outline(id)}</span>`
}

/** What a driver should know before picking a circuit. Secret roads stay secret. */
export function tags(id: number) {
  const r = ROUTES[id]
  const gaps = [...(r.gaps ?? []), ...(r.branches ?? []).flatMap(b => b.gaps ?? [])]
  return [
    r.loops && 'Loop',
    r.rolls && 'Corkscrew',
    gaps.some(g => g.need) ? 'Boost jump' : gaps.length && 'Jump',
    r.branches?.some(b => !b.secret) && 'Branches',
    r.drift && 'Drift',
    r.zones?.some(z => z.kind === 'slick') && 'Slick',
    reversible(id) && 'Reversible',
  ].filter((tag): tag is string => !!tag)
}
