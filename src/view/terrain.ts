import * as T from 'three'
import { clamp, lerp, randomSource, wrap } from '../util.ts'
import { texture } from './assets.ts'
import { flipRows, normalMap } from './normals.ts'
import { beyondBoost, env, noise, surface, type Look } from './shading.ts'
import type { Ground, Theme } from './theme.ts'

function tile(size: number, seed: number) {
  const random = randomSource(seed)
  const field = new Float32Array(size * size)
  function layer(nx: number, ny: number, strength: number) {
    const grid = Float32Array.from({ length: nx * ny }, () => random() - 0.5)
    for (let j = 0; j < size; j++) {
      const y = (j * ny) / size
      const a = Math.floor(y),
        b = (a + 1) % ny
      const fy = y - a
      for (let i = 0; i < size; i++) {
        const x = (i * nx) / size
        const l = Math.floor(x),
          r = (l + 1) % nx
        const fx = x - l
        field[j * size + i] +=
          strength *
          lerp(lerp(grid[a * nx + l], grid[a * nx + r], fx), lerp(grid[b * nx + l], grid[b * nx + r], fx), fy)
      }
    }
  }
  return { layer, field }
}

/** Tileable strata and erosion in cylindrical UVs. Seeded and shared by all outcrops. */
export function strata({ rock, fx, light: { rim } }: Theme, floor = -64) {
  const { snow, tint } = rock
  const size = 512
  const height = new Float32Array(size * size)
  const { layer, field } = tile(size, 791)
  layer(12, 10, 0.42)
  layer(25, 19, 0.22)
  if (snow) {
    layer(82, 8, 0.36)
    layer(281, 41, 0.25)
  } else {
    layer(10, 59, 0.41)
    layer(11, 143, 0.34)
    layer(26, 331, 0.24)
  }
  layer(62, 75, 0.24)
  layer(156, 162, 0.19)
  layer(512, 512, 0.16)
  const map = texture(size, size, (ctx, w, h) => {
    const pixels = ctx.createImageData(w, h)
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const v = Math.round(j + Math.sin((i * Math.PI * 4) / w) * 6 + field[j * w + i] * 2 + h) % h
        const n = field[v * w + i]
        const light = clamp(193 + n * 143, 73, 251)
        height[j * w + i] = light / 255
        const p = (j * w + i) * 4
        pixels.data[p] = light + (snow ? n * 36 : 14)
        pixels.data[p + 1] = light
        pixels.data[p + 2] = light + (snow ? 18 : -14)
        pixels.data[p + 3] = 255
      }
    ctx.putImageData(pixels, 0, 0)
  })
  map.anisotropy = 2
  map.repeat.set(2, 1)
  const relief = normalMap(flipRows(height, size, size), size, size, snow ? 2.2 : 5.5)
  relief.repeat.copy(map.repeat)
  relief.anisotropy = 2
  const common = { color: tint, map, normalMap: relief, vertexColors: true, flatShading: true }
  // Bare stone is rough enough that the sun and the sky are all it shows. Snow has a sheen.
  const material = snow
    ? new T.MeshStandardMaterial({ ...common, roughness: 0.42, metalness: 0.15 })
    : new T.MeshLambertMaterial(common)
  const look: Look = {
    macro: { amount: snow ? 0.22 : 0.45 },
    rim: { color: rim, strength: fx.rim },
    ...(fx.sss.strength && { sss: fx.sss }),
    ...(fx.caustic.strength && { caustic: { ...fx.caustic, edge: false, floor } }),
  }
  material.userData.look = look
  return beyondBoost(surface(material, look))
}

// A periodic Voronoi boundary gives the ice a connected network of fine cracks.
function iceField() {
  const n = 6,
    random = randomSource(433)
  const points = Array.from({ length: n * n }, () => [0.15 + random() * 0.7, 0.15 + random() * 0.7])
  return (u: number, v: number) => {
    const x = u * n,
      y = v * n
    const left = Math.floor(x),
      top = Math.floor(y)
    let first = Infinity,
      second = Infinity
    for (let j = top - 1; j <= top + 1; j++)
      for (let i = left - 1; i <= left + 1; i++) {
        const [a, b] = points[wrap(j, n) * n + wrap(i, n)]
        const d = (x - i - a) ** 2 + (y - j - b) ** 2
        if (d < first) {
          second = first
          first = d
        } else if (d < second) second = d
      }
    return Math.sqrt(second) - Math.sqrt(first)
  }
}

