import * as T from 'three'
import { Frame, type Track } from '../race/track.ts'
import type { Race } from '../race/race.ts'
import { Assets, pier, place, instance, texture, unlit, plane } from './assets.ts'
import { arrowMap, asphaltDetail, banner, CORAL, CYAN, padMap, roadMap, wallMap } from './surfaces.ts'
import { RoadReflection } from './reflection.ts'
import { env, grainNormal, patch, surface, type Look } from './shading.ts'
import { DECK_CAP } from './skins.ts'
import { gateStations } from './lamps.ts'
import { CIRCUIT_STRIP, strip } from './strip.ts'
import {
  Clearance,
  groundLevel,
  inMouth,
  lower,
  mouths,
  overlap,
  sane,
  taper,
} from './layout.ts'
import { features, ROCK_STONE } from './features.ts'
import { batch, transform } from './batch.ts'
import { weld } from './instances.ts'
import { worldFor } from './worlds/index.ts'
import type { Build, Theme, TrackSkin } from './worlds/types.ts'

/** Metal under and beside the deck: lit on every side, and by the water below. */
function structure<M extends T.MeshStandardMaterial>(material: M, theme: Theme, floor: number) {
  const { fill, caustic, rim } = theme.fx
  const look: Look = { fill, rim: { color: theme.light.rim, strength: rim * 0.6 } }
  if (caustic.strength && !caustic.edge) look.caustic = { ...caustic, edge: false, floor }
  return surface(material, look)
}

/** Rail materials are shared by the main line and every fork. */
function railMaterials(build: Build, skin: TrackSkin, floor: number) {
  const { theme } = build
  const kit = !!skin.skirt
  const wall = skin.skirt ? skin.skirt(build) : new T.MeshStandardMaterial({
    map: wallMap(theme.road.wall),
    roughness: 0.49,
    metalness: 0.47,
    side: T.DoubleSide,
  })
  if (!kit) {
    wall.map!.rotation = -Math.PI / 2
    surface(wall, { wall: { grime: theme.fx.road.grime }, fill: theme.fx.fill })
  }
  // Beside a skirt the deck's edge and underside are the skirt's own, unless the skin treats
  // the cap. Harbor was approved with the engine's cap.
  const skirted = kit && !skin.cap && build.track.world !== 'harbor'
  const cap = skirted
    ? wall
    : new T.MeshStandardMaterial({
        color: 0x5b6271,
        roughness: 0.52,
        metalness: 0.64,
        side: T.DoubleSide,
      })
  if (skirted) wall.side = T.DoubleSide
  const ribbon = unlit(theme.accent.ribbon, 2.1)
  const reflectors = unlit(0xff5020, 2.2)
  ribbon.side = reflectors.side = T.DoubleSide
  const post = new T.MeshStandardMaterial({ color: 0x27303e, metalness: 0.62, roughness: 0.46 })
  if (!skirted) {
    structure(cap, theme, floor)
    cap.name = DECK_CAP
    skin.cap?.(cap, build)
  }
  structure(post, theme, floor)
  return { wall, cap, ribbon, reflectors, post, kit, skirted }
}

/** Metres across the strip a skirt's maps are laid over, and the repeat its own strip is swept at. */
const SKIRT = { across: 3.32, repeat: 20 }

/** Give a strip `across` metres wide the skirt's own texel size, where it wears the skirt. */
function tiled(mesh: T.Mesh, across: number) {
  const uv = mesh.geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * across) / SKIRT.across)
  return mesh
}

type Sweep = (left: [number, number], right: [number, number], mat: T.Material, repeat: number) => T.Mesh

/** Walls, light strips and cap of the rail on one side of a road. */
function rail(sweep: Sweep, mats: ReturnType<typeof railMaterials>, width: number, dir: number) {
  const x = dir * width
  const { wall, cap, ribbon, reflectors, kit, skirted } = mats
  // Rails made of a kit's modules leave only the deck's edge to be swept.
  if (kit) {
    const edge = (left: [number, number], right: [number, number], across: number) =>
      skirted ? tiled(sweep(left, right, cap, SKIRT.repeat), across) : sweep(left, right, cap, 1)
    return [
      sweep([x, -1.7], [x, 0], wall, SKIRT.repeat),
      edge([x, 0.004], [x + dir * 0.75, 0.004], 0.75),
      edge([x + dir * 0.75, 0.004], [x + dir * 0.75, -1.74], 1.744),
    ]
  }
  return [
    sweep([x, -1.7], [x, 1.62], wall, 20),
    sweep([x - 0.075 * dir, 0.113], [x - 0.075 * dir, 0.232], ribbon, 1),
    sweep([x - 0.045 * dir, 1.47], [x - 0.045 * dir, 1.545], reflectors, 1),
    sweep([x, 1.62], [x + dir * 0.88, 1.62], cap, 1),
    sweep([x + dir * 0.88, 1.62], [x + dir * 0.88, -1.74], cap, 1),
    sweep([x - 1.93 * dir, 0.029], [x - 1.85 * dir, 0.029], ribbon, 1),
  ]
}

