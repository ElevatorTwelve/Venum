/* The course's track furniture: which modules of the kit stand where, and the polished deck. */
import * as T from 'three'
import { barriers, gates, moduleSkirt } from '../../skins.ts'
import { patch, env } from '../../shading.ts'
import type { Track } from '../../../race/track.ts'
import type { SkipModule } from '../../lamps.ts'
import type { SurfaceMaps } from '../../pbr.ts'
import { dressSurface } from '../../surfaces.ts'
import type { Build } from '../types.ts'

/**
 * The one clue to the secret way: the right rail is torn out, lights and all, on the run up to
 * its mouth. The kerb stays, and ships are stopped where the rail stood as before.
 */
export const broken =
  (track: Track): SkipModule =>
  ({ d, step, side, branch }) =>
    branch < 0 &&
    track.branches.some(b => b.secret && b.side === side && d + step / 2 > b.from - 32 && d + step / 2 < b.from - 3)

export function furniture(build: Build) {
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'vd_glow', out: 0.55, high: 1, skip: broken(build.track) })
  // The gate's towers are founded in their own length: the shafts listed for them are not drawn.
  const shafts: T.Matrix4[] = []
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: '#b6a2ff' })
}

/** Polished composite plates, dry: the disk lies on them as one long warm streak. */
export function deck(material: T.MeshStandardMaterial, { assets, theme, track }: Build) {
  let sample: T.MeshStandardMaterial | undefined
  assets.model('DeckSample').traverse(o => {
    if (o instanceof T.Mesh && (o.material as T.Material).name === 'vd_deck') sample = o.material
  })
  material.color.set(theme.road.color)
  if (sample?.map) {
    material.roughness = material.metalness = 1
    material.normalScale.set(0.7, -0.7)
    const set = { map: sample.map, normalMap: sample.normalMap!, orm: sample.roughnessMap!, metres: 8 }
    dressSurface(material, set as SurfaceMaps, track.route.halfWidth * 2, 24)
  }
  patch(material, 'disk sheen', shader => {
    shader.uniforms.sheenHigh = env.high
    shader.uniforms.holeAt = env.sun
    shader.fragmentShader =
      'uniform float sheenHigh;\nuniform vec3 holeAt;\n' +
      shader.fragmentShader
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          // The disk is wide, not a point: its highlight on the plates is held to a warm sheen.
          reflectedLight.directSpecular *= min(1., .22/max(1e-4, max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b))));`,
        )
        .replace(
          '#include <opaque_fragment>',
          `{
            // The streak: wide across the disk's bearing, long along the eye's line, torn by the plates.
            vec3 seen = normalize(-vViewPosition);
            vec3 back = inverseTransformDirection(reflect(seen, normal), viewMatrix);
            vec2 flat_ = normalize(back.xz + 1e-5), to = normalize(holeAt.xz);
            float bearing = max(0., dot(flat_, to));
            float lift = back.y - holeAt.y;
            float streak = .4*pow(bearing, 160.)*exp(-lift*lift*16.) + .6*pow(bearing, 900.)*exp(-lift*lift*3.);
            // Plate by plate the polish differs, which breaks the streak along its length.
            #ifdef USE_MAP
              vec2 plate = floor(vMapUv*vec2(6., 2.));
            #else
              vec2 plate = vec2(0.);
            #endif
            streak *= .3 + 1.1*fract(sin(dot(plate, vec2(91.7, 47.3)))*437.5);
            float graze = .25 + .75*pow(1. - clamp(dot(-seen, normal), 0., 1.), 3.);
            outgoingLight += vec3(.8, .42, .14)*streak*graze*(sheenHigh > 0. ? .65 : .8);
          }
          #include <opaque_fragment>`,
        )
  })
}

/** Keep the rim of each painted shape and a breath of its fill. */
export function outline(material: T.MeshBasicMaterial) {
  patch(material, 'outlined paint', shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `vec4 painted = texture2D(map, vMapUv);
      vec2 step_ = vec2(.035, .022);
      float inner = min(
        min(texture2D(map, vMapUv + vec2(step_.x, 0.)).a, texture2D(map, vMapUv - vec2(step_.x, 0.)).a),
        min(texture2D(map, vMapUv + vec2(0., step_.y)).a, texture2D(map, vMapUv - vec2(0., step_.y)).a));
      diffuseColor *= vec4(painted.rgb, painted.a*mix(1., .1, smoothstep(.3, .7, inner)));`,
    )
  })
}

export const skirt = ({ assets, theme }: Build) => moduleSkirt(assets, theme, 'Barrier', 'vd_hull')

/** The deck's underside and edge caps: the same dark plate. */
export function cap(material: T.MeshStandardMaterial) {
  material.color.set(0x26242e)
  material.metalness = 0.4
  material.roughness = 0.55
}
