/*
 * What stands in the air: spray bursting against the causeway where it runs low, and the
 * lighthouse's two beams turning.
 */
import * as T from 'three'
import { env, noise } from '../../shading.ts'
import { randomSource } from '../../../util.ts'

/** Drops and puffs of one burst, and of a great one. */
const PARTS = 46
const GREAT = 430

/** Bursts at `sites` (the waterline), each thrown toward `out`, on its own slow clock. */
export function spray(sites: { at: T.Vector3; out: T.Vector3; high: number; great?: boolean }[]) {
  noise()
  const random = randomSource(77)
  const count = sites.reduce((n, s) => n + (s.great ? GREAT : PARTS), 0)
  const place = new Float32Array(count * 4),
    throws = new Float32Array(count * 4),
    dice = new Float32Array(count * 2)
  let k = 0
  for (const [i, site] of sites.entries()) {
    const parts = site.great ? GREAT : PARTS
    // The great ones come round often, and no two together.
    const phase = site.great ? i * 0.27 : random(),
      every = site.great ? 4.2 : 4.2 + random() * 3.5,
      wide = site.great ? 22 : 11
    for (let j = 0; j < parts; j++, k++) {
      const along = (random() - 0.5) * wide
      const late = random() * (site.great ? 0.11 : 0.035)
      place.set([site.at.x - site.out.z * along, site.at.y, site.at.z + site.out.x * along, phase + late], k * 4)
      const up = site.high * (0.3 + 0.7 * random() ** (site.great ? 0.6 : 1))
      const out = (random() - (site.great ? 0.62 : 0.3)) * (site.great ? 4.5 : 3)
      throws.set([site.out.x * out - site.out.z * along * 0.22, up, site.out.z * out + site.out.x * along * 0.22, every], k * 4)
      dice.set([random(), (j < parts * (site.great ? 0.24 : 0.3) ? 1 : 0) + (site.great ? 2 : 0)], k * 2)
    }
  }
  const base = new T.PlaneGeometry(1, 1)
  const geometry = new T.InstancedBufferGeometry()
  geometry.index = base.index
  geometry.setAttribute('position', base.getAttribute('position'))
  geometry.setAttribute('uv', base.getAttribute('uv'))
  geometry.setAttribute('place', new T.InstancedBufferAttribute(place, 4))
  geometry.setAttribute('throws', new T.InstancedBufferAttribute(throws, 4))
  geometry.setAttribute('dice', new T.InstancedBufferAttribute(dice, 2))
  geometry.instanceCount = count
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), time: env.time, envNoise: env.noise },
    vertexShader: `
      attribute vec4 place, throws;
      attribute vec2 dice;
      uniform float time;
      varying vec2 tex;
      varying float alpha, seed, puff;
      #include <fog_pars_vertex>
      void main(){
        tex = uv;
        seed = dice.x;
        puff = mod(dice.y, 2.);
        float great = step(1.5, dice.y);
        float t = fract(time/throws.w + place.w)*throws.w;
        // Thrown up hard and let fall.
        float g = 13.;
        float life = 2.*throws.y/g*2.2;
        float u = sqrt(throws.y*2.*g);
        vec3 at = place.xyz + vec3(throws.x, 0., throws.z)*t*1.6;
        at.y += u*.82*t - .5*g*t*t*.7;
        float size = puff > .5 ? mix(2.4 + t*4.2, 1.4 + t*3.6, great) : (.22 + dice.x*.45)*(1. + great*.25);
        vec4 mvPosition = viewMatrix*vec4(at, 1.);
        mvPosition.xy += position.xy*size*vec2(1. - great*.3, puff > .5 ? 1. + great*.7 : 2.2 - great*.7);
        alpha = smoothstep(0., .12, t)*(1. - smoothstep(.45, 1., t/life))*(puff > .5 ? mix(.2, .15, great) : mix(.6, .62, great));
        alpha *= smoothstep(6. + great*14., 22. + great*48., -mvPosition.z)*(1. - smoothstep(260. + great*200., 380. + great*250., -mvPosition.z));
        if (at.y < place.y - 1. || alpha <= 0.) mvPosition = vec4(0., 0., 1., 1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform sampler2D envNoise;
      varying vec2 tex;
      varying float alpha, seed, puff;
      #include <fog_pars_fragment>
      void main(){
        vec2 p = tex*2. - 1.;
        float a = max(0., 1. - dot(p, p));
        if (puff > .5) {
          vec4 grain = texture2D(envNoise, tex*.42 + seed*vec2(7.3, 3.1));
          a *= smoothstep(.34, .78, grain.r*.55 + texture2D(envNoise, tex*1.3 - seed*5.).g*.45)*2.;
        }
        gl_FragColor = vec4(vec3(.15, .225, .26), clamp(a*alpha, 0., 1.));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.userData.unculled = 'spray along the whole causeway'
  mesh.userData.dynamic = true
  return mesh
}

/** Two beams from the lantern, each a soft cone, going round once in `turn` seconds. */
export function beams(lantern: T.Vector3, length = 500, turn = 18) {
  const cone = new T.CylinderGeometry(28, 3.5, length, 28, 12, true)
  cone.translate(0, length / 2, 0)
  cone.rotateZ(-Math.PI / 2)
  const back = cone.clone().rotateY(Math.PI)
  const merged = new T.BufferGeometry()
  const index = cone.index!
  for (const name of ['position', 'normal']) {
    const a = cone.getAttribute(name).array as Float32Array,
      b = back.getAttribute(name).array as Float32Array
    const both = new Float32Array(a.length * 2)
    both.set(a)
    both.set(b, a.length)
    merged.setAttribute(name, new T.BufferAttribute(both, 3))
  }
  const count = cone.getAttribute('position').count
  merged.setIndex([...index.array, ...Array.from(index.array, i => i + count)])
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    fog: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      time: env.time,
      // Paler than the lamps on the wall: it is seen through the wet air.
      color: { value: new T.Color(0xffc27a) },
    },
    vertexShader: `
      uniform float time;
      varying vec3 face, seen;
      varying float along;
      #include <fog_pars_vertex>
      mat3 spin(float a){ return mat3(cos(a), 0., -sin(a), 0., 1., 0., sin(a), 0., cos(a)); }
      void main(){
        // Set so that a beam sweeps across the sky ahead of the grid as a race begins.
        mat3 round_ = spin(time*${((Math.PI * 2) / turn).toFixed(4)} + .6);
        vec3 p = round_*position;
        along = abs(position.x)/${length}.;
        vec4 world = modelMatrix*vec4(p, 1.);
        face = normalize(mat3(modelMatrix)*(round_*normal));
        seen = world.xyz - cameraPosition;
        vec4 mvPosition = viewMatrix*world;
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      varying vec3 face, seen;
      varying float along;
      #include <fog_pars_fragment>
      void main(){
        float depth = length(seen);
        // Thick through the middle, nothing at the silhouette: a volume, not a shell.
        float body_ = pow(abs(dot(normalize(face), seen/depth)), 2.2);
        // Brightest where it leaves the glass.
        float a = body_*pow(max(0., 1. - along), 2.4)*(.075 + .3*pow(max(0., 1. - along*4.), 2.))*smoothstep(25., 160., depth);
        #ifdef USE_FOG
          a *= exp(-fogDensity*fogDensity*depth*depth*.35);
        #endif
        gl_FragColor = vec4(color*a, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(merged, material)
  mesh.position.copy(lantern)
  mesh.frustumCulled = false
  mesh.userData.unculled = 'the beams turn in their own shader'
  mesh.userData.dynamic = true
  mesh.userData.atlasOnly = true
  return mesh
}

