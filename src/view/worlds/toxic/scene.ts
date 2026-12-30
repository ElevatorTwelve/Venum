/*
 * The drowned works: the mire far under the road, the broken reactor to the south with the
 * flare stack to the north, racks and halls that close on the road and open again, dead
 * mangroves in the open tar, and the far works on the horizon.
 */
import * as T from 'three'
import { modules, stand } from '../../modules.ts'
import { surface } from '../../shading.ts'
import { shaft } from '../../skins.ts'
import { lamp } from '../../lights.ts'
import type { SceneContext } from '../types.ts'
import { contacts, falls, mireLit, mireSurface, poolMap, steam } from './mire.ts'
import { beside, CANYONS, crowded, footings, hides, MIRE, MOON, TOWERS, works, type Fall } from './places.ts'
import { plume } from './plume.ts'

/** Half the footprint across the road, the depth below the pivot, and where the far form stands in. */
const SIZES = {
  Shed: { half: 13, deep: 7, tall: 22, far: 190 },
  PipeRack: { half: 7, deep: 9, tall: 17, far: 170 },
  TankTall: { half: 10, deep: 6, tall: 31, far: 190 },
  TankSphere: { half: 11, deep: 6, tall: 25, far: 190 },
  Walkway: { half: 6, deep: 9, tall: 39, far: 150 },
  Chimney: { half: 7, deep: 5, tall: 74, far: 220 },
  Crane: { half: 9, deep: 7, tall: 55, far: 220 },
  Massif: { half: 39, deep: 8, tall: 80, far: 320 },
}
type Block = keyof typeof SIZES

