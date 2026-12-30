/*
 * Shader additions for the world's standard materials: noise against tiling, ambient
 * occlusion, rim and transmitted light, caustics and pools. All read the shared uniforms
 * below, and everything costly is skipped when `high` is 0.
 */
import * as T from 'three'
import { randomSource } from '../util.ts'
import { normalMap } from './normals.ts'
// Both add to three's lit shaders, which must happen before anything below reads them.
import './lights.ts'
import './cascades.ts'
import type { Theme } from './theme.ts'

export const env = {
  high: { value: 1 },
  /** The quality tier of the frame: 0 Low, 1 Medium, 2 High. */
  tier: { value: 2 },
  time: { value: 0 },
  /** World direction toward the shadow-casting light. */
  sun: { value: new T.Vector3(0.5, 0.6, -0.6).normalize() },
  sunColor: { value: new T.Color(0xffffff) },
  noise: { value: null as T.DataTexture | null },
  /** Share of the sky's light that reaches the wet road's mirror. */
  mirrorSky: { value: 1 },
  /** How far the fresnel rim keeps to the side facing the key light. See `fx.rimSun`. */
  rimSun: { value: 0 },
  /** While WorldModule.flash strikes: the share it adds to the ambient light, for a world's own stand-ins. */
  flash: { value: 0 },
  /** 0 to 1, how far the rim light has been taken over by a flash. */
  strike: { value: 0 },
}

/** Four independent channels of tileable fractal value noise, sampled instead of hashed. */
function noiseField(size: number, seed: number) {
  const random = randomSource(seed)
  const data = new Float32Array(size * size)
  for (const [cells, weight] of [
    [8, 0.57],
    [16, 0.29],
    [32, 0.14],
  ]) {
    const grid = Float32Array.from({ length: cells * cells }, random)
    for (let y = 0; y < size; y++) {
      const v = (y * cells) / size,
        a = Math.floor(v),
        b = (a + 1) % cells
      const fy = (v - a) * (v - a) * (3 - 2 * (v - a))
      for (let x = 0; x < size; x++) {
        const u = (x * cells) / size,
          l = Math.floor(u),
          r = (l + 1) % cells
        const fx = (u - l) * (u - l) * (3 - 2 * (u - l))
        const top = grid[a * cells + l] + (grid[a * cells + r] - grid[a * cells + l]) * fx
        const low = grid[b * cells + l] + (grid[b * cells + r] - grid[b * cells + l]) * fx
        data[y * size + x] += weight * (top + (low - top) * fy)
      }
    }
  }
  return data
}

let grain: T.DataTexture | undefined
export function noise() {
  if (!env.noise.value) {
    const size = 128
    const data = new Uint8Array(size * size * 4)
    for (let c = 0; c < 4; c++) noiseField(size, 71 + c).forEach((v, i) => (data[i * 4 + c] = v * 255))
    const map = new T.DataTexture(data, size, size)
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.magFilter = T.LinearFilter
    map.minFilter = T.LinearMipmapLinearFilter
    map.generateMipmaps = true
    map.needsUpdate = true
    map.userData.shared = true
    env.noise.value = map
  }
  return env.noise.value
}

/** Fine surface relief for the road, and for stone that has no map of its own. */
export function grainNormal() {
  if (!grain) {
    const size = 128
    const field = noiseField(size, 5)
    const random = randomSource(6)
    for (let i = 0; i < field.length; i++) field[i] = field[i] * 3 + random()
    grain = normalMap(field, size, size, 0.9)
    grain.userData.shared = true
  }
  return grain
}

/*
 * Specular anti-aliasing: normals that change inside a pixel widen the highlight instead of
 * sparkling. Three does this for the mesh's own curve only, not for normal maps.
 */
T.ShaderChunk.lights_physical_fragment += `
  {
    vec3 spreadX = dFdx(normal), spreadY = dFdy(normal);
    float spread = min(.22, .6*(dot(spreadX, spreadX) + dot(spreadY, spreadY)));
    material.roughness = min(1., sqrt(material.roughness*material.roughness + spread));
  }
`

/*
 * The engine's rim light (sky.ts) casts no shadow. A material that defines RIM_SHARE takes only
 * that share of it. Three lists shadow casters first, so the sun is 0 and the rim light 1.
 */
const DIRECT = 'getDirectionalLightInfo( directionalLight, directLight );'
T.ShaderChunk.lights_fragment_begin = T.ShaderChunk.lights_fragment_begin.replace(
  DIRECT,
  `${DIRECT}
    #if defined( RIM_SHARE ) && ( UNROLLED_LOOP_INDEX == 1 )
      directLight.color *= max(envRimShare, envStrike);
    #endif`,
)