/**
 * One mesh per material for the strips of every road. The geometry carries a table of short
 * sections, each holding the matching stretch of all strips of one road, to be culled alone.
 */
function mergeStrips(scene: T.Scene, roads: T.Mesh[][]) {
  const materials = new Set(roads.flat().map(m => m.material as T.Material))
  for (const material of materials) {
    const positions: number[] = [],
      normals: number[] = [],
      uvs: number[] = [],
      indices: number[] = []
    const sections: [number, number][] = []
    for (const road of roads) {
      const strips = road.filter(m => m.material === material)
      if (!strips.length) continue
      const offsets = strips.map(({ geometry }) => {
        const offset = positions.length / 3
        positions.push(...geometry.attributes.position.array)
        normals.push(...geometry.attributes.normal.array)
        uvs.push(...geometry.attributes.uv.array)
        return offset
      })
      // All strips of a road share their cross sections, gaps included, though a wide one may
      // be cut into several quads across.
      const quad = (mesh: T.Mesh) => 6 * (mesh.geometry.userData.columns ?? 1)
      const length = strips[0].geometry.index!.count / quad(strips[0])
      for (let start = 0; start < length; start += 12) {
        const first = indices.length
        strips.forEach((mesh, k) => {
          const source = mesh.geometry.index!.array
          const end = Math.min(start + 12, length) * quad(mesh)
          for (let i = start * quad(mesh); i < end; i++) indices.push(source[i] + offsets[k])
        })
        sections.push([first, indices.length])
      }
      strips.forEach(mesh => mesh.geometry.dispose())
    }
    const geometry = new T.BufferGeometry()
    geometry.name = CIRCUIT_STRIP
    geometry.userData.sections = sections
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    scene.add(new T.Mesh(geometry, material))
  }
}

/** Returns the strips of the main road's rails. */
function rails(build: Build, mats: ReturnType<typeof railMaterials>) {
  const { scene, track, assets, theme, clear, openings } = build
  const width = track.route.halfWidth
  const ground = groundLevel(track)
  const guard: T.Matrix4[] = [],
    spine: T.Matrix4[] = [],
    lamps: T.Matrix4[] = []
  const arrows: T.Matrix4[][] = [[], []]
  // Furniture beside the main line must not stand in a fork that passes through it, nor
  // hang over one that dives below, where it would be left in the air by the window.
  const inFork = (at: T.Vector3) =>
    track.branches.some(b =>
      b.frames.some(g => {
        const above = at.y - g.pos.y
        const reach = b.halfWidth + (above > 2.5 ? 13 : 1.5)
        return above > -4 && above < 12 && (g.pos.x - at.x) ** 2 + (g.pos.z - at.z) ** 2 < reach ** 2
      }),
    )
  const sweeps: T.Mesh[] = []
  // Posts and boards keep back from where a rail ends, so that only its low tip is there.
  const ending = (d: number, side: number) =>
    [-9, 0, 9].some(step => inMouth(track, openings, d + step, side))
  for (const dir of [-1, 1]) {
    const x = dir * width
    const fit = (d: number, f: Frame, a: T.Vector3, b: T.Vector3) => {
      if (inMouth(track, openings, d, dir)) return void b.copy(a)
      const k = taper(track, openings, d, dir)
      if (k === 1) return
      lower(a, f, k)
      lower(b, f, k)
    }
    sweeps.push(
      ...rail(
        (left, right, mat, repeat) => strip(track, left, right, mat, repeat, 0, track.length, { fit }),
        mats,
        width,
        dir,
      ),
    )
    const count = mats.kit ? 0 : Math.ceil(track.length / 18)
    for (let i = 0; i < count; i++) {
      const at = (track.length * i) / count
      if (track.inGap(at) || ending(at, dir)) continue
      const f = track.at(at)
      if (inFork(f.point(x + dir * 1.6, 0))) continue
      guard.push(transform(f, x + dir * 0.39, 0.28, 1.05, 3.27, 0.51))
      if (i % 4 === 2) {
        const bracket = f.point(x + dir * 2.89, -0.6)
        if (
          theme.supports &&
          f.up.y > 0.75 &&
          !clear.hits(bracket.x, bracket.z, 1, bracket.y - 4, bracket.y + 3)
        ) {
          spine.push(transform(f, x + dir * 2.89, -0.6))
          const top = f.point(x + dir * 2.89, -6.1)
          if (clear.pier(top, 2.83)) guard.push(pier(top, 2.83, ground))
        }
        lamps.push(transform(f, x + dir * 0.82, 2.19, 0.143, 1.23, 0.16))
      }
      const turn = track.turn(at + 27)
      if (Math.abs(turn) > 0.0033 && Math.sign(turn) !== dir && sane(track, at, 3)) {
        const m = transform(f, x + dir * 1.76, 2.94)
        guard.push(transform(f, x + dir * 1.76, 0.89, 0.38, 3.96, 0.42))
        m.multiply(new T.Matrix4().makeRotationY(-dir * 1.065))
        arrows[dir === -1 ? 0 : 1].push(m)
      }
    }
  }
  if (mats.kit) return sweeps
  const { post } = mats
  batch(scene, new T.BoxGeometry(), post, guard)
  batch(scene, new T.BoxGeometry(), mats.ribbon, lamps)
  instance(scene, assets.model('Spine'), spine)
  arrows.forEach((items, i) => {
    const map = arrowMap('#ff5722', 3, i === 0 ? 1 : -1)
    const mat = unlit(0xffffff, 3.5, map)
    mat.alphaTest = 0.16
    batch(scene, new T.BoxGeometry(6, 1.85, 0.21), post, items)
    batch(scene, new T.PlaneGeometry(5.87, 1.73).translate(0, 0, 0.116), mat, items)
  })
  return sweeps
}

