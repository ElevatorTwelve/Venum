/*
 * The mire: tar that only answers the sky, pools of liquor that give the one accent, the thin
 * mist lying on both, and what the pools throw up on to whatever stands in them.
 */
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { env, patch } from '../../shading.ts'
import { MIRE, MOON, TOWERS, type Fall, type Pour } from './places.ts'
import { theme } from './theme.ts'

/** The square of ground the pool map covers. */
const AREA = { x: -700, z: -1250, size: 2300 }
const SIZE = 1024
/** The thin air lying on the mire, linear: cold and grey, never tinted. */
const MIST = 'vec3(.016,.021,.030)'
const TOWARD = `normalize(vec3(${MOON.join(',')}))`

const maps = new WeakMap<[number, number, number][], T.DataTexture>()

/**
 * The pools of a course as a map. R: how deep inside a pool, from 0 at its bank to 1 six
 * metres in. G: how near to where liquor runs in. One map to a course.
 */
export function poolMap(pools: [number, number, number][], inflows: [number, number][]) {
  const made = maps.get(pools)
  if (made) return made
  const data = new Uint8Array(SIZE * SIZE * 4)
  const texel = AREA.size / SIZE
  const stamp = (x: number, z: number, reach: number, channel: number, value: (px: number, pz: number) => number) => {
    const i0 = Math.max(0, Math.floor((x - reach - AREA.x) / texel)),
      i1 = Math.min(SIZE - 1, Math.ceil((x + reach - AREA.x) / texel))
    const j0 = Math.max(0, Math.floor((z - reach - AREA.z) / texel)),
      j1 = Math.min(SIZE - 1, Math.ceil((z + reach - AREA.z) / texel))
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const share = Math.min(1, Math.max(0, value(AREA.x + (i + 0.5) * texel, AREA.z + (j + 0.5) * texel)))
        const at = (j * SIZE + i) * 4 + channel
        data[at] = Math.max(data[at], share * 255)
      }
  }
  for (const [x, z, r] of pools)
    stamp(x, z, r * 1.5, 0, (px, pz) => {
      // Banks wander.
      const wx = px + r * 0.22 * Math.sin(pz * 0.11 + x) + r * 0.12 * Math.sin((pz + px) * 0.23),
        wz = pz + r * 0.22 * Math.sin(px * 0.09 + z) + r * 0.12 * Math.sin(px * 0.27 - pz * 0.13)
      return (r * 1.15 - Math.hypot(wx - x, wz - z)) / 7
    })
  for (const [x, z] of inflows) stamp(x, z, 17, 1, (px, pz) => 1 - Math.hypot(px - x, pz - z) / 12)
  const map = new T.DataTexture(data, SIZE, SIZE)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  maps.set(pools, map)
  return map
}

const where = `
  uniform sampler2D mirePools;
  float poolAt(vec2 xz){ return texture2D(mirePools, (xz - vec2(${AREA.x}., ${AREA.z}.))/${AREA.size}.).r; }
`

/** The sky the mire mirrors: the dome's own clouds, moon and horizon, in fewer octaves. */
const mirrored = `
  float hash(vec2 p){
    vec3 p3 = fract(vec3(p.xyx)*.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y)*p3.z);
  }
  float noise(vec2 p){
    vec2 f = fract(p);
    f = f*f*(3. - 2.*f);
    vec2 c = floor(p);
    return mix(mix(hash(c), hash(c + vec2(1.,0.)), f.x), mix(hash(c + vec2(0.,1.)), hash(c + vec2(1.)), f.x), f.y);
  }
  float cloud(vec2 p){
    mat2 spin = mat2(1.62,1.24,-1.24,1.62);
    float v = 0., a = .57;
    for (int i = 0; i < 3; i++) {
      v += a*noise(p);
      p = spin*p + vec2(13.,11.);
      a *= .5;
    }
    return v;
  }
  vec3 skyAt(vec3 d){
    float h = abs(d.y);
    float r = length(d - ${TOWARD});
    vec3 sky = vec3(0.);
    ${theme.sky.body}
    return sky;
  }
`

