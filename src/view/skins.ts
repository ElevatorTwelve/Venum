/*
 * Generic track dressings that a world turns on in its TrackSkin: the baked wet deck, and the
 * furniture made of a kit's modules (barriers, piers, gates, galleries), placed by the road's
 * own frames. A world names its modules; none of this needs changing for it.
 */
import * as T from 'three'
import { basis, place, plane, unlit, type Assets } from './assets.ts'
import { forkModules, gateStations, railModules, type LaidModule, type SkipModule } from './lamps.ts'
import { facing, modules, stand } from './modules.ts'
import { groundLevel, sane, taper, type Mouth } from './layout.ts'
import { wrap } from '../util.ts'
import type { Track } from '../race/track.ts'
import { patch, env, surface } from './shading.ts'
import { banner, dressSurface } from './surfaces.ts'
import { wetSurface } from './reflection.ts'
import type { Build, Theme } from './worlds/types.ts'

/** Name of the material of the deck's underside and edge caps: see TrackSkin.cap. */
export const DECK_CAP = 'deck cap'

/** The baked wet deck: 4 m to a repeat, 512 px to the metre, with puddles. */
export function wetDeck(road: T.MeshStandardMaterial, { assets, theme, track }: Build) {
  const wet = assets.surfaces
  if (!wet) return
  road.color.set(theme.road.color)
  road.roughness = road.metalness = 1
  road.normalScale.set(0.8, 0.8)
  dressSurface(road, { ...wet.road, metres: 4 }, track.route.halfWidth * 2, 24)
  wetSurface.puddles.value = wet.puddles
  return { grime: wet.grime, droplets: wet.droplets }
}

/** The lit panels' material, with a wave of LED cells that runs forward from panel to panel. */
function running(source: T.Material) {
  const material = source.clone() as T.MeshStandardMaterial
  material.userData = { shared: false }
  const wave = (shader: Parameters<T.Material['onBeforeCompile']>[0], lit: boolean) => {
    shader.uniforms.runTime = env.time
    shader.vertexShader =
      'varying float runAt;\n' +
      shader.vertexShader.replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        runAt = 0.;
        #ifdef USE_INSTANCING_COLOR
          // The instance colour only carries the panel's place in the run; it tints nothing.
          vColor.rgb = color.rgb;
          runAt = instanceColor.r - position.z/48.;
        #endif`,
      )
    // Cells of light in the panel, not a sheet of it.
    shader.vertexShader = 'varying vec2 ledAt;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  ledAt = position.zy;')
    const led = 'vec2 led = fract(ledAt*17.) - .5; float cell = mix(1., smoothstep(.5, .28, length(led))*1.75, 1. - smoothstep(25., 60., length(vViewPosition)));'
    const run = '(.8 + 1.1*pow(.5 + .5*cos(6.2831853*(runTime*1.4 - runAt*4.)), 4.))'
    shader.fragmentShader =
      'uniform float runTime;\nvarying float runAt;\nvarying vec2 ledAt;\n' +
      shader.fragmentShader.replace(
        lit ? '#include <emissivemap_fragment>' : '#include <opaque_fragment>',
        lit
          ? `#include <emissivemap_fragment>\n{ ${led} totalEmissiveRadiance *= cell*${run}; }`
          : `outgoingLight *= ${run} + .3;\n#include <opaque_fragment>`,
      )
  }
  patch(material, 'run', shader => wave(shader, true))
  const simple = new T.MeshBasicMaterial({ map: material.map, vertexColors: true })
  patch(simple, 'run simple', shader => wave(shader, false))
  material.userData.simple = simple
  return material
}

export type Barriers = {
  /** 4 m modules whose face looks across the road, each with a `_far` form. */
  right: string
  left: string
  /** The grating at their foot, road toward -X. */
  kerb: string
  /** Material of the lit parts, drawn only on every second or third module. */
  lit: string
  /** Metres from the edge of the road to the module's centre, and its stretch in height. */
  out?: number
  high?: number
  /**
   * True leaves a module out, to open a stretch of rail: the kerb at its foot stays. Pass the
   * same to `chevronLamps`, or a lit panel left out keeps its lamp.
   */
  skip?: SkipModule
  /**
   * The lit modules' place in the chevrons' run tints their unlit parts too. Harbor was approved
   * with that tint, so it is on for Harbor's signs alone.
   */
  tint?: boolean
}

