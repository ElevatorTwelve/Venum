/*
 * Far rock formations as upright quads. Each shape is captured once from a ring of angles into
 * an atlas of unlit colour and object-space normals, and the quads are lit like the rocks, so
 * sun, fog and quality changes need no new capture. Near and far views of a rock dissolve
 * into one another over a band of distance.
 */
import * as T from 'three'
import { patch, surface, type Look } from './shading.ts'

const VIEWS = 16
const COLUMNS = 4
const CELL = 256
/** The captured box, in the unit space of a formation: centred on its axis. */
const WIDE = 2.8
const LOW = -0.1
const HIGH = 1.1

export type Fade = { from: T.IUniform<number>; length: T.IUniform<number> }
export const fadeOf = (from: number): Fade => ({ from: { value: from }, length: { value: from * 0.12 } })

// Screen-door dissolve: the two versions of a rock keep complementary pixels.
const noise = `
  varying float fade;
  float dither(){ return fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715)))); }
`
// To the near side of a formation, so that a broad peak keeps its shape until well away.
const distance = `
  fade = clamp((length(instanceMatrix[3].xz - cameraPosition.xz) - length(instanceMatrix[0].xyz)
    - fadeFrom)/fadeLength, 0., 1.);
`

/**
 * Let the near version of a formation give way to its quad. The quad appears first, behind it,
 * and only then does the near one wear away, so no gap can open where their outlines differ.
 */
export function dissolve(material: T.Material, fade: Fade) {
  patch(material, 'dissolve', shader => {
    Object.assign(shader.uniforms, { fadeFrom: fade.from, fadeLength: fade.length })
    shader.vertexShader =
      'uniform float fadeFrom, fadeLength;\nvarying float fade;\n' +
      shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + distance)
    // Last, after every texture read: their mips come from the neighbouring pixels.
    shader.fragmentShader =
      noise +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        '#include <dithering_fragment>\nif(dither() < fade*2. - 1.) discard;',
      )
  })
}

function quad(material: T.Material, fade: Fade, normals: T.Texture) {
  patch(material, 'imposter', shader => {
    Object.assign(shader.uniforms, {
      fadeFrom: fade.from,
      fadeLength: fade.length,
      normals: { value: normals },
    })
    shader.vertexShader =
      `uniform float fadeFrom, fadeLength;
      varying float fade, turn;
      varying vec2 cell;
      varying vec3 axisX, axisY, axisZ;
      ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `vec3 ax = instanceMatrix[0].xyz, ay = instanceMatrix[1].xyz, az = instanceMatrix[2].xyz;
        vec3 root = instanceMatrix[3].xyz;
        vec3 away = cameraPosition - root;
        vec3 side = normalize(vec3(away.z, 0., -away.x + 1e-4));
        axisX = ax/dot(ax,ax); axisY = ay/dot(ay,ay); axisZ = az/dot(az,az);
        // Which captured angle this is, in the rock's own unscaled space.
        turn = atan(dot(away,axisX), dot(away,axisZ) + 1e-6) / ${((Math.PI * 2) / VIEWS).toFixed(9)};
        cell = vec2(position.x + .5, position.y);
        float across = position.x * ${WIDE.toFixed(3)} * length(vec2(dot(ax,side), dot(az,side)));
        vec3 spot = side*across + ay*mix(${LOW.toFixed(3)}, ${HIGH.toFixed(3)}, position.y);
        vec3 transformed = vec3(dot(spot,axisX), dot(spot,axisY), dot(spot,axisZ));
        ${distance}`,
      )
    // Peaks past the far plane are still silhouettes against the sky.
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      gl_Position.z = min(gl_Position.z, gl_Position.w*.99998);`,
    )
    shader.fragmentShader =
      `uniform sampler2D normals;
      varying float turn;
      varying vec2 cell;
      varying vec3 axisX, axisY, axisZ;
      vec2 atlas(float view){
        view = mod(view, ${VIEWS}.);
        return (vec2(mod(view, ${COLUMNS}.), floor(view/${COLUMNS}.)) + cell) / ${COLUMNS}.;
      }
      ` +
      noise +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `float blend = smoothstep(.2, .8, fract(turn));
          vec2 first = atlas(floor(turn)), second = atlas(floor(turn) + 1.);
          vec4 colour = mix(texture2D(map, first), texture2D(map, second), blend);
          diffuseColor.rgb *= colour.rgb;
          vec4 packedNormal = mix(texture2D(normals, first), texture2D(normals, second), blend);
          if(colour.a < .42 || dither() >= fade*2.) discard;`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `vec3 local = packedNormal.xyz*2. - 1.;
          normal = normalize(mat3(viewMatrix) * (axisX*local.x + axisY*local.y + axisZ*local.z));`,
        )
  })
}