export function scene(world: SceneContext) {
  const { scene, assets, track, random, sites, clear, lamps } = world
  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, m: T.Matrix4) => {
    let list = lists.get(name)
    if (!list) lists.set(name, (list = []))
    list.push(m)
  }
  const at = (x: number, y: number, z: number, yaw = 0, s = 1) => stand({ x, y, z }, yaw, s)
  let skin: T.Texture | undefined
  assets.model('tx_mire').traverse(o => {
    if (o instanceof T.Mesh) skin = (o.material as T.MeshStandardMaterial).map ?? skin
  })
  skin ??= new T.Texture()
  skin.wrapS = skin.wrapT = T.RepeatWrapping

  const { vats, pours, spills, pools, inflows } = works(track)
  const map = poolMap(pools, inflows)
  scene.add(mireSurface(skin, map), steam(pours, skin))

  /** Ground already built on, as [x, z, radius]. */
  const taken: [number, number, number][] = [
    ...TOWERS.map(t => [t.at.x, t.at.z, 125 * t.size] as [number, number, number]),
  ]
  const open = (x: number, z: number, r: number) => taken.every(([a, b, s]) => (a - x) ** 2 + (b - z) ** 2 > (r + s) ** 2)
  const shafts: T.Matrix4[] = []

  for (const vat of vats) {
    put('Vat', at(vat.at.x, vat.at.y, vat.at.z, vat.d, vat.scale))
    taken.push([vat.at.x, vat.at.z, 13 * vat.scale])
  }
  for (const pour of pours) {
    put('BrokenPipe', at(pour.base.x, pour.base.y, pour.base.z, pour.yaw))
    for (const x of [7, 19]) {
      const p = new T.Vector3(x, -7, 0).applyAxisAngle(new T.Vector3(0, 1, 0), pour.yaw).add(pour.base)
      shaft(shafts, track, p, pour.yaw, 1.1)
      taken.push([p.x, p.z, 7])
    }
  }

  // The twin towers, their splits toward the course, and the clouds they still breathe out.
  for (const [i, tower] of TOWERS.entries()) {
    put(tower.name, at(tower.at.x, tower.at.y, tower.at.z, tower.face, tower.size))
    const mouth = tower.at.clone().setY(tower.at.y + 225 * tower.size)
    scene.add(plume(mouth, i ? 300 : 360, i ? 42 : 52, new T.Vector2(i ? 0.62 : 0.5, i ? 0.24 : -0.2), skin, 0.03))
  }

  const leaks: Fall[] = []
  let tanks = 0

  /** A block of the works standing beside the road, on stilts where the road has climbed. */
  const block = (name: Block, x: number, z: number, road: number, yaw: number, scale = 1): boolean => {
    const { half, deep, tall } = SIZES[name]
    const r = half * scale
    if (!open(x, z, r * 0.75) || crowded(track, { x, z }, r + 3)) return false
    // Down in the mire where it can reach it; else its foot just under the deck.
    const y = Math.max(MIRE + deep * scale * 0.4, road - 5 - deep * scale * 0.3)
    // A mass that would hide a tower gives way to a low one, or to nothing.
    if (hides(track, x, z, r * 0.6, y + tall * scale))
      return name !== 'TankTall' && block('TankTall', x, z, road, yaw, 0.55)
    put(name, at(x, y, z, yaw, scale))
    taken.push([x, z, r])
    // Its tanks leak: a rope of liquor off the side the road sees, from above the deck.
    if ((name === 'TankTall' || name === 'TankSphere' || name === 'Walkway') && ++tanks % 3 === 1) {
      let way = new T.Vector3(1, 0, 0),
        near = Infinity
      for (const f of track.frames) {
        const far = (f.pos.x - x) ** 2 + (f.pos.z - z) ** 2
        if (far < near) [near, way] = [far, new T.Vector3(f.pos.x - x, 0, f.pos.z - z).normalize()]
      }
      if (near < 90 ** 2) {
        const mouth = new T.Vector3(x, Math.min(road + 9, y + SIZES[name].tall * scale * 0.85), z).addScaledVector(way, r * 0.82)
        if (!hides(track, mouth.x, mouth.z, 6, mouth.y + 2)) leaks.push({ mouth, foot: mouth.clone().addScaledVector(way, 3).setY(MIRE) })
      }
    }
    if (y - deep * scale > MIRE - 1)
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = new T.Vector3(u * r * 0.65, -deep * scale * 0.5, v * r * 0.65).applyAxisAngle(new T.Vector3(0, 1, 0), yaw)
        shaft(shafts, track, p.add(new T.Vector3(x, y, z)), yaw, 1.1)
      }
    return true
  }

  // Canyons of the works: both sides close, no two blocks alike side by side.
  const ORDER: Block[][] = [
    ['PipeRack', 'TankTall', 'Shed', 'Walkway', 'PipeRack', 'TankSphere'],
    ['Shed', 'PipeRack', 'TankSphere', 'PipeRack', 'TankTall', 'Walkway'],
    ['TankSphere', 'Walkway', 'PipeRack', 'Shed', 'Crane', 'PipeRack'],
  ]
  CANYONS.forEach(([a, b], c) => {
    for (const side of [-1, 1]) {
      let i = c * 2 + (side > 0 ? 3 : 0)
      for (let s = a * track.length; s < b * track.length; i++) {
        const name = ORDER[c % ORDER.length][i % 6]
        const { half } = SIZES[name]
        const scale = 0.85 + random() * 0.4
        const f = track.at(s)
        const yaw = Math.atan2(-f.forward.x, -f.forward.z) + (name === 'PipeRack' || name === 'Shed' ? 0 : random() * 6.28)
        for (const more of [0, 9, 20]) {
          const p = beside(track, s, side * (track.route.halfWidth + half * scale + 4.5 + more))
          if (block(name, p.x, p.z, f.pos.y, yaw, scale)) break
        }
        // A second, taller rank behind, so that the wall overlaps into one mass.
        if (i % 2) {
          const p = beside(track, s + 14, side * (track.route.halfWidth + 52 + random() * 22))
          block(i % 4 === 1 ? 'TankTall' : 'Shed', p.x, p.z, f.pos.y + 6, random() * 6.28, 1.15)
        }
        s += name === 'PipeRack' || name === 'Shed' ? 44 * scale : half * 2.4 * scale
      }
    }
  })

  // Dead mangroves close beside the road elsewhere: what the ship passes.
  const inCanyon = (d: number) => CANYONS.some(([a, b]) => d > a * track.length - 20 && d < b * track.length + 20)
  for (let d = 30, i = 0; d < track.length; d += 58, i++) {
    if (inCanyon(d)) continue
    const f = track.at(d)
    const side = i % 2 ? 1 : -1
    const name = ['RootA', 'RootC', 'RootB'][(i * 7) % 3]
    const tall = name === 'RootC' ? 50 : name === 'RootA' ? 32 : 19
    // Their crowns stand about the deck: never a wall, never out of sight.
    const scale = Math.min(1.7, Math.max(0.55, (f.pos.y - MIRE + 4 + random() * 18) / tall))
    const p = beside(track, d, side * (track.route.halfWidth + 13 * scale + 5 + random() * 26))
    for (let n = 0, many = 3 + (i % 3); n < many; n++) {
      const which = ['RootA', 'RootC', 'RootB'][(i * 7 + n) % 3]
      const size = n ? scale * (0.5 + random() * 0.45) : scale
      const q = p.clone()
      q.x += n ? Math.cos(n * 2.4 + i) * (8 + n * 3.5) * scale : 0
      q.z += n ? Math.sin(n * 2.4 + i) * (8 + n * 3.5) * scale : 0
      const reach = 12 * size
      const high = which === 'RootC' ? 50 : which === 'RootA' ? 32 : 19
      if (!open(q.x, q.z, reach * 0.25) || crowded(track, q, reach + 2) || hides(track, q.x, q.z, reach * 0.4, MIRE + high * size)) continue
      put(which, at(q.x, MIRE - 0.5, q.z, random() * 6.28, size))
      taken.push([q.x, q.z, reach * 0.3])
    }
  }

  // Four great masses, each with open tar round it: what a stretch of the lap builds up to.
  // Each may stand at any of a few places, the first that hides no tower.
  const masses: [number, number][][] = [
    [[430, -190], [470, -150], [380, -230]],
    [[760, -60], [800, 20], [730, -160]],
    [[260, 130], [330, 160], [190, 170]],
    [[1070, -200], [1060, 40], [1090, -330]],
  ]
  for (const places of masses)
    for (const [x, z] of places) if (block('Massif', x, z, MIRE + 8, Math.atan2(x - 450, z + 110) + Math.PI, 1)) break
  // Smaller works round them, the stacks in twos and threes.
  for (const [x, z, name, s] of [
    [380, -120, 'TankSphere', 1.5], [480, -230, 'TankTall', 1.3], [350, -250, 'Chimney', 1.3], [362, -262, 'Chimney', 1.0],
    [640, -180, 'Crane', 1.2], [600, -90, 'TankTall', 1.6], [830, -110, 'Shed', 1.3], [820, 80, 'Walkway', 1.5],
    [-105, -120, 'Chimney', 1.4], [-92, -135, 'Chimney', 1.05], [-112, -104, 'Chimney', 0.8], [-120, -30, 'Shed', 1.2],
    [-85, 90, 'TankTall', 1.3], [130, -300, 'TankSphere', 1.1], [1040, -70, 'Shed', 1.6],
  ] as [number, number, Block, number][])
    block(name, x, z, MIRE + 8, x * 0.7, s)

  scene.add(falls([...pours, ...spills, ...leaks], skin))

  // Roots and tar banks over the rest of the ground: low near the course, taller far off.
  const course = track.frames.filter((_, i) => i % 8 === 0)
  for (const { x, z } of sites) {
    let away = Infinity
    for (const f of course) away = Math.min(away, Math.hypot(f.pos.x - x, f.pos.z - z))
    if (away < 24) continue
    const pick = random()
    const name = pick < 0.34 ? 'Hummock' : pick < 0.58 ? 'RootB' : pick < 0.82 ? 'RootA' : 'RootC'
    const scale = 0.6 + random() * 0.6 + Math.min(0.7, away / 500)
    const r = 12 * scale
    if (!open(x, z, r * 0.7) || clear.hits(x, z, r, MIRE - 6, MIRE + 50 * scale) || crowded(track, { x, z }, r + 2)) continue
    put(name, at(x, MIRE - 0.5 - random(), z, random() * 6.28, scale))
    taken.push([x, z, r * 0.7])
  }

  // The far works: in knots with open water between, not an even ring.
  for (let i = 0; i < 15; i++) {
    const angle = ((Math.floor(i / 3) + 0.2 + (i % 3) * 0.16 + random() * 0.08) / 5) * Math.PI * 2
    const far = 1050 + random() * 260 + (i % 3) * 60
    const x = 450 + Math.cos(angle) * far,
      z = -120 + Math.sin(angle) * far
    if (TOWERS.some(t => Math.hypot(x - t.at.x, z - t.at.z) < 260)) continue
    put('Skyline', at(x, MIRE - 1, z, -angle - Math.PI / 2 + (i % 2 ? Math.PI : 0), (i % 3 === 1 ? 1.7 : 0.7) + random() * 0.4))
  }

  for (const [name, list] of lists) {
    const far =
      name.startsWith('Reactor') ? 900
      : name === 'Vat' ? 160
      : name === 'BrokenPipe' ? 150
      : name === 'Hummock' || name.startsWith('Root') ? 130
      : name === 'Skyline' ? undefined
      : SIZES[name as Block].far
    const made = modules(scene, assets, name, list, { far })
    // Scenery stays out of the near shadow cascades: the cached atlas has it.
    for (const mesh of made) mesh.userData.atlasOnly = true
  }
  modules(scene, assets, 'PierShaft', shafts)
  scene.add(
    contacts(
      [
        ...pours.map(p => ({ x: p.foot.x, z: p.foot.z, r: 8, kind: 1 as const })),
        ...vats.map(v => ({ x: v.at.x, z: v.at.z, r: 29 * v.scale, kind: 0 as const })),
        ...TOWERS.map(t => ({ x: t.at.x, z: t.at.z, r: 300 * t.size, kind: 0 as const })),
        ...footings(shafts),
      ],
      skin,
    ),
  )

  // Lights on each split, from the liquor inside.
  for (const tower of TOWERS) {
    const face = new T.Vector3(Math.sin(tower.face), 0, Math.cos(tower.face))
    for (const [y, out, power] of [[16, 87, 700], [62, 74, 300], [118, 65, 150]]) {
      const p = tower.at.clone().addScaledVector(face, out * tower.size)
      p.y = tower.at.y + y * tower.size
      lamps?.add({ ...lamp(p, 0x6adf14, power, 90), dry: true })
    }
  }

  dress(world, map)
}

