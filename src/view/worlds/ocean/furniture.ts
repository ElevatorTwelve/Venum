/* The causeway's track furniture: which modules of the kit stand where. */
import type * as T from 'three'
import { barriers, gates, moduleSkirt, wetDeck } from '../../skins.ts'
import { env, patch } from '../../shading.ts'
import type { Build } from '../types.ts'
import { openRail } from './windows.ts'

export function furniture(build: Build) {
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'lv_glow', high: 1, skip: openRail(build.track) })
  // The gate's towers are founded in the sea themselves: the shafts listed for them are not drawn.
  const shafts: T.Matrix4[] = []
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: '#ff9a34' })
}

/**
 * The deck's underside and the caps of its edges, swept by the engine with no map of their own:
 * dark wet masonry laid on them by where they are in the world.
 */
export function cap(material: T.MeshStandardMaterial, { assets }: Build) {
  let stone: T.MeshStandardMaterial | undefined
  assets.model('PierA').traverse(o => {
    const m = (o as T.Mesh).material as T.MeshStandardMaterial | undefined
    if (m?.name === 'lv_stone') stone = m
  })
  material.color.set(0x70787e)
  material.metalness = 0.04
  material.roughness = 0.72
  material.envMapIntensity = 0.4
  if (!stone?.map) return
  const map = stone.map
  patch(material, 'masonry cap', shader => {
    shader.uniforms.masonry = { value: map }
    shader.vertexShader =
      'varying vec3 capAt, capWay;\n' +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        capAt = (modelMatrix*vec4(transformed, 1.)).xyz;
        capWay = normalize(mat3(modelMatrix)*objectNormal);`,
      )
    shader.fragmentShader =
      'uniform sampler2D masonry;\nvarying vec3 capAt, capWay;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `vec3 share = pow(abs(capWay), vec3(4.));
        share /= share.x + share.y + share.z + 1e-4;
        diffuseColor.rgb *= texture2D(masonry, capAt.zy/5.).rgb*share.x + texture2D(masonry, capAt.xz/7.).rgb*share.y
          + texture2D(masonry, capAt.xy/5.).rgb*share.z;`,
      ).replace(
        '#include <opaque_fragment>',
        `// The courses show in whatever light falls on them, and the soffit is in its own shade.
        float course = texture2D(masonry, vec2(capAt.x + capAt.z, capAt.y*2.)/6.).g*share.x + texture2D(masonry, capAt.xz/4.5).g*share.y
          + texture2D(masonry, vec2(capAt.x - capAt.z, capAt.y*2.)/6.).g*share.z;
        outgoingLight *= (.2 + 4.*course)*mix(1., .3, smoothstep(.3, .8, -capWay.y));
        #include <opaque_fragment>`,
      )
  })
}

/** The baked wet deck, and on the low setting, which has no mirror, the moon's sheen on it. */
export function deck(material: T.MeshStandardMaterial, build: Build) {
  const maps = wetDeck(material, build)
  patch(material, 'moon sheen', shader => {
    shader.uniforms.sheenHigh = env.high
    shader.fragmentShader =
      'uniform float sheenHigh;\n' +
      shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // A low moon on a wet deck lays one white plate over the far bend, brighter than any
        // lamp: no direct highlight may be more than a dull glint.
        reflectedLight.directSpecular *= min(1., .07/max(1e-4, max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b))));`,
      ).replace(
        '#include <tonemapping_fragment>',
        `if (sheenHigh == 0.) {
          // Dark wet stone, with the night's sheen only where the eye grazes it.
          float graze = pow(1. - clamp(dot(normal, geometryViewDir), 0., 1.), 5.);
          gl_FragColor.rgb = gl_FragColor.rgb*.34 + vec3(.004, .013, .02)*(.85 + 3.*graze);
        }
        #include <tonemapping_fragment>`,
      )
  })
  return maps
}

export const skirt = ({ assets, theme }: Build) => moduleSkirt(assets, theme, 'Barrier', 'lv_stone')