/** What is left of [a, b] of one main rail once the forks' mouths are cut out of it. */
function solid(track: Track, openings: Mouth[], side: number, a: number, b: number): [number, number] {
  const middle = (a + b) / 2
  for (const m of openings) {
    if (m.side !== side) continue
    const from = middle + wrap(m.from - middle + track.length / 2, track.length) - track.length / 2
    const to = from + m.to - m.from
    if (to <= a || from >= b) continue
    if (from > a) b = from
    else a = to
  }
  return [a, b]
}

/**
 * Barrier modules lie along the chord of their own 4 m, stretched to meet the next: no gaps
 * round a bend. Their inner face stands on the simulation's rail limit.
 */
export function barriers({ scene, track, assets, theme, openings }: Build, spec: Barriers) {
  const { out = 0.24, high = 1.36, skip, tint = spec.lit === 'hb_signs' } = spec
  /** Beyond this the barriers are drawn in their light form. */
  const DETAIL = 90
  const width = track.route.halfWidth
  const at = new T.Vector3(),
    to = new T.Vector3(),
    way = new T.Vector3(),
    right = new T.Vector3(),
    up = new T.Vector3(),
    back = new T.Vector3()
  type Run = { plain: T.Matrix4[]; lit: T.Matrix4[]; phase: number[] }
  const runs: Record<number, Run> = { [-1]: { plain: [], lit: [], phase: [] }, 1: { plain: [], lit: [], phase: [] } }
  const kerbs: T.Matrix4[] = []
  /** One module from `a` to `b` of a road, at share `k` of its height. */
  const lay = ({ d: a, side, branch, chevron: lit }: LaidModule, b: number, k: number, skipped?: boolean) => {
    const half = branch < 0 ? width : track.branches[branch].halfWidth
    // A branch's frames are half open at the far end.
    const end = branch < 0 ? b : Math.min(b, track.branches[branch].to - 0.01)
    const f = track.at((a + end) / 2, undefined, branch)
    const chord = (lane: number, lift: number) => {
      track.at(a, undefined, branch).point(lane, lift, at)
      track.at(end, undefined, branch).point(lane, lift, to)
      way.subVectors(to, at)
      const length = way.length()
      way.divideScalar(length)
      right.crossVectors(way, f.up).normalize()
      up.crossVectors(right, way)
      return new T.Matrix4()
        .makeBasis(right, up, back.copy(way).negate())
        .setPosition(at.add(to).multiplyScalar(0.5))
        .scale(new T.Vector3(1, high * k, length / 4))
    }
    const run = runs[side]
    const m = chord(side * (half + out), 0)
    if (skipped) {
      // The module is left out; the grating at its foot is not.
    } else if (lit) {
      run.lit.push(m)
      run.phase.push((a / 48) % 1)
    } else run.plain.push(m)
    if (k < 1) return
    const kerb = chord(side * (half - 0.44), 0.012)
    // The kerb's road side is -X; on the left it is turned about.
    if (side < 0) kerb.multiply(new T.Matrix4().makeRotationY(Math.PI))
    kerbs.push(kerb)
  }
  for (const module of railModules(track, theme.chevrons)) {
    const { d, step, side } = module
    const [a, b] = solid(track, openings, side, d, d + step)
    if (b - a < 0.5) continue
    // `skip` is asked of the module before the mouths trim it, as `chevronLamps` asks.
    const whole = { ...module, branch: -1 }
    lay({ ...whole, d: a }, b, taper(track, openings, (a + b) / 2, side), skip?.(whole))
  }
  for (const module of forkModules(track, theme.chevrons))
    lay(module, module.d + module.step, module.tall, skip?.(module))
  const color = new T.Color()
  const glowing = new Map<T.Material, T.Material>()
  for (const side of [-1, 1]) {
    const name = side < 0 ? spec.left : spec.right
    const { plain, lit, phase } = runs[side]
    // Plain modules keep their recess dark: only the chevron ones carry the lit parts.
    modules(scene, assets, name, plain, { far: DETAIL, keep: m => m !== spec.lit })
    const meshes = modules(scene, assets, name, lit, {
      far: DETAIL,
      swap: m => {
        if (m.name !== spec.lit) return m
        let own = glowing.get(m)
        if (!own) glowing.set(m, (own = running(m)))
        return own
      },
    })
    const lights = new Set(glowing.values())
    for (const mesh of meshes) {
      // The wet road must show them, small as they are.
      mesh.userData.mirrored = true
      // Only the lit cells read their place in the run; on any other part it is a tint.
      if (!tint && !lights.has(mesh.material as T.Material)) continue
      phase.forEach((p, i) => mesh.setColorAt(i, color.setRGB(p, 1, 1)))
    }
  }
  // Eight centimetres of grating: it is lost to sight long before the barriers are.
  modules(scene, assets, spec.kerb, kerbs, { within: 70 })
}