const capture = (map: T.Texture, tint: T.Color, normal: boolean) =>
  new T.ShaderMaterial({
    vertexColors: true,
    uniforms: { map: { value: map }, repeat: { value: map.repeat }, tint: { value: tint } },
    vertexShader: `
      varying vec2 tex;
      varying vec3 shade, place;
      uniform vec2 repeat;
      void main(){
        tex = uv*repeat;
        shade = color.rgb;
        place = position;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader: normal
      ? `
      varying vec3 place;
      void main(){
        gl_FragColor = vec4(normalize(cross(dFdx(place), dFdy(place)))*.5 + .5, 1.);
      }
    `
      : `
      uniform sampler2D map;
      uniform vec3 tint;
      varying vec2 tex;
      varying vec3 shade;
      void main(){
        gl_FragColor = vec4(texture2D(map,tex).rgb*tint*shade, 1.);
      }
    `,
  })

export class Imposters {
  private atlases = new Map<number, { albedo: T.WebGLRenderTarget; normal: T.WebGLRenderTarget }>()
  private shapes = new Map<number, { geometry: T.BufferGeometry; map: T.Texture; tint: T.Color }>()
  private quad = new T.PlaneGeometry(1, 1).translate(0, 0.5, 0)
  private captured = false

  private atlas(key: number) {
    let pair = this.atlases.get(key)
    if (!pair) {
      const target = (colorSpace: T.ColorSpace) =>
        new T.WebGLRenderTarget(CELL * COLUMNS, CELL * COLUMNS, {
          colorSpace,
          generateMipmaps: true,
          minFilter: T.LinearMipmapLinearFilter,
        })
      this.atlases.set(key, (pair = { albedo: target(T.SRGBColorSpace), normal: target(T.NoColorSpace) }))
    }
    return pair
  }

  /**
   * The quads that stand in for `mesh` beyond `fade`. `look` repeats the surface treatment of
   * its material.
   */
  stand(mesh: T.InstancedMesh, fade: Fade, look: Look) {
    const key: number = mesh.geometry.userData.form ?? mesh.geometry.id
    const source = mesh.material as T.MeshLambertMaterial
    this.shapes.set(key, { geometry: mesh.geometry, map: source.map!, tint: source.color })
    const { albedo, normal } = this.atlas(key)
    const material = surface(new T.MeshLambertMaterial({ map: albedo.texture }), look)
    quad(material, fade, normal.texture)
    const far = new T.InstancedMesh(this.quad, material, mesh.count)
    far.instanceMatrix.array.set(mesh.instanceMatrix.array)
    far.count = 0
    far.visible = false
    far.frustumCulled = false
    far.userData = { dynamic: true, fade, unculled: 'culled instance by instance' }
    return far
  }

  /** Draw the atlases. Needed once, before the first frame that shows a quad. */
  capture(renderer: T.WebGLRenderer) {
    if (this.captured) return
    this.captured = true
    const scene = new T.Scene()
    const camera = new T.OrthographicCamera(-WIDE / 2, WIDE / 2, (HIGH - LOW) / 2, -(HIGH - LOW) / 2, 0.1, 12)
    const before = renderer.getRenderTarget()
    const clear = renderer.getClearColor(new T.Color())
    const alpha = renderer.getClearAlpha()
    for (const [key, { geometry, map, tint }] of this.shapes) {
      const mesh = new T.Mesh(geometry)
      mesh.frustumCulled = false
      scene.add(mesh)
      const pair = this.atlas(key)
      for (const [target, isNormal] of [
        [pair.albedo, false],
        [pair.normal, true],
      ] as const) {
        const material = capture(map, tint, isNormal)
        mesh.material = material
        // Matching colour around the silhouette keeps the smaller mips free of dark fringes.
        renderer.setClearColor(isNormal ? 0x8080ff : 0x6a5a55, 0)
        target.scissorTest = true
        for (let view = 0; view < VIEWS; view++) {
          const angle = (view / VIEWS) * Math.PI * 2
          const x = (view % COLUMNS) * CELL,
            y = Math.floor(view / COLUMNS) * CELL
          target.viewport.set(x, y, CELL, CELL)
          target.scissor.set(x, y, CELL, CELL)
          camera.position.set(Math.sin(angle) * 6, (LOW + HIGH) / 2, Math.cos(angle) * 6)
          camera.lookAt(0, (LOW + HIGH) / 2, 0)
          // Mips are built after a render, so only the last view asks for them.
          target.texture.generateMipmaps = view === VIEWS - 1
          renderer.setRenderTarget(target)
          renderer.render(scene, camera)
        }
        material.dispose()
      }
      scene.remove(mesh)
    }
    renderer.setRenderTarget(before)
    renderer.setClearColor(clear, alpha)
  }

  dispose() {
    for (const { albedo, normal } of this.atlases.values()) {
      albedo.dispose()
      normal.dispose()
    }
    this.quad.dispose()
  }
}
