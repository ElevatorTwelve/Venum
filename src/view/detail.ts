import * as T from 'three'
import { isLit, patch, type Lit } from './shading.ts'

/** The sun's cached atlas, for a theme with `light.lowShadows`: one for all, as `env` is. */
export const lowShadow = {
  lowShadowMap: { value: null as T.Texture | null },
  lowShadowMatrix: { value: new T.Matrix4() },
  lowShadowTint: { value: new T.Vector3(1, 1, 1) },
  lowShadowOn: { value: 0 },
}
const shaded = new WeakSet<T.Material>()

/**
 * `light.lowLift`: one quad over the finished Low frame, screened on. Black becomes `color`,
 * white stays white, and everything is reached alike: sky, road, ships and a world's own shaders.
 */
export function blackLift(color: number) {
  const material = new T.ShaderMaterial({
    uniforms: { lift: { value: new T.Vector3((color >> 16) & 255, (color >> 8) & 255, color & 255).divideScalar(255) } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform vec3 lift;\nvoid main() { gl_FragColor = vec4(lift, 1.); }',
    blending: T.CustomBlending,
    blendSrc: T.OneMinusDstColorFactor,
    blendDst: T.OneFactor,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), material)
  mesh.name = 'Low black lift'
  mesh.frustumCulled = false
  mesh.userData.unculled = 'covers the whole frame'
  mesh.renderOrder = 1e9
  mesh.visible = false
  return mesh
}

/** Low settings still use PBR for the road and racers. Distant architecture gets
 * a single directional light per vertex, with no reflection or texture lookups
 * for roughness and normals. Reuse these materials if the player switches back. */
export class Detail {
  private list: { mesh: T.Mesh; full: T.Material; simple: T.Material }[] = []
  private landscape: { mesh: T.Mesh; full: T.BufferGeometry; simple: T.BufferGeometry }[] = []
  private active = true
  private shadowed: boolean
  /** Scale the stand-ins' ambient and sun light, for a flash. 1 is as the theme has them. */
  lift: (by: number) => void
  constructor(scene: T.Scene, roads: T.Mesh[], light: [number[], number[]], shade?: number[]) {
    this.shadowed = !!shade
    if (shade) lowShadow.lowShadowTint.value.fromArray(shade)
    const ambient = { value: new T.Vector3().fromArray(light[0]) }
    const key = { value: new T.Vector3().fromArray(light[1]) }
    this.lift = by => {
      ambient.value.fromArray(light[0]).multiplyScalar(by)
      key.value.fromArray(light[1]).multiplyScalar(by)
    }
    const materials = new Map<T.Material, T.MeshBasicMaterial>()
    scene.traverse(mesh => {
      if (!(mesh instanceof T.Mesh) || roads.includes(mesh)) return
      // Far quads are only drawn on the high setting.
      if (!isLit(mesh.material) || mesh.userData.fade) return
      const geometry = mesh.geometry
      if (geometry.userData.coarse) {
        const simple = geometry.clone().setIndex(geometry.userData.coarse)
        simple.computeVertexNormals()
        this.landscape.push({ mesh, full: geometry, simple })
      }
      const full: Lit = mesh.material
      // A material may bring its own stand-in.
      let simple: T.MeshBasicMaterial | undefined = materials.get(full) ?? full.userData.simple
      if (simple) materials.set(full, simple)
      else {
        const glowing = full.emissiveIntensity > 1 && full.emissive.getHex() !== 0
        const light = full.color.clone().add(full.emissive.clone().multiplyScalar(full.emissiveIntensity))
        simple = new T.MeshBasicMaterial({
          color: light,
          map: full.map,
          side: full.side,
          vertexColors: full.vertexColors,
          alphaMap: full.alphaMap,
          transparent: full.transparent,
          opacity: full.opacity,
          depthWrite: full.depthWrite,
        })
        if (!glowing) {
          simple.onBeforeCompile = shader => {
            shader.uniforms.ambientTint = ambient
            shader.uniforms.sunTint = key
            shader.vertexShader =
              'varying vec3 tint;\nuniform vec3 ambientTint, sunTint;\n' +
              shader.vertexShader.replace(
                '#include <begin_vertex>',
                `
              #include <begin_vertex>
              vec3 n=normal;
              #ifdef USE_INSTANCING
                mat3 m=mat3(instanceMatrix);
                n/=max(vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])),vec3(1e-6));
                n=m*n;
              #endif
              n=normalize(mat3(modelMatrix)*n);
              float sun=max(0.,dot(n,vec3(.47,.61,-.63)));
              tint=ambientTint + sunTint*sun + n.y*.14;
            `,
              )
            shader.fragmentShader =
              'varying vec3 tint;\n' +
              shader.fragmentShader.replace(
                '#include <opaque_fragment>',
                `
              outgoingLight*=tint;
              #include <opaque_fragment>
            `,
              )
          }
        }
        materials.set(full, simple)
      }
      // A world's own stand-in as well as the engine's. What glows needs no sun.
      const glows = full.emissiveIntensity > 1 && full.emissive.getHex() !== 0
      if (shade && !glows && !shaded.has(simple)) {
        shaded.add(simple)
        patch(simple, 'low shadow', dim)
        simple.needsUpdate = true
      }
      this.list.push({ mesh, full, simple })
    })
  }

  /** Hand the atlas to the low setting's materials, once it has been drawn. */
  shadow({ map, matrix }: T.LightShadow) {
    if (!this.shadowed) return
    lowShadow.lowShadowMap.value = map?.depthTexture ?? null
    lowShadow.lowShadowMatrix.value = matrix
    lowShadow.lowShadowOn.value = Number(!!map?.depthTexture)
  }

  set(high: boolean) {
    if (this.active === high) return
    this.active = high
    for (const item of this.list) item.mesh.material = high ? item.full : item.simple
    for (const item of this.landscape) item.mesh.geometry = high ? item.full : item.simple
  }

  dispose() {
    this.set(true)
    if (this.shadowed) {
      lowShadow.lowShadowMap.value = null
      lowShadow.lowShadowOn.value = 0
    }
    for (const { simple } of this.landscape) simple.dispose()
    for (const m of new Set(this.list.map(item => item.simple))) m.dispose()
  }
}

/** Keep only `lowShadowTint` of the light where the cached atlas says the sun does not reach. */
function dim(shader: Parameters<T.Material['onBeforeCompile']>[0]) {
  Object.assign(shader.uniforms, lowShadow)
  shader.vertexShader =
    'varying vec4 shadowAt;\nuniform mat4 lowShadowMatrix;\n' +
    shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 spot = vec4(transformed, 1.);
      vec3 turned = normal;
      #ifdef USE_INSTANCING
        spot = instanceMatrix*spot;
        turned = mat3(instanceMatrix)*turned;
      #endif
      // Lifted off its own face, or it would shade itself.
      shadowAt = lowShadowMatrix*vec4((modelMatrix*spot).xyz + normalize(mat3(modelMatrix)*turned)*.6, 1.);`,
    )
  shader.fragmentShader =
    'varying vec4 shadowAt;\nuniform highp sampler2DShadow lowShadowMap;\nuniform float lowShadowOn;\nuniform vec3 lowShadowTint;\n' +
    shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `vec3 sunAt = shadowAt.xyz/shadowAt.w;
      if (lowShadowOn > 0. && all(lessThan(abs(sunAt - .5), vec3(.5))))
        outgoingLight *= mix(lowShadowTint, vec3(1.), texture(lowShadowMap, vec3(sunAt.xy, sunAt.z - .0002)));
      #include <opaque_fragment>`,
    )
}
