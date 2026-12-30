/*
 * The caldera: the lake and its rivers far below, islands of columnar basalt in it, cliff
 * walls that close and open along the course, the Halo round the loop with its works, and the
 * rim on the horizon.
 */
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { facing, modules, stand } from '../../modules.ts'
import { surface } from '../../shading.ts'
import type { SceneContext } from '../types.ts'
import { lamp } from '../../lights.ts'
import { CHANNELS, channels, gorge, sheet, type Fall } from './flanks.ts'
import { ash, embers, fountains, GORGE, LAKE, lavaLit, lavaRibbon, lavaSurface, plumes } from './lavaflow.ts'
import { loopRibs } from './places.ts'
import { ERUPTION } from './theme.ts'

/** Stretches of the lap, as shares of it, where cliffs close in on the road. */
const CANYONS = [
  [0.012, 0.07],
  [0.27, 0.35],
  [0.49, 0.54],
  [0.795, 0.87],
  [0.885, 0.945],
]
/** How much larger than built the crown ring stands. */
const CROWN = 1.52
/** The Halo's inner radius as built, and the outer. */
const RING = { inner: 62, outer: 72 }

export function scene(world: SceneContext) {
  const { scene, assets, track, random, sites, clear, lamps } = world
  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }
  const at = (x: number, y: number, z: number, yaw = 0, sx = 1, sy = sx, sz = sx) =>
    stand({ x, y, z }, yaw, sx, sy, sz)

  let crust: T.Texture | undefined
  assets.model('ls_crust').traverse(o => {
    if (o instanceof T.Mesh) crust = (o.material as T.MeshStandardMaterial).map ?? crust
  })
  const lake = LAKE
  scene.add(lavaSurface((crust ??= new T.Texture()), lake))
  const river = lavaRibbon(crust, false),
    pour = lavaRibbon(crust, true)
  /** Stone for what is built here, not placed from the kit: dressed with the kit's own below. */
  let stone: T.Material | undefined
  assets.model('ColumnsA').traverse(o => {
    if (o instanceof T.Mesh && o.material.name === 'ls_basalt') stone ??= o.material
  })
  const falls: Fall[] = []

  // The Halo: two rings about the loop's axis, tied over the top, on buttresses in the lake.
  const loop = track.route.loops![0]
  const box = new T.Box3()
  for (let d = loop.from; d <= loop.to; d += 2) box.expandByPoint(track.at(d).pos)
  const middle = box.getCenter(new T.Vector3())
  const sides = [box.min.x - 24, box.max.x + 24]
  for (const x of sides) {
    put('HaloFrame', at(x, middle.y, middle.z, Math.PI / 2))
    put('HaloFoot', at(x, lake - 3, middle.z, Math.PI / 2, 1, (middle.y - RING.outer - lake + 9) / 46, 1))
  }
  // And the Halo itself: a third ring, half again as large, stood across the approach behind the
  // loop, so that from the grid the whole course's landmark reads as one circle.
  const crown = new T.Vector3(middle.x, middle.y + 8, box.min.z - 40)
  put('HaloRing', at(crown.x, crown.y, crown.z, 0, CROWN))
  for (const side of [-1, 1]) put('HaloFoot', at(crown.x + side * 80, lake - 3, crown.z, 0, 0.82, 0.55, 0.82))
  for (const angle of [48, 90, 132]) {
    const t = (angle * Math.PI) / 180
    put('HaloSpan', at(middle.x, middle.y + Math.sin(t) * 68, middle.z + Math.cos(t) * 68, 0, (sides[1] - sides[0]) / 88, 1, 1))
  }

  // Forged arms carry the loop from the frame on each side: few, thick at the ring and drawn
  // in to a clamp on a saddle.
  const struts: T.Matrix4[] = []
  const up = new T.Vector3(0, 1, 0)
  loopRibs(track).forEach((d, i) => {
    if (i % 3 !== 1) return
    const f = track.at(d)
    const side = f.pos.x < middle.x ? 0 : 1
    const from = f.point(side ? 15.6 : -15.6, -2.6)
    const out = new T.Vector3(0, from.y - middle.y, from.z - middle.z).normalize()
    const end = new T.Vector3(sides[side], middle.y, middle.z).addScaledVector(out, RING.inner + 2)
    const way = end.sub(from)
    const length = way.length()
    const turn = new T.Quaternion().setFromUnitVectors(up, way.divideScalar(length))
    struts.push(new T.Matrix4().compose(from.addScaledVector(way, length / 2), turn, new T.Vector3(1, length, 1)))
  })

  /** Whether a footprint keeps clear of every road up to `top`. */
  const free = (x: number, z: number, radius: number, top: number) => !clear.hits(x, z, radius, -Infinity, top + 6)
  /** Ground taken by something large. */
  const taken: [number, number, number][] = [
    [sides[0], middle.z, 40],
    [sides[1], middle.z, 40],
    [crown.x - 80, crown.z, 30],
    [crown.x + 80, crown.z, 30],
  ]
  const open = (x: number, z: number, r: number) => taken.every(([a, b, s]) => (a - x) ** 2 + (b - z) ** 2 > (r + s) ** 2)
  const claim = (name: string, x: number, z: number, radius: number, top: number, m: T.Matrix4) => {
    if (!free(x, z, radius, top)) return false
    put(name, m)
    taken.push([x, z, radius])
    return true
  }

  // The works round the Halo: cooling towers to the dark side, furnace halls at its feet and
  // ladles pouring into the lake.
  const mouths: { x: number; y: number; z: number; wide: number }[] = []
  for (const [x, z, s] of [
    [-128, -268, 1],
    [-158, -420, 1.12],
    [-232, -336, 0.95],
    [-112, -545, 0.86],
    [101, -478, 0.66],
    [-300, -520, 1.15],
    [356, -350, 0.9],
  ]) {
    const top = lake + 130 * s
    if (claim('CoolTower', x, z, 24 * s, top, at(x, lake - 2, z, 0.4 * x, s)))
      mouths.push({ x, y: top - 6, z, wide: 34 * s })
  }
  for (const [x, z, yaw, s] of [
    [-92, -360, 0.2, 0.75],
    [-116, -170, 1.4, 0.6],
    [103, -330, 0.1, 0.8],
    [-70, -470, 0.7, 0.8],
    [190, -250, 2.2, 0.7],
  ])
    claim('Foundry', x, z, 26 * s, lake + 88 * s, at(x, lake - 3, z, yaw, s))
  for (const [x, z, yaw] of [
    [-64, -262, 0.3],
    [96, -215, -0.4],
    [-66, -560, 1.2],
    [552, -672, 2.4],
    [356, -500, 0.9],
  ])
    claim('Crucible', x, z, 23, lake + 50, at(x, lake - 1, z, yaw))

  // Cliffs: tight, then open to the distance.
  for (const [a, b] of CANYONS) {
    let i = 0
    for (const side of [-1, 1])
      for (let s = a * track.length + 48; s < b * track.length; s += 92, i++) {
        const f = track.at(s)
        if (f.up.y < 0.75) continue
        const right = new T.Vector3(f.right.x, 0, f.right.z).normalize()
        const along = new T.Vector3(f.forward.x, 0, f.forward.z).normalize()
        const name = i % 3 === 1 ? 'CliffB' : 'CliffA'
        let lane = track.route.halfWidth + 6 + random() * 4
        const fouls = () => {
          for (let z = -52; z <= 52; z += 8)
            for (const deep of [2, 10, 18]) {
              const p = f.pos.clone().addScaledVector(along, z).addScaledVector(right, side * (lane + deep))
              if (clear.hits(p.x, p.z, 5, -Infinity, f.pos.y + 80)) return true
            }
          return false
        }
        for (let n = 0; n < 4 && fouls(); n++) lane += 4
        if (fouls()) continue
        const p = f.pos.clone().addScaledVector(right, side * lane)
        const yaw = facing(f.forward) + (side < 0 ? Math.PI : 0)
        // The face reaches under the deck, and a second stretch carries it into the lake.
        put(name, at(p.x, f.pos.y - 26 + random() * 8, p.z, yaw))
        put('CliffB', at(p.x + right.x * side * 3, lake - 4, p.z + right.z * side * 3, yaw))
        for (const z of [-30, 0, 30]) taken.push([p.x + along.x * z + right.x * side * 11, p.z + along.z * z + right.z * side * 11, 16])
        // A sheet of lava over the face, at eye level, pouring into the lake.
        for (const z of i % 2 ? [-18] : [22, -34]) {
          const lip = p.clone().addScaledVector(along, z).addScaledVector(right, side * 8)
          lip.y = f.pos.y + 11 + random() * 7
          const down = lip.clone().addScaledVector(right, -side * 7).setY(lake)
          if (clear.hits(down.x, down.z, 6, lake, f.pos.y + 30)) continue
          falls.push({ top: lip, foot: down, width: 7 + random() * 5, across: along.clone() })
        }
      }
  }

  // The inner rim the secret way dives beneath, inside the long bulge of the main road.
  for (const [x, z, name, s] of [
    [548, -336, 'ColumnsA', 1.3],
    [533, -262, 'ColumnsB', 1.2],
    [556, -196, 'ColumnsB', 1.45],
    [534, -126, 'ColumnsA', 1.5],
    [505, -205, 'ColumnsA', 1.1],
    [506, -296, 'ColumnsB', 0.85],
    [430, -225, 'ColumnsA', 1.1],
    [424, -130, 'ColumnsB', 1],
  ] as const)
    claim(name, x, z, 13 * s, lake + 60 * s, at(x, lake - 3, z, x, s))

  // The gorge at the boost gap: walls close in on a river raised under the break, and three
  // falls pour off them into it.
  const leap = track.gaps.find(g => g.need)!
  const middleOfLeap = (leap.from + leap.to) / 2
  gorge(scene, track, river, leap.from - 62, leap.to + 66, 56, GORGE)
  for (const side of [-1, 1])
    for (let n = 0; n < 2; n++) {
      const f = track.at(leap.from - 22 + n * 96)
      const out = new T.Vector3(f.right.x, 0, f.right.z).normalize().multiplyScalar(side)
      const p = f.pos.clone().addScaledVector(out, track.route.halfWidth + 17 + n * 3)
      const yaw = facing(f.forward) + (side < 0 ? Math.PI : 0)
      put('CliffB', at(p.x, GORGE - 11 - n * 5, p.z, yaw))
      for (const z of [-30, 0, 30]) {
        const c = p.clone().addScaledVector(f.forward, z).addScaledVector(out, 11)
        taken.push([c.x, c.z, 16])
      }
    }
  for (const [d, side, wide, high] of [
    [leap.to + 4, 1, 14, 21],
    [middleOfLeap + 8, -1, 12, 18],
    [leap.to + 52, -1, 9, 20],
    [leap.from + 42, 1, 10, 19],
    [leap.from + 54, -1, 8, 16],
  ]) {
    const f = track.at(d)
    const out = new T.Vector3(f.right.x, 0, f.right.z).normalize().multiplyScalar(side)
    // Over the lip of the wall's face, not out in the air before it.
    const lip = f.pos.clone().addScaledVector(out, track.route.halfWidth + 22.5)
    lip.y += high
    falls.push({
      top: lip,
      foot: lip.clone().addScaledVector(out, -6).setY(GORGE),
      width: wide,
      across: f.forward.clone().setY(0).normalize(),
    })
  }

  // The channels beside the rails, and where each pours off its end.
  const beside = channels(scene, track, clear, stone ?? new T.MeshStandardMaterial(), river, lake)
  falls.push(...beside.falls)
  for (const c of CHANNELS)
    for (let d = c.from; d <= c.to; d += 40) {
      const f = track.at(d % track.length)
      const at = f.point(c.side * (track.route.halfWidth + c.out + c.width / 2 + 4), 0)
      taken.push([at.x, at.z, c.width / 2 + 7])
    }

  // Spires standing in the open lake, each with a fall down its face. They are set where the
  // road looks: so many metres past a point of the lap, and so many to one side of its heading.
  for (const [d, ahead, aside] of [
    [200, 120, -95], [700, 0, -70], [1100, 90, -60], [1100, 170, 40], [1880, 130, -60], [2290, 110, 30],
    [2290, 70, 75], [2660, 60, 55], [2905, 150, -50], [3125, 110, -20], [3125, 150, 75], [3345, 120, -25],
    [3345, 80, 60], [3960, 130, -55], [4330, 40, -62],
  ]) {
    const f = track.at(d)
    const forward = new T.Vector3(f.forward.x, 0, f.forward.z).normalize()
    const right = new T.Vector3(-forward.z, 0, forward.x)
    const p = f.pos.clone().addScaledVector(forward, ahead).addScaledVector(right, aside)
    for (let n = 0; n < 6 && clear.hits(p.x, p.z, 24, lake, lake + 80); n++) p.addScaledVector(right, Math.sign(aside) * 18)
    if (clear.hits(p.x, p.z, 24, lake, lake + 80)) continue
    // The face the fall pours down looks back at where it is seen from.
    const back = f.pos.clone().sub(p).setY(0).normalize()
    put('ColumnsB', at(p.x, lake - 4, p.z, d, 1, 1.2, 1))
    taken.push([p.x, p.z, 17])
    const face = p.clone().addScaledVector(back, 13)
    face.y = f.pos.y + 20
    falls.push({
      top: face,
      foot: face.clone().addScaledVector(back, 7).setY(lake),
      width: 11,
      across: new T.Vector3(-back.z, 0, back.x),
    })
  }

  // Islands all over the lake: low and black near the course, rising with distance.
  const course = track.frames.filter((_, i) => i % 8 === 0)
  for (const { x, z } of sites) {
    let away = Infinity
    for (const f of course) away = Math.min(away, Math.hypot(f.pos.x - x, f.pos.z - z))
    const pick = random()
    const name =
      away < 90
        ? pick < 0.72 ? 'ColumnsC' : 'ColumnsA'
        : away > 150 && pick < 0.6 ? 'Crag' : pick < 0.64 ? 'ColumnsC' : pick < 0.9 ? 'ColumnsA' : 'ColumnsB'
    let s = 0.55 + random() * 0.55 + Math.min(0.6, Math.max(0, away - 110) / 420)
    // Near the course nothing stands high enough to hide the lake.
    if (away < 110) s = Math.min(s, name === 'ColumnsC' ? 0.75 : 0.55)
    // Nothing tall stands between the grid and the Halo.
    const sight = x > -120 && x < 150 && z > crown.z && z < 120
    if (sight && name !== 'ColumnsC') continue
    if (sight) s = Math.min(s, 0.8)
    const radius = (name === 'Crag' ? 46 : name === 'ColumnsC' ? 19 : 13) * s
    // Nothing stands up into the eruption beyond the grid, and the lake keeps open water.
    if (away > 180 && random() < 0.55) continue
    if (!open(x, z, radius * 0.7) || !free(x, z, radius + 6, lake + 60 * s)) continue
    put(name, at(x, lake - 3 - random() * 6, z, random() * 6.28, s))
    taken.push([x, z, radius * 0.7])
  }

  // The caldera's rim, lower toward the eruption so that its mountain stands over it.
  const toward = Math.atan2(ERUPTION[2], ERUPTION[0])
  for (let i = 0; i < 26; i++) {
    const angle = ((i + 0.5) / 26) * Math.PI * 2
    const far = 930 + random() * 180
    const x = 280 + Math.cos(angle) * far,
      z = -350 + Math.sin(angle) * far
    const gap = Math.abs(Math.atan2(Math.sin(angle - toward), Math.cos(angle - toward)))
    const s = (0.9 + random() * 0.9) * (gap < 0.55 ? 0.45 : 1)
    put('Rim', at(x, lake - 6, z, -angle - Math.PI / 2, s))
  }

  for (const [name, list] of lists) {
    const far = name.startsWith('Cliff')
      ? 115
      : name.startsWith('Columns')
        ? 115
        : name === 'Crag'
          ? 260
        : name === 'CoolTower' || name === 'Foundry'
          ? 420
          : name === 'HaloRing'
            ? 560
            : name === 'HaloFrame'
              ? 260
            : name === 'Rim'
              ? 700
              : undefined
    const made = modules(scene, assets, name, list, { far })
    // Scenery stays out of the near shadow cascades: the cached atlas has it.
    for (const mesh of made) mesh.userData.atlasOnly = true
  }

  // The arm's geometry carries the white vertex colour the kit's materials expect. Its foot (at
  // the road) is slender, its head at the ring heavy.
  const bar = new T.CylinderGeometry(2.3, 0.85, 1, 8)
  bar.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(bar.attributes.position.count * 3).fill(0.7), 3))
  let metal: T.Material | undefined
  assets.model('HaloSpan').traverse(o => {
    if (o instanceof T.Mesh && o.material.name === 'ls_metal') metal = o.material
  })
  if (metal) {
    const mesh = new T.InstancedMesh(bar, metal, struts.length)
    struts.forEach((m, i) => mesh.setMatrixAt(i, m))
    scene.add(mesh)
  }

  // Two falls just behind the grid: what the hero shot has at its back.
  for (const [d, side, high] of [
    [-62, -1, 15],
    [-84, 1, 19],
    [-106, -1, 20],
  ]) {
    const f = track.at(track.length + d)
    const out = new T.Vector3(f.right.x, 0, f.right.z).normalize().multiplyScalar(side)
    const lip = f.pos.clone().addScaledVector(out, track.route.halfWidth + 9)
    lip.y += high
    put('ColumnsB', at(lip.x + out.x * 13, lake - 4, lip.z + out.z * 13, d, 0.9, 1.1, 0.9))
    falls.push({
      top: lip,
      foot: lip.clone().addScaledVector(out, -5).setY(lake),
      width: 7,
      across: f.forward.clone().setY(0).normalize(),
    })
  }

  // Metal poured from the foot of each frame into the lake.
  for (const x of sides) {
    const out = x < middle.x ? -1 : 1
    const top = new T.Vector3(x + out * 6, middle.y - RING.outer + 14, middle.z + 22)
    falls.push({ top, foot: new T.Vector3(x + out * 13, lake, middle.z + 30), width: 8, across: new T.Vector3(0, 0, 1) })
  }

  dress(world)

  // The sheets are merged by where they stand, so that a fall off screen costs nothing and
  // those in view cost one draw call a neighbourhood.
  const pours = new Map<string, T.BufferGeometry[]>()
  for (const fall of falls) {
    const near = `${Math.floor(fall.top.x / 260)},${Math.floor(fall.top.z / 260)}`
    if (!pours.has(near)) pours.set(near, [])
    pours.get(near)!.push(sheet(fall, pour).geometry)
    // The sheet's own light on the rock about it, high and low.
    for (const [share, power] of [
      [0.25, 60],
      [0.7, 90],
    ])
      lamps?.add({ ...lamp(fall.top.clone().lerp(fall.foot, share), 0xff5a0a, power, 30), dry: true })
  }
  for (const list of pours.values()) {
    const merged = mergeGeometries(list)!
    merged.computeBoundingSphere()
    scene.add(new T.Mesh(merged, pour))
    for (const g of list) g.dispose()
  }
  for (const spot of beside.lights) lamps?.add({ ...lamp(spot, 0xff5a0a, 26, 22), dry: true })
  scene.add(
    embers([
      ...falls.map(f => ({ x: f.foot.x, y: lake, z: f.foot.z, wide: 14 })),
      ...beside.lights.filter((_, i) => i % 3 === 0).map(p => ({ x: p.x, y: p.y - 1, z: p.z, wide: 12 })),
    ]),
    ash(),
  )

  const jets = fountains(
    [
      { x: 22, z: -372, tall: 16, wide: 3 },
      { x: 560, z: -214, tall: 30, wide: 5 },
      { x: -330, z: -720, tall: 90, wide: 9 },
      { x: 800, z: -480, tall: 70, wide: 8 },
    ],
    lake,
  )
  // Outside the flight path, rock thrown up from the river in the gorge.
  const throws = fountains(
    [
      { x: 454, z: -566, tall: 17, wide: 2.5 },
      { x: 499, z: -572, tall: 22, wide: 3 },
    ],
    GORGE,
  )
  scene.add(jets, throws, plumes(mouths))
}

