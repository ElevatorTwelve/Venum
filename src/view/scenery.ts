/*
 * The stage a world's scenery is composed on: sky, sun and fog, the free ground sites, then the
 * world's own `scenery`, its ground, and the shared treatment of kit materials.
 */
import * as T from 'three'
import type { Track } from '../race/track.ts'
import { randomSource } from '../util.ts'
import { Assets, plane } from './assets.ts'
import { basin, fluid } from './terrain.ts'
import { lighting } from './sky.ts'
import { deepened, patch, surface, surfaced } from './shading.ts'
import type { LightGrid } from './lights.ts'
import type { Imposters } from './imposter.ts'
import { Clearance, groundLevel, trackBounds } from './layout.ts'
import { worldFor } from './worlds/index.ts'
import type { SceneContext, Theme } from './worlds/types.ts'

function windows(map: T.Texture) {
  const material = new T.MeshBasicMaterial({ map, color: new T.Color(1.4, 1.4, 1.4) })
  patch(material, 'windows', shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'outgoingLight += vec3(.014, .022, .034);\n#include <opaque_fragment>',
    )
  })
  return material
}

/**
 * The kit bakes occlusion into its vertex colours. Placed scenery uses copies of its
 * materials that take it further, and share the fill and rim. Ships keep the originals.
 */
function deepen(scene: T.Scene, theme: Theme) {
  const copies = new Map<T.Material, T.Material>()
  scene.traverse(o => {
    if (!(o instanceof T.InstancedMesh)) return
    const m = o.material
    if (!(m instanceof T.MeshStandardMaterial) || !m.userData.shared || !m.vertexColors) return
    let copy = copies.get(m)
    if (!copy) {
      const own = m.clone()
      own.userData.shared = false
      // A clone drops the world's own shader hooks, and turns a stand-in material into plain data.
      for (const hook of ['onBeforeCompile', 'customProgramCacheKey'] as const)
        if (Object.hasOwn(m, hook)) Object.assign(own, { [hook]: m[hook] })
      if (m.userData.simple) own.userData.simple = m.userData.simple
      const rim = { color: theme.light.rim, strength: theme.fx.rim * 0.6 }
      // One the world has surfaced itself keeps that look: `surface` cannot be laid on twice.
      const look = surfaced.get(m)
      if (!look) surface(own, { baked: true, fill: theme.fx.fill, rim })
      else if (!look.baked) deepened(own)
      copies.set(m, (copy = own))
      // The low setting lights nothing: a facade there is its windows on a dark wall.
      if (m.emissiveMap && m.map !== m.emissiveMap) own.userData.simple = windows(m.emissiveMap)
    }
    o.material = copy
  })
}

/** Returns the clocks that animated backgrounds read. */
export function scenery(
  scene: T.Scene,
  track: Track,
  assets: Assets,
  imposters?: Imposters,
  lamps?: LightGrid,
) {
  const module = worldFor(track.world)
  const { theme } = module
  const random = randomSource(413 + track.id)
  const bounds = trackBounds(track)
  const level = groundLevel(track)
  const clocks: T.IUniform<number>[] = [lighting(scene, theme, bounds, level)]
  const sites: T.Vector3[] = []
  const { spacing, clear, share } = module.sites ?? { spacing: 77, clear: 69, share: 0.86 }
  const road = [track.frames, ...track.branches.map(b => b.frames)].flatMap(frames =>
    frames.filter((_, i) => i % 10 === 0),
  )
  const [x0, x1, z0, z1] = theme.area ?? [
    bounds.min.x - 620,
    bounds.max.x + 620,
    bounds.min.z - 620,
    bounds.max.z + 620,
  ]
  for (let x = x0; x <= x1; x += spacing)
    for (let z = z0; z <= z1; z += spacing) {
      const pos = new T.Vector3(x + random() * 18, 0, z + random() * 18)
      if (road.some(f => (f.pos.x - pos.x) ** 2 + (f.pos.z - pos.z) ** 2 < clear ** 2))
        continue
      if (random() < share) sites.push(pos)
    }
  const size = bounds.getSize(new T.Vector3())
  const center = theme.area ? new T.Vector3(350, 0, -110) : bounds.getCenter(new T.Vector3())
  const world: SceneContext = {
    scene,
    track,
    assets,
    theme,
    random,
    sites,
    level,
    center,
    radius: theme.area ? 1040 : Math.max(1040, Math.hypot(size.x, size.z) * 0.5 + 520),
    clear: new Clearance(track),
    imposters,
    lamps,
  }
  // Below this nothing can be seen, or stands.
  scene.userData.floor = level
  module.scenery(world)
  const { ground } = theme
  if (ground.kind !== 'none') {
    const material = ground.kind === 'basin' ? basin(ground, theme) : fluid(ground)
    const floor = plane(5200, 5200, material)
    // Keep the classic ground textures where they were.
    if (theme.area) floor.scale.setScalar(4200 / 5200)
    else floor.position.set(center.x, 0, center.z)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = level - (ground.kind === 'basin' ? 0 : ground.depth)
    scene.add(floor)
    if (material instanceof T.ShaderMaterial) clocks.push(material.uniforms.time)
  }
  deepen(scene, theme)
  return clocks
}
