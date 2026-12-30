/* Everything a route lays on the road: jumps, fork signs, obstacles, zones and pickups. */
import * as T from 'three'
import { NOSE, type Track } from '../race/track.ts'
import type { Race } from '../race/race.ts'
import { clamp, randomSource, wrap } from '../util.ts'
import { Assets, place, plane, unlit } from './assets.ts'
import {
  arrowMap,
  banner,
  chevronMap,
  CORAL,
  crossMap,
  curtainMap,
  hazardMap,
  POWER_ICONS,
  powerMap,
  puddleMap,
} from './surfaces.ts'
import { strip } from './strip.ts'
import { weld } from './instances.ts'
import { slickMaterial } from './reflection.ts'
import { sane } from './layout.ts'
import type { Build, MarkingPart, TrackSkin } from './worlds/types.ts'

type Animate = (t: number, race?: Race) => void
/** The material of the rock obstacles, which the circuit dresses in the world's stone. */
export const ROCK_STONE = 'rock obstacle'

/** Decals lying on the deck are left out of its reflection. */
const onDeck = <M extends T.Material>(material: M) => {
  material.userData.flat = true
  return material
}

function glowing(map: T.Texture, brightness: number, additive = false) {
  const m = unlit(0xffffff, brightness, map)
  m.transparent = true
  m.depthWrite = false
  m.side = T.DoubleSide
  if (additive) m.blending = T.AdditiveBlending
  return m
}

const unit = new T.BoxGeometry()
function box(material: T.Material, w: number, h: number, d: number, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(unit, material)
  mesh.scale.set(w, h, d)
  mesh.position.set(x, y, z)
  return mesh
}

/** A group standing on the road at (d, lane), its -Z axis along the direction of travel. */
function anchor(scene: T.Scene, track: Track, d: number, lane: number, branch: number, height = 0) {
  const group = new T.Group()
  place(group, track.at(d, undefined, branch), lane, height)
  scene.add(group)
  return group
}

const roadWidth = (track: Track, branch: number) =>
  branch < 0 ? track.route.halfWidth : track.branches[branch].halfWidth

/** Each byte of a colour at `share` of its value, as it would be painted. */
const deep = (color: number, share: number) =>
  [16, 8, 0].reduce((out, shift) => out | (Math.round(((color >> shift) & 255) * share) << shift), 0)

/** A world's colours and last say over the markings. */
function markings(build: Build, skin: TrackSkin) {
  const spec = skin.markings ?? {}
  return {
    spec,
    css: (color: number | undefined, own: string) =>
      color === undefined ? own : '#' + color.toString(16).padStart(6, '0'),
    paint<M extends T.Material>(part: MarkingPart, material: M) {
      const own = (spec.material?.(material, part, build) || material) as M
      if (material.userData.flat) onDeck(own)
      return own
    },
  }
}
type Marks = ReturnType<typeof markings>

/** Fade a strip `length` metres long out over the last `over` of them, by its vertices' alpha. */
function fadeToward(mesh: T.Mesh, length: number, over: number) {
  const uv = mesh.geometry.getAttribute('uv')
  let last = 0
  for (let i = 0; i < uv.count; i++) last = Math.max(last, uv.getY(i))
  const colors = new Float32Array(uv.count * 4).fill(1)
  for (let i = 0; i < uv.count; i++) colors[i * 4 + 3] = clamp(((1 - uv.getY(i) / last) * length) / over, 0, 1)
  mesh.geometry.setAttribute('color', new T.BufferAttribute(colors, 4))
  ;(mesh.material as T.MeshBasicMaterial).vertexColors = true
}

/** A world's module for a structure, `across` wide of the one it was modelled for. */
function fitted(assets: Assets, name: string, across = 1) {
  const own = assets.model(name).clone()
  own.scale.x = across
  return own
}
/** Half the road, and the posts' stand beyond it, that the gantry and lip modules are modelled for. */
const MODELLED = 13.3