type Shader = Parameters<T.Material['onBeforeCompile']>[0]

/** Chain onto a material's compile hook, keeping its program apart from unpatched ones. */
export function patch(material: T.Material, key: string, edit: (shader: Shader) => void) {
  const before = material.onBeforeCompile
  const prior = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer)
    edit(shader)
  }
  material.customProgramCacheKey = () => key + ' ' + prior
}

export type Look = {
  /** Road-space noise, grime beside the rails, occlusion where they meet and fine relief. */
  road?: { width: number; grain: number; grime: number; wear: number }
  /**
   * The baked wet deck: dirt over its repeat and water droplets close up. `gutter` is the colour
   * of the sheen beside the barriers on Low, Harbor's red unless set.
   */
  deck?: { grime: T.Texture; droplets: T.Texture; gutter?: number }
  /** Share of the engine's rim light this surface takes, 1 unless set. */
  rimShare?: number
  /** The least roughness at which this surface reads the captured surroundings. */
  probeBlur?: number
  /** Occlusion at the foot of a rail wall, and grime rising from it. */
  wall?: { grime: number }
  /** Variation over tens of metres. `blend` also mixes in a turned copy of the map. */
  macro?: { amount: number; blend?: boolean }
  /** Extra strength for occlusion baked into vertex colours. */
  baked?: boolean
  /** Fill light for surfaces turned away from the sun. */
  fill?: { color: number; strength: number }
  rim?: { color: number; strength: number }
  /** Light passing through: from behind the sun, and from glowing neighbours. */
  sss?: { color: number; glow: number; strength: number }
  /** Water light. `edge` keeps it to the borders of a road, otherwise it fades with height. */
  caustic?: { color: number; strength: number; floor: number; reach: number; edge?: boolean }
  /** Pools lying on the ground, with light moving in them. */
  liquid?: { color: number; glow: number; amount: number; under: number }
  /** Lava: slow flicker and a soft halo beside the cracks. */
  hot?: boolean
}

const web = `
  float envWeb(vec2 p) {
    vec2 bend = texture2D(envNoise, p/61. + envTime*vec2(.011,.007)).rg;
    float a = texture2D(envNoise, p/29. + bend*.16 + envTime*.017).r;
    float b = texture2D(envNoise, p/23. - bend*.13 - envTime*.021 + .37).g;
    return pow(clamp(1.-abs(a-b)*5.,0.,1.), 5.);
  }
`

/** Standard, or for rough matte things the cheaper Lambert. */
export type Lit = T.MeshStandardMaterial | T.MeshLambertMaterial
export const isLit = (m: unknown): m is Lit =>
  m instanceof T.MeshStandardMaterial || m instanceof T.MeshLambertMaterial

const sunOnly = T.ShaderChunk.lights_fragment_begin.replace(
  '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )',
  '#if 0',
)
/** For scenery that no boost light reaches: it pays for the sun, the sky and nothing else. */
export function beyondBoost<M extends T.Material>(material: M) {
  patch(material, 'far', shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', sunOnly)
  })
  return material
}

/** The look each material was last given by `surface`. */
export const surfaced = new WeakMap<T.Material, Look>()

const occlude = `vec3 occluded = clamp(vColor.rgb, .05, 1.);
      outgoingLight *= mix(vec3(1.), occluded, .75);`

/** The baked occlusion alone, for a material already surfaced without it. */
export const deepened = <M extends T.Material>(material: M) => {
  patch(material, 'baked', shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `{ ${occlude} }\n#include <opaque_fragment>`,
    )
  })
  return material
}