/** A tower as the mire sees it: a waisted shell hit by the mirrored ray. */
const towers = `
  float towerAt(vec3 from, vec3 way, vec3 base, float size, out vec3 hit){
    vec2 o = from.xz - base.xz;
    float a = dot(way.xz, way.xz), b = dot(o, way.xz);
    float radius = 72.*size;
    for (int i = 0; i < 2; i++) {
      float disc = b*b - a*(dot(o, o) - radius*radius);
      if (disc <= 0.) return 0.;
      float far = (-b - sqrt(disc))/a;
      if (far <= 0.) return 0.;
      hit = from + way*far;
      float u = clamp((hit.y - base.y)/(250.*size), 0., 1.);
      radius = (62. + 38.*pow((u - .74)/.74, 2.))*size;
    }
    float u = (hit.y - base.y)/(250.*size);
    return step(0., u)*step(u, .96);
  }
`

export function mireSurface(skin: T.Texture, pools: T.Texture) {
  const towerCalls = TOWERS.map(
    (t, i) => `
        if (towerAt(spot, back, vec3(${t.at.x.toFixed(1)}, ${t.at.y.toFixed(1)}, ${t.at.z.toFixed(1)}), ${t.size.toFixed(2)}, hit) > 0.) {
          float u = (hit.y - ${t.at.y.toFixed(1)})/${(250 * t.size).toFixed(1)};
          float turn = atan(hit.x - ${t.at.x.toFixed(1)}, hit.z - ${t.at.z.toFixed(1)}) - ${t.face.toFixed(4)};
          turn = atan(sin(turn), cos(turn));
          above = ${i ? 'vec3(.016,.022,.033)' : 'vec3(.0016,.002,.003)'};
          // The lit split, broken by the ripples.
          above += vec3(.03,.2,.004)*smoothstep(.16, .03, abs(turn ${i ? '- .14 + .3*u' : '+ .12 - .32*u'}))*(1. - smoothstep(.45, .62, u));
        }`,
  ).join('')
  const material = new T.ShaderMaterial({
    fog: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      skin: { value: skin },
      mirePools: { value: pools },
      time: env.time,
      high: env.high,
    },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 spot;
      void main(){
        spot = (modelMatrix*vec4(position, 1.)).xyz;
        vec4 mvPosition = viewMatrix*vec4(spot, 1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D skin;
      uniform float time, high;
      varying vec3 spot;
      ${where}
      ${mirrored}
      ${towers}
      void main(){
        vec2 xz = spot.xz;
        vec3 broad = texture2D(skin, xz/310. + vec2(time*.0009, 0.)).rgb;
        vec3 mid = texture2D(skin, xz/57. - vec2(0., time*.0031) + broad.g*.08).rgb;
        vec3 fine = texture2D(skin, xz/13. + mid.rg*.11 + time*.004).rgb;
        vec4 here = texture2D(mirePools, (xz + (mid.rg - .5)*7. + (fine.rg - .5)*1.5 - vec2(${AREA.x}., ${AREA.z}.))/${AREA.size}.);
        float open = smoothstep(.02, .14, here.r);
        vec3 eye = cameraPosition - spot;
        float far = length(eye);
        eye /= far;
        // Slow folds, flatter with distance, so that what is mirrored stays whole.
        vec2 roll = vec2(
          texture2D(skin, xz/23. + vec2(time*.006, 0.)).r - texture2D(skin, xz/31. + vec2(.37, -time*.005)).r,
          texture2D(skin, xz/27. + vec2(.71, time*.004)).r - texture2D(skin, xz/19. + vec2(-time*.005, .13)).r);
        vec2 slope = roll*mix(.11, .025, smoothstep(30., 320., far));
        vec3 n = normalize(vec3(slope.x, 1., slope.y));
        vec3 back = reflect(-eye, n);
        back.y = abs(back.y);
        float fresnel = .06 + .94*pow(1. - max(dot(n, eye), 0.), 4.);
        vec3 moon = ${TOWARD};
        vec3 above = mix(vec3(.05,.066,.096), vec3(.008,.012,.02), smoothstep(0., .5, back.y));
        if (high > .5) above = skyAt(back);
        vec3 hit;
        ${towerCalls}
        vec3 color = vec3(.0007,.0009,.0013) + above*fresnel*1.25;
        // The moon's long broken path, toward the moon from wherever it is seen.
        vec2 aim = normalize(back.xz), toMoon = normalize(moon.xz);
        float off = 1. - dot(aim, toMoon);
        float path = exp(-off*230.) + .3*exp(-off*28.);
        float chop = texture2D(skin, vec2(dot(xz, vec2(toMoon.y, -toMoon.x))/9., dot(xz, toMoon)/3.4) + time*.011).g;
        float glint = smoothstep(.42, .86, chop + (fine.r - .5)*.7);
        color += vec3(.34,.45,.66)*path*glint*(.14 + .8*fresnel);
        // Scum: flat matte rafts with hard edges over a fifth of it.
        float raft = smoothstep(.585, .6, texture2D(skin, xz/71. + mid.g*.03).r)*(1. - open);
        vec3 scum = vec3(.0036,.0042,.004) + vec3(.004,.0042,.0032)*fine.r;
        color = mix(color, scum, raft*.92);
        // Liquor: most of it a dark green skin that mirrors like the tar. It burns in the
        // cracks of that skin and where fresh liquor runs in, and dies away toward the bank.
        float deep = smoothstep(.1, .95, here.r);
        float inflow = here.g*here.g;
        float seam = texture2D(skin, xz/29. + mid.rg*.35 + vec2(time*.0021, -time*.0013)).g;
        float crack = smoothstep(.76, .97, seam)*(.45 + .55*smoothstep(.35, .65, broad.r + mid.r - .5));
        float churn = smoothstep(.35, .75, fine.r*.55 + mid.r*.6 + inflow*.35 - .12);
        vec3 liquor = vec3(.004,.014,.003) + vec3(.01,.045,.004)*deep*smoothstep(.4, .65, mid.r);
        liquor += vec3(.14,.52,.012)*crack*(.25 + .75*deep);
        liquor += vec3(.17,.55,.02)*inflow*churn*churn;
        // Small bubbles, only about the inflow, each a bright rim.
        liquor += vec3(.3,.55,.12)*fine.b*smoothstep(.25, .8, here.g);
        // Far off the cracks are too fine to see: what is left is the pool's own mean glow.
        liquor += vec3(.04,.17,.004)*deep*smoothstep(50., 170., far);
        color = mix(color, liquor + above*fresnel*(.9 - .5*inflow)*(1. - .6*smoothstep(50., 170., far)), open);
        // Thin mist lies in drifts on it all.
        float drift = texture2D(skin, xz/190. + vec2(time*.006, time*.0017)).r*.65
          + texture2D(skin, xz/71. - vec2(time*.004, 0.)).r*.35;
        float veil = smoothstep(.5, .74, drift)*smoothstep(40., 240., far)*(1. - smoothstep(.04, .4, eye.y)*.8);
        color = mix(color, ${MIST}*(1. + 1.4*pow(max(dot(-eye, moon), 0.), 3.)), veil*.7);
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #ifdef USE_FOG
          // The air takes less from what glows than from what is only lit.
          vec3 before = gl_FragColor.rgb;
          #include <fog_fragment>
          gl_FragColor.rgb = mix(gl_FragColor.rgb, before, open*.65*(1. - veil));
        #endif
      }
    `,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), material)
  mesh.position.set(450, MIRE, -100)
  return mesh
}

/**
 * On anything standing in the mire: the pools' light from below, on faces that look at them,
 * and the mist round its foot.
 */
export function mireLit<M extends T.Material>(material: M, pools: T.Texture, lift = 1) {
  patch(material, 'mire', shader => {
    Object.assign(shader.uniforms, { mirePools: { value: pools }, mireLift: { value: lift }, mireClock: env.time })
    shader.vertexShader =
      'varying vec3 mireSpot;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 mireFrom = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          mireFrom = instanceMatrix*mireFrom;
        #endif
        mireSpot = (modelMatrix*mireFrom).xyz;`,
      )
    shader.fragmentShader =
      `varying vec3 mireSpot;
      uniform float mireLift, mireClock;
      ${where}
      ` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          vec3 up_ = normalize((vec4(normal,0.)*viewMatrix).xyz);
          float high_ = max(mireSpot.y - (${MIRE}.), 0.);
          float open_ = smoothstep(.1, .85, poolAt(mireSpot.xz + up_.xz*11.));
          float facing_ = clamp(.42 - .8*up_.y, 0., 1.1);
          float flicker = .88 + .12*sin(mireClock*1.3 + mireSpot.x*.11 + mireSpot.z*.07);
          vec3 cast_ = vec3(.16,.62,.01)*open_*facing_*(exp(-high_/17.) + .14*exp(-high_/60.))*flicker*mireLift;
          outgoingLight += cast_*(diffuseColor.rgb*2.6 + .02);
          outgoingLight = mix(outgoingLight, ${MIST}, .7*exp(-high_/3.5));
        }
        #include <opaque_fragment>`,
      )
  })
  return material
}