function jumps(scene: T.Scene, track: Track, assets: Assets, { spec, css, paint }: Marks): Animate {
  if (!track.gaps.length) return () => {}
  const red = spec.warn ?? 0xff2a14,
    second = spec.caution ?? 0xffb012,
    clearing = spec.free ?? 0x3fe8ff
  const metal = paint(
    'steel',
    new T.MeshStandardMaterial({ color: spec.steel ?? 0x39414e, metalness: 0.7, roughness: 0.4 }),
  )
  const { color: stripe = spec.hazard, brightness = 1.5, depth = 1.7, height = 0.34, bar = 1 } = spec.lip ?? {}
  const withModule = spec.lip?.withModule
  const { shown = true, back = 46, brightness: board_ = 1.9 } = spec.gantry ?? {}
  const fade = spec.chevronFade ?? 0
  const hazard = paint('hazard', unlit(0xffffff, brightness, hazardMap(css(stripe, '#ffb31f'))))
  const free = paint('free', unlit(clearing, 2.3))
  const warn = paint('warn', unlit(red, 3))
  const amber = paint('caution', unlit(second, 2.4))
  const chevrons = {
    warn: paint('chevron-boost', onDeck(glowing(chevronMap(css(spec.boost, '#ffa012')), 2.4))),
    free: paint('chevron-free', onDeck(glowing(chevronMap(css(spec.free, '#3fe8ff')), 1.6))),
  }
  const sign = paint('banner-boost', unlit('white', board_, banner('BOOST', css(spec.boost, CORAL))))
  for (const gap of track.gaps) {
    const { branch } = gap
    const w = roadWidth(track, branch)
    const hard = gap.need > 0
    for (const [d, dir] of [
      [gap.from, -1],
      [gap.to, 1],
    ]) {
      const lip = anchor(scene, track, d, 0, branch)
      /** The lit bar along the edge, and its fellow under the deck. */
      const bars = () => {
        if (!bar) return
        lip.add(box(hard ? warn : free, w * 2 + 1.6, 0.16 * bar, 0.3 * bar, 0, 0.2, -dir * 0.12))
        lip.add(box(hard ? warn : free, w * 2, 0.14 * bar, 0.14 * bar, 0, -1.55, 0))
      }
      if (spec.modules?.lip) {
        const own = fitted(assets, spec.modules.lip, (w * 2 + 1.6) / (MODELLED * 2))
        if (dir > 0) own.rotation.y = Math.PI
        lip.add(own)
        if (withModule) bars()
        continue
      }
      // A shallow ramp lip and a lit edge, on the solid side of the break.
      const slab = box(hard ? hazard : metal, w * 2, height, depth, 0, 0.02, -dir * (depth / 2 + 0.05))
      slab.rotation.x = dir * 0.12
      lip.add(slab)
      bars()
      for (const side of [-1, 1]) {
        lip.add(box(metal, 0.5, 4.2, 0.5, side * (w + 0.5), 0.4, 0))
        lip.add(box(hard ? warn : free, 0.62, 0.62, 0.62, side * (w + 0.5), 2.75, 0))
        const flare = assets.flare(hard ? (spec.warn ?? 0xff3318) : clearing, 3.6)
        flare.position.set(side * (w + 0.5), 2.75, 0)
        lip.add(flare)
      }
    }
    const lead = hard ? 72 : 30
    const half = w * (hard ? 0.62 : 0.4)
    const run = strip(
      track,
      [-half, 0.075],
      [half, 0.075],
      chevrons[hard ? 'warn' : 'free'],
      9,
      gap.from - lead,
      gap.from - 3,
      { branch },
    )
    if (fade) fadeToward(run, lead - 3, fade)
    scene.add(run)
    if (!hard) continue
    for (let k = 0; k < 11; k++) {
      const start = gap.from - 110 + k * 10
      for (const side of [-1, 1])
        scene.add(
          strip(
            track,
            [side * (w - 0.6), 0.09],
            [side * (w - 0.25), 0.09],
            k % 2 ? amber : warn,
            10,
            start,
            start + 7,
            { branch },
          ),
        )
    }
    if (!shown || !sane(track, gap.from - back, 4)) continue
    const gantry = anchor(scene, track, gap.from - back, 0, branch)
    const board = plane(Math.min(14, w * 1.5), 2.2, sign)
    board.position.set(0, 8.6, 0.3)
    gantry.add(board)
    if (spec.modules?.boostGantry) {
      gantry.add(fitted(assets, spec.modules.boostGantry, (w + 1.3) / MODELLED))
      continue
    }
    gantry.add(box(metal, w * 2 + 2.6, 0.45, 0.45, 0, 10, 0))
    for (const side of [-1, 1]) {
      gantry.add(box(metal, 0.55, 10.2, 0.55, side * (w + 1.3), 4.9, 0))
      gantry.add(box(warn, 0.2, 6, 0.6, side * (w + 1.3), 5.2, 0.05))
    }
  }
  return t => {
    // Alternate the two warning colours, like a runway.
    const beat = Math.sin(t * 9) > 0
    warn.color?.set(red).multiplyScalar(beat ? 3.4 : 1.2)
    amber.color?.set(second).multiplyScalar(beat ? 1 : 2.8)
  }
}

