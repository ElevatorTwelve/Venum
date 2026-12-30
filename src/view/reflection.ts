import * as T from 'three'
import type { Frame } from '../race/track.ts'
import { env, noise, patch } from './shading.ts'
import { seeing } from './cascades.ts'
import type { Theme } from './worlds/types.ts'

/* One mirror per world. Its uniforms are shared, so any wet material can sample it. */
const mirror = {
  mirrorTexture: { value: null as T.Texture | null },
  mirrorMatrix: { value: new T.Matrix4() },
  mirrorUp: { value: new T.Vector3(0, 1, 0) },
  mirrorPoint: { value: new T.Vector3() },
  wetness: { value: 0 },
}

/**
 * For the post chain and the weather: `ssr` while screen-space reflections run, `damp` on a
 * world whose road is wet, `rain` while drops are falling.
 */
export const wetSurface = {
  ssr: { value: 0 },
  damp: { value: 0 },
  rain: { value: 0 },
  clock: { value: 0 },
  /** Where water stands: a tiling grey field, the shared noise unless the assets bring a mask. */
  puddles: { value: null as T.Texture | null },
}

/* Rings spreading where drops strike: the slope of the water at `p`, metres. */
const rings = `
  vec2 ringSlope(vec2 p, float scale, float seed){
    vec2 q = p*scale, cell = floor(q), at = fract(q);
    vec2 h = fract(sin(vec2(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3))) + seed)*43758.5453);
    float life = fract(rainClock*1.7 + h.x*7.31);
    vec2 o = at - (.3 + .4*h);
    float d = length(o), band = d - life*.3;
    return o/max(d, 1e-3) * sin(band*48.) * exp(-abs(band)*24.) * (1. - life)*(1. - life);
  }
`

type Streak = NonNullable<Theme['road']['streak']>

/**
 * Puddles that mirror the road plane: `puddles` is the share of the surface under water.
 * The reflection fades where a surface leaves that plane, as on crests, loops and forks.
 */
