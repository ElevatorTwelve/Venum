/*
 * Sun shadows near the camera, redrawn every frame so that ships and track furniture cast
 * their outlines. Two slices share one depth atlas. The cached far atlas stays as it is;
 * the sun is dimmed by both.
 */
import * as T from 'three'

/** Layer of the meshes that are drawn into the cascades. */
export const CASTERS = 1
/** Layer of the shadow-only proxies (`userData.shadowOnly`), which no eye draws. */
export const PROXY = 5
/** Every layer a camera that sees may draw. */
export function seeing(layers: T.Layers) {
  layers.enableAll()
  layers.disable(PROXY)
}
/** Far edges of the slices, metres from the camera. */
export const SPLITS = [26, 105]
/** Texels across a cascade unless the tier asks for fewer. */
const SIZE = 2048
/** Depth of the light's box, centred on the slice: room for the slice and for casters toward the sun. */
const RANGE = 720

/** [0..15] near matrix, [16..31] far matrix. */
const matrices = new Float32Array(32)
/** [0] on, [1] near texel in metres, [2] far texel, [3] one over the texels across a cascade. */
const state = new Float32Array(4)
const blank = new T.DepthTexture(1, 1)
export const nearShadow = {
  cascadeMap: { value: blank as T.Texture },
  cascadeMatrix: { value: matrices },
  cascadeState: { value: state },
}

const pars = /* glsl */ `
  uniform sampler2D cascadeMap;
  uniform mat4 cascadeMatrix[2];
  uniform vec4 cascadeState;
  float cascadeShadow(vec3 at, vec3 n) {
    if (cascadeState.x == 0.) return 1.;
    float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
    for (int c = 0; c < 2; c++) {
      float texel = c == 0 ? cascadeState.y : cascadeState.z;
      vec4 p = cascadeMatrix[c] * vec4(at + n * texel * 2.5, 1.);
      vec3 q = p.xyz * .5 + .5;
      if (any(greaterThan(abs(q.xy - .5), vec2(.49))) || q.z > 1.) continue;
      vec2 base = vec2(q.x * .5 + float(c) * .5, q.y);
      // Penumbra from how far the blockers are above the surface, as percentage-closer soft shadows.
      float wide = .34 / texel;
      float depth = 0., found = 0.;
      for (int i = 0; i < 6; i++) {
        float r = sqrt((float(i) + .5) / 6.), a = float(i) * 2.39996;
        vec2 o = spin * vec2(cos(a), sin(a)) * r * wide;
        float d = texture2D(cascadeMap, base + o * vec2(.5, 1.) * cascadeState.w).r;
        if (d < q.z - .0002) { depth += d; found += 1.; }
      }
      if (found == 0.) return 1.;
      float soft = clamp((q.z - depth / found) * ${RANGE}. * .06 / texel, 1.2, wide * 1.4);
      float lit = 0.;
      for (int i = 0; i < 12; i++) {
        float r = sqrt((float(i) + .5) / 12.), a = float(i) * 2.39996;
        vec2 o = spin * vec2(cos(a), sin(a)) * r * soft;
        lit += step(q.z - .0003, texture2D(cascadeMap, base + o * vec2(.5, 1.) * cascadeState.w).r);
      }
      return lit / 12.;
    }
    return 1.;
  }
`

const HOOK = 'getDirectionalLightInfo( directionalLight, directLight );'
let installed = false
export function installCascades() {
  if (installed) return
  installed = true
  T.ShaderChunk.lights_pars_begin += pars
  T.ShaderChunk.lights_fragment_begin = T.ShaderChunk.lights_fragment_begin.replace(
    HOOK,
    // The sun casts shadows, so three lists it first.
    `${HOOK}
    #if ( UNROLLED_LOOP_INDEX == 0 )
      if (receiveShadow) directLight.color *= cascadeShadow(
        cameraPosition + geometryPosition * mat3(viewMatrix), geometryNormal * mat3(viewMatrix));
    #endif`,
  )
  blank.clone = () => blank
  for (const lib of [T.UniformsLib.lights, ...Object.values(T.ShaderLib).map(l => l.uniforms)])
    if ('ambientLightColor' in lib) Object.assign(lib, nearShadow)
}
installCascades()

type Uniforms = Record<string, T.IUniform>
/** Materials handed the live map, with the holder each had. */
export type Lent = Map<Uniforms, T.IUniform>

/*
 * Three clones a material's uniforms when it builds its program, and a texture's clone here is
 * the texture itself: a material built before the first cascade is drawn holds `blank` for good,
 * and reads all that the cascades cover as shaded. `theme.light.nearSun` hands every material of
 * the world the engine's own holder instead. Every world made before it was tuned with the fault,
 * so it is off unless asked for.
 */
