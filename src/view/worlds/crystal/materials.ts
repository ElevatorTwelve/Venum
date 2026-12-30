/*
 * Prism Hollow's surfaces. Rock is mapped from three sides in world space, so that no piece of it,
 * however scaled or turned, stretches or shows a seam. Crystal is dark glass with its light inside
 * it and its arrises bright.
 */
import * as T from 'three'
import { env, patch } from '../../shading.ts'
import { beamGlsl, beamUniforms } from './beams.ts'
import { SUN } from './places.ts'

export type Maps = { map: T.Texture; normalMap: T.Texture; orm: T.Texture }

/** Metres of one repeat of the rock. */
const METRES = 9

const worldVaryings = `varying vec3 cyAt;\nvarying vec3 cyNormal;\n`
const worldVertex = `#include <project_vertex>
  {
    vec4 at_ = vec4(transformed, 1.);
    vec3 n_ = objectNormal;
    #ifdef USE_INSTANCING
      at_ = instanceMatrix*at_;
      // The instance's scale is divided out, or a stretched pillar leans its own light.
      mat3 im_ = mat3(instanceMatrix);
      n_ /= vec3(dot(im_[0], im_[0]), dot(im_[1], im_[1]), dot(im_[2], im_[2]));
      n_ = im_*n_;
    #endif
    cyAt = (modelMatrix*at_).xyz;
    cyNormal = normalize(mat3(modelMatrix)*n_);
  }`

function inWorld(shader: Parameters<T.Material['onBeforeCompile']>[0]) {
  shader.vertexShader = worldVaryings + shader.vertexShader.replace('#include <project_vertex>', worldVertex)
  shader.fragmentShader = worldVaryings + shader.fragmentShader
}