/*
 * The kit's materials over every placed module take the shared occlusion, fill and rim, the
 * pools' light from below and the mist at their feet. Low has no lit materials: each carries
 * its own stand-in.
 */
function dress({ scene, theme }: SceneContext, pools: T.Texture) {
  const copies = new Map<T.Material, T.Material>()
  const rim = { color: theme.light.rim, strength: theme.fx.rim }
  const make = (source: T.MeshStandardMaterial) => {
    const own = source.clone()
    own.userData.shared = false
    own.userData.simple = low(source)
    if (source.name === 'tx_glow') return own
    own.envMapIntensity = source.name === 'tx_rust' ? 0.45 : 0.22
    surface(own, { baked: true, fill: theme.fx.fill, rim })
    return mireLit(own, pools, 1.2)
  }
  scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    const m = o.material as T.MeshStandardMaterial
    if (m.userData.shared && m.name?.startsWith('tx_')) {
      let copy = copies.get(m)
      if (!copy) copies.set(m, (copy = make(m)))
      o.material = copy
    }
  })
}

/** The low setting's stand-in: the texture under a dim sky, keyed cold from the moon's side. */
function low(source: T.MeshStandardMaterial) {
  const glow = source.name === 'tx_glow'
  const material = new T.MeshBasicMaterial({
    map: source.map,
    color: glow ? new T.Color(1.5, 1.5, 1.5) : new T.Color(0xffffff),
    vertexColors: true,
  })
  if (glow) return material
  material.onBeforeCompile = shader => {
    shader.vertexShader =
      'varying float lowLit;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec3 n_ = normal;
        #ifdef USE_INSTANCING
          n_ = mat3(instanceMatrix)*n_;
        #endif
        lowLit = max(0., dot(normalize(mat3(modelMatrix)*n_), vec3(${MOON.join(',')})));`,
      )
    shader.fragmentShader =
      'varying float lowLit;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `outgoingLight = outgoingLight*(vec3(.24,.3,.4) + lowLit*vec3(.8,.94,1.15)) + vec3(.002,.003,.005);
        #include <opaque_fragment>`,
      )
  }
  material.customProgramCacheKey = () => 'toxic low'
  return material
}
