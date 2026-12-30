/*
 * The harbour city, built from the kit in depth: blocks and sign blades close to the course,
 * towers behind them, causeways and two great arches over the road, spires and rings lost in
 * the mist, and traffic far below. Every module stands on an instanced mesh, so that it is
 * culled by itself and drawn light far off.
 */
import * as T from 'three'
import { env } from '../../shading.ts'
import { aimed, lamp, type Lamp } from '../../lights.ts'
import { facing, hoarding, modules, stand } from '../../modules.ts'
import { towerStack, type StackKind } from './kit.ts'
import { batch } from '../../batch.ts'
import { clamp } from '../../../util.ts'
import { matrix } from '../shared/procedural.ts'
import type { SceneContext } from '../types.ts'

/*
 * Facades come with their lights baked and dim; the boards are turned down to a whisper against
 * the sky break. Set, not scaled, as the materials outlive the world.
 */
function quieten(material: T.MeshStandardMaterial) {
  if (!material.emissiveMap) return
  if (material.name.startsWith('hb_facade')) material.userData.simple ??= windows(material.emissiveMap)
  else material.emissiveIntensity = 1.5
}

/** The low setting's tower: a blue-black mass with the same few cold windows in it. */
function windows(map: T.Texture) {
  const material = new T.MeshBasicMaterial({ map, color: new T.Color(0xffffff) })
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'outgoingLight += vec3(.006, .013, .022);\n#include <opaque_fragment>',
    )
  }
  material.customProgramCacheKey = () => 'far windows'
  return material
}

/** Metres beyond which a tower is drawn light. */
const TOWER_FAR = 180
/** Stretches of the lap, as shares of it, where the front row closes into a canyon. */
const CANYONS = [
  [0.105, 0.17],
  [0.31, 0.38],
  [0.45, 0.515],
  [0.625, 0.69],
  [0.87, 0.94],
]

/** Ground each tower family covers, as a radius, and the solid core of its middle blocks. */
const FOOTPRINT: Record<StackKind, number> = { slab: 26, zig: 32, twin: 24, lean: 31, block: 46 }
const CORES: Record<string, { x: number; r: number }[]> = {
  SlabMid: [{ x: 0, r: 7 }],
  ZigLow: [{ x: 0, r: 19 }],
  ZigMid: [{ x: 0, r: 14 }],
  ZigHigh: [{ x: 0, r: 9 }],
  TwinMid: [{ x: 0, r: 4 }],
  BlockMid: [{ x: -20, r: 15 }, { x: 20, r: 15 }],
}
/** Where the monument stands along the lap: straight, level, and ahead of the grid. */
const MONUMENT = 0.065

