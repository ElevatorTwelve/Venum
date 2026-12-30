/* Ember Rift's track: the alloy deck, the sand that lies on it and the mine's furniture. */
import * as T from 'three'
import { modules } from '../../modules.ts'
import { barriers, galleries, gates, moduleSkirt, piers } from '../../skins.ts'
import { strip } from '../../strip.ts'
import { materialOf } from './kit.ts'
import { sunlit } from './sunlit.ts'
import { dressSurface } from '../../surfaces.ts'
import { env, patch } from '../../shading.ts'
import type { SurfaceMaps } from '../../pbr.ts'
import type { Build } from '../types.ts'

let dry: T.DataTexture | undefined
/** A normal map with nothing on it: no drops stand on this deck. */
function noDrops() {
  if (!dry) {
    dry = new T.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1)
    dry.needsUpdate = true
    dry.userData.shared = true
  }
  return dry
}

/**
 * The low sun drawn out along the polished lanes: long toward the eye, narrow across, torn by the
 * plate, brighter where the sun itself, shadows and all, reaches the deck.
 */
function sunStreak(material: T.MeshStandardMaterial, sunY: number) {
  const toSun = new T.Vector3(0.63, sunY, -1).normalize()
  patch(material, 'sun streak', shader => {
    shader.uniforms.streakTo = { value: toSun }
    // The first directional light is the sun: keep what is left of it after every shadow.
    const direct = T.ShaderChunk.lights_fragment_begin
    const at = direct.indexOf('getDirectionalLightInfo( directionalLight, directLight );')
    const call = direct.indexOf('RE_Direct( directLight', at)
    shader.fragmentShader =
      'uniform vec3 streakTo;\nvec3 sunLeft = vec3(0.);\n' +
      shader.fragmentShader
        .replace(
          '#include <lights_fragment_begin>',
          `${direct.slice(0, call)}
          #if ( UNROLLED_LOOP_INDEX == 0 )
            sunLeft = directLight.color;
          #endif
          ${direct.slice(call)}`,
        )
        .replace(
          '#include <opaque_fragment>',
          `{
            vec3 ray = normalize(envPos - cameraPosition);
            vec2 flat_ = normalize(ray.xz + 1e-5);
            float across = 1. - dot(flat_, normalize(streakTo.xz));
            float along = -ray.y - streakTo.y;
            float lobe = exp(-across/.0032)*exp(-along*along/.035) + .2*exp(-across/.022)*exp(-along*along/.02);
            float torn = .45 + .75*smoothstep(.25, .75, texture2D(envNoise, vec2(envPos.x*.09, envPos.z*.09)).r);
            float polished = smoothstep(.6, .34, roughnessFactor);
            float reached = smoothstep(0., .6, sunLeft.r);
            outgoingLight += vec3(1.7, .56, .09)*lobe*torn*(.3 + .7*polished)*mix(.6, 1., reached);
          }
          #include <opaque_fragment>`,
        )
  })
}

/** Heat-polished plates, 8 m to a repeat, under a film of dust and oil. */
export function road(material: T.MeshStandardMaterial, build: Build) {
  const deck = materialOf(build.assets.model('DeckMaps'))
  const wet = build.assets.surfaces
  if (!deck.map || !wet) return
  material.color.set(build.theme.road.color)
  material.roughness = material.metalness = 1
  // Dry metal: the plates' own relief is slight, so that what shines on it draws out, not ripples.
  material.normalScale.set(0.3, 0.3)
  const set = { map: deck.map, normalMap: deck.normalMap!, orm: deck.roughnessMap!, metres: 8 } as SurfaceMaps
  dressSurface(material, set, build.track.route.halfWidth * 2, 24)
  // The wear is mapped once over the whole width: two polished lanes, which draw the low sun out
  // into one long streak. 16 m of it to a repeat.
  material.roughnessMap?.repeat.set(1, 1.5)
  sunStreak(material, build.theme.sky.sunY)
  sunlit(material)
  return { grime: wet.grime, droplets: noDrops() }
}

export const skirt = ({ assets, theme }: Build) => sunlit(moduleSkirt(assets, theme, 'Barrier', 'er_concrete'))

/**
 * The dust on the deck: tongues driven in from one side, two lanes swept clean by the field,
 * and thin snakes of sand that cross it on the wind.
 */
function dust({ scene, track, assets }: Build) {
  const source = materialOf(assets.model('DustMaps'))
  const sand = source.map?.clone() ?? null
  if (sand) {
    sand.userData.shared = false
    sand.repeat.set(3, 8)
    sand.needsUpdate = true
  }
  const material = new T.MeshStandardMaterial({
    color: new T.Color(1.35, 1.45, 1.55),
    map: sand,
    alphaMap: source.alphaMap,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    roughness: 1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })
  patch(material, 'snakes', shader => {
    shader.uniforms.blow = env.time
    shader.fragmentShader =
      'uniform float blow;\n' +
      shader.fragmentShader.replace(
        '#include <alphamap_fragment>',
        `#include <alphamap_fragment>
        #ifdef USE_ALPHAMAP
          // The same cover, finer and slid across the road by the wind.
          vec2 at = vec2(vAlphaMapUv.x*.45 - blow*.09, vAlphaMapUv.y*4.3 + vAlphaMapUv.x*.9);
          float snake = smoothstep(.45, .8, texture2D(alphaMap, at).g)*smoothstep(.3, .75, texture2D(alphaMap, at*vec2(1.7, .37) + .3).g);
          diffuseColor.a = max(diffuseColor.a, snake*.55*opacity);
        #endif`,
      )
  })
  // Lying on the deck, it is left out of the deck's mirror.
  material.userData.flat = true
  sunlit(material)
  const width = track.route.halfWidth - 0.45
  const mesh = strip(track, [-width, 0.022], [width, 0.022], material, 64)
  mesh.userData.atlasOnly = true
  mesh.receiveShadow = true
  scene.add(mesh)
}

export function furniture(build: Build) {
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'er_lit' })
  /** Shafts of the deck's piers and of the gates' legs, drawn as one batch. */
  const shafts: T.Matrix4[] = []
  piers(build, 'PierHead', shafts)
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: '#ff7418', legs: 15 })
  galleries(build, 'GalleryBay', 'GalleryEnd')
  modules(build.scene, build.assets, 'PierShaft', shafts)
  dust(build)
}