/*
 * The kit's materials over every placed module take the shared occlusion, fill and rim, and
 * the lake's light from below. The engine's own underside of the deck takes the light too.
 * Low has no lit materials: each carries its own stand-in.
 */
function dress({ scene, theme }: SceneContext) {
  const level = LAKE
  const copies = new Map<T.Material, T.Material>()
  const rim = { color: theme.light.rim, strength: theme.fx.rim }
  const make = (source: T.MeshStandardMaterial) => {
    const own = source.clone()
    own.userData.shared = false
    own.userData.simple = low(source, level)
    if (source.name === 'ls_glow') return own
    // Rock takes no rim: its edges are lit by the eruption's side, or from below, or not at all.
    const rock = source.name === 'ls_basalt'
    if (rock) own.envMapIntensity = 0.45
    surface(own, { baked: true, fill: theme.fx.fill, ...(!rock && { rim }) })
    return lavaLit(own, level, rock ? 1.15 : 0.85)
  }
  scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    const m = o.material as T.MeshStandardMaterial
    if (m.userData.shared && m.name?.startsWith('ls_')) {
      // The lit panels of the barriers were already swapped for the running copy.
      let copy = copies.get(m)
      if (!copy) copies.set(m, (copy = make(m)))
      o.material = copy
    }
  })
}

