/*
 * The storm band: walls and towers of lit cloud round a sea of it, the collector spire with the
 * great ring it holds about the course, the refinery platforms adrift among them, the rod masts
 * that draw the strikes, and the pipe rack canyons the causeway runs through.
 */
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { facing, modules, stand } from '../../modules.ts'
import { env, patch, surface } from '../../shading.ts'
import type { SceneContext } from '../types.ts'
import { cloudMaterial, sea, tower } from './clouds.ts'
import { EACH, FIRST } from './clock.ts'
import { director } from './director.ts'
import { CANYONS } from './places.ts'
import { CELLS, HEART, MIDDLE } from './weather.ts'

/** The collector spire's lowest ring deck, ahead of the grid and against the heart. */
export const SPIRE = new T.Vector3(-180, 32, -820)
/** The great ring: centred on the course, through the spire at the height of its second deck. */
export const RING = {
  centre: new T.Vector3(MIDDLE.x, SPIRE.y + 218, MIDDLE.z),
  radius: Math.hypot(SPIRE.x - MIDDLE.x, SPIRE.z - MIDDLE.z),
}
/** Its twin across the ring, so that a collector stands ahead on most of the lap. */
export const TWIN = new T.Vector3(580, SPIRE.y, 807)
const PLATFORMS = ['Refinery', 'Stacks', 'Spheres', 'Derrick', 'Stores']