/** The stone of the rock obstacles is given grain, broken colour and a rim here. */
function dressStone(roots: T.Object3D[], theme: Theme) {
  const stones = new Set<T.MeshStandardMaterial>()
  for (const root of roots)
    root.traverse(o => {
      if (o instanceof T.Mesh && o.material.name === ROCK_STONE) stones.add(o.material)
    })
  for (const stone of stones) {
    stone.normalMap = grainNormal()
    stone.normalScale.setScalar(1.4)
    surface(stone, {
      macro: { amount: 1.6 },
      rim: { color: theme.light.rim, strength: theme.fx.rim * 1.6 },
      ...(theme.fx.sss.strength && { sss: theme.fx.sss }),
    })
  }
}

/** Alternative roads. Returns their floors. */
function forks(build: Build, road: T.Material, mats: ReturnType<typeof railMaterials>) {
  const { scene, track, theme, clear } = build
  const supports: T.Matrix4[] = []
  const ground = groundLevel(track)
  const sweeps: T.Mesh[][] = []
  const floors = track.branches.map((fork, branch) => {
    const width = fork.halfWidth
    const cut = overlap(track, branch)
    const sweep = (
      left: [number, number],
      right: [number, number],
      mat: T.Material,
      repeat: number,
      fit: (d: number, f: Frame, a: T.Vector3, b: T.Vector3) => unknown,
    ) => strip(track, left, right, mat, repeat, fork.from, fork.to, { branch, fit })
    const floor = sweep([-width, 0], [width, 0], road, 24, cut.floor)
    scene.add(floor)
    const sides = [-1, 1].flatMap(dir =>
      rail((a, b, mat, repeat) => sweep(a, b, mat, repeat, cut.rail(dir)), mats, width, dir),
    )
    const under = sweep([width, -1.7], [-width, -1.7], mats.cap, mats.skirted ? SKIRT.repeat : 4, cut.floor)
    sweeps.push([...sides, mats.skirted ? tiled(under, width * 2) : under])
    if (theme.supports)
      for (let s = 40; s < fork.length - 40; s += 38) {
        const f = track.at(fork.from + s * fork.rate, undefined, branch)
        const top = f.point(0, -2)
        if (f.up.y > 0.75 && clear.pier(top, 2.6)) supports.push(pier(top, 2.6, ground))
      }
    return floor
  })
  const steel = new T.MeshStandardMaterial({ color: 0x27303e, metalness: 0.62 })
  structure(steel, theme, ground)
  batch(scene, new T.BoxGeometry(), steel, supports)
  return { floors, sweeps }
}