/** The low setting's stand-in: the texture under a dim sky, warmed from below. */
function low(source: T.MeshStandardMaterial, level: number) {
  const glow = source.name === 'ls_glow'
  // Heat shields and steel carry no map here: at this size their panels would read as tiles.
  const bare = source.name === 'ls_shield' || source.name === 'ls_metal'
  const material = new T.MeshBasicMaterial({
    map: bare ? null : source.map,
    color: glow ? new T.Color(1.5, 1.5, 1.5) : bare ? new T.Color(source.name === 'ls_metal' ? 0x2c2930 : 0x3a3236) : source.color,
    vertexColors: true,
  })
  if (glow) return material
  material.onBeforeCompile = shader => {
    shader.uniforms.lavaLevel = { value: level }
    shader.vertexShader =
      'varying vec2 lowLit;\nuniform float lavaLevel;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 from_ = vec4(transformed, 1.);
        vec3 n_ = normal;
        #ifdef USE_INSTANCING
          from_ = instanceMatrix*from_;
          n_ = mat3(instanceMatrix)*n_;
        #endif
        from_ = modelMatrix*from_;
        n_ = normalize(mat3(modelMatrix)*n_);
        lowLit = vec2(max(0., dot(n_, vec3(.55,.35,-.75))),
          exp(-max(from_.y - lavaLevel, 0.)/30.)*clamp(.7 - .6*n_.y, 0., 1.));`,
      )
    shader.fragmentShader =
      'varying vec2 lowLit;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `outgoingLight = outgoingLight*(vec3(.66,.6,.82) + lowLit.x*vec3(.9,.4,.2))
          + lowLit.y*vec3(.075,.018,.006) + vec3(.014,.013,.026);
        #include <opaque_fragment>`,
      )
  }
  material.customProgramCacheKey = () => 'lava low'
  return material
}

/** The engine's underside and edge caps: dark stone, lit from below by the flows. */
export function cap(material: T.MeshStandardMaterial) {
  material.color.set(0x2a262c)
  lavaLit(material, LAKE, 1.1)
}