export function surface<M extends Lit>(material: M, look: Look) {
  surfaced.set(material, look)
  const { road, deck, wall, macro, baked, fill, rim, rimShare, probeBlur, sss, caustic, liquid, hot } = look
  noise()
  const uniforms: Record<string, T.IUniform> = {
    envHigh: env.high,
    envTime: env.time,
    envSun: env.sun,
    envSunColor: env.sunColor,
    envNoise: env.noise,
  }
  const declare: string[] = []
  const set = (name: string, type: 'float' | 'vec3' | 'sampler2D', value: unknown) => {
    uniforms[name] = { value }
    declare.push(`uniform ${type} ${name};`)
  }
  const color = (name: string, value: number) => set(name, 'vec3', new T.Color(value))
  const albedo: string[] = [],
    rough: string[] = [],
    metal: string[] = [],
    normals: string[] = [],
    glow: string[] = [],
    light: string[] = []

  if (road) {
    set('envWidth', 'float', road.width)
    set('envGrain', 'float', road.grain)
    set('envGrime', 'float', road.grime)
    set('envWear', 'float', road.wear)
    set('envFine', 'sampler2D', grainNormal())
    albedo.push(`
      float edge = abs(envUv.x-.5)*2.;
      diffuseColor.rgb *= 1. - .5*smoothstep(.8,1.,edge);
      #ifdef WET_ROAD
        gutter = smoothstep(.9,.97,edge);
      #endif
      #ifdef USE_MAP
        // Far off the deck's repeat reads as a tiled grid: there only its mean tone is left.
        float tiles = smoothstep(14.,55.,length(vViewPosition));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuse*texture2D(map, vMapUv, 6.).rgb, tiles*envHigh);
      #endif
      if(envHigh>0.){
        vec2 m = vec2(envUv.x*envWidth, envUv.y*24.);
        vec4 a = texture2D(envNoise, m/211.), b = texture2D(envNoise, m.yx/43.+.43);
        float streak = texture2D(envNoise, m*vec2(.043,.0029)).b;
        float shade = (a.r-.5)*1.5 + (b.g-.5)*.7;
        float grime = smoothstep(.62,1., edge + (b.b-.5)*.8) * envGrime;
        float wear = smoothstep(.53,.72,streak) * (1.-edge*edge) * envWear;
        diffuseColor.rgb *= (1. + shade*envGrain) * (1. - .55*grime) * (1. + .45*wear);
        envRough = (a.g-.5)*.55 + (b.r-.5)*.3 + grime*.3 - wear*.3;
      }`)
  }
  if (deck) {
    set('envDirt', 'sampler2D', deck.grime)
    set('envBeads', 'sampler2D', deck.droplets)
    albedo.push(`
      if(envHigh>0.){
        // Leaks and blotches at two sizes break up the repeat of the deck.
        vec2 m = envPos.xz;
        float dirt = texture2D(envDirt, m/13.7).r * texture2D(envDirt, m.yx/41. + .37).r;
        diffuseColor.rgb *= .45 + 1.1*dirt;
        envRough += (.5 - dirt)*.25;
      }`)
  }
  if (wall) {
    set('envGrime', 'float', wall.grime)
    // Strips run from -1.7 to 1.62 m across, so the deck meets the wall at u = .512.
    albedo.push(`
      float rise = envUv.x*3.32 - 1.7;
      diffuseColor.rgb *= 1. - .45*(1.-smoothstep(0.,.55,abs(rise)));
      if(envHigh>0.){
        vec4 b = texture2D(envNoise, vec2(envUv.y*.37, envUv.x*.6));
        float grime = (1.-smoothstep(.1,1.2,rise + (b.r-.5)*2.2)) * envGrime;
        diffuseColor.rgb *= (1. - .5*grime) * (.82 + .36*b.g);
        envRough = grime*.35 + (b.b-.5)*.3;
      }`)
  }
  if (macro) {
    set('envAmount', 'float', macro.amount)
    if (macro.blend)
      albedo.push(`
        #ifdef USE_MAP
          if(envHigh>0.){
            float pick = smoothstep(.44,.56,texture2D(envNoise, envPos.xz/330.).a);
            vec3 other = texture2D(map, mat2(.8,.6,-.6,.8)*vMapUv*.73+.31).rgb;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuse*other, pick*.85);
          }
        #endif`)
    albedo.push(`
      if(envHigh>0.){
        vec4 far = texture2D(envNoise, (envPos.xz + envPos.y*vec2(.7,-.4))/610.);
        float near = texture2D(envNoise, (envPos.xz + envPos.y*vec2(.3,.8))/74.).g;
        diffuseColor.rgb *= 1. + ((far.r-.5)*1.4 + (near-.5)*.8)*envAmount;
        diffuseColor.rgb *= 1. + (far.gbr-.5)*.3*envAmount;
        envRough = (far.b-.5)*envAmount*.7;
      }`)
  }
  if (rimShare !== undefined) {
    set('envRimShare', 'float', rimShare)
    // A flash comes by the same light, and reaches the deck however small its share.
    uniforms.envStrike = env.strike
    declare.push('uniform float envStrike;')
  }
  if (probeBlur !== undefined) set('envBlur', 'float', probeBlur)
  // Low has no mirror: the wet deck keeps a sheen off the sky and the barriers' light in its
  // gutters, worked out from the angle and the road's own coordinates.
  if (deck) {
    if (deck.gutter !== undefined) color('envGutter', deck.gutter)
    const gutterSheen = deck.gutter === undefined ? 'vec3(.11,.016,.004)' : 'envGutter'
    light.push(`
      if(envHigh==0.){
        float graze = pow(1. - clamp(dot(normal, geometryViewDir),0.,1.), 4.);
        float side_ = abs(envUv.x-.5)*2.;
        outgoingLight += vec3(.035,.07,.1)*graze + ${gutterSheen}*smoothstep(.62,.98,side_)*(.4 + graze);
      }`)
  }
  if (baked) light.push(`
      ${occlude}`)
  if (fill) {
    color('envFill', fill.color)
    set('envFillPower', 'float', fill.strength)
    light.push(`
      outgoingLight += (diffuseColor.rgb*.8 + .012) * envFill * envFillPower *
        (1. - .85*max(0., dot(envN, envSun)));`)
  }
  if (rim) {
    color('envRim', rim.color)
    set('envRimPower', 'float', rim.strength)
    uniforms.envRimSun = env.rimSun
    declare.push('uniform float envRimSun;')
    light.push(`
      if(envHigh>0.) outgoingLight += envRim * envRimPower *
        pow(1. - clamp(dot(normal, geometryViewDir),0.,1.), 4.) *
        mix(1., smoothstep(-.1,.45,dot(envN,envSun)), envRimSun);`)
  }
  if (sss) {
    color('envThrough', sss.color)
    color('envNear', sss.glow)
    set('envSss', 'float', sss.strength)
    light.push(`
      if(envHigh>0.){
        vec3 l = mat3(viewMatrix)*envSun;
        float thin = max(0., 1. - abs(dot(normal, geometryViewDir)));
        thin *= thin;
        float back = pow(clamp(-dot(geometryViewDir, normalize(l + normal*.45)),0.,1.), 3.);
        float wrap = clamp((dot(normal,l)+.8)/1.8,0.,1.) - .7*max(0.,dot(normal,l));
        vec3 passed = envSunColor*(back*(.4+1.6*thin) + wrap*.22);
        passed += envNear*(.12 + .6*thin + .5*max(0.,.3-envN.y));
        outgoingLight += envThrough * passed * envSss;
      }`)
  }
  if (caustic) {
    color('envCaustic', caustic.color)
    set('envCausticPower', 'float', caustic.strength)
    set('envFloor', 'float', caustic.floor)
    set('envReach', 'float', caustic.reach)
    const where = caustic.edge
      ? 'smoothstep(.55,.95,abs(envUv.x-.5)*2.)'
      : '(1.-clamp((envPos.y-envFloor)/envReach,0.,1.)) * (1.-.85*smoothstep(.2,.8,envN.y))'
    const at = caustic.edge
      ? 'vec2(envUv.x*31., envUv.y*24.)'
      : '(envPos.xz + envPos.y*vec2(.8,.55))'
    light.push(`
      if(envHigh>0.) outgoingLight += envCaustic * envCausticPower * envWeb(${at}) * ${where};`)
  }
  if (liquid) {
    color('envPool', liquid.color)
    color('envPoolGlow', liquid.glow)
    set('envAmountWet', 'float', liquid.amount)
    set('envUnder', 'float', liquid.under)
    albedo.push(`
      if(envHigh>0.){
        float cut = mix(.68,.34,envAmountWet);
        envWet = smoothstep(cut, cut+.025, texture2D(envNoise, envPos.xz/470.).r);
        diffuseColor.rgb = mix(diffuseColor.rgb, envPool, envWet);
      }`)
    rough.push('roughnessFactor = mix(roughnessFactor, .07, envWet);')
    metal.push('metalnessFactor = mix(metalnessFactor, .25, envWet);')
    // Two scrolled layers of swell. The sun and the room environment then glint off them.
    normals.push(`
      vec2 swell = texture2D(envNoise, envPos.xz/53. + envTime*vec2(.031,.017)).rg
                 + texture2D(envNoise, envPos.xz/31. - envTime*vec2(.023,.037)).ba - 1.;
      if(envWet>0.){
        vec2 s = swell;
        vec3 wave = mat3(viewMatrix)*normalize(vec3(s.x*.55, 1., s.y*.55));
        normal = normalize(mix(normal, wave, envWet));
      }`)
    glow.push(`
      if(envHigh>0.){
        float moving = envWeb(envPos.xz*.7);
        totalEmissiveRadiance += envPoolGlow * (moving*(envWet + envUnder) + envWet*.06);
        vec3 eye = normalize(vViewPosition);
        float f = pow(1. - clamp(dot(normal,eye),0.,1.), 4.);
        float glint = pow(max(0.,dot(reflect(-eye,normal), mat3(viewMatrix)*envSun)), 90.);
        totalEmissiveRadiance += envWet*(envPoolGlow*f*.45 + envSunColor*glint*1.6);
      }`)
  }
  if (hot)
    glow.push(`
      #ifdef USE_EMISSIVEMAP
        if(envHigh>0.){
          float surge = texture2D(envNoise, envPos.xz/170. + envTime*vec2(.009,.006)).r;
          float lick = texture2D(envNoise, envPos.xz/41. - envTime*.031).g;
          float halo = texture2D(emissiveMap, vEmissiveMapUv, 3.5).r;
          totalEmissiveRadiance *= .25 + 2.2*surge*lick + .12*sin(envTime*7.+surge*40.);
          totalEmissiveRadiance += emissive * halo * halo * (.4 + lick);
        }
      #endif`)

  const usesWeb = !!caustic || !!liquid
  const key = 'env ' + Object.keys(look).join() + (caustic?.edge ? ' edge' : '') + (macro?.blend ? ' blend' : '') +
    (deck?.gutter === undefined ? '' : ' gutter')
  patch(material, key, shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader =
      'varying vec3 envPos;\nvarying vec2 envUv;\n' +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 envSpot = vec4(transformed,1.);
        #ifdef USE_INSTANCING
          envSpot = instanceMatrix*envSpot;
        #endif
        envPos = (modelMatrix*envSpot).xyz;
        #if defined( USE_UV ) || defined( USE_MAP ) || defined( USE_NORMALMAP )
          envUv = uv;
        #else
          envUv = vec2(0.);
        #endif`,
      )
    const add = (chunk: string, code: string[]) => {
      if (code.length)
        shader.fragmentShader = shader.fragmentShader.replace(chunk, chunk + '\n' + code.join('\n'))
    }
    add('#include <color_fragment>', albedo)
    add('#include <roughnessmap_fragment>', [
      'roughnessFactor = clamp(roughnessFactor + envRough, .05, 1.);',
      ...rough,
    ])
    add('#include <metalnessmap_fragment>', metal)
    add('#include <normal_fragment_maps>', normals)
    add('#include <emissivemap_fragment>', glow)
    // Only the surroundings are read blurred: lamps and sun keep their highlights.
    if (probeBlur !== undefined)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_maps>',
        `float envKept = material.roughness;
        material.roughness = max(envKept, envBlur);
        #include <lights_fragment_maps>
        material.roughness = envKept;`,
      )
    if (road)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz*2.-1.;
          if(envHigh>0.) mapN.xy += (texture2D(envFine, vNormalMapUv*5.3).xy*2.-1.)*.4;
          mapN.xy *= normalScale*(1. - .8*smoothstep(14.,55.,length(vViewPosition)));${deck ? `
          if(envHigh>0.){
            // Droplets on the deck, where they are large enough to see.
            float close_ = 1. - smoothstep(6., 22., length(vViewPosition));
            mapN.xy += (texture2D(envBeads, envPos.xz/1.3).xy*2.-1.)*.55*close_;
          }` : ''}
          normal = normalize(tbn*mapN);
        #endif`,
      )
    if (light.length)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          vec3 envN = normalize((vec4(normal,0.)*viewMatrix).xyz);
          ${light.join('\n')}
        }
        #include <opaque_fragment>`,
      )
    shader.fragmentShader =
      [
        ...(rimShare === undefined ? [] : ['#define RIM_SHARE']),
        'varying vec3 envPos;',
        'varying vec2 envUv;',
        'uniform float envHigh, envTime;',
        'uniform vec3 envSun, envSunColor;',
        'uniform sampler2D envNoise;',
        'float envRough = 0.;',
        'float envWet = 0.;',
        ...declare,
        usesWeb ? web : '',
      ].join('\n') +
      '\n' +
      shader.fragmentShader
  })
  return material
}

/** The rim every piece of scenery shares, so silhouettes lift out of the haze. */
export const rimmed = <M extends Lit>(material: M, theme: Theme, scale = 1) =>
  surface(material, { rim: { color: theme.light.rim, strength: theme.fx.rim * scale } })