/** Returns the nova cells and the materials of the pad decals. */
function markers(build: Build, skin: TrackSkin) {
  const { scene, track, assets, theme } = build
  const pads = { decal: 2.3, ring: 3.2, flare: [6, 5] as [number, number], near: 1, ...skin.pads }
  const tint: NonNullable<typeof pads.tint> = pads.tint ?? {}
  const css = (color?: number) => (color === undefined ? undefined : '#' + color.toString(16).padStart(6, '0'))
  const grid = texture(1024, 80, (c, w) => {
    c.fillStyle = '#192431'
    c.fillRect(0, 0, w, 80)
    c.fillStyle = '#fff'
    for (let i = 0; i < 32; i++) c.fillRect(i * 32, 8 + (i % 2) * 32, 32, 32)
  })
  const w = track.route.halfWidth
  scene.add(strip(track, [-w, 0.036], [w, 0.036], unlit('white', 1.25, grid), 2, -1, 1))
  const gates: T.Matrix4[] = []
  const still = new T.Scene()
  const titles = new Map<string, T.Material>()
  for (const { i, d } of skin.gantries === false ? [] : gateStations(track, theme)) {
    const f = track.at(d)
    gates.push(transform(f, 0, 0))
    const title = i === 0 ? 'VENUM' : track.route.name.toUpperCase()
    let lettering = titles.get(title)
    if (!lettering)
      titles.set(title, (lettering = unlit('white', 1.8, banner(title, i === 0 ? CORAL : CYAN))))
    const sign = plane(15.93, 2.45, lettering)
    place(sign, f, 0, 9.46).translateZ(1.402)
    still.add(sign)
  }
  instance(scene, assets.model('Gantry'), gates)
  const outline = pads.style === 'outline'
  const padMats = [padMap(true, css(tint.boost), outline), padMap(false, css(tint.nova), outline)].map(map => {
    const m = unlit(0xffffff, pads.decal, map)
    m.transparent = true
    m.userData.flat = true
    if (pads.near !== 1) fadeNear(m, pads.near)
    return m
  })
  const ring = new T.TorusGeometry(1.31, 0.115, 5, 4)
  const bright = unlit(tint.nova ?? 0xff5417, pads.ring)
  const gem = new T.OctahedronGeometry(0.62)
  const cells = new T.Scene()
  for (const pad of track.pads) {
    const boost = pad.kind === 'boost'
    if (!boost && pad.kind !== 'nova') continue
    const y = 0.067,
      size = boost ? 7 : 5
    still.add(
      strip(
        track,
        [pad.lane - 2.95, y],
        [pad.lane + 2.95, y],
        padMats[boost ? 0 : 1],
        size * 2,
        pad.at - size,
        pad.at + size,
        { branch: pad.branch },
      ),
    )
    if (!boost) {
      const f = track.at(pad.at, undefined, pad.branch)
      const holder = new T.Group()
      place(holder, f, pad.lane, 1.84)
      const stone = new T.Group()
      stone.add(new T.Mesh(gem, bright))
      holder.add(new T.Mesh(ring, bright), stone, assets.flare(tint.nova ?? CORAL, ...pads.flare))
      cells.add(holder)
    }
  }
  weld(scene, still)
  return { cells, padMats }
}

/** Dim an unlit decal near the lens, so that the pad under the ship gives it the lead. */
function fadeNear(material: T.Material, share: number) {
  patch(material, 'pad near', shader => {
    shader.uniforms.padNear = { value: share }
    shader.vertexShader =
      'varying float padAt;\n' +
      shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  padAt = -mvPosition.z;')
    shader.fragmentShader =
      'uniform float padNear;\nvarying float padAt;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'outgoingLight *= mix(padNear, 1., smoothstep(12., 40., padAt));\n#include <opaque_fragment>',
      )
  })
}

/** The procedural galleries, on worlds that have no furniture of their own. */
function galleries(build: Build) {
  for (const [from, to, roof] of build.theme.galleries) gallery(build, from, to, roof)
}