function wet(
  material: T.MeshStandardMaterial,
  strength: number,
  puddles: number,
  smear = 0,
  streak: Streak = {},
) {
  const { dry = false, length = 1, width = 1, sharpness = 1 } = streak
  const shape = new T.Vector4(length, width, sharpness, streak.strength ?? 1)
  material.userData.mirrorStrength = strength
  wetSurface.puddles.value ??= noise()
  patch(material, dry ? 'dry' : 'wet', shader => {
    Object.assign(shader.uniforms, mirror, {
      streakShape: { value: shape },
      mirrorStrength: { value: strength },
      puddles: { value: puddles },
      puddleNoise: wetSurface.puddles,
      mirrorSmear: { value: smear },
      ssrOn: wetSurface.ssr,
      damp: wetSurface.damp,
      rain: wetSurface.rain,
      rainClock: wetSurface.clock,
    })
    shader.vertexShader =
      'uniform mat4 mirrorMatrix;\nvarying vec4 reflected;\nvarying vec3 mirrorSpot;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        mirrorSpot = (modelMatrix * vec4(transformed,1.)).xyz;
        reflected = mirrorMatrix * vec4(mirrorSpot,1.);`,
      )
    shader.fragmentShader =
      `uniform sampler2D mirrorTexture, puddleNoise;
      uniform float wetness, mirrorStrength, puddles, mirrorSmear;
      uniform vec3 mirrorUp, mirrorPoint;
      varying vec4 reflected;
      varying vec3 mirrorSpot;
      uniform float ssrOn, damp, rain, rainClock;
      uniform vec4 streakShape;
      ${dry ? '#define DRY_DECK' : ''}
      #define WET_ROAD
      float gutter = 0.;
      float puddle = 0.;
      float planar = 0.;
      vec2 struck = vec2(0.);
      ${rings}
      ` +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          #ifndef DRY_DECK
          if (wetness > 0.) {
            float level = texture2D(puddleNoise, mirrorSpot.xz/97.).r*.75
              + texture2D(puddleNoise, mirrorSpot.zx/23.+.3).g*.25;
            float cut = mix(.74,.34,puddles);
            // Wet all over, with soft shallows where it stands deeper: no shorelines.
            puddle = smoothstep(cut-.19, cut+.16, level);
            roughnessFactor = mix(clamp(roughnessFactor*.8, .26, .5), .2, puddle);
            roughnessFactor = mix(roughnessFactor, .08, gutter);
            diffuseColor.rgb *= .84 - .2*puddle;
          }
          #endif`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          if (rain > 0.) {
            float range = 1. - smoothstep(18., 48., length(vViewPosition));
            if (range > 0.) {
              struck = (ringSlope(mirrorSpot.xz, 2.3, 0.) + ringSlope(mirrorSpot.xz + 7.7, 3.1, 5.)) * range * rain;
              normal = normalize(normal + mat3(viewMatrix)*vec3(struck.x, 0., struck.y) * (.12 + .45*puddle));
            }
          }`,
        )
        // Water is a near-perfect mirror, and a bright light in it, the sun or one of the lamps of
        // the environment, would bloom into a white patch that hides the road. Highlights roll off
        // above half white. The mirrored image is added later and stays sharp.
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          vec3 glint = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
          float over = max(0., max(glint.r, max(glint.g, glint.b)) - .4);
          float held = over > 0. ? (.4 + over/(1. + 2.2*over)) / (.4 + over) : 1.;
          reflectedLight.directSpecular *= held;
          reflectedLight.indirectSpecular *= held;`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        if (wetness > 0.) {
          vec2 uvR = 0.5 + 0.5 * reflected.xy / max(reflected.w, 1e-4);
          #ifdef USE_NORMALMAP
            vec2 ripple = texture2D(normalMap, vNormalMapUv).rg - .5;
            uvR += ripple * vec2(.022, .075) * (1. - .6*gutter);
          #endif
          uvR += struck * .012;
          // A wet road does not copy the city: each light is drawn out toward the eye into a
          // long broken streak, far longer than wide and longer the farther off it is. Only the
          // thin film in the gutter still shows an image. The footprint is left to the
          // sampler's anisotropy.
          float far_ = smoothstep(6., 75., length(vViewPosition));
          float reach = (.085 + .13*far_) * (1. - .3*puddle) * (ssrOn > 0. ? 1. : .5) * (1. - .92*gutter)
            * streakShape.x;
          float grain = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          vec2 across_ = vec2(reach*.055*streakShape.y + .0006, 0.), down = vec2(0., reach/3.6 + .001);
          across_ /= streakShape.z;
          down /= streakShape.z;
          vec3 image = vec3(0.), brightest = vec3(0.);
          float weights = 0.;
          for (int k = -2; k <= 2; k++) {
            float at = (float(k) + grain - .5)/2.6;
            vec3 c = textureGrad(mirrorTexture, uvR + vec2(0., at*reach), across_*(1. + mirrorSmear*3.), down).rgb;
            float w = (1. - abs(at)*.85) * (1. + .5*min(3., max(c.r, max(c.g, c.b))));
            image += c*w;
            weights += w;
            brightest = max(brightest, c);
          }
          image /= weights;
          // The film is uneven, which tears the streaks into dashes.
          float broken = texture2D(puddleNoise, vec2(mirrorSpot.x*.21 + mirrorSpot.z*.05, mirrorSpot.z*.21)).g;
          #ifndef DRY_DECK
            image *= mix(.35 + 1.3*broken, 1., gutter);
          #endif
          image /= 1. + .3*max(image.r, max(image.g, image.b));
          // A reflection is never brighter than what it shows.
          image = min(image, brightest);
          float fade = 1. - smoothstep(.42,.51,max(abs(uvR.x-.5),abs(uvR.y-.5)));
          float slack = 1. + .02*length(vViewPosition);
          float level = smoothstep(.9,.985, dot(normalize((vec4(nonPerturbedNormal,0.)*viewMatrix).xyz), mirrorUp))
            * (1. - smoothstep(slack, slack*2.5, abs(dot(mirrorSpot-mirrorPoint, mirrorUp))));
          #ifdef DRY_DECK
            float gloss = 1.;
          #else
            float gloss = clamp(1.1-roughnessFactor*1.6,0.,1.);
          #endif
          float fresnel = pow(1.-clamp(dot(geometryViewDir,normal),0.,1.),3.);
          planar = fade * level * step(1e-4, reflected.w);
          float mixAmount = min(.95, wetness * mirrorStrength * gloss * planar *
            (.3 + .68 * fresnel) * mix(.92, 1.12, puddle) * streakShape.w);
          outgoingLight = outgoingLight * (1. - .32*mixAmount) + image * mixAmount;
        }
        #include <opaque_fragment>
        #ifdef OPAQUE
          // What the mirror cannot show is left to the screen-space reflections.
          if (ssrOn > 0.) {
            float gloss = clamp(1.15 - roughnessFactor*1.5, 0., 1.);
            gl_FragColor.a = 1. - damp * min(1., mirrorStrength) * gloss * (1. - planar*wetness);
          }
        #endif
      `,
        )
  })
  material.userData.mirrored = true
  return material
}

/**
 * For ice, water and oil lying on the road. These meshes are hidden from the mirror pass,
 * which they sample. On a world whose road has no mirror they keep their plain finish.
 */
export const slickMaterial = <M extends T.MeshStandardMaterial>(material: M) =>
  wet(material, 1.15, 1, 2.6) as M

/** A local tangent plane keeps the wet surface reflective even on banked curves. */
export class RoadReflection {
  // Half float, so that a sky or a lamp does not clip to the same white in the water.
  private target = new T.WebGLRenderTarget(480, 270, {
    type: T.HalfFloatType,
    anisotropy: 4,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  private camera = new T.PerspectiveCamera()
  private size = 0
  private facing = new T.Vector3()
  private plane = new T.Plane()
  private clip = new T.Vector4()
  private q = new T.Vector4()
  private hidden = new WeakMap<T.Scene, T.Object3D[]>()
  strength: number

  constructor(material: T.MeshStandardMaterial, strength: number, puddles = 0.5, streak?: Streak) {
    this.strength = strength
    // The mirror sees the see-through things too, which the eye draws on their own.
    seeing(this.camera.layers)
    mirror.mirrorTexture.value = this.target.texture
    wet(material, strength, puddles, 0, streak)
  }

  /** Wet surfaces other than the road, flat decals and props too small to see in it, found once. */
  private slicks(scene: T.Scene, floors: T.Object3D[]) {
    let list = this.hidden.get(scene)
    if (!list) {
      const found: T.Object3D[] = []
      scene.traverse(o => {
        if (!(o instanceof T.Mesh) || floors.includes(o)) return
        if (o.material.userData.mirrored || o.material.userData.flat || o.userData.small) found.push(o)
      })
      this.hidden.set(scene, (list = found))
    }
    return list
  }

  /** Where the mirror is drawn. */
  get buffer() {
    return this.target
  }

  /** `width` of the image in texels. Without a mirror the buffer keeps its smallest. */
  quality(width: number) {
    const size = width || 384
    if (size === this.size) return
    this.size = size
    this.target.setSize(size, (size * 9) / 16)
  }

  render(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    eye: T.PerspectiveCamera,
    floors: T.Object3D[],
    f: Frame,
    enabled: boolean,
    /** Cull for the reflected camera. */
    prepare?: (camera: T.PerspectiveCamera) => void,
  ) {
    this.plane.setFromNormalAndCoplanarPoint(f.up, f.pos)
    // From below the deck there is nothing right to show.
    enabled &&= this.plane.distanceToPoint(eye.position) > 0.3
    mirror.wetness.value = Number(enabled)
    if (!enabled) return
    mirror.mirrorUp.value.copy(f.up)
    mirror.mirrorPoint.value.copy(f.pos)
    const camera = this.camera
    camera.position.copy(eye.position).addScaledVector(f.up, -2 * this.plane.distanceToPoint(eye.position))
    camera.up.set(0, 1, 0).applyQuaternion(eye.quaternion).reflect(f.up)
    eye.getWorldDirection(this.facing).reflect(f.up).add(camera.position)
    camera.lookAt(this.facing)
    camera.updateMatrixWorld()
    camera.projectionMatrix.copy(eye.projectionMatrix)
    camera.far = eye.far
    prepare?.(camera)
    mirror.mirrorMatrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    // Oblique near plane, following the method in Three.js Reflector.
    this.plane.applyMatrix4(camera.matrixWorldInverse)
    const n = this.plane.normal
    const clip = this.clip.set(n.x, n.y, n.z, this.plane.constant)
    const p = camera.projectionMatrix.elements
    this.q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14])
    clip.multiplyScalar(2 / clip.dot(this.q))
    p[2] = clip.x
    p[6] = clip.y
    p[10] = clip.z + 1
    p[14] = clip.w
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    // Every mesh that samples this target must stay out of it.
    const slicks = this.slicks(scene, floors)
    for (const floor of floors) floor.visible = false
    for (const slick of slicks) {
      slick.userData.shown = slick.visible
      slick.visible = false
    }
    renderer.setRenderTarget(this.target)
    env.mirrorSky.value = 0.18
    renderer.render(scene, camera)
    env.mirrorSky.value = 1
    renderer.setRenderTarget(null)
    for (const floor of floors) floor.visible = true
    for (const slick of slicks) slick.visible = slick.userData.shown
  }

  dispose() {
    this.target.dispose()
  }
}