export function scene(world: SceneContext) {
  const { scene, assets, track, random, clear } = world
  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }
  const at = (p: T.Vector3, yaw = 0, sx = 1, sy = sx, sz = sx) => stand(p, yaw, sx, sy, sz)
  const tips: T.Vector3[] = []

  const stood = at(SPIRE, 0.4, 1.3)
  put('Spire', stood)
  // The crown, and the eight insulator stacks of the lowest ring (kit.py `spire`).
  const collector = [new T.Vector3(0, 506.5, 0)]
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    collector.push(new T.Vector3(Math.cos(a) * 127, 32, -Math.sin(a) * 127))
  }
  for (const tip of collector) tip.applyMatrix4(stood)
  put('Spire', at(TWIN, 1.1, 1.1))

  // The ring, in straight spans; those that would run into the spire are left out.
  const { centre, radius } = RING
  const spans = Math.round((Math.PI * 2 * radius) / 124)
  const from = Math.atan2(SPIRE.z - centre.z, SPIRE.x - centre.x)
  const chord = 2 * radius * Math.sin(Math.PI / spans)
  const unlit: T.Matrix4[] = []
  const onRing = (a: number) => new T.Vector3(centre.x + Math.cos(a) * radius, centre.y, centre.z + Math.sin(a) * radius)
  for (let i = 0; i < spans; i++) {
    const a = from + ((i + 0.5) / spans) * Math.PI * 2
    // Deep enough to read as a structure, its lamps in groups with dark spans between.
    if (i > 0 && i < spans - 1) {
      const span = at(onRing(a), Math.PI / 2 - a, chord / 124, 2.1, 2.1)
      if (i % 5 < 2) put('Span', span)
      else unlit.push(span)
    }
    if (i % 4 === 2) {
      const joint = from + (i / spans) * Math.PI * 2
      put('Mooring', at(onRing(joint), -joint))
    }
  }

  /** Ground taken: platforms and masts keep clear of each other. */
  const taken: [number, number, number][] = [[SPIRE.x, SPIRE.z, 175], [TWIN.x, TWIN.z, 150]]
  const open = (x: number, z: number, r: number) => taken.every(([a, b, s]) => (a - x) ** 2 + (b - z) ** 2 > (r + s) ** 2)
  const free = (x: number, z: number, r: number, low: number, high: number) => !clear.hits(x, z, r, low - 8, high + 8) && open(x, z, r)
  const beside = (d: number) => {
    const f = track.at(d)
    return { f, right: new T.Vector3(-f.forward.z, 0, f.forward.x).normalize() }
  }

  // Platforms beside the causeway, a new one every hundred metres or so, on one side or both.
  let turn = 0
  for (let d = 70; d < track.length; d += 104) {
    for (const side of turn % 3 ? [turn % 2 ? 1 : -1] : [-1, 1]) {
      // Ahead of the grid the left side stays open to the spire.
      if (side < 0 && d > 150 && d < 620) continue
      const { f, right } = beside(d)
      const kind = PLATFORMS[(turn * 2 + (side > 0 ? 1 : 0) + Math.floor(random() * 2)) % PLATFORMS.length]
      const s = 0.72 + random() * 0.45
      const y = f.pos.y - 30 + random() * 26
      for (let lane = 56 + random() * 26; lane < 170; lane += 24) {
        const p = f.pos.clone().addScaledVector(right, side * lane)
        p.y = y
        if (!free(p.x, p.z, 33 * s, y - 26 * s, y + 80 * s)) continue
        put(kind, at(p, random() * 6.28, s))
        taken.push([p.x, p.z, 33 * s])
        break
      }
    }
    turn++
  }
  // Farther out, higher and lower, the plant goes on into the murk.
  for (let i = 0; i < 90; i++) {
    const angle = random() * Math.PI * 2,
      far = 180 + random() * 640
    const x = MIDDLE.x + Math.cos(angle) * far * 1.15,
      z = MIDDLE.z + Math.sin(angle) * far
    const s = 0.7 + random() * 0.8
    const y = -90 + random() * 170 - Math.max(0, 360 - far) * 0.3
    // Nothing stands between the grid and the spire.
    if (x > -330 && x < 110 && z < -80 && z > -720) continue
    if (!free(x, z, 36 * s, y - 30 * s, y + 85 * s)) continue
    put(PLATFORMS[i % PLATFORMS.length], at(new T.Vector3(x, y, z), random() * 6.28, s))
    taken.push([x, z, 36 * s])
  }

  // Rod masts: the near ones are what the strikes find.
  for (const [d, side, lane, lift] of [
    [330, 1, 75, -6],
    [610, 1, 120, 4],
    [1010, -1, 90, -10],
    [1330, 1, 85, 0],
    [1760, -1, 100, -4],
    [2160, 1, 90, -38],
    [2480, -1, 110, 6],
    [2870, 1, 80, -8],
    [3230, -1, 95, 0],
    [3700, 1, 76, -6],
    [3830, -1, 70, -2],
    // Outside the bends, where the eye is carried.
    [180, 1, 52, -42],
    [660, -1, 55, -38],
    [1150, -1, 55, -34],
    [1870, -1, 55, -40],
    [2420, -1, 55, -32],
    [3150, 1, 50, -42],
    [3500, 1, 55, -30],
  ]) {
    const { f, right } = beside(d)
    for (let n = 0; n < 5; n++) {
      const p = f.pos.clone().addScaledVector(right, side * (lane + n * 22))
      p.y += lift
      if (!free(p.x, p.z, 11, p.y - 16, p.y + 120)) continue
      put('Rod', at(p, random() * 6.28))
      taken.push([p.x, p.z, 11])
      tips.push(p.clone().setY(p.y + 120))
      break
    }
  }

  // The canyons: pipe racks face to face along the causeway.
  const half = track.route.halfWidth
  let pick = 0
  for (const [a, b] of CANYONS)
    for (const side of [-1, 1])
      for (let d = a * track.length + 12; d < b * track.length; d += 24, pick++) {
        const { f, right } = beside(d)
        if (f.up.y < 0.75 || track.inGap(d - 12) || track.inGap(d + 12)) continue
        const along = new T.Vector3(f.forward.x, 0, f.forward.z).normalize()
        const lane = half + 6.5
        let fouls = false
        for (const z of [-12, 0, 12])
          for (const deep of [1, 5, 9]) {
            const p = f.pos.clone().addScaledVector(along, z).addScaledVector(right, side * (lane + deep))
            fouls ||= clear.hits(p.x, p.z, 1.5, f.pos.y - 20, f.pos.y + 45)
          }
        if (fouls) continue
        const p = f.pos.clone().addScaledVector(right, side * lane)
        p.y -= 2 + random() * 3
        const name = ['RackA', 'RackB', 'RackC'][(pick + Math.floor(random() * 2)) % 3]
        put(name, at(p, facing(f.forward) + (side < 0 ? Math.PI : 0)))
        taken.push([p.x + right.x * side * 5, p.z + right.z * side * 5, 9])
      }

  // Pontoons under the causeway.
  for (let d = 30; d < track.length; d += 84) {
    const f = track.at(d)
    if (f.up.y < 0.9 || track.inGap(d - 14) || track.inGap(d + 14)) continue
    const top = f.pos.clone()
    top.y -= 6.2
    if (clear.hits(top.x, top.z, 14, top.y - 34, top.y - 7)) continue
    put('Pontoon', at(top, facing(f.forward)))
  }

  const pulsing = ringPulse()
  for (const [name, list] of lists) {
    const far =
      name === 'Spire' ? 900
      : name === 'Span' ? 520
      : name.startsWith('Rack') ? 150
      : name === 'Rod' ? 240
      : PLATFORMS.includes(name) ? 190
      : undefined
    const swap = name === 'Span' ? pulsing : undefined
    for (const mesh of modules(scene, assets, name, list, { far, within: name === 'Pontoon' ? 200 : undefined, swap })) mesh.userData.atlasOnly = true
  }
  for (const mesh of modules(scene, assets, 'Span', unlit, { far: 520, keep: m => m !== 'st_glow' })) mesh.userData.atlasOnly = true

  dress(world)
  clouds(world)
  director(world, collector, tips)
}