function gallery(build: Build, from: number, to: number, roof: boolean) {
  const { scene, track, theme, clear } = build
  const hoops: T.Matrix4[] = [],
    strips: T.Matrix4[] = []
  const side = track.route.halfWidth + 1.76
  const deck = new T.MeshStandardMaterial({
    color: 0x223041,
    metalness: 0.58,
    roughness: 0.45,
    side: T.DoubleSide,
  })
  surface(deck, { fill: theme.fx.fill })
  const edge = unlit(theme.accent.edge, 2.4)
  const a = from * track.length,
    b = to * track.length
  let whole = true
  for (let d = a; d < b; d += 11) {
    const f = track.at(d)
    // Only the newer circuits stack roads closely enough for a hoop to reach the next one.
    const stacked =
      track.route.oneWay &&
      clear.hits(f.pos.x, f.pos.z, side + 2 - track.route.halfWidth, f.pos.y + 5, f.pos.y + 20)
    if (!sane(track, d, 8) || stacked) {
      whole = false
      continue
    }
    hoops.push(transform(f, 0, 13.17, side * 2 + 1.81, 1.04, 1.14))
    strips.push(transform(f, 0, 12.55, 12, 0.14, 0.62))
    for (const sign of [-1, 1]) {
      const x = side * sign
      hoops.push(transform(f, x, 5.42, 1.82, 16.49, 1.15))
      strips.push(transform(f, x - sign, 6.4, 0.36, 8.89, 0.44))
      hoops.push(
        transform(f, x * 0.85, 10.77)
          .multiply(new T.Matrix4().makeRotationZ(sign * Math.PI * 0.25))
          .scale(new T.Vector3(1.6, 7.23, 1.13)),
      )
    }
  }
  if (roof && whole) scene.add(strip(track, [-side, 14], [side, 14], deck, 1, a, b))
  batch(scene, new T.BoxGeometry(), deck, hoops)
  batch(scene, new T.BoxGeometry(), edge, strips)
}

export class Circuit {
  floor: T.Mesh
  /** The main road and every fork: they share the wet road material. */
  floors: T.Mesh[]
  reflection: RoadReflection
  cells: T.Scene
  /** Animated props, held off stage to be drawn instanced. */
  rigs: T.Scene[]
  /** What a world's own models do that the simulation does not: warnings for its test. */
  notes: string[]
  private features: ReturnType<typeof features>['animate']
  /** Shows or hides the pads and pickups, where the skin keeps them out of the cinematic. */
  private staged: (shown: boolean) => void
  private skin: TrackSkin

  constructor(scene: T.Scene, track: Track, assets: Assets) {
    const module = worldFor(track.world)
    const { theme } = module
    const skin = (this.skin = module.track ?? {})
    const tier = { name: assets.tier ?? 'high', live: env.tier }
    const build = { scene, track, assets, theme, tier, clear: new Clearance(track), openings: mouths(track) }
    const width = track.route.halfWidth
    const road = new T.MeshStandardMaterial({
      map: roadMap(theme.road.color),
      roughness: theme.road.roughness,
      metalness: theme.road.metalness,
      normalMap: asphaltDetail(assets.normal, 2),
      roughnessMap: asphaltDetail(assets.roughness, 2),
      normalScale: new T.Vector2(0.36, 0.36),
    })
    const deck = skin.road?.(road, build)
    this.floor = strip(track, [-width, 0], [width, 0], road, 24)
    this.reflection = new RoadReflection(road, theme.road.mirror, theme.fx.wet, theme.road.streak)
    const { fill, caustic } = theme.fx
    surface(road, {
      road: { width: width * 2, ...theme.fx.road },
      ...(deck && { deck: { ...deck, gutter: theme.road.gutter } }),
      ...(theme.light.rimDeck !== undefined && { rimShare: theme.light.rimDeck }),
      ...(theme.road.probeBlur !== undefined && { probeBlur: theme.road.probeBlur }),
      fill,
      ...(caustic.edge && { caustic: { ...caustic, edge: true, floor: 0 } }),
    })
    scene.add(this.floor)
    const mats = railMaterials(build, skin, groundLevel(track))
    const main = rails(build, mats)
    // Loops and jumps show the underside of the deck.
    if (track.route.oneWay || skin.underside) {
      const under = strip(track, [width, -1.7], [-width, -1.7], mats.cap, mats.skirted ? SKIRT.repeat : 4)
      main.push(mats.skirted ? tiled(under, width * 2) : under)
    }
    const { floors, sweeps } = forks(build, road, mats)
    mergeStrips(scene, [main, ...sweeps])
    this.floors = [this.floor, ...floors]
    const { cells, padMats } = markers(build, skin)
    this.cells = cells
    ;(skin.furniture ?? galleries)(build)
    const { animate, rig, props, notes } = features(build, skin)
    this.features = animate
    this.staged = shown => {
      cells.visible = shown
      for (const o of props) o.visible = shown
      for (const m of padMats) m.visible = shown
    }
    this.notes = notes
    this.rigs = [rig, this.cells]
    dressStone([scene, rig], theme)
  }

  animate(t: number, race?: Race, cinematic = false) {
    if (this.skin.pads?.cinematic === false) this.staged(!cinematic)
    for (const cell of this.cells.children) {
      cell.children[1].rotation.y = t * 2.3
      cell.children[1].position.y = Math.sin(t * 3) * 0.17
    }
    this.features(t, race)
  }
}