/** A low wedge: `front` wide and high where it meets the driver, `back` further on, along -Z. */
function wedge(length: number, front: [number, number], back: [number, number]) {
  const geo = new T.BoxGeometry()
  const at = geo.getAttribute('position')
  for (let i = 0; i < at.count; i++) {
    const far = at.getZ(i) < 0
    const [w, h] = far ? back : front
    at.setXYZ(i, at.getX(i) * w, at.getY(i) < 0 ? -0.1 : h, far ? -length : 0)
  }
  geo.computeVertexNormals()
  return geo
}

/**
 * The markings of an open fork: a dashed line and arrows on the approach, then a dashed line along
 * the main edge for as long as it may be crossed, with arrows in the lanes that open beyond it.
 */
function paintFork(scene: T.Scene, track: Track, branch: number, { spec, css, paint }: Marks) {
  const fork = track.branches[branch]
  const { side, from, split, halfWidth } = fork
  const w = track.route.halfWidth
  const line = css(spec.gore, '#fff')
  const white = paint('gore', onDeck(glowing(hazardMap(line, line), 0.9)))
  const arrows = paint('arrow', onDeck(glowing(chevronMap(css(spec.alt, '#35f0ff')), 1.7)))
  /** How far into the main road the exit lane reaches. */
  const lane = Math.min(halfWidth, w * 0.6)
  const dashes = (x: number, a: number, b: number) => {
    for (let d = a; d < b - 4; d += 8)
      scene.add(strip(track, [x - 0.2, 0.05], [x + 0.2, 0.05], white, 4, d, d + 4))
  }
  dashes(side * (w - lane), from - 72, from)
  dashes(side * (w - 0.3), from, split)
  const arrow = (x: number, at: number, on = -1) =>
    scene.add(strip(track, [x - 1.5, 0.06], [x + 1.5, 0.06], arrows, 9, at, at + 9, { branch: on }))
  for (const back of [60, 38, 16]) arrow(side * (w - lane / 2), from - back)
  // Once the wedge is wide enough to hold them, down the middle of the road being offered.
  for (let at = from + 16; at < split - 6; at += 24)
    if (track.offset(fork, at) * side > w) arrow(0, at, branch)
}

/** Secret forks get no signs: only the opening in the rail and the cushion on the divider. */
function signposts(scene: T.Scene, track: Track, assets: Assets, marks: Marks) {
  const { spec, css, paint } = marks
  const metal = paint(
    'steel',
    new T.MeshStandardMaterial({ color: spec.steel ?? 0x27303e, metalness: 0.62, roughness: 0.46 }),
  )
  const lit = paint('alt', unlit(spec.alt ?? 0x35f0ff, 2.4))
  const amber = paint('caution', unlit(spec.caution ?? 0xffb012, 2.6))
  const stripes = paint('cushion', unlit(0xffffff, 1.5, hazardMap(css(spec.hazard, '#ffc21f'))))
  // No wider than the gap that opens between the two rails along its length.
  const cushion = wedge(6, [0.5, 0.3], [1.5, 1.15])
  for (const [branch, fork] of track.branches.entries()) {
    const { side } = fork
    const w = track.route.halfWidth
    // The nose where the two roads part, between their rails.
    const crash = anchor(scene, track, fork.split - 0.5, side * (w + NOSE / 2 + 0.3), -1)
    crash.add(new T.Mesh(cushion, stripes))
    crash.add(box(amber, 0.55, 0.16, 0.25, 0, 0.36, -0.1), box(amber, 1.55, 0.14, 0.3, 0, 1.22, -5.9))
    if (fork.secret) continue
    paintFork(scene, track, branch, marks)
    const arrows = paint('sign-arrow', glowing(arrowMap(css(spec.alt, '#35f0ff'), 3, side), 2.6))
    const title = banner(side > 0 ? 'ALT ROUTE ›' : '‹ ALT ROUTE', css(spec.alt, CYAN_TEXT))
    const sign = paint('banner-alt', unlit('white', 1.8, title))
    for (const back of [78, 46]) {
      if (!sane(track, fork.from - back, 2)) continue
      const post = anchor(scene, track, fork.from - back, side * (w + 4.4), -1)
      const board = plane(5.6, 1.9, arrows)
      board.position.set(0, 3.6, 0.14)
      if (spec.modules?.board) post.add(fitted(assets, spec.modules.board), board)
      else post.add(box(metal, 6, 2.2, 0.2, 0, 3.6, 0), box(metal, 0.36, 5, 0.36, 0, 0.6, -0.1), board)
    }
    if (sane(track, fork.from - 18, 2)) {
      const gantry = anchor(scene, track, fork.from - 18, 0, -1)
      const board = plane(Math.min(14.5, w * 1.35), 2.3, sign)
      board.position.set(side * w * 0.46, 8.9, 0.3)
      gantry.add(board)
      if (spec.modules?.altGantry) {
        gantry.add(fitted(assets, spec.modules.altGantry, (w + 1.3) / MODELLED))
        continue
      }
      gantry.add(box(metal, w * 2 + 2.6, 0.45, 0.45, 0, 10.4, 0))
      for (const s of [-1, 1]) gantry.add(box(metal, 0.55, 10.6, 0.55, s * (w + 1.3), 5, 0))
      gantry.add(box(lit, w, 0.16, 0.5, side * w * 0.5, 10.05, 0.05))
    }
  }
}
const CYAN_TEXT = '#08edff'