/** Surface below the viaducts. Large-scale breakup stays visible in the distance. */
export function basin(ground: Extract<Ground, { kind: 'basin' }>, { fx }: Theme) {
  const side = 384
  const height = new Float32Array(side * side)
  const { layer, field } = tile(side, 311)
  const { pattern, glow } = ground
  layer(4, 5, 0.52)
  layer(11, 8, 0.33)
  layer(34, pattern === 'streak' ? 112 : 28, 0.24)
  layer(85, 73, 0.17)
  layer(384, 384, 0.12)
  const frost = iceField()
  const heat = glow === undefined ? undefined : new Uint8ClampedArray(side * side)
  const map = texture(side, side, (ctx, w, h) => {
    const img = ctx.createImageData(w, h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = x + y * w,
          v = field[k]
        let light = 190 + v * 116
        if (pattern === 'crack') {
          const edge = frost(x / w + v * 0.025, y / h + v * 0.039)
          light += edge < 0.019 ? 72 : edge < 0.057 ? -51 : edge * 26
          if (heat) heat[k] = (1 - edge / 0.07) * 255 * clamp(0.75 + v * 1.7, 0, 1)
        } else {
          // Wind streaks on the harbour and much broader ripples in the dunes.
          const freq = pattern === 'streak' ? 64 : 15
          light += Math.sin(2 * Math.PI * ((freq * y) / h + v * 0.84)) * 19
        }
        height[k] = clamp(light, 0, 255) / 255
        img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = light
        img.data[k * 4 + 3] = 255
      }
    ctx.putImageData(img, 0, 0)
  })
  const relief = normalMap(flipRows(height, side, side), side, side, 3.2 * ground.bump)
  map.repeat.setScalar(ground.repeat)
  const material = new T.MeshStandardMaterial({
    color: ground.color,
    map,
    normalMap: relief,
    metalness: ground.metalness,
    roughness: ground.roughness,
  })
  relief.repeat.copy(map.repeat)
  if (heat) {
    material.emissiveMap = texture(side, side, (ctx, w, h) => {
      const img = ctx.createImageData(w, h)
      for (let k = 0; k < heat.length; k++) {
        img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = heat[k]
        img.data[k * 4 + 3] = 255
      }
      ctx.putImageData(img, 0, 0)
    })
    material.emissiveMap.repeat.copy(map.repeat)
    material.emissive.set(glow!)
    material.emissiveIntensity = 2.6
  }
  const hot = fx.sss.strength > 0 && ground.glow !== undefined && !fx.liquid.amount
  return beyondBoost(
    surface(material, {
      // Cracked ground keeps one copy of its map, so that the glow stays in the cracks.
      macro: { amount: 0.55, blend: ground.pattern !== 'crack' },
      ...(fx.liquid.amount && { liquid: fx.liquid }),
      ...(hot && { hot }),
    }),
  )
}

const noiseGlsl = `
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise(vec2 p) {
    vec2 f=fract(p);
    f=f*f*(3.-2.*f);
    vec2 c=floor(p);
    return mix(mix(hash(c),hash(c+vec2(1.,0.)),f.x),
        mix(hash(c+vec2(0.,1.)),hash(c+vec2(1.)),f.x),f.y);
  }
`

const surfaces = {
  // Three crossing swells. Their slopes tilt the normal used for the sky reflection.
  sea: `
    vec2 q = place.xz*.045;
    vec2 slope = vec2(0.);
    slope += vec2(.82,.57)*cos(dot(q,vec2(.82,.57))*2.1+time*1.3)*.16;
    slope += vec2(-.31,.95)*cos(dot(q,vec2(-.31,.95))*3.7+time*1.7)*.11;
    slope += (vec2(noise(q*3.+time*.4),noise(q*3.1-time*.35))-.5)*.32;
    vec3 n = normalize(vec3(-slope.x,1.,-slope.y));
    vec3 view = normalize(cameraPosition-place);
    float fresnel = .04+.96*pow(max(0.,1.-max(0.,dot(n,view))),4.);
    vec3 color = mix(deep,light,fresnel);
    color += light*smoothstep(.24,.36,length(slope))*.35;
    if(envHigh>0.){
      vec2 chop = texture2D(envNoise, place.xz/57.+time*vec2(.041,.027)).rg
                + texture2D(envNoise, place.xz/33.-time*vec2(.031,.047)).ba - 1.;
      vec3 fine = normalize(n + vec3(chop.x,0.,chop.y)*.7);
      vec3 mirrored = reflect(-view,fine);
      color = mix(color, light, .5*pow(max(0.,1.-max(0.,dot(fine,view))),5.));
      color += envSunColor*pow(max(0.,dot(mirrored,envSun)),70.)*3.5;
    }
  `,
  clouds: `
    vec2 q = place.xz*.0042 + vec2(time*.012,0.);
    float a = noise(q)*.55+noise(q*2.3+7.)*.3+noise(q*5.9-time*.02)*.15;
    float b = noise(q*.37+19.);
    vec3 color = mix(deep,light,smoothstep(.34,.78,a*.72+b*.34));
    float k = floor(time*2.3);
    float flash = step(.78,hash(vec2(k,3.)))*pow(1.-fract(time*2.3),2.);
    vec2 strike = (vec2(hash(vec2(k,1.)),hash(vec2(k,2.)))-.5)*1400.;
    color += vec3(.55,.55,1.3)*flash*exp(-length(place.xz-strike)*.006)*a;
  `,
}

/** Open water or a cloud deck: flat, unlit and animated in the fragment shader. */
export function fluid(ground: { kind: 'sea' | 'clouds'; deep: number; light: number }) {
  return new T.ShaderMaterial({
    fog: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      time: { value: 0 },
      envHigh: env.high,
      envSun: env.sun,
      envSunColor: env.sunColor,
      envNoise: { value: noise() },
      deep: { value: new T.Color(ground.deep) },
      light: { value: new T.Color(ground.light) },
    },
    vertexShader: `
      varying vec3 place;
      #include <fog_pars_vertex>
      void main(){
        place = (modelMatrix*vec4(position,1.)).xyz;
        vec4 mvPosition = viewMatrix*vec4(place,1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      varying vec3 place;
      uniform float time, envHigh;
      uniform vec3 deep, light, envSun, envSunColor;
      uniform sampler2D envNoise;
      #include <fog_pars_fragment>
      ${noiseGlsl}
      void main(){
        ${surfaces[ground.kind]}
        gl_FragColor = vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
}
