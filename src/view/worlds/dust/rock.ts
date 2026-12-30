/*
 * The one stone of the mesa: bedded sandstone on what stands, rippled sand on what lies flat,
 * both laid by where a point is in the world, so that terrain, cliffs and the kit's rocks join
 * without a seam and nothing is stretched.
 */
import * as T from 'three'
import { env, patch } from '../../shading.ts'

export type RockMaps = { rock: T.Texture; rockNormal: T.Texture; sand: T.Texture; sandNormal: T.Texture }

/** World place and normal of a vertex, for plain, instanced and batched meshes. */
export const PLACE = `
  vec4 stoneWorld = vec4(transformed, 1.);
  vec3 stoneUp = objectNormal;
  #ifdef USE_BATCHING
    stoneWorld = batchingMatrix*stoneWorld;
    stoneUp = mat3(batchingMatrix)*stoneUp;
  #endif
  #ifdef USE_INSTANCING
    stoneWorld = instanceMatrix*stoneWorld;
    stoneUp = mat3(instanceMatrix)*stoneUp;
  #endif
  stoneAt = (modelMatrix*stoneWorld).xyz;
  stoneFace = normalize(mat3(modelMatrix)*stoneUp);`

const SHARE = `
  vec3 share = pow(abs(stoneFace), vec3(6.));
  share /= share.x + share.y + share.z;
  float lies = smoothstep(.86, .97, stoneFace.y);`

export function rockMaterial(maps: RockMaps) {
  const material = new T.MeshStandardMaterial({ color: 0xd6c4c0, roughness: 0.94, metalness: 0, vertexColors: true, side: T.DoubleSide })
  const uniforms = (shader: Parameters<T.Material['onBeforeCompile']>[0]) => {
    shader.uniforms.stoneMap = { value: maps.rock }
    shader.uniforms.sandMap = { value: maps.sand }
    shader.vertexShader = 'varying vec3 stoneAt, stoneFace;\n' + shader.vertexShader
    shader.fragmentShader = 'uniform sampler2D stoneMap, sandMap;\nvarying vec3 stoneAt, stoneFace;\n' + shader.fragmentShader
  }
  const colour = `${SHARE}
    vec3 bedded = texture2D(stoneMap, stoneAt.zy/12.).rgb*share.x + texture2D(stoneMap, stoneAt.xy/12.).rgb*share.z
      + texture2D(stoneMap, stoneAt.xz/19.).rgb*share.y;
    // Broad stains and the beds' own colours keep the repeat from showing.
    float broad = texture2D(stoneMap, vec2((stoneAt.x + stoneAt.z)/170., stoneAt.y/47.)).g;
    bedded *= .55 + 1.9*broad;
    vec3 sanded = texture2D(sandMap, stoneAt.xz/10.).rgb*(.6 + 1.6*texture2D(sandMap, stoneAt.xz/83.).g)*.8;
    vec3 stone = mix(bedded, sanded, lies);
    // Weathered dull: a third of the colour gone and half the value.
    diffuseColor.rgb *= mix(vec3(dot(stone, vec3(.3, .6, .1))), stone, .68)*.56;`
  patch(material, 'mesa stone', shader => {
    uniforms(shader)
    shader.uniforms.stoneNormal = { value: maps.rockNormal }
    shader.uniforms.sandNormal = { value: maps.sandNormal }
    shader.uniforms.stoneSun = env.sun
    shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>' + PLACE)
    shader.fragmentShader =
      'uniform sampler2D stoneNormal, sandNormal;\nuniform vec3 stoneSun;\n' +
      shader.fragmentShader
        .replace('#include <map_fragment>', colour)
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          // A face toward the low sun is not one red sheet: it is lit along the proud beds only,
          // and black between them.
          float ledge = texture2D(stoneMap, vec2((stoneAt.x - stoneAt.z)/130., stoneAt.y/17.)).r;
          float facing_ = smoothstep(.12, .5, dot(stoneFace, stoneSun))*(1. - lies);
          reflectedLight.directDiffuse *= mix(1., .12 + 3.4*smoothstep(.3, .42, ledge), facing_)*mix(1., 1.7, facing_);
          reflectedLight.directDiffuse *= mix(1., .45, lies);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `{
            // Each projection's slope is added to the face in the world, then turned to the eye.
            vec2 tx = texture2D(stoneNormal, stoneAt.zy/12.).xy*2. - 1.;
            vec2 tz = texture2D(stoneNormal, stoneAt.xy/12.).xy*2. - 1.;
            vec2 ty = texture2D(sandNormal, stoneAt.xz/10.).xy*2. - 1.;
            float near = 1. - smoothstep(20., 70., length(vViewPosition));
            tx += (texture2D(stoneNormal, stoneAt.zy/3.1).xy*2. - 1.)*.6*near;
            tz += (texture2D(stoneNormal, stoneAt.xy/3.1).xy*2. - 1.)*.6*near;
            vec3 bent = vec3(0., tx.y, tx.x)*share.x + vec3(tz.x, tz.y, 0.)*share.z + vec3(ty.x, 0., ty.y)*share.y;
            vec3 world = normalize(inverseTransformDirection(normal, viewMatrix) + bent*1.5);
            normal = normalize((viewMatrix*vec4(world, 0.)).xyz);
          }`,
        )
  })
  // Low: the maps as they are, under the red slit from the west and the dull sky above.
  const simple = new T.MeshBasicMaterial({ color: material.color, vertexColors: true })
  patch(simple, 'mesa stone low', shader => {
    uniforms(shader)
    shader.uniforms.stoneSun = env.sun
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + PLACE.replace('objectNormal', 'normal'))
    shader.fragmentShader =
      'uniform vec3 stoneSun;\n' +
      shader.fragmentShader
        .replace('#include <map_fragment>', colour)
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight *= vec3(.62,.46,.46) + vec3(2.6,.62,.3)*max(0., dot(stoneFace, stoneSun)) + vec3(.3,.22,.24)*max(0., stoneFace.y);
          #include <opaque_fragment>`,
        )
  })
  material.userData.simple = simple
  return material
}