/**
 * The ring's lamps: after a strike on the spire a surge runs round both ways from it, on the
 * storm's clock. Other materials of the span are left as they are.
 */
function ringPulse() {
  const made = new Map<T.Material, T.Material>()
  const from = Math.atan2(SPIRE.z - RING.centre.z, SPIRE.x - RING.centre.x)
  return (source: T.Material) => {
    if (source.name !== 'st_glow') return source
    let own = made.get(source)
    if (own) return own
    const lit = (source as T.MeshStandardMaterial).clone()
    lit.userData = { shared: false }
    patch(lit, 'storm ring', shader => {
      shader.uniforms.stormTime = env.time
      shader.vertexShader =
        'varying vec3 ringAt;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          ringAt = (modelMatrix*instanceMatrix*vec4(transformed, 1.)).xyz;`,
        )
      shader.fragmentShader =
        'uniform float stormTime;\nvarying vec3 ringAt;\n' +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            float since = mod(stormTime - ${FIRST.toFixed(2)}, ${(EACH * 3).toFixed(2)});
            float a = atan(ringAt.z - ${RING.centre.z.toFixed(1)}, ringAt.x - ${RING.centre.x.toFixed(1)}) - ${from.toFixed(4)};
            float off = abs(atan(sin(a), cos(a))) - since*1.5;
            totalEmissiveRadiance *= 1. + step(${FIRST.toFixed(2)}, stormTime)*5.*exp(-off*off*30.);
          }`,
        )
    })
    lit.userData.simple = new T.MeshBasicMaterial({ map: lit.map, color: 0x9adfe8, vertexColors: true })
    made.set(source, (own = lit))
    return own
  }
}

/** The cloud: a great wall behind the spire, ranks round the horizon, towers among the plant. */
function clouds({ scene, random, clear }: SceneContext) {
  const material = cloudMaterial()
  /** Masses that are seen together are one mesh, to spare draw calls. */
  const add = (...masses: T.BufferGeometry[]) => {
    const geometry = masses.length > 1 ? mergeGeometries(masses)! : masses[0]
    if (masses.length > 1) for (const g of masses) g.dispose()
    geometry.computeBoundingSphere()
    const mesh = new T.Mesh(geometry, material)
    mesh.userData.atlasOnly = true
    scene.add(mesh)
    return mesh
  }
  const ring = (angle: number, far: number) =>
    [MIDDLE.x + Math.sin(angle) * far, MIDDLE.z - Math.cos(angle) * far] as const
  // Each cell of lightning has a great tower behind it to light, and lower ones beside and
  // before it that stand black against the glow.
  CELLS.slice(0, 6).forEach((cell, i) => {
    const dx = cell.at[0] - MIDDLE.x,
      dz = cell.at[2] - MIDDLE.z
    const angle = Math.atan2(dx, -dz),
      far = Math.hypot(dx, dz)
    const group = [
      [0.02, 300, 640, i ? 620 : 1050],
      [-0.24, 80, 380, i ? 430 : 640],
      [0.22, -20, 340, i ? 390 : 580],
      [-0.09, -250, 250, 350],
    ].map(([off, out, wide, tall], n) => {
      const [x, z] = ring(angle + off, far + out)
      const s = 0.85 + random() * 0.3
      return tower(x, -380, z, wide * s, tall * s, random, n ? 17 : 26)
    })
    add(...group)
  })
  // The wall between the cells, broken so that the painted distance shows.
  const wall = Array.from({ length: 8 }, (_, i) => {
    const [x, z] = ring((i / 8) * Math.PI * 2 + 0.55 + random() * 0.2, 2250 + random() * 300)
    return tower(x, -360, z, 380 + random() * 220, 500 + random() * 420, random, 13)
  })
  for (let i = 0; i < 8; i += 2) add(wall[i], wall[i + 1])
  // Lower towers inside the ring, rising out of the sea among the platforms: the parallax.
  const near: T.BufferGeometry[][] = [[], [], [], []]
  let placed = 0
  for (let i = 0; i < 90 && placed < 17; i++) {
    const angle = random() * Math.PI * 2,
      far = 320 + random() * 640
    const x = MIDDLE.x + Math.sin(angle) * far * 1.2,
      z = MIDDLE.z - Math.cos(angle) * far
    const wide = 90 + random() * 130
    const top = -110 + random() * 120
    if (clear.hits(x, z, wide * 0.75, -600, top + wide * 0.4)) continue
    near[Math.floor((angle / (Math.PI * 2)) * 4)].push(tower(x, -300, z, wide, top + 300, random, 15))
    placed++
  }
  for (const quarter of near) if (quarter.length) add(...quarter)
  add(sea(MIDDLE, -215)).material = cloudMaterial(true)
}

/**
 * The kit's materials over every placed module take the shared occlusion, fill and rim. Low has
 * no lit materials: each carries its own stand-in.
 */
function dress({ scene, theme }: SceneContext) {
  const copies = new Map<T.Material, T.Material>()
  const rim = { color: theme.light.rim, strength: theme.fx.rim }
  const make = (source: T.MeshStandardMaterial) => {
    const own = source.clone()
    own.userData.shared = false
    own.userData.simple = low(source)
    if (source.name !== 'st_glow') surface(own, { baked: true, fill: theme.fx.fill, rim })
    return own
  }
  scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    const m = o.material as T.MeshStandardMaterial
    if (m.userData.shared && m.name?.startsWith('st_')) {
      let copy = copies.get(m)
      if (!copy) copies.set(m, (copy = make(m)))
      o.material = copy
    }
  })
}

/** The low setting's stand-in: the texture under the storm's one side of light. */
function low(source: T.MeshStandardMaterial) {
  const glow = source.name === 'st_glow'
  const material = new T.MeshBasicMaterial({
    map: source.map,
    color: glow ? new T.Color(0.85, 1, 1.05) : source.color,
    vertexColors: true,
  })
  if (glow) return material
  material.onBeforeCompile = shader => {
    shader.uniforms.stormFlash = env.flash
    shader.vertexShader =
      'varying float stormLit;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec3 n_ = normal;
        #ifdef USE_INSTANCING
          n_ = mat3(instanceMatrix)*n_;
        #endif
        n_ = normalize(mat3(modelMatrix)*n_);
        stormLit = max(0., dot(n_, normalize(vec3(${HEART.x.toFixed(3)}, .45, ${HEART.z.toFixed(3)}))));`,
      )
    shader.fragmentShader =
      'varying float stormLit;\nuniform float stormFlash;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `outgoingLight = outgoingLight*(vec3(.28,.34,.52) + stormLit*vec3(.7,.66,1.)) + vec3(.008,.01,.022);
        outgoingLight *= 1. + 1.6*stormFlash;
        #include <opaque_fragment>`,
      )
  }
  material.customProgramCacheKey = () => 'storm low'
  return material
}
