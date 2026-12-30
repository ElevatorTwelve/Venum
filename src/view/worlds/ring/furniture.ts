/* The station's track furniture: which modules of the kit stand where, and the deck itself. */
import type * as T from 'three'
import { barriers, gates, moduleSkirt } from '../../skins.ts'
import { env, patch } from '../../shading.ts'
import type { Build } from '../types.ts'

export function furniture(build: Build) {
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'rg_glow', high: 1 })
  // The departure gate stands on its own pylons: the shafts listed for it are not drawn.
  const shafts: T.Matrix4[] = []
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: '#ffa238' })
}

/** A dry plated deck in hard sunlight: no highlight on it may bleach to white. */
export function deck(material: T.MeshStandardMaterial) {
  material.envMapIntensity = 0.3
  patch(material, 'vacuum deck', shader => {
    shader.uniforms.deckHigh = env.high
    shader.vertexShader = 'varying vec2 deckAt;\n' + shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n deckAt = uv;')
    shader.fragmentShader =
      'uniform float deckHigh;\nvarying vec2 deckAt;\n' +
      shader.fragmentShader
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
      reflectedLight.directSpecular *= min(1., .06/max(1e-4, max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b))));`,
        )
        .replace(
          '#include <tonemapping_fragment>',
          `// Low draws no lamps: the amber they pool beside the rails is painted there.
      if (deckHigh == 0.) {
        float edge = smoothstep(.55, .98, abs(deckAt.x - .5)*2.);
        float pool = smoothstep(.42, .08, abs(fract(deckAt.y) - .5));
        gl_FragColor.rgb += vec3(.2, .09, .012)*edge*pool;
      }
      #include <tonemapping_fragment>`,
        )
  })
}

export function cap(material: T.MeshStandardMaterial) {
  material.color.set(0x2a2e34)
  material.metalness = 0.4
  material.roughness = 0.6
}

export const skirt = ({ assets, theme }: Build) => moduleSkirt(assets, theme, 'Barrier', 'rg_hull')
