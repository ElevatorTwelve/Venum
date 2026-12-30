/*
 * Glass Tide composed: the ice shell under the course, walls of broken plates that close and
 * open on the sheet, one harvester over its melt pool, the service channel under the deck and
 * the structure at every break.
 */
import * as T from 'three'
import { basis, place, plane, unlit } from '../../assets.ts'
import { banner } from '../../surfaces.ts'
import { facing, modules, stand } from '../../modules.ts'
import { batch } from '../../batch.ts'
import { env } from '../../shading.ts'
import { strip } from '../../strip.ts'
import type { Frame } from '../../../race/track.ts'
import type { SceneContext } from '../types.ts'
import { held } from './kit.ts'
import {
  basinHalf,
  basins,
  CANYONS,
  channelRibs,
  CLEFTS,
  crossings,
  fouls,
  nearest,
  OCEAN,
  overBasin,
  POOL,
  PYLONS,
  slickPosts,
  workLights,
} from './places.ts'
import { Forms, type Plates, type Station } from './forms.ts'
import { iceField, iceSurface, ocean } from './terrain.ts'

const UP = new T.Vector3(0, 1, 0)
/** How far the harvester is turned from where its beacons were set out. */
const TOWER_TURN = 0.1

/** Metres beyond which each module's light form stands in. */
const FAR: Record<string, number> = {
  Floe: 120,
  Boulder: 110,
  Tower: 900,
  Pylon: 600,
  Drum: 200,
  Pipe: 150,
  WorkLight: 130,
  Underdeck: 200,
  ChannelRib: 140,
}