/** A shaft from the ground up to `top`, listed for one batch of the pier module (3.6 x 10 m). */
export function shaft(list: T.Matrix4[], track: Build['track'], top: T.Vector3, yaw: number, wide: number) {
  const foot = groundLevel(track) - 2
  if (top.y - foot > 1) list.push(stand({ x: top.x, y: foot, z: top.z }, yaw, wide, (top.y - foot) / 10, wide))
}

/** Brackets under the deck every `spacing` metres, their shafts listed in `shafts`. */
export function piers(
  { scene, track, assets, theme, clear }: Build,
  head: string,
  shafts: T.Matrix4[],
  spacing = 36,
) {
  const width = track.route.halfWidth
  const heads: T.Matrix4[] = []
  if (theme.supports)
    for (let d = 20; d < track.length; d += spacing) {
      const f = track.at(d)
      const top = f.point(0, -5.9)
      // The head is level and 22 m wide: on a banked or sloping stretch it is let down until
      // neither of its ends comes up through the deck.
      for (const along of [-3, 0, 3]) {
        const there = track.at(d + along)
        for (const side of [-1, 1]) top.y = Math.min(top.y, there.point(side * width, 0).y - 5.9)
      }
      if (f.up.y < 0.75 || track.inGap(d) || !clear.pier(top, 6)) continue
      const yaw = Math.atan2(f.right.z, f.right.x) * -1
      heads.push(stand(top, yaw, 2, 1, 2))
      shaft(shafts, track, top, yaw, 2.4)
    }
  modules(scene, assets, head, heads, { within: 300 })
}

/**
 * `theme.gates` portals over the course, the first with its lettering over the grid. Returns
 * those that were placed (lamps.ts `gateStations`), for what a world hangs on them.
 */
export function gates(
  { scene, track, assets, theme }: Build,
  name: string,
  shafts: T.Matrix4[],
  banners: { title: string; accent: string; legs?: number },
) {
  const list: T.Matrix4[] = []
  const stations = gateStations(track, theme)
  for (const { i, d } of stations) {
    const f = track.at(d)
    list.push(basis(f, new T.Matrix4()).setPosition(f.pos))
    for (const side of [-1, 1]) shaft(shafts, track, f.point(side * (banners.legs ?? 14.6), 0), facing(f.forward), 1.2)
    if (i) continue
    const sign = plane(13, 1.6, unlit('white', 1.5, banner(banners.title, banners.accent)))
    place(sign, f, 0, 9.45).translateZ(0.92)
    scene.add(sign)
  }
  modules(scene, assets, name, list)
  return stations
}

/** Covered stretches as bays of the kit: one every 12 m and a heavy frame at each mouth. */
export function galleries({ scene, track, assets, theme }: Build, bay: string, end: string) {
  const bays: T.Matrix4[] = [],
    ends: T.Matrix4[] = []
  for (const [from, to] of theme.galleries) {
    const along = (d: number, list: T.Matrix4[]) => {
      const f = track.at(d)
      list.push(basis(f, new T.Matrix4()).setPosition(f.pos))
    }
    const first = from * track.length + 6,
      count = Math.floor(((to - from) * track.length) / 12)
    for (let i = 0; i < count; i++) if (sane(track, first + i * 12, 8)) along(first + i * 12, bays)
    along(first - 6, ends)
    along(first + (count - 1) * 12 + 6, ends)
  }
  modules(scene, assets, bay, bays, { far: 220 })
  modules(scene, assets, end, ends)
}

/** The deck's edge below module barriers, in the concrete of one of them. */
export function moduleSkirt(assets: Assets, theme: Theme, module: string, name: string) {
  let source: T.MeshStandardMaterial | undefined
  assets.model(module).traverse(o => {
    if (o instanceof T.Mesh && o.material.name === name) source = o.material
  })
  const material = new T.MeshStandardMaterial({ color: 0x4a515c, roughness: 1, metalness: 1, side: T.DoubleSide })
  if (source?.map) {
    const tiled = (map: T.Texture) => {
      const t = map.clone()
      t.userData.shared = false
      t.repeat.set(0.45, 5)
      t.needsUpdate = true
      return t
    }
    material.map = tiled(source.map)
    material.normalMap = tiled(source.normalMap!)
    material.roughnessMap = material.metalnessMap = tiled(source.roughnessMap!)
  } else material.metalness = 0.3
  surface(material, { fill: theme.fx.fill })
  return material
}