function rockGeometry() {
  const random = randomSource(91)
  const geo = new T.IcosahedronGeometry(1, 1)
  const at = geo.getAttribute('position')
  const jitter = new Map<string, number>()
  for (let i = 0; i < at.count; i++) {
    const key = [at.getX(i), at.getY(i), at.getZ(i)].map(v => v.toFixed(3)).join()
    if (!jitter.has(key)) jitter.set(key, 0.72 + random() * 0.38)
    const s = jitter.get(key)!
    at.setXYZ(i, at.getX(i) * s, at.getY(i) * s, at.getZ(i) * s)
  }
  geo.computeVertexNormals()
  return geo
}

/** Half the width of a model's solid parts, of a radius of 1 and as drawn. */
function reach(model: T.Object3D) {
  model.updateMatrixWorld(true)
  const box = new T.Box3()
  model.traverse(o => o instanceof T.Mesh && box.expandByObject(o))
  return box.isEmpty() ? 0 : Math.max(-box.min.x, box.max.x) * 1.08
}

/** A lit shell just outside each mesh: seen from the front it is only its rim. */
function outlined(model: T.Object3D, material: T.Material, shells: Map<T.BufferGeometry, T.BufferGeometry>) {
  const meshes: T.Mesh[] = []
  model.traverse(o => o instanceof T.Mesh && meshes.push(o))
  for (const m of meshes) {
    let shell = shells.get(m.geometry)
    if (!shell) {
      m.geometry.computeBoundingBox()
      const size = m.geometry.boundingBox!.getSize(new T.Vector3())
      const centre = m.geometry.boundingBox!.getCenter(new T.Vector3())
      // Nine centimetres of rim at a radius of one metre, whatever the part's own size.
      const grown = (length: number, scale: number) => 1 + 0.18 / Math.max(0.2, length * scale)
      shell = m.geometry
        .clone()
        .translate(-centre.x, -centre.y, -centre.z)
        .scale(grown(size.x, m.scale.x), grown(size.y, m.scale.y), grown(size.z, m.scale.z))
        .translate(centre.x, centre.y, centre.z)
      shell.userData = {}
      shells.set(m.geometry, shell)
    }
    const rim = new T.Mesh(shell, material)
    rim.position.copy(m.position)
    rim.quaternion.copy(m.quaternion)
    rim.scale.copy(m.scale)
    m.parent!.add(rim)
  }
}

/**
 * One model per obstacle kind, built at radius 1: the world's own where its skin names one.
 * Anything unknown gets a striped canister.
 */