export function scene(world: SceneContext) {
  const { scene, assets, track, random, clear, center } = world
  const surface = iceSurface(track)
  const ground =
    held(assets.model('Maps'), 'ground') ?? new T.MeshStandardMaterial({ color: 0x35546e, roughness: 0.4 })
  const before = scene.children.length
  iceField(scene, surface, ground, center)
  scene.add(ocean(center, OCEAN, 2600, 1))
  const pool = ocean(new T.Vector3(POOL.x, 0, POOL.z), POOL.level, (POOL.radius + 30) * 2, 0.5)
  scene.add(pool)

  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }
  const width = track.route.halfWidth
  const height = (x: number, z: number) => surface(x, z).height

  // The harvester: the one made thing on the horizon, ahead of the grid and under the planet.
  // Turned so that no stay of its mast crosses the course.
  put('Tower', stand({ x: POOL.x, y: POOL.level, z: POOL.z }, -0.35 + TOWER_TURN, 1.3))
  const from = track.at(0).pos
  const nearPool = (x: number, z: number, radius: number) =>
    Math.hypot(x - POOL.x, z - POOL.z) < POOL.radius + 70 + radius

  const forms = new Forms()
  walls(world, surface, forms)
  relay(world, surface, put)

  // Rubble lies at the foot of the plates and about the works.
  for (let d = 30; d < track.length; d += 37) {
    const side = random() < 0.5 ? -1 : 1
    const f = track.at(d)
    const lane = side * (width + 7 + random() * 14)
    const x = f.pos.x + f.right.x * lane,
      z = f.pos.z + f.right.z * lane
    if (!clear.hits(x, z, 7) && !nearPool(x, z, 4) && !overBasin(basins(track), x, z))
      put('Floe', stand({ x, y: height(x, z) - 0.6, z }, random() * 6.28, 0.7 + random() * 0.8))
  }
  forms.build(scene, ground)
  // Ground and great forms throw their shadows from the cached atlas alone.
  for (const o of scene.children.slice(before)) o.userData.atlasOnly = true

  // The harvester's field: drums and lines round the pool.
  for (let i = 0; i < 11; i++) {
    const angle = (i / 11) * Math.PI * 2 + 0.4
    const far = POOL.radius + 30 + random() * 26
    const x = POOL.x + Math.cos(angle) * far,
      z = POOL.z + Math.sin(angle) * far
    if (clear.hits(x, z, 14)) continue
    const at = { x, y: height(x, z) - 0.3, z }
    if (i % 2) put('Drum', stand(at, -angle + Math.PI / 2, 1 + random() * 0.4))
    else for (let k = -2; k <= 2; k++) put('Pipe', stand({ ...at, x: x - Math.sin(angle) * k * 16, z: z + Math.cos(angle) * k * 16 }, -angle, 1))
  }

  // Work lights on their masts beside the deck, and the posts under them.
  const shaft = (top: T.Vector3, yaw: number, wide: number) => {
    const foot = height(top.x, top.z) - 3
    if (top.y - foot > 1) put('PierShaft', stand({ x: top.x, y: foot, z: top.z }, yaw, wide, (top.y - foot) / 10, wide))
  }
  for (const { d, side, lane } of workLights(track)) {
    const f = track.at(d)
    const at = f.point(side * lane, -0.6)
    // The arm reaches along +X: turned in toward the road.
    const yaw = Math.atan2(f.right.z * side, -f.right.x * side)
    put('WorkLight', stand(at, yaw, 1))
    shaft(at, yaw, 0.32)
  }
  // Survey posts: something close to the lens all the way round.
  for (let d = 24, i = 0; d < track.length; d += 34, i++) {
    const side = i % 2 ? 1 : -1
    const f = track.at(d)
    if (track.inGap(d) || track.branches.some(b => d > b.from - 12 && d < b.to + 12)) continue
    put('Marker', upright(f, side * (width + 1.15), -0.2))
  }

  // The service channel: frames along the secret branch and structure where it passes under.
  for (const { d, branch } of channelRibs(track)) {
    const f = track.at(d, undefined, branch)
    put('ChannelRib', basis(f, new T.Matrix4()).setPosition(f.pos))
  }
  for (const d of crossings(track)) {
    const f = track.at(d)
    put('Underdeck', basis(f, new T.Matrix4()).setPosition(f.point(0, -1.75)))
  }

  slicks(world)
  serviceSign(world)
  water(world)
  vapour(world)

  // Start line: the works that serve it, on the ice to either side.
  const start = track.at(0)
  for (const [ahead, side, turnBy] of [
    [46, -1, 0.2],
    [112, -1, -0.1],
    [-70, 1, 0.1],
  ]) {
    const f = track.at((ahead + track.length) % track.length)
    const x = f.pos.x + side * (width + 17),
      z = f.pos.z
    put('Drum', stand({ x, y: height(x, z) - 0.3, z }, facing(start.forward) + Math.PI / 2 + turnBy, 1.15))
  }

  for (const [name, list] of lists) {
    const made = modules(scene, assets, name, list, { far: FAR[name] })
    for (const mesh of made) {
      // Masses stay out of the near shadow cascades: the cached atlas has them.
      if (!/^(Boulder|Marker|WorkLight|GapLip)$/.test(name)) mesh.userData.atlasOnly = true
    }
  }

  // The harvester's beacons, seen from most of the lap.
  const beacon = unlit(0xff3418, 5)
  for (const [x, y, z] of [
    [0, 324, 0],
    [-10, 240, 12],
    [10, 162, 13],
  ]) {
    const light = plane(4, 4, beacon)
    light.position.set(x, y, z).applyAxisAngle(UP, TOWER_TURN).add(new T.Vector3(POOL.x, POOL.level, POOL.z))
    light.lookAt(from.x, light.position.y, from.z)
    scene.add(light)
  }
}

/** A post beside the road, square to the deck, so that a bank does not lean it over the lanes. */
const upright = (f: Frame, lane: number, height: number, scale = 1) =>
  basis(f, new T.Matrix4())
    .scale(new T.Vector3(scale, scale, scale))
    .setPosition(f.point(lane, height))

/** One deliberate sign at the channel's mouth: a stencilled plate and its amber lamp on the rail. */
function serviceSign({ scene, track, assets }: SceneContext) {
  const lit = unlit('white', 0.42, banner('SERVICE ›', '#ffa024'))
  for (const fork of track.branches) {
    if (!fork.secret) continue
    const f = track.at(fork.from - 24)
    const sign = plane(2.4, 0.6, lit)
    place(sign, f, fork.side * (track.route.halfWidth + 1.25), 2.3)
    scene.add(sign)
    const posts = [-2, 2].map(o => {
      const g = track.at(fork.from - 24 + o)
      return upright(g, fork.side * (track.route.halfWidth + 1.25), -0.3, 0.8)
    })
    modules(scene, assets, 'Marker', posts)
  }
}

/**
 * Over the engine's sheet of clear ice: a few cracks lit from below above fainter deeper ones,
 * a ragged frosted edge and amber posts.
 */