export function shareShadow(renderer: T.WebGLRenderer, scene: T.Scene, lent: Lent) {
  scene.traverse(o => {
    const { material } = o as T.Mesh
    if (!material) return
    for (const m of Array.isArray(material) ? material : [material]) {
      const { uniforms } = renderer.properties.get(m) as { uniforms?: Uniforms }
      const own = uniforms?.cascadeMap
      if (!own || own === nearShadow.cascadeMap) continue
      lent.set(uniforms, own)
      uniforms.cascadeMap = nearShadow.cascadeMap
    }
  })
}

/** Give back what was lent: ship and kit materials outlive their world. */
export function returnShadow(lent: Lent) {
  for (const [uniforms, own] of lent) uniforms.cascadeMap = own
  lent.clear()
}

const corner = new T.Vector3()
const centre = new T.Vector3()
const side = new T.Vector3()
const lift = new T.Vector3()

/**
 * Point `light`, an orthographic camera, along `-sun` so that it covers the slice of `eye`'s
 * view from `near` to `far`. A sphere around the slice keeps the size steady as the view
 * turns, and snapping to whole texels keeps edges still as it moves. Returns the texel size.
 */
export function fit(
  eye: T.PerspectiveCamera,
  near: number,
  far: number,
  sun: T.Vector3,
  light: T.OrthographicCamera,
  size = SIZE,
) {
  const tan = Math.tan(T.MathUtils.degToRad(eye.fov / 2))
  const wide = tan * tan * (1 + eye.aspect * eye.aspect)
  // Centre on the view axis, equidistant from the near and far corners.
  const depth = Math.min(far, ((near + far) / 2) * (1 + wide))
  const radius = Math.hypot(far - depth, far * Math.sqrt(wide))
  centre.set(0, 0, -depth).applyQuaternion(eye.quaternion).add(eye.position)
  const texel = (radius * 2) / size
  side.set(0, 1, 0).cross(sun).normalize()
  lift.crossVectors(sun, side)
  const x = centre.dot(side),
    y = centre.dot(lift)
  centre.addScaledVector(side, Math.round(x / texel) * texel - x)
  centre.addScaledVector(lift, Math.round(y / texel) * texel - y)
  light.left = light.bottom = -radius
  light.right = light.top = radius
  light.near = 0
  light.far = RANGE
  light.position.copy(centre).addScaledVector(sun, RANGE / 2)
  light.up.copy(lift)
  light.lookAt(corner.copy(centre))
  light.updateMatrixWorld()
  light.updateProjectionMatrix()
  return texel
}

export class Cascades {
  private target: T.WebGLRenderTarget
  readonly size: number
  private camera = new T.OrthographicCamera()
  private depth = new T.MeshBasicMaterial({ colorWrite: false, side: T.DoubleSide })
  private matrix = new T.Matrix4()

  constructor(size = SIZE) {
    this.size = size
    // Only the depth is read: the colour a target cannot do without is as small as one can be.
    this.target = new T.WebGLRenderTarget(size * 2, size, {
      format: T.RedFormat,
      depthTexture: new T.DepthTexture(size * 2, size, T.UnsignedIntType),
      magFilter: T.NearestFilter,
      minFilter: T.NearestFilter,
    })
    this.camera.layers.set(CASTERS)
    this.camera.layers.enable(PROXY)
    this.target.depthTexture!.clone = () => this.target.depthTexture!
  }

  /** `prepare` culls the scene for a slice's camera. */
  render(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    eye: T.PerspectiveCamera,
    sun: T.Vector3,
    prepare: (camera: T.Camera) => void,
  ) {
    const background = scene.background,
      override = scene.overrideMaterial
    scene.background = null
    scene.overrideMaterial = this.depth
    state[0] = 0
    let near = eye.near
    SPLITS.forEach((far, i) => {
      state[1 + i] = fit(eye, near, far, sun, this.camera, this.size)
      near = far * 0.85
      matrices.set(
        this.matrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements,
        i * 16,
      )
      prepare(this.camera)
      this.target.viewport.set(i * this.size, 0, this.size, this.size)
      this.target.scissor.set(i * this.size, 0, this.size, this.size)
      this.target.scissorTest = true
      renderer.setRenderTarget(this.target)
      renderer.render(scene, this.camera)
    })
    renderer.setRenderTarget(null)
    scene.overrideMaterial = override
    scene.background = background
    nearShadow.cascadeMap.value = this.target.depthTexture!
    state[0] = 1
    state[3] = 1 / this.size
  }

  off() {
    state[0] = 0
  }

  dispose() {
    state[0] = 0
    nearShadow.cascadeMap.value = blank
    this.target.depthTexture!.dispose()
    this.target.dispose()
    this.depth.dispose()
  }
}
