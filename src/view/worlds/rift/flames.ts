/*
 * What burns and what rises: the flames on the flare stacks and their smoke.
 */
import * as T from 'three'
import { env } from '../../shading.ts'

const noise = `
  float hash(vec2 p){ vec3 q = fract(p.xyx*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
  float value(vec2 p){
    vec2 c = floor(p), f = fract(p);
    f = f*f*(3. - 2.*f);
    return mix(mix(hash(c), hash(c + vec2(1., 0.)), f.x), mix(hash(c + vec2(0., 1.)), hash(c + vec2(1.)), f.x), f.y);
  }
  float fbm(vec2 p){ return value(p)*.57 + value(p*2.1 + 7.)*.29 + value(p*4.3 + 19.)*.14; }
`

/** Upright quads that turn to the eye, one for each entry of `at`: x, y, z and a size. */
function cards(at: [number, number, number, number][], fragment: string, vertex: string, blending: T.Blending) {
  const base = new T.PlaneGeometry(1, 1).translate(0, 0.5, 0)
  const geometry = new T.InstancedBufferGeometry()
  geometry.index = base.index
  geometry.setAttribute('position', base.getAttribute('position'))
  geometry.setAttribute('uv', base.getAttribute('uv'))
  geometry.setAttribute('spot', new T.InstancedBufferAttribute(new Float32Array(at.flat()), 4))
  geometry.instanceCount = at.length
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending,
      uniforms: { time: env.time },
      vertexShader: `
        attribute vec4 spot;
        uniform float time;
        varying vec2 tex;
        varying float seed, age, far_;
        ${vertex}
      `,
      fragmentShader: `
        uniform float time;
        varying vec2 tex;
        varying float seed, age, far_;
        ${noise}
        ${fragment}
      `,
    }),
  )
  mesh.frustumCulled = false
  mesh.userData.unculled = 'flames stand all over the valley'
  return mesh
}

export function flames(tips: [number, number, number, number][]) {
  // Two cards to a stack, a little apart in the turbulence, and licks torn off above them.
  const layers = tips.flatMap(([x, y, z, size]) => [
    [x, y, z, size],
    [x - size * 0.16, y + size * 0.34, z + size * 0.05, size * 0.74],
  ]) as [number, number, number, number][]
  return cards(
    layers,
    `
    void main(){
      vec2 p = tex - vec2(.5, 0.);
      float rise = time*1.7 + seed;
      float n = fbm(vec2(p.x*4.5 + seed, tex.y*3. - rise));
      float m = fbm(vec2(p.x*10. - seed, tex.y*6.5 - rise*1.9));
      // Narrow at the burner, swelling, then torn into licks that come away.
      float wide = .07 + .3*smoothstep(0., .35, tex.y)*(1. - smoothstep(.45, 1., tex.y));
      float body = 1. - smoothstep(wide*.35, wide + .05, abs(p.x + (n - .5)*.6*tex.y + (m - .5)*.2));
      body *= smoothstep(0., .06, tex.y)*(1. - smoothstep(.2 + .7*n, .45 + .65*n, tex.y));
      body *= .15 + 1.7*m;
      float core = smoothstep(.8, 1.25, body)*(1. - smoothstep(.08, .34, tex.y));
      vec3 colour = mix(vec3(.85, .07, .006), vec3(2.4, .7, .07), smoothstep(.2, 1., body));
      colour = mix(colour, vec3(3.6, 2.5, 1.0), core);
      gl_FragColor = vec4(colour, clamp(body, 0., 1.)*far_);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
    `,
    `
    void main(){
      tex = uv;
      seed = fract(spot.x*.0137 + spot.z*.0191 + spot.y*.031)*40.;
      vec3 toward = cameraPosition - spot.xyz;
      vec3 side = normalize(vec3(toward.z, 0., -toward.x));
      float lean = sin(time*.9 + seed)*.12 + .34;
      vec3 at = spot.xyz + side*position.x*spot.w*.8 + vec3(0., position.y*spot.w*1.25, 0.);
      at.x -= position.y*position.y*spot.w*lean;
      vec4 mv = viewMatrix*vec4(at, 1.);
      far_ = exp(-mv.z*mv.z*.3e-6);
      age = 0.;
      gl_Position = projectionMatrix*mv;
    }
    `,
    T.AdditiveBlending,
  )
}

/** One long banner of soot from each great stack, leaning on the wind, lit where it leaves. */
export function smoke(tips: [number, number, number, number][]) {
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: { time: env.time },
    vertexShader: `
      attribute float along;
      uniform float time;
      varying vec2 tex;
      varying float far_, long_;
      void main(){
        vec3 from = position;
        float size = uv.x, edge = uv.y*2. - 1.;
        long_ = along;
        float run = along*(260. + size*9.);
        // Downwind, climbing fast from the flame and then levelling off.
        vec3 wind = normalize(vec3(-.9, 0., -.28));
        vec3 spot = from + wind*run + vec3(0., size*1.1 + 70.*(1. - exp(-along*3.)), 0.);
        spot.y += sin(along*11. - time*.35 + from.x)*along*9.;
        vec3 way = normalize(wind*(260. + size*9.) + vec3(0., 210.*exp(-along*3.), 0.));
        vec3 side = normalize(cross(way, cameraPosition - spot));
        float wide = size*.14 + along*(26. + size);
        spot += side*edge*wide;
        tex = vec2(run/34., uv.y);
        vec4 mv = viewMatrix*vec4(spot, 1.);
        far_ = exp(-mv.z*mv.z*.25e-6);
        gl_Position = projectionMatrix*mv;
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 tex;
      varying float far_, long_;
      ${noise}
      void main(){
        float n = fbm(vec2(tex.x*1.3 - time*.22, tex.y*2.6));
        float m = fbm(vec2(tex.x*3.6 - time*.5, tex.y*6.5 + 3.));
        float across = 1. - smoothstep(.25, 1., abs(tex.y*2. - 1.) + (n - .5)*1.1 + (m - .5)*.5);
        float a = across*smoothstep(0., .03, long_)*(1. - smoothstep(.55, 1., long_))*(.55 + .7*n)*far_;
        vec3 colour = mix(vec3(.55, .14, .03), vec3(.022, .015, .02), smoothstep(0., .09, long_));
        colour = mix(colour, vec3(.11, .06, .075), smoothstep(.35, 1., long_));
        gl_FragColor = vec4(colour, clamp(a, 0., .86));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  return tips.map(([x, y, z, size]) => {
    const steps = 48
    const position: number[] = [],
      uv: number[] = [],
      along: number[] = [],
      index: number[] = []
    for (let i = 0; i <= steps; i++) {
      for (const edge of [0, 1]) {
        position.push(x, y, z)
        uv.push(size, edge)
        along.push(i / steps)
      }
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1)
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geometry.setAttribute('along', new T.Float32BufferAttribute(along, 1))
    geometry.setIndex(index)
    geometry.boundingSphere = new T.Sphere(new T.Vector3(x - 240, y + 90, z - 75), 420)
    return new T.Mesh(geometry, material)
  })
}