function slicks(world: SceneContext) {
  const { scene, assets, track } = world
  const veins = held(assets.model('Maps'), 'veins')?.alphaMap ?? null
  const layer = (color: number, brightness: number, shift: number) => {
    const own = veins?.clone() ?? null
    if (own) {
      own.userData.shared = false
      own.offset.set(shift, shift * 1.7)
    }
    const material = new T.MeshBasicMaterial({
      color: new T.Color(color).multiplyScalar(brightness),
      alphaMap: own,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      opacity: own ? 1 : 0.05,
    })
    material.userData.flat = true
    return material
  }
  const deep = layer(0x2a6c94, 0.22, 0.41),
    cracks = layer(0x86cbe8, 0.34, 0),
    frost = layer(0xbcd8ea, 0.5, 0.73)
  for (const zone of track.zones) {
    if (zone.kind !== 'slick') continue
    const { branch, from, to } = zone
    const w = (branch < 0 ? track.route.halfWidth : track.branches[branch].halfWidth) - 0.15
    const a = Math.max(-w, zone.lane0),
      b = Math.min(w, zone.lane1)
    const lay = (lane0: number, lane1: number, lift: number, repeat: number, material: T.Material, d0 = from, d1 = to) =>
      scene.add(strip(track, [lane0, lift], [lane1, lift], material, repeat, d0, d1, { branch }))
    lay(a, b, 0.065, 17, deep)
    lay(a, b, 0.075, 29, cracks)
    // The frosted lip: finely broken, wider than a painted line and never straight-edged.
    lay(a, a + 1.3, 0.085, 3.1, frost)
    lay(b - 1.3, b, 0.085, 3.1, frost)
    for (const d of [from, to]) lay(a, b, 0.09, 2.4, frost, d - 1.2, d + 1.2)
  }
  const posts: T.Matrix4[] = []
  for (const { d, side, branch } of slickPosts(track)) {
    if (track.inGap(d, branch)) continue
    const f = track.at(d, undefined, branch)
    posts.push(upright(f, side * (track.route.halfWidth + 1.15), -0.1, 1.5))
  }
  modules(scene, assets, 'Marker', posts)
}

/** The water standing in each jump's crevasse, a ship's dive below the deck. */
function water({ scene, track }: SceneContext) {
  for (const b of basins(track)) {
    const pool = ocean(new T.Vector3(b.x, 0, b.z), b.water, 2, 1.1)
    pool.scale.set(b.half + b.open + 4, 1, b.reach)
    pool.rotation.y = Math.atan2(-b.az, b.ax)
    scene.add(pool)
  }
}