/**
 * The liquor pouring from the torn mains: a dark translucent core and strands that part from
 * it as they fall, their edges alight.
 */
export function falls(pours: Fall[], skin: T.Texture) {
  const strand = (core: boolean) =>
    new T.ShaderMaterial({
      fog: true,
      transparent: true,
      depthWrite: false,
      defines: core ? { CORE: '' } : {},
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), skin: { value: skin }, time: env.time },
      vertexShader: `
        #include <fog_pars_vertex>
        varying vec2 along;
        varying float facing;
        uniform float time;
        void main(){
          along = uv;
          vec3 p = position + normal*sin(uv.x*31. - time*9. + position.x*3.)*.12*uv.x;
          vec4 mvPosition = modelViewMatrix*vec4(p, 1.);
          facing = abs(dot(normalize(normalMatrix*normal), normalize(-mvPosition.xyz)));
          gl_Position = projectionMatrix*mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: `
        #include <fog_pars_fragment>
        uniform sampler2D skin;
        uniform float time;
        varying vec2 along;
        varying float facing;
        void main(){
          // Drawn out as it goes down, faster with every metre, in fine threads.
          float run = sqrt(along.x + .02)*2.6 - time*.9;
          float a = texture2D(skin, vec2(along.y*3., run*.45)).r;
          float b = texture2D(skin, vec2(along.y*9. + .3, run*1.3)).g;
          float body = a*.9 + b*.5;
          float rim = pow(1. - facing, 1.6);
          #ifdef CORE
            float alpha = (.55 + .3*rim)*smoothstep(.3 + .4*along.x, .8, body + (1. - along.x)*.4);
            vec3 color = vec3(.008,.05,.003) + vec3(.1,.34,.01)*rim + vec3(.05,.2,.006)*smoothstep(.65, 1., body);
          #else
            float alpha = .9*smoothstep(.2 + .45*along.x, .7, body + (1. - along.x)*.3);
            vec3 color = vec3(.04,.17,.005) + vec3(.22,.62,.025)*rim + vec3(.2,.5,.06)*smoothstep(.75, 1.1, body);
          #endif
          gl_FragColor = vec4(color, alpha*smoothstep(0., .03, along.x)*smoothstep(1., .93, along.x));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }
      `,
    })
  const core = strand(true),
    thread = strand(false)
  /** The ropes by neighbourhood and kind: one draw call each, and nothing for those off screen. */
  const sheets = new Map<string, { core: boolean; list: T.BufferGeometry[] }>()
  for (const [k, { mouth, foot }] of pours.entries()) {
    const out = foot.clone().sub(mouth).setY(0)
    const across = new T.Vector3(-out.z, 0, out.x).normalize()
    const height = mouth.y - foot.y
    // [aside at the lip, aside at the foot, how far it throws, its radius]
    const ways: [number, number, number, number][] = [
      [0, 0, 1, 1.55],
      [-1.4, -3.2, 0.82 + (k % 3) * 0.06, 0.5],
      [-0.4, -0.9, 1.18, 0.38],
      [0.7, 1.6, 0.93, 0.6],
      [1.6, 3.6, 1.08 - (k % 2) * 0.2, 0.32],
    ]
    for (const [i, [lip, end, throwing, radius]] of ways.entries()) {
      const curve = new T.CatmullRomCurve3(
        Array.from({ length: 9 }, (_, j) => {
          const t = j / 8
          const p = mouth.clone().addScaledVector(out, t * throwing)
          p.addScaledVector(across, lip + (end - lip) * t * t)
          p.y -= height * t * t + 0.5 + (i ? 0.25 : 0)
          return p
        }),
      )
      const tube = new T.TubeGeometry(curve, 16, 1, i ? 6 : 10)
      // Full at the lip, drawn thin as it speeds up.
      const position = tube.getAttribute('position')
      const uv = tube.getAttribute('uv')
      const at = new T.Vector3()
      for (let j = 0; j < position.count; j++) {
        const t = uv.getX(j)
        curve.getPointAt(t, at)
        const wide = radius * (i ? 1 - 0.55 * t : 1 + 0.5 * t * t)
        position.setXYZ(
          j,
          at.x + (position.getX(j) - at.x) * wide,
          at.y + (position.getY(j) - at.y) * wide,
          at.z + (position.getZ(j) - at.z) * wide,
        )
      }
      const key = `${Math.floor(mouth.x / 340)},${Math.floor(mouth.z / 340)},${i ? 1 : 0}`
      if (!sheets.has(key)) sheets.set(key, { core: !i, list: [] })
      sheets.get(key)!.list.push(tube)
    }
  }
  const group = new T.Group()
  for (const sheet of sheets.values()) {
    const merged = mergeGeometries(sheet.list)!
    merged.computeBoundingSphere()
    group.add(new T.Mesh(merged, sheet.core ? core : thread))
    for (const g of sheet.list) g.dispose()
  }
  return group
}

/**
 * Where something stands in the mire or strikes it: ripples spreading from it and a line at
 * the waterline, foam where liquor falls. `kind` 0 is a footing, 1 a fall's foot.
 */
export function contacts(spots: { x: number; z: number; r: number; kind: 0 | 1 }[], skin: T.Texture) {
  const material = new T.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), skin: { value: skin }, time: env.time },
    vertexShader: `
      #include <fog_pars_vertex>
      attribute float kind;
      varying vec3 at;
      varying float what;
      varying float size;
      void main(){
        size = length(instanceMatrix[0].xyz);
        at = vec3(position.xz*size, instanceMatrix[3].x + instanceMatrix[3].z);
        what = kind;
        vec4 mvPosition = modelViewMatrix*instanceMatrix*vec4(position, 1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D skin;
      uniform float time;
      varying vec3 at;
      varying float what;
      varying float size;
      void main(){
        float r = length(at.xy);
        float share = r/size;
        if (share > 1.) discard;
        float wander = texture2D(skin, at.xy/7. + at.z*.013).r - .5;
        // Rings leaving the foot, fading as they go.
        float ring = pow(.5 + .5*sin((r + wander*2.5)*3.1 - time*(2.2 + what*2.)), 6.)*(1. - share)*(1. - share);
        vec3 color;
        float alpha;
        if (what < .5) {
          float line = smoothstep(.09, .0, abs(share - .33 - wander*.07));
          float wet = smoothstep(.42, .3, share + wander*.1);
          color = vec3(.001,.0013,.0018) + vec3(.05,.068,.1)*(line + .5*ring);
          alpha = max(wet*.8, max(line*.75, ring*.6));
        } else {
          float froth = texture2D(skin, at.xy/3.3 + vec2(time*.05, -time*.04)).b
            + texture2D(skin, at.xy/1.9 - vec2(time*.07, 0.)).b;
          float foam = smoothstep(.55, .1, share + wander*.5)*(.25 + .75*smoothstep(.15, .8, froth));
          color = vec3(.1,.34,.015)*ring + mix(vec3(.12,.45,.02), vec3(.5,.72,.3), froth)*foam;
          alpha = max(foam*.95, ring*.7);
        }
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const disc = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
  disc.setAttribute('kind', new T.InstancedBufferAttribute(Float32Array.from(spots, s => s.kind), 1))
  const mesh = new T.InstancedMesh(disc, material, spots.length)
  const m = new T.Matrix4()
  spots.forEach((s, i) => mesh.setMatrixAt(i, m.makeScale(s.r, 1, s.r).setPosition(s.x, MIRE + 0.07, s.z)))
  return mesh
}

/**
 * The reek where the falls strike: a puff marched through a box, grey, and green only within
 * three metres of the liquor. All of them in one draw.
 */
export function steam(pours: Pour[], skin: T.Texture) {
  const material = new T.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    side: T.BackSide,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), skin: { value: skin }, time: env.time },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 spot;
      varying vec3 middle;
      varying vec3 half_;
      void main(){
        half_ = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        middle = instanceMatrix[3].xyz;
        spot = (modelMatrix*instanceMatrix*vec4(position, 1.)).xyz;
        vec4 mvPosition = viewMatrix*vec4(spot, 1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D skin;
      uniform float time;
      varying vec3 spot;
      varying vec3 middle;
      varying vec3 half_;
      void main(){
        vec3 way = normalize(spot - cameraPosition);
        // The ray against the ellipsoid, as a sphere in its own frame.
        vec3 o = (cameraPosition - middle)/half_, d = way/half_;
        float a = dot(d, d), b = dot(o, d), c = dot(o, o) - 1.;
        float disc = b*b - a*c;
        if (disc <= 0.) discard;
        float near = max((-b - sqrt(disc))/a, 0.), far = (-b + sqrt(disc))/a;
        float step_ = (far - near)/6.;
        float jitter = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
        float through = 1.;
        vec3 sum = vec3(0.);
        for (float i = 0.; i < 6.; i++) {
          vec3 p = cameraPosition + way*(near + (i + jitter)*step_);
          vec3 q = (p - middle)/half_;
          float boil = texture2D(skin, p.xz/11. + vec2(p.y/17. - time*.06, 0.)).r + texture2D(skin, p.xy/7. - vec2(0., time*.11)).r - 1.;
          float dense = smoothstep(1., .25, length(q) - boil*1.3);
          float above = p.y - (${MIRE}.);
          vec3 color = vec3(.035,.047,.064) + vec3(.025,.11,.004)*smoothstep(3., 0., above);
          float share = 1. - exp(-dense*step_*.42);
          sum += color*share*through;
          through *= 1. - share;
        }
        if (through > .99) discard;
        gl_FragColor = vec4(sum/(1. - through), 1. - through);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const mesh = new T.InstancedMesh(new T.BoxGeometry(2, 2, 2), material, pours.length)
  const m = new T.Matrix4()
  pours.forEach((p, i) => mesh.setMatrixAt(i, m.makeScale(6, 4, 6).setPosition(p.foot.x, MIRE + 2.6, p.foot.z)))
  return mesh
}
