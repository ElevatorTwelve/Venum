/*
 * The mine on the mesa: the land, the excavator and the dragline under their own floods, the
 * masts, belts and trucks, the rock, and what drifts in the air.
 */
import * as T from 'three'
import { patch } from '../../shading.ts'
import { facing, modules, stand } from '../../modules.ts'
import type { SceneContext } from '../types.ts'
import { beams, devils, mist, type Beam } from './air.ts'
import { gorges, ground } from './ground.ts'
import { masts, rocks, trucks } from './layout.ts'
import { bridgeMatrix, DRAGLINE, DRAGLINE_FLOODS, EXCAVATOR, EXCAVATOR_FLOODS, giantMatrix, portalAt, type Flood } from './places.ts'
import { PLACE } from './rock.ts'
import { terrain } from './terrain.ts'

/** A material of a giant, lit by the giant's own floods, which the lamp grid cannot reach. */
function floodlit(source: T.Material, floods: Flood[], reach: number) {
  const material = source.clone() as T.MeshStandardMaterial
  material.userData = {}
  patch(material, 'floodlit ' + floods.length, shader => {
    shader.uniforms.floodAt = { value: floods.map(f => f.at) }
    shader.uniforms.floodAim = { value: floods.map(f => f.aim) }
    shader.vertexShader =
      'varying vec3 stoneAt, stoneFace;\n' + shader.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>' + PLACE)
    shader.fragmentShader =
      `uniform vec3 floodAt[${floods.length}], floodAim[${floods.length}];\nvarying vec3 stoneAt, stoneFace;\n` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          float got = 0.;
          for (int i = 0; i < ${floods.length}; i++) {
            vec3 to = floodAt[i] - stoneAt;
            float far = length(to);
            to /= max(far, 1e-3);
            float cone = smoothstep(.05, .75, dot(-to, floodAim[i]));
            got += cone*(.25 + .75*max(0., dot(stoneFace, to)))/(1. + far*far/${(reach * reach).toFixed(1)});
          }
          outgoingLight += diffuseColor.rgb*vec3(.5, .66, 1.)*got*2.6;
        }
        #include <opaque_fragment>`,
      )
  })
  return material
}

export function scene({ scene, track, assets }: SceneContext) {
  let stone: T.Material | undefined
  assets.model('Butte').traverse(o => {
    if (o instanceof T.Mesh) stone = o.material
  })
  if (stone) terrain(scene, track, stone)

  for (const [name, list] of rocks(track)) {
    const big = name === 'Butte' || name === 'Ridge' || name === 'Cuesta' || name === 'Escarpment'
    const made = modules(scene, assets, name, list, { far: big ? 420 : name === 'Talus' ? 60 : 190 })
    if (name === 'Talus') for (const mesh of made) mesh.userData.atlasOnly = true
  }

  for (const [name, giant, floods, reach] of [
    ['Excavator', EXCAVATOR, EXCAVATOR_FLOODS, 46],
    ['Dragline', DRAGLINE, DRAGLINE_FLOODS, 40],
  ] as const) {
    const cloned = new Map<T.Material, T.Material>()
    for (const mesh of modules(scene, assets, name, [giantMatrix(giant)], {
      swap: m => {
        if (m.name !== 'rw_steel') return m
        let own = cloned.get(m)
        if (!own) cloned.set(m, (own = floodlit(m, floods, reach * giant.scale)))
        return own
      },
    }))
      mesh.userData.mirrored = false
  }

  // The bridge stands in the same floods, one bank at the foot of each tower head.
  const span = bridgeMatrix()
  const banks: Flood[] = [0, 261, 522, 844].map(s => ({
    at: new T.Vector3(0, 158, -s).applyMatrix4(span),
    aim: new T.Vector3(0, -1, 0),
  }))
  const cloned = new Map<T.Material, T.Material>()
  modules(scene, assets, 'Bridge', [span], {
    swap: m => {
      if (m.name !== 'rw_steel') return m
      let own = cloned.get(m)
      if (!own) cloned.set(m, (own = floodlit(m, banks, 34)))
      return own
    },
  })

  const stands = masts(track)
  modules(scene, assets, 'FloodMast', stands.map(m => m.at), { far: 130 })
  modules(scene, assets, 'HaulTruck', trucks(track).map(t => t.at), { far: 150 })

  const height = ground(track)
  const belts: T.Matrix4[] = []
  /** A run of belt from one point to another, riding the land. */
  const run = (x0: number, z0: number, x1: number, z1: number) => {
    const length = Math.hypot(x1 - x0, z1 - z0),
      yaw = Math.atan2(x1 - x0, z1 - z0)
    for (let d = 12; d < length; d += 24) {
      const x = x0 + ((x1 - x0) * d) / length,
        z = z0 + ((z1 - z0) * d) / length
      belts.push(stand({ x, y: height(x, z), z }, yaw))
    }
  }
  run(-62, -150, -56, 190)
  run(-56, 190, 40, 290)
  run(40, 290, 330, 262)
  run(700, 290, 862, 250)
  run(-250, -520, -60, -760)
  modules(scene, assets, 'Conveyor', belts, { far: 160 })

  const lit: Beam[] = []
  for (const { head, toward } of stands)
    lit.push({ from: head, dir: toward.clone().multiplyScalar(0.62).setY(-0.78).normalize(), length: 25, spread: 8, strength: 0.05 })
  for (const [floods, scale] of [
    [EXCAVATOR_FLOODS, EXCAVATOR.scale],
    [DRAGLINE_FLOODS, DRAGLINE.scale],
  ] as const)
    for (const { at, aim } of floods) lit.push({ from: at, dir: aim, length: 72 * scale, spread: 19 * scale, strength: 0.085 })
  // Two searchlights swung up into the storm from the excavator's mast.
  const mast = new T.Vector3(0, 111, 3).applyMatrix4(giantMatrix(EXCAVATOR))
  lit.push({ from: mast, dir: new T.Vector3(0.45, 0.86, 0.24).normalize(), length: 330, spread: 26, strength: 0.07 })
  lit.push({ from: mast, dir: new T.Vector3(-0.5, 0.8, -0.34).normalize(), length: 290, spread: 22, strength: 0.05 })
  scene.add(beams(lit))

  for (const g of gorges(track)) scene.add(mist(new T.Vector3(g.x, g.floor + 2, g.z), 220, 56))

  const gate = portalAt(track)
  const frame = track.at(gate.d, undefined, gate.branch)
  modules(scene, assets, 'Portal', [stand(frame.point(0, -0.6), facing(frame.forward))])

  scene.add(
    devils(
      [
        [300, 40],
        [-190, 150],
        [930, -120],
        [110, -800],
      ].map(([x, z], i) => ({ at: new T.Vector3(x, height(x, z), z), high: 46 + 16 * (i % 3) })),
    ),
  )

  for (const { head } of stands) {
    const glow = assets.flare(0xbfd4ff, 5.5, 3.4, 0.4)
    glow.position.copy(head)
    scene.add(glow)
  }
}