/** Sublimation off open water: soft standing veils, lit cyan from the water under them. */
function veil(color: T.Color, strength: number) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { time: env.time, color: { value: color }, strength: { value: strength } },
    vertexShader: `
      varying float up, facing;
      varying vec3 spot;
      void main(){
        up = position.y;
        spot = (modelMatrix*instanceMatrix*vec4(position, 1.)).xyz;
        vec3 n = normalize(mat3(modelMatrix*instanceMatrix)*vec3(position.x, 0., position.z));
        facing = abs(dot(n, normalize(cameraPosition - spot)));
        gl_Position = projectionMatrix*viewMatrix*vec4(spot, 1.);
      }
    `,
    fragmentShader: `
      uniform float time, strength;
      uniform vec3 color;
      varying float up, facing;
      varying vec3 spot;
      float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      float noise(vec2 p){
        vec2 c = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(hash(c),hash(c+vec2(1,0)),f.x), mix(hash(c+vec2(0,1)),hash(c+1.),f.x), f.y);
      }
      void main(){
        vec2 p = vec2(spot.x + spot.z, spot.y*1.7 - time*4.);
        float curl = noise(p/9.)*.6 + noise(p/3.7 + 7.)*.4;
        float near_ = smoothstep(6., 34., distance(cameraPosition, spot));
        float a = pow(facing, 3.)*smoothstep(0., .25, up)*(1. - smoothstep(.45, 1., up))*smoothstep(.2, .85, curl)*near_;
        gl_FragColor = vec4(color, strength*a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

/**
 * Vapour off the water: a low bank lying in each crevasse below the deck, two plumes that stand
 * up beside the boost gap to be seen from far back, and the melt pool's own.
 */
function vapour({ scene, track, random }: SceneContext) {
  const plume = new T.CylinderGeometry(0.6, 1, 1, 20, 1, true).translate(0, 0.5, 0)
  const rising: T.Matrix4[] = []
  const up = (x: number, z: number, foot: number, wide: number, tall: number) =>
    rising.push(new T.Matrix4().makeScale(wide, tall, wide).setPosition(x, foot, z))
  for (const b of basins(track)) {
    for (let c = -b.reach * 0.6; c <= b.reach * 0.6; c += 19) {
      if (Math.abs(c) < 20) continue
      const along = (random() - 0.5) * basinHalf(b, c)
      up(b.x + b.ax * along - b.az * c, b.z + b.az * along + b.ax * c, b.water - 1, 8 + random() * 5, 9 + random() * 4)
    }
    if (b.open < 30) continue
    for (const c of [-52, -36, -23, 23, 36, 52]) {
      const along = (random() - 0.5) * 16
      up(b.x + b.ax * along - b.az * c, b.z + b.az * along + b.ax * c, b.water - 1, 8 + random() * 3, 30 + random() * 9)
    }
  }
  for (let i = 0; i < 16; i++) {
    const angle = random() * 6.28,
      far = 12 + random() * (POOL.radius - 16)
    up(POOL.x + Math.cos(angle) * far, POOL.z + Math.sin(angle) * far, POOL.level - 1, 10 + random() * 14, 14 + random() * 26)
  }
  const mesh = batch(scene, plume, veil(new T.Color(0.09, 0.44, 0.56), 0.24), rising)
  if (mesh) mesh.userData.rich = true
}

type Put = (name: string, m: T.Matrix4) => void

/** The relay that carries the harvester's line out across the away headings. */
function relay({ scene }: SceneContext, surface: ReturnType<typeof iceSurface>, put: Put) {
  const cable = new T.MeshBasicMaterial({ color: 0x04070c })
  /** A sagging line from `a` to `b`. */
  const line = (a: T.Vector3, b: T.Vector3) => {
    const sag = a.distanceTo(b) * 0.06
    const curve = new T.QuadraticBezierCurve3(a, a.clone().add(b).multiplyScalar(0.5).setY((a.y + b.y) / 2 - sag * 2), b)
    scene.add(new T.Mesh(new T.TubeGeometry(curve, 24, 0.55, 4), cable))
  }
  let from = new T.Vector3(POOL.x, POOL.level + 150, POOL.z)
  for (const [x, z] of PYLONS) {
    const y = surface(x, z).height - 2
    const yaw = Math.atan2(from.x - x, from.z - z)
    put('Pylon', stand({ x, y, z }, yaw, 1))
    const top = new T.Vector3(x, y + 118, z)
    const across = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))
    for (const side of [-9, 9]) line(from.clone().addScaledVector(across, side), top.clone().addScaledVector(across, side))
    from = top
  }
}

/**
 * How far a canyon wall's back sheet may run out from a station: short of the service channel,
 * which passes under this level behind one of the walls.
 */
function behind(track: SceneContext['track'], at: T.Vector3, right: T.Vector3, side: number) {
  // From the face to the sheet's top, and a margin beside the channel's edge.
  const INSET = 22,
    MARGIN = 3
  for (const fork of track.branches) {
    if (!fork.secret) continue
    for (let out = INSET; out < INSET + 26; out += 2) {
      const x = at.x + side * right.x * out,
        z = at.z + side * right.z * out
      if (fork.frames.some(f => Math.hypot(f.pos.x - x, f.pos.z - z) < fork.halfWidth + MARGIN))
        return Math.max(1, out - INSET)
    }
  }
}

/** The great forms: canyon walls, the faces of the crevasses, ridges and the far range. */
function walls(world: SceneContext, surface: ReturnType<typeof iceSurface>, forms: Forms) {
  const { track, random, clear, center, sites } = world
  const width = track.route.halfWidth
  const height = (x: number, z: number) => surface(x, z).height
  const wave = (s: number) => Math.sin(s * 0.061) * 0.6 + Math.sin(s * 0.023 + 2) * 0.4
  const clefts = CLEFTS.map(share => track.at(share * track.length).pos)
  const holes = basins(track)
  /** Stack a form with each station's foot sunk to the lowest ground under its plates. */
  const founded = (run: Station[], spec: Plates) => {
    for (const s of run)
      for (const n of [spec.ledge, 0, -spec.depth / 2, -spec.depth])
        s.foot = Math.min(s.foot, height(s.x + s.outX * n, s.z + s.outZ * n) - 0.5)
    forms.add(run, spec)
  }

  // Canyons: both walls stand well over the deck for a hundred metres and more, then stop.
  for (const [a, b] of CANYONS) {
    for (const side of [-1, 1]) {
      let run: Station[] = []
      const close = () => {
        founded(run, {
          thick: 6.5,
          length: 26,
          depth: 13,
          ledge: 2.1,
          setback: 1,
          back: true,
          // Where the shell is thin, the ocean's light comes through the wall.
          glow: (y, at) => (clefts.some(c => Math.hypot(at.x - c.x, at.z - c.z) < 30) ? Math.max(0, 0.9 - y / 30) : 0),
        })
        run = []
      }
      for (let s = a * track.length; s <= b * track.length; s += 9) {
        const f = track.at(s)
        const right = new T.Vector3(f.right.x, 0, f.right.z).normalize()
        const lane = width + 8.5 + wave(s + side * 40) * 2.5
        const at = f.pos.clone().addScaledVector(right, side * lane)
        const back = f.pos.clone().addScaledVector(right, side * (lane + 14))
        // Where the channel runs close behind, not even the plates have room.
        const sheet = behind(track, at, right, side)
        if (
          [at, back].some(p => clear.hits(p.x, p.z, 4.5, f.pos.y - 14, f.pos.y + 46)) ||
          fouls(track, at.clone().setY(f.pos.y), -1, 5) ||
          (sheet !== undefined && sheet <= 2)
        ) {
          close()
          continue
        }
        const ramp = Math.min(1, (s - a * track.length) / 40, (b * track.length - s) / 40)
        const rise = 33 + wave(s * 2.1 + side * 90) * 10 + random() * 8
        run.push({
          x: at.x,
          z: at.z,
          outX: -side * right.x,
          outZ: -side * right.z,
          back: sheet,
          foot: Math.min(height(at.x, at.z), height(back.x, back.z), f.pos.y - 7) - 3,
          top: f.pos.y + 5 + rise * (0.3 + 0.7 * ramp),
        })
      }
      close()
    }
  }

  // The faces of the jumps' crevasses, lit from the water up.
  for (const b of basins(track)) {
    for (const side of [-1, 1]) {
      const run: Station[] = []
      for (let c = -b.reach; c <= b.reach; c += 7) {
        const under = Math.abs(c) < 17
        const half = basinHalf(b, c) + (under ? 1.6 : 0)
        if (half < 3) continue
        const along = side * half
        const x = b.x + b.ax * along - b.az * c,
          z = b.z + b.az * along + b.ax * c
        // Under the deck the face stops short of the road, which may fall away past the jump as far
        // back as its plates reach.
        const road = Math.min(b.deck, ...[0, side * 14].map(n => nearest(track, x + b.ax * n, z + b.az * n).at.pos.y))
        run.push({
          x,
          z,
          outX: -side * b.ax,
          outZ: -side * b.az,
          foot: b.water - 3,
          top: under ? road - 2.4 : b.deck - 11.5 + (random() - 0.5) * 2.4,
        })
      }
      founded(run, {
        thick: 4.4,
        length: 17,
        depth: 9,
        ledge: 2.4,
        setback: 0.25,
        glow: (y, at) => {
          const up = Math.min(1, Math.max(0, (y - 3) / Math.max(6, at.top - at.foot - 2)))
          return at.top > b.deck - 5 ? 1 - 0.45 * up : (1 - up) ** 0.9 * 0.95
        },
      })
    }
  }

  /** A free-standing ridge along the moon's one grain, faced on both sides. */
  const grain = 0.42
  const ridge = (x: number, z: number, length: number, rise: number, yaw: number) => {
    const ax = Math.cos(yaw),
      az = Math.sin(yaw)
    for (const side of [-1, 1]) {
      const run: Station[] = []
      for (let u = -length / 2; u <= length / 2; u += 8) {
        const px = x + ax * u * side,
          pz = z + az * u * side
        if (clear.hits(px, pz, 9) || overBasin(holes, px, pz) || Math.hypot(px - POOL.x, pz - POOL.z) < POOL.radius + 20)
          break
        const taper = 1 - (Math.abs(u) / (length / 2 + 4)) ** 2
        const nx = -az * side,
          nz = ax * side
        run.push({
          x: px + nx * 2.4,
          z: pz + nz * 2.4,
          outX: nx,
          outZ: nz,
          foot: height(px, pz) - 2.5,
          top: height(px, pz) + rise * taper * (0.75 + 0.25 * wave(u * 3 + x)),
        })
      }
      founded(run, { thick: Math.min(5, Math.max(2.4, rise / 4)), length: 19, depth: 3.4, ledge: 1.3, setback: 0.7 })
    }
  }
  const walled = (s: number) => CANYONS.some(([a, b]) => s >= a * track.length - 30 && s < b * track.length + 30)
  for (let s = 60; s < track.length; s += 84) {
    if (walled(s) || track.inGap(s)) continue
    const side = random() < 0.5 ? -1 : 1
    const f = track.at(s)
    const lane = side * (width + 18 + random() * 22)
    const x = f.pos.x + f.right.x * lane,
      z = f.pos.z + f.right.z * lane
    const rise = f.pos.y - height(x, z) + 1 + random() * 7
    ridge(x, z, 30 + random() * 40, Math.min(24, rise), grain + (random() - 0.5) * 0.4)
  }
  for (const { x, z } of sites) {
    const { away } = nearest(track, x, z)
    if (away < 80 || away > 250 || random() > 0.09) continue
    ridge(x, z, 60 + random() * 80, 9 + random() * 17, grain + (random() - 0.5) * 0.4)
  }

  // One ridge a kilometre and more long closes the headings away from the giant.
  const spine = new T.CatmullRomCurve3(
    [
      [-300, -520],
      [-345, -230],
      [-320, 90],
      [-215, 350],
      [20, 465],
      [320, 480],
      [630, 420],
      [880, 250],
      [990, 30],
    ].map(([x, z]) => new T.Vector3(x, 0, z)),
  )
  const count = Math.round(spine.getLength() / 24)
  let run: Station[] = []
  const great = () => {
    founded(run, { thick: 15, length: 55, depth: 36, ledge: 8, setback: 3.6, back: true, tone: 0.42 })
    run = []
  }
  for (let i = 0; i <= count; i++) {
    const u = i / count
    const at = spine.getPointAt(u),
      way = spine.getTangentAt(u)
    const out = new T.Vector3(-way.z, 0, way.x).normalize()
    if (out.dot(center.clone().sub(at)) < 0) out.negate()
    if (clear.hits(at.x, at.z, 60)) {
      great()
      continue
    }
    const ends = Math.min(1, u * 7, (1 - u) * 7)
    const s = u * spine.getLength()
    const foot = height(at.x, at.z) - 9
    // Jagged: blocks shoved up to peaks, with saddles between.
    const peak = Math.abs(wave(s * 0.9 + 11)) * 46 + Math.abs(wave(s * 3.1)) * 20
    run.push({ x: at.x, z: at.z, outX: out.x, outZ: out.z, foot, top: foot + (72 + wave(s * 0.3) * 20 + peak) * (0.3 + 0.7 * ends) })
  }
  great()

  // Far ranges beyond, low where the giant rises.
  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2 + random() * 0.2
    const far = 900 + random() * 260
    const x = center.x + Math.cos(angle) * far,
      z = center.z + Math.sin(angle) * far
    const toward = Math.max(0, Math.cos(angle) * 0.5 - Math.sin(angle) * 0.86)
    const ax = -Math.sin(angle),
      az = Math.cos(angle)
    const rise = (38 + random() * 60) * (1 - 0.6 * toward ** 3)
    const line: Station[] = []
    for (let u = -110; u <= 110; u += 44)
      line.push({
        x: x + ax * u,
        z: z + az * u,
        outX: -Math.cos(angle),
        outZ: -Math.sin(angle),
        foot: -52,
        top: -52 + rise * (1 - (Math.abs(u) / 150) ** 2) + random() * 16,
      })
    founded(line, { thick: 17, length: 70, depth: 20, ledge: 9, setback: 3, tone: 0.55 })
  }
}