/** The shaft light that stands between a surface and the eye, added after the air. */
function inBeams(shader: Parameters<T.Material['onBeforeCompile']>[0]) {
  Object.assign(shader.uniforms, beamUniforms)
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${beamGlsl}`)
    .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.rgb += linearToOutputTexel(vec4(beamBefore(cyAt), 1.)).rgb;')
}

/** The three planar samples of a map and their weights. */
const triplanar = `
  vec3 cyN = normalize(cyNormal);
  vec3 cyW = pow(abs(cyN), vec3(4.));
  cyW /= cyW.x + cyW.y + cyW.z;
  vec2 cyX = cyAt.zy/${METRES.toFixed(1)}, cyY = cyAt.xz/${METRES.toFixed(1)}, cyZ = cyAt.xy/${METRES.toFixed(1)};
  #define CY3(map_) (texture2D(map_, cyX)*cyW.x + texture2D(map_, cyY)*cyW.y + texture2D(map_, cyZ)*cyW.z)
`

/** Near-black fractured rock, lit: walls, pillars, floor. */
export function rockMaterial({ map, normalMap, orm }: Maps) {
  const material = new T.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true })
  material.name = 'cy_rock'
  material.envMapIntensity = 0.35
  material.userData.shared = true
  patch(material, 'cy rock', shader => {
    inWorld(shader)
    shader.uniforms.cyMap = { value: map }
    shader.uniforms.cyBump = { value: normalMap }
    shader.uniforms.cyOrm = { value: orm }
    shader.fragmentShader =
      'uniform sampler2D cyMap, cyBump, cyOrm;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `${triplanar}
          vec3 cyOrmAt = CY3(cyOrm).rgb;
          // A second, far wider sample breaks the nine metre repeat on the big faces.
          float cyWide = texture2D(cyMap, (cyAt.xz + cyAt.y*vec2(.7, .4))/83.).g;
          // Far off the repeat gives way to its own mean, broken only by the wide patches.
          float cyFar = smoothstep(70., 260., length(cyAt - cameraPosition));
          float cyBroad = texture2D(cyMap, cyAt.xz/317. + .4).g;
          vec3 cyStone = mix(CY3(cyMap).rgb, textureLod(cyMap, vec2(.5), 12.).rgb*(.4 + cyBroad*3.), cyFar);
          // A second size of the same stone, turned, at an odd ratio to the first.
          mat2 cyTurn = mat2(.8, .6, -.6, .8);
          vec2 cyB = cyTurn*(cyW.y > .6 ? cyY : cyW.x > cyW.z ? cyX : cyZ)*.374 + .31;
          float cySecond = mix(texture2D(cyMap, cyB).g/max(textureLod(cyMap, vec2(.5), 12.).g, .01), 1., cyFar);
          diffuseColor.rgb *= cyStone*(.45 + cyWide*2.3)*(.55 + .45*mix(cyOrmAt.r, .9, cyFar))*mix(1., cySecond, .6)*1.05;`,
        )
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness*cyOrmAt.g;')
        .replace(
          '#include <normal_fragment_maps>',
          `{
            vec3 tx = texture2D(cyBump, cyX).xyz*2. - 1.;
            vec3 ty = texture2D(cyBump, cyY).xyz*2. - 1.;
            vec3 tz = texture2D(cyBump, cyZ).xyz*2. - 1.;
            vec3 bent = vec3(0., tx.y, tx.x)*cyW.x + vec3(ty.x, 0., ty.y)*cyW.y + vec3(tz.x, tz.y, 0.)*cyW.z;
            vec3 face = normalize(mat3(viewMatrix)*cyN);
            vec3 big = texture2D(cyBump, cyB).xyz*2. - 1.;
            bent += (cyW.y > .6 ? vec3(big.x, 0., big.y) : cyW.x > cyW.z ? vec3(0., big.y, big.x) : vec3(big.x, big.y, 0.))*.7;
            float cyFlat = smoothstep(45., 150., length(cyAt - cameraPosition));
            normal = normalize(mix(normal, face, .25) + mat3(viewMatrix)*bent*(1. - cyFlat));
          }`,
        )
  })
  patch(material, 'cy beams', inBeams)
  material.userData.simple = rockLow(map)
  return material
}

/** The low setting's rock: the same stone under a cold key from the breach and a violet foot. */
function rockLow(map: T.Texture) {
  const material = new T.MeshBasicMaterial({ vertexColors: true })
  material.userData.shared = true
  patch(material, 'cy rock low', shader => {
    inWorld(shader)
    // Basic materials carry no normal of their own here.
    shader.vertexShader = shader.vertexShader.replace('vec3 n_ = objectNormal;', 'vec3 n_ = normal;')
    shader.uniforms.cyMap = { value: map }
    shader.fragmentShader =
      'uniform sampler2D cyMap;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `${triplanar}
        float key = max(0., dot(cyN, vec3(.33, .9, -.29)));
        float cyWide = texture2D(cyMap, (cyAt.xz + cyAt.y*vec2(.7, .4))/83.).g;
        diffuseColor.rgb *= CY3(cyMap).rgb*(.45 + cyWide*2.3)*(vec3(.5, .54, .68) + key*vec3(.85, 1., 1.3) + max(0., -cyN.y)*vec3(.12, .05, .2));
        diffuseColor.rgb += vec3(.024, .029, .043);`,
      )
  })
  patch(material, 'cy beams', inBeams)
  return material
}

/** Rock that no lamp or shadow reaches: the roof, lit only by what was baked into its vertices. */
export function vaultMaterial(map: T.Texture) {
  const material = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
  material.userData.shared = false
  patch(material, 'cy vault', shader => {
    inWorld(shader)
    shader.vertexShader = shader.vertexShader.replace('vec3 n_ = objectNormal;', 'vec3 n_ = normal;')
    shader.uniforms.cyMap = { value: map }
    shader.uniforms.cyTier = env.tier
    shader.fragmentShader =
      'uniform sampler2D cyMap;\nuniform float cyTier;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        // Low has no grade to lift its blacks: the roof brings its own air.
        'outgoingLight += (1. - min(cyTier, 1.))*vec3(.014, .017, .026);\n#include <opaque_fragment>',
      )
    shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `${triplanar.replaceAll('/9.0', '/23.0')}
        diffuseColor.rgb *= CY3(cyMap).rgb*3.4;`,
      )
  })
  return material
}

/**
 * Crystal. Its `gem` attribute is (arris, height along the crystal, a number of its own). The body
 * is near-black glass that shines from the day above; its light stands deep and low inside it,
 * unequal from facet to facet, with fracture sheets hung in it; the arrises catch in broken runs.
 */
const gemLight = /* glsl */ `
  vec3 eye_ = normalize(gemView);
  vec3 facet = normalize(cross(dFdx(cyAt), dFdy(cyAt)));
  float facing = clamp(abs(dot(eye_, facet)), 0., 1.);
  float cut = fract(sin(dot(floor(facet*7. + .5), vec3(12.99, 78.23, 37.72)) + gemData.z*91.)*43758.5453);
  // A point some way behind the face, so that what is inside moves against it.
  vec3 q = cyAt - eye_*5. - facet*2.;
  float murk = sin(q.x*.19 + sin(q.y*.11))*sin(q.y*.07 + sin(q.z*.17))*sin(q.z*.13 + sin(q.x*.09));
  float sheet = smoothstep(.16, 0., abs(sin(dot(q, vec3(.13, .21, .08)) + .5*murk + gemData.z*20.)))
    *smoothstep(-.1, .45, sin(dot(q, vec3(-.06, .03, .11)) + gemData.z*9.));
  float root = 1. - gemData.y;
  float beat = 1. + .1*sin(gemTime*.7 + gemData.z*40. - gemData.y*5.);
  vec3 violet = vec3(.27, .022, .78);
  float share = mix(.1, 1.5, cut*cut*cut);
  vec3 light_ = violet*(.11 + .95*root*root)*(.25 + .75*facing*facing)*(.7 + .9*murk)*share*.85;
  light_ += vec3(.5, .14, 1.)*sheet*(.02 + .22*root)*facing*facing;
  // The day, caught on the faces turned to it.
  vec3 day = vec3(${SUN.x.toFixed(4)}, ${SUN.y.toFixed(4)}, ${SUN.z.toFixed(4)});
  float glint = pow(max(dot(reflect(-eye_, facet*sign(dot(facet, eye_))), day), 0.), 9.);
  light_ += vec3(.3, .42, .7)*(glint*.5 + max(dot(facet, day), 0.)*.018*(.3 + cut));
  // The arris: dead in places, bright where it is seen edge on and at the thin tip.
  float run = smoothstep(-.15, .5, sin(cyAt.y*.23 + gemData.z*47. + dot(facet, vec3(5., 3., 7.))) + .4*sin(cyAt.y*.71 + gemData.z*13.));
  float thin = pow(1. - facing, 2.);
  light_ += vec3(.6, .36, 1.)*gemData.x*run*(.05 + .6*thin + .3*smoothstep(.7, 1., gemData.y));
  light_ += vec3(.36, .06, .8)*thin*smoothstep(.75, 1., gemData.y)*.22;
  light_ *= beat;
`

export function gemMaterial() {
  const material = new T.MeshStandardMaterial({ color: 0x07040d, roughness: 0.14, metalness: 0.35 })
  material.name = 'cy_gem'
  material.envMapIntensity = 0.6
  material.userData.shared = true
  const paint = (lit: boolean) => (shader: Parameters<T.Material['onBeforeCompile']>[0]) => {
    inWorld(shader)
    if (!lit) shader.vertexShader = shader.vertexShader.replace('vec3 n_ = objectNormal;', 'vec3 n_ = normal;')
    shader.uniforms.gemTime = env.time
    shader.vertexShader =
      'attribute vec3 gem;\nvarying vec3 gemData;\nvarying vec3 gemView;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        gemData = gem;
        gemView = cameraPosition - cyAt;`,
      )
    shader.fragmentShader =
      'uniform float gemTime;\nvarying vec3 gemData;\nvarying vec3 gemView;\n' +
      shader.fragmentShader.replace(
        lit ? '#include <emissivemap_fragment>' : '#include <opaque_fragment>',
        lit
          ? `#include <emissivemap_fragment>\n{ ${gemLight} totalEmissiveRadiance += light_; }`
          : `{ ${gemLight} outgoingLight = vec3(.022, .018, .042) + light_*1.2; }\n#include <opaque_fragment>`,
      )
  }
  // Its own light carries further through the air than rock does: the great spire has to be seen.
  const clear = (shader: Parameters<T.Material['onBeforeCompile']>[0]) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      T.ShaderChunk.fog_fragment.replaceAll('vFogDepth', '(vFogDepth*.4)'),
    )
  }
  patch(material, 'cy gem', paint(true))
  patch(material, 'cy gem clear', clear)
  patch(material, 'cy beams', inBeams)
  const simple = new T.MeshBasicMaterial()
  simple.userData.shared = true
  patch(simple, 'cy gem low', paint(false))
  patch(simple, 'cy gem clear', clear)
  patch(simple, 'cy beams', inBeams)
  material.userData.simple = simple
  return material
}