/** Additive quads that drift along the streets, or blink high over the roofs. */
function movers(count: number, place: (i: number, from: T.Vector3, way: T.Vector3, color: T.Color) => [number, number, number]) {
  const base = new T.PlaneGeometry(1, 1)
  const geometry = new T.InstancedBufferGeometry()
  geometry.index = base.index
  geometry.setAttribute('position', base.getAttribute('position'))
  geometry.setAttribute('uv', base.getAttribute('uv'))
  const from = new Float32Array(count * 3),
    way = new Float32Array(count * 3),
    tone = new Float32Array(count * 3),
    size = new Float32Array(count * 3)
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Color()
  for (let i = 0; i < count; i++) {
    size.set(place(i, a, b, c), i * 3)
    a.toArray(from, i * 3)
    b.toArray(way, i * 3)
    c.toArray(tone, i * 3)
  }
  for (const [name, data] of Object.entries({ from, way, tone, size }))
    geometry.setAttribute(name, new T.InstancedBufferAttribute(data, 3))
  geometry.instanceCount = count
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { time: env.time },
      vertexShader: `
        attribute vec3 from, way, tone, size;
        uniform float time;
        varying vec2 tex;
        varying vec3 shade;
        void main(){
          tex = uv;
          float length_ = max(length(way), 1e-3);
          float go = fract(time*size.z/length_ + from.x*.137 + from.z*.071);
          vec3 at = from + way*(size.z > 0. ? go : 0.);
          // size.z of zero stands still and blinks.
          shade = tone*(size.z > 0. ? smoothstep(0., .08, go)*smoothstep(1., .92, go)
            : step(.7, fract(time*.55 + from.x*.013)));
          vec4 mv = viewMatrix*vec4(at, 1.);
          vec3 axis = mat3(viewMatrix)*(size.z > 0. ? way/length_ : vec3(1., 0., 0.));
          vec2 along = normalize(axis.xy + 1e-4);
          float reach = size.z > 0. ? max(size.y, size.x*length(axis.xy)) : size.y;
          mv.xy += along*position.x*reach + vec2(-along.y, along.x)*position.y*max(size.y, -mv.z*.0012);
          shade *= exp(-mv.z*mv.z*1.1e-6);
          gl_Position = projectionMatrix*mv;
        }
      `,
      fragmentShader: `
        varying vec2 tex;
        varying vec3 shade;
        void main(){
          float a = max(0., 1. - length((tex - .5)*2.));
          gl_FragColor = vec4(shade, a*a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  )
  mesh.frustumCulled = false
  mesh.userData.unculled = 'spread over the whole city'
  mesh.userData.rich = true
  return mesh
}

/** Slow beams from roofs, brightest where they leave the lamp. */
function searchlight() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { time: env.time },
    vertexShader: `
      uniform float time;
      varying float up, facing;
      void main(){
        up = position.y;
        vec3 p = position;
        float seed = instanceMatrix[3].x*.01 + instanceMatrix[3].z*.017;
        float lean = .5*sin(time*.17 + seed), turn = time*.09*(fract(seed) - .5) + seed*7.;
        vec3 spread = vec3(p.x, 0., p.z)*mat3(instanceMatrix);
        vec3 world = (instanceMatrix*vec4(p, 1.)).xyz;
        float high = p.y*length(instanceMatrix[1].xyz);
        world.x += sin(lean)*cos(turn)*high;
        world.z += sin(lean)*sin(turn)*high;
        vec4 mv = viewMatrix*vec4(world, 1.);
        facing = abs(dot(normalize(mat3(viewMatrix)*vec3(p.x, 0., p.z)), normalize(mv.xyz)));
        gl_Position = projectionMatrix*mv;
      }
    `,
    fragmentShader: `
      varying float up, facing;
      void main(){
        gl_FragColor = vec4(.45, .65, .9, .05*pow(facing, 2.)*(1. - up)*(1. - up));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

/** A standing shaft of light: brightest through its middle, gone at both ends and at its edges. */
function shaft() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { time: env.time },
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
      uniform float time;
      varying float up, facing;
      varying vec3 spot;
      void main(){
        float bars = .65 + .35*sin(spot.x*.55 + spot.z*.4 + sin(spot.z*.13 + time*.4)*2.);
        float near = smoothstep(8., 40., distance(cameraPosition, spot));
        float a = pow(facing, 3.)*smoothstep(0., .3, up)*(1. - smoothstep(.45, 1., up))*bars*near;
        gl_FragColor = vec4(.34, .46, .6, .13*a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

export function city(world: SceneContext) {
  const { scene, assets, track, random, sites, level, theme, clear, center, lamps } = world
  const foot = level - 11
  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }
  const beacons: T.Vector3[] = []
  const up = new T.Vector3(0, 1, 0)

  /** Distance in the ground plane to the nearest road, and the point of it. */
  const course = track.frames.filter((_, i) => i % 6 === 0)
  const nearest = (x: number, z: number) => {
    let best = Infinity,
      at = course[0]
    for (const f of course) {
      const d = (f.pos.x - x) ** 2 + (f.pos.z - z) ** 2
      if (d < best) {
        best = d
        at = f
      }
    }
    return { away: Math.sqrt(best), at }
  }

  /** Ground taken by something large, which towers keep out of. */
  const taken: [number, number, number][] = []
  const monument = track.at(MONUMENT * track.length)
  const over = new T.Vector3(monument.forward.x, 0, monument.forward.z).normalize()
  /** The monument keeps its ground: 110 m to either side of the road and 80 along it. */
  const sacred = (x: number, z: number, radius: number) => {
    const dx = x - monument.pos.x,
      dz = z - monument.pos.z
    return Math.abs(dx * over.x + dz * over.z) < 80 + radius && Math.abs(dz * over.x - dx * over.z) < 110 + radius
  }
  const free = (x: number, z: number, radius: number) =>
    !sacred(x, z, radius) && taken.every(([a, b, r]) => (a - x) ** 2 + (b - z) ** 2 > (r + radius) ** 2)

  /**
   * A tower of the kit's blocks reaching about `top`. Height comes from adding blocks, never
   * from stretching them; what would still stand too high is sunk into the ground.
   */
  const tower = (kind: StackKind, x: number, z: number, size: number, top: number, yaw: number) => {
    const scale = clamp(size, 0.85, 1.15)
    const blocks = clamp(Math.round(((top - foot) / scale - towerStack(kind, 0).height) / 24), 0, kind === 'lean' ? 4 : 13)
    const { parts, height } = towerStack(kind, blocks)
    const y = Math.min(foot, top - height * scale)
    const base = stand({ x, y, z }, yaw, scale)
    for (const part of parts) put(part.name, base.clone().multiply(new T.Matrix4().makeTranslation(part.x, part.y, 0)))
    return y + height * scale
  }
  /** Mostly the slab, the ziggurat and the twin; now and then a lean or a mega-block. */
  const family = (): StackKind => {
    const pick = random()
    return pick < 0.32 ? 'slab' : pick < 0.56 ? 'zig' : pick < 0.8 ? 'twin' : pick < 0.9 ? 'lean' : 'block'
  }
  /** A light along a module's face, from `low` to `high` metres above its foot. */
  const light = (at: T.Vector3, color: number, power: number, reach: number, rise = 0) =>
    lamps?.add(lamp(at, color, power, reach, rise ? at.clone().setY(at.y + rise) : undefined))
  /** Lamps and the fixtures that carry them. */
  const hooded = (l: Lamp, yaw: number) => {
    lamps?.add(l)
    put('FixtureStrip', stand({ x: l.x + l.ex / 2, y: l.y + l.ey / 2 + 0.25, z: l.z + l.ez / 2 }, yaw, 1.3))
  }

  const start = track.at(0)
  const ahead = new T.Vector3(start.forward.x, 0, start.forward.z).normalize()
  const aside = new T.Vector3(-ahead.z, 0, ahead.x)
  const heading = Math.atan2(ahead.z, ahead.x)

  // The monument: the course's one great form, ahead of the grid with the sky break behind it.
  put('Monument', stand(monument.pos, facing(monument.forward), 1))
  beacons.push(monument.pos.clone().setY(monument.pos.y + 268))

  // Landmarks: a fluted spire dead ahead of the grid and one behind it, and stadium rings.
  const landmark = (name: string, at: T.Vector3, scale: number, radius: number, yaw: number) => {
    const out = at.clone().sub(center).setY(0).normalize()
    for (let i = 0; i < 12 && clear.hits(at.x, at.z, radius * scale); i++) at.addScaledVector(out, 40)
    put(name, stand({ x: at.x, y: foot, z: at.z }, yaw, scale))
    taken.push([at.x, at.z, radius * scale])
  }
  const spot = (forward: number, side: number) =>
    start.pos.clone().addScaledVector(ahead, forward).addScaledVector(aside, side)
  landmark('Spire', spot(-520, 120), 1.1, 75, 2.4)
  for (const [turn, far] of [
    [0.75, 560],
    [-2.1, 640],
  ]) {
    const at = start.pos.clone().add(new T.Vector3(Math.cos(heading + turn) * far, 0, Math.sin(heading + turn) * far))
    landmark('Ring', at, 1.15, 90, turn)
  }

  // Megastructures on the horizon.
  for (let i = 0; i < 17; i++) {
    const angle = heading + ((i + 0.5) / 17) * Math.PI * 2
    const far = 720 + random() * 300
    let x = center.x + Math.cos(angle) * far,
      z = center.z + Math.sin(angle) * far
    while (clear.hits(x, z, 90)) {
      x += Math.cos(angle) * 60
      z += Math.sin(angle) * 60
    }
    const kind: StackKind = i % 3 === 0 ? 'twin' : i % 3 === 1 ? 'zig' : 'slab'
    const top = tower(kind, x, z, 1.15, level + 260 + random() * 240, angle)
    taken.push([x, z, FOOTPRINT[kind]])
    if (random() < 0.6) beacons.push(new T.Vector3(x, top + 30, z))
  }

  /*
   * The front row keeps a rhythm: walls of the kit's street fronts close on both sides for a
   * couple of hundred metres, then they stop and the far city, the monument and the break open.
   */
  const walls: [number, number, number][] = []
  for (const [a, b] of CANYONS) {
    for (const side of [-1, 1]) {
      let i = side < 0 ? 1 : 0
      for (let s = a * track.length + 48; s < b * track.length; s += 96, i++) {
        const f = track.at(s)
        const right = new T.Vector3(f.right.x, 0, f.right.z).normalize()
        const along = new T.Vector3(f.forward.x, 0, f.forward.z).normalize()
        const name = i % 2 ? 'CanyonB' : 'CanyonA'
        // A wall is straight and the road may not be: set it back until nothing of it is in the way.
        let lane = track.route.halfWidth + 5 + random() * 3
        const fouls = () => {
          for (let z = -48; z <= 48; z += 12)
            for (const deep of [0, 12, 24]) {
              const p = f.pos.clone().addScaledVector(along, z).addScaledVector(right, side * (lane + deep))
              if (clear.hits(p.x, p.z, 4, -Infinity, f.pos.y + 90) || sacred(p.x, p.z, 0)) return true
            }
          return false
        }
        for (let n = 0; n < 5 && fouls(); n++) lane += 3
        if (fouls()) continue
        const at = f.pos.clone().addScaledVector(right, side * lane)
        const yaw = facing(f.forward) + (side < 0 ? Math.PI : 0)
        // Its front reaches down past the deck, and a second piece carries it to the ground.
        put(name, stand({ x: at.x, y: f.pos.y - 14, z: at.z }, yaw))
        put('CanyonA', stand({ x: at.x, y: f.pos.y - 58.5, z: at.z }, yaw))
        for (const z of [-32, 0, 32]) {
          const c = at.clone().addScaledVector(along, z).addScaledVector(right, side * 14)
          walls.push([c.x, c.z, 20])
        }
        if (random() < 0.6) {
          // A lamp on an arm out from the wall, throwing down onto the deck's edge.
          const arm = at.clone().setY(f.pos.y + 8.5)
          put('FixtureBracket', stand(arm, facing(f.forward) + (side > 0 ? Math.PI : 0), 1.6))
          const end = arm.clone().addScaledVector(right, -side * 3.4)
          lamps?.add(aimed(lamp(end, random() < 0.7 ? 0xff5a26 : 0x9fdcff, 34, 18), -right.x * side * 0.4, -1, -right.z * side * 0.4, 0.45, true))
        }
      }
    }
  }
  taken.push(...walls)
  // Between the canyons only low blocks, under the deck's skyline.
  const walled = (s: number) => CANYONS.some(([a, b]) => s >= a * track.length - 30 && s < b * track.length + 30)
  for (let s = 22; s < track.length; s += 58) {
    if (walled(s)) continue
    for (const side of [-1, 1]) {
      if (random() < 0.5) continue
      const f = track.at(s + random() * 14)
      const kind: StackKind = random() < 0.6 ? 'slab' : 'twin'
      const half = FOOTPRINT[kind] * 0.85
      const lane = side * (track.route.halfWidth + 14 + half + random() * 20)
      const x = f.pos.x + f.right.x * lane,
        z = f.pos.z + f.right.z * lane
      const want = f.pos.y - 4 + random() * 16
      if (!free(x, z, half) || clear.hits(x, z, half + 3, -Infinity, want + 30)) continue
      tower(kind, x, z, 0.85, want, facing(f.forward))
      taken.push([x, z, half])
    }
  }

  // Towers behind, climbing with their distance from the road.
  for (const { x, z } of sites) {
    const { away, at } = nearest(x, z)
    const near = away < 150
    const scale = 0.85 + random() * 0.3
    const kind = family()
    const radius = FOOTPRINT[kind] * scale
    // Neighbours may run into each other: from the road they read as one mass.
    if (!free(x, z, radius * 0.55) || clear.hits(x, z, radius + 4)) continue
    const top = near ? at.pos.y + 45 + random() ** 1.6 * 130 : level + 110 + random() ** 1.8 * (away < 420 ? 250 : 340)
    const roof = tower(kind, x, z, scale, top, random() * 0.4 - 0.2 + Math.floor(random() * 4) * (Math.PI / 2))
    taken.push([x, z, radius * 0.55])
    if (roof - foot > 250 && random() < 0.5) beacons.push(new T.Vector3(x, roof + 30, z))
    if (near && away > 80 && random() < 0.06 && !sacred(x + 30, z + 8, 40))
      put('Crane', stand({ x: x + 30, y: foot, z: z + 8 }, random() * 6.28, 2.1, (Math.min(roof + 20, at.pos.y + 90) - foot) / 56, 2.1))
  }

  // Hoardings beside the road, turned to the approach, on their own piers.
  for (let s = 130, i = 0; s < track.length; s += 610, i++) {
    const side = i % 2 ? 1 : -1
    const f = track.at(s)
    const lane = side * (track.route.halfWidth + 10)
    const at = f.point(lane, 3 + (i % 3) * 3)
    if (f.up.y < 0.75 || sacred(at.x, at.z, 6) || walled(s) || clear.hits(at.x, at.z, 8, at.y - 4, at.y + 14)) continue
    const nx = -f.forward.x - f.right.x * side * 0.55,
      nz = -f.forward.z - f.right.z * side * 0.55
    const yaw = Math.atan2(nx, nz)
    put('Billboard ' + (i % 4), stand(at, yaw, 1.15))
    put('PierShaft', stand({ x: at.x, y: level - 2, z: at.z }, yaw, 1, (at.y - level + 2) / 10, 0.7))
    // Hung out over the board and turned back onto it.
    const over = at.clone().add(new T.Vector3(nx * 2.2, 10.5, nz * 2.2))
    hooded(aimed(lamp(over, i % 3 ? 0xffb080 : 0x8fe8ff, 22, 14), -nx * 0.6, -1, -nz * 0.6, 0.45, true), yaw)
  }

  // Sign blades standing just off the rails.
  for (let s = 66, i = 0; s < track.length; s += 223, i++) {
    const side = i % 3 ? 1 : -1
    const f = track.at(s + random() * 20)
    const at = f.point(side * (track.route.halfWidth + 6.5 + random() * 3), -3 + random() * 4)
    if (f.up.y < 0.75 || sacred(at.x, at.z, 3) || walled(s) || clear.hits(at.x, at.z, 3, at.y - 1, at.y + 18)) continue
    put('SignBlade', stand(at, facing(f.forward), 0.85))
    put('PierShaft', stand({ x: at.x, y: level - 2, z: at.z }, facing(f.forward), 0.5, (at.y - level + 2) / 10, 0.3))
    light(at.clone().add(new T.Vector3(-f.forward.x, 3, -f.forward.z)), i % 2 ? 0x1fd8e8 : 0xff3418, 26, 20, 9)
  }

  /** Lay 48 m arched spans along a curve, a pier under every joint the road leaves room for. */
  const chain = (curve: T.Curve<T.Vector3>) => {
    const count = Math.max(1, Math.round(curve.getLength() / 48))
    const points = curve.getSpacedPoints(count)
    const way = new T.Vector3(),
      right = new T.Vector3(),
      top = new T.Vector3()
    const pier = (at: T.Vector3, yaw: number) => {
      if (clear.hits(at.x, at.z, 8, -Infinity, at.y) || sacred(at.x, at.z, 8)) return
      // Its cap meets the deck 7.4 m under the pivot; only the shaft below is drawn out.
      const tall = (at.y - 7.4 - level + 2) / 52.6
      if (tall > 0.2)
        put('BridgePier', stand(at, yaw).multiply(new T.Matrix4().makeTranslation(0, -7.4, 0)).scale(new T.Vector3(1, tall, 1)).multiply(new T.Matrix4().makeTranslation(0, 7.4, 0)))
    }
    for (let i = 0; i < count; i++) {
      const a = points[i],
        b = points[i + 1]
      way.subVectors(b, a)
      const length = way.length()
      way.divideScalar(length)
      right.crossVectors(way, up).normalize()
      top.crossVectors(right, way)
      const mid = a.clone().add(b).multiplyScalar(0.5)
      if (clear.hits(mid.x, mid.z, 7, mid.y - 16, mid.y + 6) || sacred(mid.x, mid.z, 20)) continue
      put(
        'SpanArch',
        new T.Matrix4()
          .makeBasis(right, top, way.clone().negate())
          .setPosition(mid)
          .scale(new T.Vector3(1, 1, (length / 48) * 1.005)),
      )
      pier(a, facing(way))
    }
  }

  // Curved decks that cross high over the course, lighting it from beneath.
  const bridges = 6
  for (let i = 0; i < bridges; i++) {
    const f = track.at(((i + 0.55) / bridges) * track.length)
    const across = new T.Vector3(f.right.x, 0, f.right.z).normalize().applyAxisAngle(up, (random() - 0.5) * 1.5)
    const bend = new T.Vector3(-across.z, 0, across.x).multiplyScalar((random() - 0.5) * 210)
    let y = f.pos.y + 36 + random() * 40
    let curve!: T.CatmullRomCurve3
    for (let tries = 0; tries < 5; tries++, y += 16) {
      curve = new T.CatmullRomCurve3(
        [-1, -0.5, 0, 0.5, 1].map(u =>
          new T.Vector3(f.pos.x, y + u * u * 9, f.pos.z).addScaledVector(across, u * 340).addScaledVector(bend, 1 - u * u),
        ),
      )
      if (!curve.getSpacedPoints(60).some(p => clear.hits(p.x, p.z, 9, p.y - 24, p.y + 4))) break
    }
    chain(curve)
    const middle = curve.getPointAt(0.5)
    if (middle.y - f.pos.y < 80 && !sacred(middle.x, middle.z, 20)) {
      middle.y -= 4
      const end = (s: number) => middle.clone().addScaledVector(across, 14 * s)
      lamps?.add(aimed(lamp(end(-1), 0xcfe4ff, 95, 70, end(1)), 0, -1, 0, 0.35))
    }
  }
  // Long ramps sweeping along beside the course, at middle distance.
  for (const [from, share, lane, high] of [
    [-0.04, 0.2, -105, 24],
    [0.3, 0.18, 130, 42],
    [0.62, 0.2, -120, 30],
  ]) {
    const points = Array.from({ length: 9 }, (_, i) => {
      const f = track.at((from + (share * i) / 8) * track.length)
      return f.point(lane * (1 + 0.25 * Math.sin(i * 0.9)), 0).setY(f.pos.y + high + 12 * Math.sin(i * 0.7))
    })
    chain(new T.CatmullRomCurve3(points))
  }

  // Raise it all, the middle blocks with the cores that hide what stands behind them.
  for (const [name, list] of lists) {
    const [part, variant] = name.split(' ')
    const tall = /^(Slab|Zig|Twin|Lean|Block|Canyon)/.test(part)
    const far =
      part === 'TwinLink' || part.startsWith('Fixture')
        ? undefined
        : tall ? (part.startsWith('Canyon') ? 200 : TOWER_FAR) : part === 'SpanArch' || part === 'BridgePier' ? 260 : part === 'Monument' || part === 'Spire' ? 620 : part === 'Ring' ? 480 : undefined
    const made = modules(scene, assets, part, list, {
      far,
      within: part === 'Vent' || part.startsWith('Fixture') ? 320 : undefined,
      shape: variant ? hoarding(Number(variant)) : undefined,
    })
    for (const mesh of made) {
      quieten(mesh.material as T.MeshStandardMaterial)
      // Buildings and fixtures stay out of the near shadow cascades: the cached atlas has them.
      if (tall || part === 'Monument' || part.startsWith('Fixture') || part === 'Vent') mesh.userData.atlasOnly = true
    }
    const core = CORES[part]?.map(c => ({ x: c.x, z: 0, r: c.r, top: 24 }))
    if (!core) continue
    // The light form lists every instance, so it is the one that occludes.
    const whole = made.filter(mesh => mesh.userData.band?.[1] === Infinity)
    for (const mesh of whole) mesh.userData.solid = true
    if (whole.length) whole[0].userData.occluders = core
  }

  const lights = beacons.map(p => matrix(p.x, p.y, p.z, 1.6, 2.4, 1.6))
  batch(scene, new T.BoxGeometry(), new T.MeshBasicMaterial({ color: new T.Color(0xff3422).multiplyScalar(4) }), lights)

  // Streets far below, on a grid, with traffic in both directions.
  const [x0, x1, z0, z1] = theme.area ?? [center.x - 900, center.x + 900, center.z - 900, center.z + 900]
  scene.add(
    movers(1400, (i, from, way, color) => {
      const along = i % 2 === 0
      const lane = Math.floor(random() * 15)
      const back = i % 4 < 2
      const offset = back ? 3.4 : -3.4
      const y = level + 2 + (lane % 4 === 0 ? 26 : 0)
      if (along) from.set(back ? x1 : x0, y, z0 + ((lane + 0.5) / 15) * (z1 - z0) + offset)
      else from.set(x0 + ((lane + 0.5) / 15) * (x1 - x0) + offset, y, back ? z1 : z0)
      way.set(along ? (back ? x0 - x1 : x1 - x0) : 0, 0, along ? 0 : back ? z0 - z1 : z1 - z0)
      color.set(back ? 0xff5a28 : 0xbfe6ff).multiplyScalar(back ? 1.8 : 1.2)
      return [9 + random() * 14, 1.5, 24 + random() * 30]
    }),
  )
  // Air lanes and roof beacons.
  scene.add(
    movers(150, (i, from, way, color) => {
      if (i < beacons.length && i < 60) {
        from.copy(beacons[i]).setY(beacons[i].y + 3)
        way.set(1, 0, 0)
        color.set(0xff2a1a).multiplyScalar(6)
        return [4, 4, 0]
      }
      const angle = random() * 6.28
      way.set(Math.cos(angle) * 900, 0, Math.sin(angle) * 900)
      from
        .set(center.x + random() * 900 - 450, 120 + random() * 170, center.z + random() * 900 - 450)
        .addScaledVector(way, -0.5)
      color.set(random() < 0.5 ? 0xff6a38 : 0x9fdcff).multiplyScalar(3)
      return [7, 0.9, 14 + random() * 26]
    }),
  )
  // Shafts where the sky break comes past a gallery's mouth: a few, authored, and soft.
  const fall = new T.Vector3(0.34, 0.95, -0.92).normalize()
  const shafts = [
    [0.165, 19, 7],
    [0.248, -22, 9],
    [0.708, -18, 8],
    [0.775, 24, 10],
  ].map(([share, lane, wide]) => {
    const f = track.at(share * track.length)
    const foot = f.point(lane, -6)
    return new T.Matrix4().compose(
      foot,
      new T.Quaternion().setFromUnitVectors(up, fall),
      new T.Vector3(wide, 95, wide * 0.45),
    )
  })
  const lit = batch(scene, new T.CylinderGeometry(0.55, 1, 1, 24, 1, true).translate(0, 0.5, 0), shaft(), shafts)
  if (lit) lit.userData.rich = true

  const beams: T.Matrix4[] = []
  for (let i = 0; i < 5; i++) {
    const angle = heading + (i - 2) * 0.7
    const far = 380 + random() * 260
    beams.push(matrix(start.pos.x + Math.cos(angle) * far, level + 60, start.pos.z + Math.sin(angle) * far, 1, 620, 1))
  }
  const sweeping = batch(scene, new T.CylinderGeometry(34, 2.5, 1, 16, 1, true).translate(0, 0.5, 0), searchlight(), beams)
  if (sweeping) sweeping.userData.rich = true
}
