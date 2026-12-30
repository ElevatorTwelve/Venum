/*
 * Volumetric character on top of scene.fog, which stays a FogExp2: denser toward the
 * ground, lit toward the sun and drifting in banks. The fog shader chunks are replaced
 * once; with all settings at zero they compute the plain exponential fog.
 */
import * as T from 'three'
import type { Theme } from './theme.ts'
import { env } from './shading.ts'

/*
 * [0] ground strength, floor height, falloff, banks   [1] scatter colour, strength
 * [2] sun direction, time                             [3] mist glow, scatter focus
 * A typed array is shared, not copied, when three clones a material's uniforms.
 */
export const air = new Float32Array(16)
const chosen = new Float32Array(16)

T.ShaderChunk.fog_pars_vertex = `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogRay;
#endif
`
// From view space back to a world-space ray from the camera.
T.ShaderChunk.fog_vertex = `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogRay = mvPosition.xyz * mat3(viewMatrix);
#endif
`
T.ShaderChunk.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform vec4 fogAir[4];
  varying float vFogDepth;
  varying vec3 vFogRay;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif
`
T.ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  vec3 fogTint = fogColor;
  #ifdef FOG_EXP2
    float fogThick = fogDensity;
    if (fogAir[0].x + fogAir[0].w + fogAir[1].w > 0.) {
      float fogLow = exp(-max(cameraPosition.y + vFogRay.y - fogAir[0].y, 0.) / fogAir[0].z);
      vec3 fogAt = cameraPosition + vFogRay*.6;
      float fogDrift = max(0.,
        sin(fogAt.x*.031 + fogAir[2].w*.23 + 2.*sin(fogAt.z*.017)) *
        sin(fogAt.z*.027 - fogAir[2].w*.14 + 2.*sin(fogAt.y*.041 + fogAt.x*.011)));
      fogThick *= 1. + fogAir[0].x*fogLow + fogAir[0].w*fogDrift*smoothstep(25.,140.,vFogDepth);
      float fogSun = pow(max(0., dot(normalize(vFogRay), fogAir[2].xyz)), max(1., fogAir[3].w));
      fogTint = mix(fogTint, fogAir[1].rgb, fogSun*fogAir[1].w);
      fogTint += fogAir[3].rgb * (fogDrift*.8 + fogLow*.35);
    }
    float fogFactor = 1.0 - exp( - fogThick * fogThick * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );
#endif
`
const volume = { value: air }
for (const lib of [T.UniformsLib.fog, ...Object.values(T.ShaderLib).map(l => l.uniforms)])
  if ('fogColor' in lib) Object.assign(lib, { fogAir: volume })

/**
 * The two directions of a world's sun, unnormalised: of the disc in the sky and the air's glow
 * toward it, and of the shadow-casting light. Without `sky.sun` they are the engine's classic
 * pair, which differ: the light stands higher than the disc, a touch further to the side.
 */
export function sunOf({ sky, light }: Theme) {
  const { sun } = sky
  if (Array.isArray(sun)) return { disc: new T.Vector3(...sun), light: new T.Vector3(...sun) }
  const toward = (side: number, up: number) => {
    if (!sun) return new T.Vector3(side, up, -1)
    const flat = Math.hypot(side, 1)
    // A given elevation is one for both; without it each keeps its own.
    const rise = sun.elevation === undefined ? up : flat * Math.tan(sun.elevation)
    return new T.Vector3(Math.sin(sun.azimuth) * flat, rise, -Math.cos(sun.azimuth) * flat)
  }
  return { disc: toward(0.63, sky.sunY), light: toward(0.68, light.height) }
}

/** Choose a world's air. `floor` is the height of its ground. */
export function weatherAir(theme: Theme, floor: number) {
  const { ground, fall, banks, scatter, sun, focus, glow } = theme.fx.air
  const lit = new T.Color(scatter),
    mist = new T.Color(glow)
  // The direction of the sun disc painted into the sky.
  const to = sunOf(theme).disc.normalize()
  chosen.set([ground, floor, fall, banks, lit.r, lit.g, lit.b, sun])
  chosen.set([to.x, to.y, to.z, 0, mist.r, mist.g, mist.b, focus], 8)
  air.set(chosen)
}

/**
 * Once a frame. The low setting keeps the plain fog and skips every shader extra. `share` is how
 * much of the air's own character there is where the eye stands (`WorldModule.air`).
 */
export function atmosphere(high: boolean, time: number, share = 1) {
  env.high.value = Number(high)
  env.time.value = time
  if (high) air.set(chosen)
  else air.fill(0)
  // Ground fog, banks, the sun's tint and the glow that drifts; the plain fog stays.
  for (const i of [0, 3, 7, 12, 13, 14]) air[i] *= share
  air[11] = time
}