function obstacles(rig: T.Scene, still: T.Scene, build: Build, skin: TrackSkin, notes: Set<string>): Animate {
  const { track, assets, theme } = build
  if (!track.obstacles.length) return () => {}
  const stripes = hazardMap('#ffb31f')
  const hazard = new T.MeshStandardMaterial({
    map: stripes,
    emissiveMap: stripes,
    emissive: 0xffffff,
    emissiveIntensity: 0.75,
    metalness: 0.3,
    roughness: 0.5,
  })
  const metal = new T.MeshStandardMaterial({ color: 0x3a4250, metalness: 0.75, roughness: 0.38 })
  const stone = new T.MeshStandardMaterial({
    color: theme.rock.top,
    flatShading: true,
    roughness: 0.85,
    emissive: 0xff5a14,
    emissiveIntensity: 0.12,
  })
  stone.name = ROCK_STONE
  const red = unlit(0xff2a14, 3.2)
  const amber = unlit(0xffb012, 2.2)
  // Strobes and their halos share one material each, so that a single write blinks them all.
  const strobe = unlit(0xff2a14, 6)
  const halo = assets.flare(0xff2a14, 1).material
  const beacon = (size: number, y: number) => {
    const sprite = new T.Sprite(halo)
    sprite.scale.setScalar(size)
    sprite.position.y = y
    return sprite
  }
  const marker = onDeck(glowing(curtainMap('#ffa012'), 1.4, true))
  const column = new T.CylinderGeometry(0.5, 0.8, 1, 6)
  const drum = new T.CylinderGeometry(0.85, 0.85, 1, 14)
  const orb = new T.SphereGeometry(1, 16, 10)
  const rock = rockGeometry()
  const hull = new T.OctahedronGeometry(1)
  const hoop = new T.TorusGeometry(1.08, 0.08, 6, 24)
  const footprint = new T.RingGeometry(0.98, 1.2, 28).rotateX(-Math.PI / 2)
  const mesh = (geo: T.BufferGeometry, mat: T.Material, x: number, y: number, z: number, s = x, py = 0) => {
    const m = new T.Mesh(geo, mat)
    m.scale.set(x, y, z ?? s)
    m.position.y = py
    return m
  }
  type Shown = { beacon: boolean; collar: boolean }
  /** A part that only one of the switches draws. */
  const part = (g: T.Group, wanted: boolean, ...parts: T.Object3D[]) => wanted && g.add(...parts)
  const models: Record<string, (g: T.Group, shown: Shown) => void> = {
    pylon(g, { beacon: lamp, collar }) {
      g.add(mesh(column, hazard, 1, 3.8, 1, 1, 1.9), mesh(column, metal, 1.3, 0.35, 1.3, 1.3, 0.18))
      part(g, lamp, mesh(orb, strobe, 0.42, 0.42, 0.42, 0.42, 4.05), beacon(3.6, 4.05))
      // Lit collars carry the silhouette at distance.
      part(g, collar, mesh(drum, amber, 0.86, 0.14, 0.86, 0.86, 1.5), mesh(drum, amber, 0.72, 0.14, 0.72, 0.72, 2.75))
    },
    rock(g, { collar }) {
      g.add(mesh(rock, stone, 1.05, 1.5, 1.05, 1.05, 1))
      // A striped collar so that it reads against dark ground.
      part(g, collar, mesh(drum, hazard, 1.14, 0.42, 1.14, 1.14, 0.26), mesh(orb, amber, 0.2, 0.2, 0.2, 0.2, 2.55))
    },
    barrier(g, { collar }) {
      g.add(box(hazard, 2, 1.35, 0.55, 0, 0.8, 0))
      part(g, collar, box(amber, 2.05, 0.12, 0.62, 0, 1.55, 0))
      for (const s of [-1, 1]) {
        g.add(box(metal, 0.22, 2.1, 0.75, s * 1.02, 1.05, 0), box(red, 0.28, 0.28, 0.8, s * 1.02, 2.2, 0))
      }
    },
    drone(g, { beacon: lamp, collar }) {
      const body = new T.Group()
      body.position.y = 1.7
      const band = mesh(hoop, hazard, 1.1, 1.1, 2.6)
      band.rotation.x = Math.PI / 2
      body.add(mesh(hull, metal, 1.05, 1, 1.05))
      part(body, collar, band)
      body.add(mesh(orb, red, 0.46, 0.46, 0.46), box(amber, 2.9, 0.14, 0.14))
      for (const x of [-1.45, 1.45]) body.add(box(red, 0.34, 0.34, 0.34, x))
      body.add(box(metal, 0.12, 1, 0.12, 0, 1.2, 0), mesh(orb, strobe, 0.24, 0.24, 0.24, 0.24, 1.75))
      part(body, lamp, beacon(5.4, 0), beacon(2.6, 1.75))
      g.add(body)
    },
    other(g, { collar }) {
      g.add(mesh(drum, hazard, 1, 2.2, 1, 1, 1.15))
      part(g, collar, mesh(orb, red, 0.45, 0.45, 0.45, 0.45, 2.45))
    },
  }
  const rims = new Map<number, T.Material>()
  const rings = new Map<number, T.Material>()
  const shells = new Map<T.BufferGeometry, T.BufferGeometry>()
  const moving: { group: T.Group; o: Track['obstacles'][number] }[] = []
  for (const o of track.obstacles) {
    const moves = !!o.sway || o.kind === 'drone'
    const group = anchor(moves ? rig : still, track, o.at, o.lane, o.branch)
    const model = new T.Group()
    const known = Object.hasOwn(models, o.kind)
    const own = skin.obstacles?.[o.kind] ?? (known ? undefined : skin.obstacles?.other)
    const marks = skin.obstacleMarks?.[o.kind] ?? {}
    if (own === undefined)
      (known ? models[o.kind] : models.other)(model, { beacon: marks.beacon ?? true, collar: marks.collar ?? true })
    else {
      if (typeof own === 'string') model.add(assets.model(own).clone())
      else own(model, o, build)
      const size = reach(model)
      if (Math.abs(size - 1) > 0.15) notes.add(`${o.kind} obstacle is drawn ${size.toFixed(2)} of its collision radius`)
      const top = new T.Box3().setFromObject(model).max.y
      if (marks.collar) model.add(mesh(drum, hazard, 1.04, 0.3, 1.04, 1.04, 0.24))
      if (marks.beacon) model.add(mesh(orb, strobe, 0.24, 0.24, 0.24, 0.24, top + 0.3), beacon(3.2, top + 0.3))
    }
    if (marks.outline !== undefined) {
      let rim = rims.get(marks.outline)
      if (!rim) {
        rim = unlit(marks.outline, 2.2)
        rim.side = T.BackSide
        rims.set(marks.outline, rim)
      }
      outlined(model, rim, shells)
    }
    // Drawn a little larger than they collide, to read sooner.
    model.scale.setScalar(o.radius * 1.08)
    let paint: T.Material = marker
    if (marks.ring !== undefined) {
      const made = rings.get(marks.ring) ?? onDeck(glowing(curtainMap('#' + marks.ring.toString(16).padStart(6, '0')), 1.4, true))
      rings.set(marks.ring, (paint = made))
    }
    const ring = new T.Mesh(footprint, paint)
    ring.position.y = 0.09 / o.radius
    model.add(ring)
    group.add(model)
    // Anything that moves is drawn from the rig, and stays out of the cached shadow atlas.
    if (moves) moving.push({ group, o })
  }
  const frame = track.at(0)
  return (t, race) => {
    const flash = Math.sin(t * 7) > 0.2 ? 1 : 0.3
    strobe.color.set(0xff2a14).multiplyScalar(2 + 7 * flash)
    halo.color.set(0xff2a14).multiplyScalar(0.8 + 2.4 * flash)
    for (const { group, o } of moving) {
      track.at(o.at, frame, o.branch).point(track.obstacleLane(o, race?.time ?? t), 0, group.position)
      const body = o.kind === 'drone' && group.children[0].children[0]
      if (body) body.rotation.y = t * 2.6
    }
  }
}

function zones(scene: T.Scene, build: Build, skin: TrackSkin, { spec, css, paint }: Marks): Animate {
  const { track, theme } = build
  const motes: {
    points: T.Points<T.BufferGeometry>
    base: Float32Array
    up: Float32Array
    at: number
  }[] = []
  const random = randomSource(233)
  let cross: T.Material, curtain: T.Material, wet: T.MeshStandardMaterial | undefined
  let mark: T.MeshBasicMaterial | undefined, sheen: T.MeshStandardMaterial | undefined
  const green = paint('repair-edge', unlit(spec.repair ?? 0x35ffb0, 2.4))
  green.side = T.DoubleSide
  const curtained = spec.repair === undefined ? undefined : new T.Color(spec.repair).multiplyScalar(0.34).getHex()
  // The floor under the crosses: the repair colour, deep and see-through.
  const backing = spec.repair === undefined ? undefined : css(deep(spec.repair, 0.23), '') + '9c'
  for (const zone of track.zones) {
    const { branch, from, to } = zone
    const w = roadWidth(track, branch) - 0.12
    const lane0 = Math.max(-w, zone.lane0),
      lane1 = Math.min(w, zone.lane1)
    if (zone.kind === 'slick') {
      const fresh = !wet
      wet ??= slickMaterial(
        new T.MeshStandardMaterial({
          color: theme.accent.slick,
          alphaMap: puddleMap(),
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          roughness: 0.04,
          metalness: 0.85,
          envMapIntensity: 2.6,
        }),
      )
      // With no mirror the sheet is all but invisible: give it an oily glow and a moving border.
      if (fresh) {
        if (!theme.road.mirror) {
          wet.emissive.set(theme.accent.ribbon)
          wet.emissiveMap = wet.alphaMap
          wet.emissiveIntensity = 0.1
          // A world's own sheet keeps the glow it was given.
          if (!skin.slick?.material) sheen = wet
        }
        skin.slick?.material?.(wet, build)
      }
      scene.add(strip(track, [lane0, 0.045], [lane1, 0.045], wet, 30, from, to, { branch }))
      if (theme.road.mirror && !skin.slick?.border) continue
      if (!mark) {
        const dashes = hazardMap('#fff', '#000')
        mark = onDeck(glowing(dashes, 1, true))
        ;(mark as T.MeshBasicMaterial).color.set(theme.accent.ribbon).multiplyScalar(2.4)
      }
      for (const lane of [lane0 + 0.2, lane1 - 0.2])
        scene.add(strip(track, [lane - 0.2, 0.065], [lane + 0.2, 0.065], mark, 3, from, to, { branch }))
      for (const d of [from, to - 0.9])
        scene.add(strip(track, [lane0, 0.07], [lane1, 0.07], mark, 0.9, d, d + 0.9, { branch }))
      continue
    }
    cross ??= paint('repair-cross', onDeck(glowing(crossMap(css(spec.repair, '#35ffb0'), backing), 1.5)))
    curtain ??= paint('repair-curtain', glowing(curtainMap(css(curtained, '#1c9c70')), 0.9, true))
    scene.add(strip(track, [lane0, 0.05], [lane1, 0.05], cross, 10, from, to, { branch }))
    for (const lane of [lane0, lane1]) {
      scene.add(strip(track, [lane - 0.14, 0.1], [lane + 0.14, 0.1], green, 4, from, to, { branch }))
      scene.add(strip(track, [lane, 0.1], [lane, 1.5], curtain, 4, from, to, { branch }))
    }
    // Entry and exit markers: a lit cross over the middle of the lane.
    for (const d of [from, to]) {
      const mark = anchor(scene, track, d, (lane0 + lane1) / 2, branch)
      mark.add(box(green, 0.7, 2.4, 0.2, 0, 6.2, 0), box(green, 2.4, 0.7, 0.2, 0, 6.2, 0))
    }
    const count = Math.min(220, Math.round((to - from) * 1.6))
    const base = new Float32Array(count * 3),
      up = new Float32Array(count * 3)
    const frame = track.at(from, undefined, branch)
    for (let i = 0; i < count; i++) {
      track.at(from + random() * (to - from), frame, branch)
      frame.point(lane0 + random() * (lane1 - lane0), 0, new T.Vector3()).toArray(base, i * 3)
      frame.up.toArray(up, i * 3)
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(base.slice(), 3).setUsage(T.DynamicDrawUsage))
    const points = new T.Points(
      geo,
      paint(
        'repair-mote',
        new T.PointsMaterial({
          color: spec.repair ?? 0x6dffc6,
          size: 0.19,
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      ),
    )
    scene.add(points)
    geo.computeBoundingSphere()
    geo.boundingSphere!.radius += 4
    motes.push({ points, base, up, at: (from + to) / 2 })
  }
  return (t, race) => {
    if (mark) mark.map!.offset.y = -t * 0.9
    if (sheen) sheen.emissiveIntensity = 0.09 + 0.05 * Math.sin(t * 3.1)
    for (const { points, base, up, at: middle } of motes) {
      if (race && Math.abs(track.gap(race.player.distance, middle)) > 500) continue
      const at = points.geometry.getAttribute('position')
      for (let i = 0; i < at.count; i++) {
        const rise = wrap(t * 1.4 + i * 0.618, 3)
        at.setXYZ(
          i,
          base[i * 3] + up[i * 3] * rise,
          base[i * 3 + 1] + up[i * 3 + 1] * rise,
          base[i * 3 + 2] + up[i * 3 + 2] * rise,
        )
      }
      at.needsUpdate = true
    }
  }
}

/** Power pads show what they will grant. Credit pads are spinning coins. */
function pickups(rig: T.Scene, scene: T.Scene, build: Build, skin: TrackSkin, props: T.Object3D[]): Animate {
  const { track, assets } = build
  const tint = skin.pads?.tint ?? {}
  const pickup = skin.pads?.pickup ?? {}
  const own = pickup.color === undefined ? undefined : '#' + pickup.color.toString(16).padStart(6, '0')
  /** Across the badge of a power pad. A larger one is raised, to keep its foot where it was. */
  const across = 2.7 * (pickup.scale ?? 1)
  const hover = 2 + Math.max(0, across - 2.7) / 2
  type Ring = { index: number; ring: T.Mesh; lit: T.Material }
  const powers: (Ring & { icons: T.Sprite[] })[] = []
  const coins: (Ring & { coin: T.Object3D; glow: T.Sprite })[] = []
  // Race time at which the player last took each pad. The sim keeps no such state.
  const taken = new Float32Array(track.pads.length).fill(-1e9)
  const dim = unlit(0x38465a)
  let badges: T.SpriteMaterial[] | undefined
  const rings = new Map<number, T.Material>()
  let gold: T.Material, stamp: T.Material
  const hex = new T.RingGeometry(1.7, 2.15, 6).rotateX(-Math.PI / 2)
  const disc = new T.CylinderGeometry(1, 1, 0.2, 22).rotateX(Math.PI / 2)
  const chip = new T.CylinderGeometry(0.62, 0.62, 0.3, 4).rotateX(Math.PI / 2)
  for (const [index, pad] of track.pads.entries()) {
    if (pad.kind !== 'power' && pad.kind !== 'credit') continue
    const group = anchor(rig, track, pad.at, pad.lane, pad.branch)
    props.push(group)
    const color = tint[pad.kind] ?? 0xd8ecff
    let lit = rings.get(color)
    if (!lit) rings.set(color, (lit = unlit(color, 1.7)))
    const ring = new T.Mesh(hex, lit)
    ring.userData.materials = [lit, dim]
    ring.position.y = 0.09
    group.add(ring)
    if (pad.kind === 'credit') {
      gold ??= new T.MeshStandardMaterial({
        color: 0xffc22e,
        metalness: 0.9,
        roughness: 0.24,
        emissive: 0xa86a00,
        emissiveIntensity: 0.9,
      })
      const coin = new T.Group()
      coin.position.y = 1.7
      coin.add(new T.Mesh(disc, gold), new T.Mesh(chip, (stamp ??= unlit(0xfff0b0, 1.8))))
      const glow = assets.flare(tint.credit ?? 0xffb52a, 3.6, 3.6, 0.7)
      glow.position.y = 1.7
      group.add(coin, glow)
      coins.push({ index, coin, glow, ring, lit })
      continue
    }
    badges ??= POWER_ICONS.map(
      ([kind, color]) =>
        new T.SpriteMaterial({ map: powerMap(kind, own ?? color), transparent: true, depthWrite: false }),
    )
    // The icons are sprites of their own maps, so they stay in the scene.
    const sign = anchor(scene, track, pad.at, pad.lane, pad.branch)
    props.push(sign)
    const icons = badges.map(material => {
      const sprite = new T.Sprite(material)
      sprite.scale.setScalar(across)
      sprite.position.y = hover
      sprite.visible = false
      sign.add(sprite)
      return sprite
    })
    powers.push({ index, icons, ring, lit })
  }
  /** 0 as usual. Right after a take it pops above 1, then stays gone until it grows back. */
  const size = (index: number, time: number) => {
    const age = time - taken[index]
    if (age < 0 || age > 1.8) return 1
    return age < 0.22 ? 1 + age * 5 : clamp((age - 1.4) * 2.5, 0, 1)
  }
  const take = (race: Race) => {
    const p = race.player
    for (const e of race.events) {
      if (e.from || (e.kind !== 'power' && e.kind !== 'credit')) continue
      let nearest = -1,
        best = Infinity
      for (const [i, pad] of track.pads.entries()) {
        if (pad.kind !== e.kind || pad.branch !== p.branch) continue
        const gap = Math.abs(track.gap(pad.at, p.distance))
        if (gap < best) [nearest, best] = [i, gap]
      }
      if (nearest >= 0) taken[nearest] = race.time
    }
  }
  return (t, race) => {
    if (race?.events) take(race)
    const now = race?.time ?? 0
    for (const { index, coin, glow, ring, lit } of coins) {
      coin.rotation.y = t * 3.1
      const s = size(index, now)
      coin.visible = glow.visible = s > 0.02
      coin.scale.setScalar(s)
      glow.scale.setScalar(3.6 * s)
      ring.material = now - taken[index] < 1.8 && now >= taken[index] ? dim : lit
    }
    for (const { index, icons, ring, lit } of powers) {
      const s = size(index, now)
      ring.material = now - taken[index] < 1.8 && now >= taken[index] ? dim : lit
      // The race decides the offer. Without one, cycle through them.
      const offer = race?.powerAt?.(index)
      const shown = offer
        ? POWER_ICONS.findIndex(([kind]) => kind === offer)
        : wrap(Math.floor(t / 2) + index, icons.length)
      icons.forEach((icon, i) => {
        icon.visible = i === shown && s > 0.02
        icon.scale.setScalar(across * s)
        icon.position.y = hover + Math.sin(t * 3 + index) * 0.2
      })
    }
  }
}

export function features(build: Build, skin: TrackSkin) {
  const { scene, track, assets } = build
  const dim = skin.dim ?? 1
  const marks = markings(build, skin)
  const notes = new Set<string>()
  /** The pickups' own groups. */
  const props: T.Object3D[] = []
  const still = new T.Scene()
  // Animated props live here, off stage, and are drawn instanced.
  const rig = new T.Scene()
  signposts(still, track, assets, marks)
  const parts = [
    jumps(still, track, assets, marks),
    obstacles(rig, still, build, skin, notes),
    zones(still, build, skin, marks),
    pickups(rig, scene, build, skin, props),
  ]
  // Markings and pickups keep their hues but may give up the lead to the ship.
  if (dim !== 1) {
    const dimmed = new Set<T.Material>()
    for (const root of [still, rig])
      root.traverse(o => {
        const m = (o as T.Mesh).material as T.MeshBasicMaterial | undefined
        if (!m || dimmed.has(m) || !(m.isMeshBasicMaterial || (m as unknown as T.SpriteMaterial).isSpriteMaterial)) return
        dimmed.add(m)
        m.color.multiplyScalar(dim)
      })
  }
  weld(scene, still, unit)
  const animate: Animate = (t, race) => parts.forEach(part => part(t, race))
  return { animate, rig, props, notes: [...notes] }
}
