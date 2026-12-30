/*
 * The sea of an ocean world: a sheet of water that travels with the eye, lifted by five swells,
 * lit by the low moon alone. A map over the course says where something breaks the surface, for
 * foam, and where a sodium lamp stands over it.
 */
import * as T from 'three'
import { env, noise } from '../../shading.ts'
import { MOON, SEA } from './moon.ts'
import type { Foot } from './layout.ts'

/** The stretch of water the map covers, metres: [x0, z0, width, depth]. */
const AREA = [-420, -980, 1600, 1760] as const
const MAP = [640, 704] as const
/** Metres the sheet moves in: its finest cells. */
const SNAP = 3

/** Red: foam round what breaks the water. Green: the warm light of the wall's lamps. */
function chart(feet: Foot[], lamps: T.Vector3[]) {
  const [x0, z0, w, d] = AREA
  const [cols, rows] = MAP
  const data = new Uint8Array(cols * rows * 4)
  const stamp = (x: number, z: number, core: number, reach: number, channel: number, strength: number) => {
    const i0 = Math.max(0, Math.floor(((x - reach - x0) / w) * cols)),
      i1 = Math.min(cols - 1, Math.ceil(((x + reach - x0) / w) * cols))
    const j0 = Math.max(0, Math.floor(((z - reach - z0) / d) * rows)),
      j1 = Math.min(rows - 1, Math.ceil(((z + reach - z0) / d) * rows))
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const away = Math.hypot(x0 + ((i + 0.5) / cols) * w - x, z0 + ((j + 0.5) / rows) * d - z)
        const v = strength * Math.min(1, Math.max(0, (reach - away) / (reach - core))) ** 1.6
        const k = (j * cols + i) * 4 + channel
        data[k] = Math.max(data[k], v * 255)
      }
  }
  for (const f of feet) stamp(f.x, f.z, f.radius * 0.45, f.radius * 1.3, 0, 0.85)
  for (const l of lamps) stamp(l.x, l.z, 2, Math.max(14, 40 - (l.y - SEA)), 1, Math.max(0.15, 1 - (l.y - SEA) / 40))
  const map = new T.DataTexture(data, cols, rows)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

/** A square sheet, fine under the eye and coarser outward. */
function sheet(side: number, fine: number, reach: number) {
  const g = new T.PlaneGeometry(2, 2, side, side)
  const p = g.getAttribute('position')
  // The middle keeps cells of `fine` metres; beyond it they grow as the cube.
  const grow = (u: number) => u * fine * (side / 2) + u * u * u * (reach - fine * (side / 2))
  for (let i = 0; i < p.count; i++) p.setXYZ(i, grow(p.getX(i)), 0, -grow(p.getY(i)))
  g.boundingSphere = new T.Sphere(new T.Vector3(), reach * 1.5)
  return g
}

/** Direction, wavelength, height. The swell runs south, away from the moon. */
const WAVES = [
  [0.22, 0.98, 88, 1.75],
  [-0.45, 0.89, 57, 1.05],
  [0.7, 0.71, 34, 0.68],
  [-0.15, 0.99, 21, 0.36],
  [0.74, -0.67, 13.5, 0.15],
]

// Height (x) and slope (yz) of the swell at p, without what is finer than the cells there.
const swell = `
  uniform float time;
  vec3 swell(vec2 q, float cell){
    // The long waves wander and gather in sets, or far out they rule the horizon in stripes.
    vec2 p = q + 26.*vec2(sin(q.y*.0113 + sin(q.x*.0071)*2.1), sin(q.x*.0137 + sin(q.y*.0059)*2.6));
    float set_ = .78 + .44*sin(q.x*.019 - q.y*.008 + time*.21)*sin(q.y*.015 + q.x*.011 - time*.13);
    vec3 sum = vec3(0.);
    ${WAVES.map(([x, z, length, high]) => {
      const n = Math.hypot(x, z)
      const k = (Math.PI * 2) / length
      return `{
        float seen = 1. - smoothstep(${(length / 9).toFixed(2)}, ${(length / 3.5).toFixed(2)}, cell);
        vec2 dir = vec2(${(x / n).toFixed(4)}, ${(z / n).toFixed(4)});
        float at = dot(dir, p)*${k.toFixed(5)} - time*${Math.sqrt(9.8 * k).toFixed(4)};
        // Crests are drawn up sharp and the troughs left broad.
        float s = sin(at)*.5 + .5;
        sum.x += seen*${high.toFixed(3)}*(2.*s*s - .75);
        sum.yz += seen*dir*${(high * k).toFixed(5)}*2.*s*cos(at);
      }`
    }).join('\n')}
    return sum*set_;
  }
`

export function sea(feet: Foot[], lamps: T.Vector3[]) {
  noise()
  const material = new T.ShaderMaterial({
    fog: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      time: env.time,
      envHigh: env.high,
      envSun: env.sun,
      envNoise: env.noise,
      chart: { value: chart(feet, lamps) },
    },
    vertexShader: `
      ${swell}
      varying vec3 place;
      varying float away;
      #include <fog_pars_vertex>
      void main(){
        vec2 p = position.xz + floor(cameraPosition.xz/${SNAP}.)*${SNAP}.;
        away = length(p - cameraPosition.xz);
        float cell = ${SNAP}. + max(0., length(position.xz) - 170.)*.045;
        vec3 w = swell(p, cell);
        place = vec3(p.x, ${SEA.toFixed(1)} + w.x, p.y);
        vec4 mvPosition = viewMatrix*vec4(place, 1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      ${swell}
      uniform float envHigh;
      uniform vec3 envSun;
      uniform sampler2D envNoise, chart;
      varying vec3 place;
      varying float away;
      #include <fog_pars_fragment>
      // Wind sea riding on the swell: ridges lying across the way they run, far longer than
      // wide. Returns the slope, and adds the height to \`lift\`.
      vec2 ridges(vec2 p, vec2 dir, float long_, float wide, float speed, float steep, inout float lift){
        vec2 side = vec2(-dir.y, dir.x);
        vec2 at = vec2(dot(p, side)/wide, (dot(p, dir) - time*speed)/long_);
        float h0 = texture2D(envNoise, at*.125).r;
        float du = texture2D(envNoise, (at + vec2(.18, 0.))*.125).r - h0;
        float dv = texture2D(envNoise, (at + vec2(0., .18))*.125).r - h0;
        lift += (h0 - .5)*steep;
        return (side*du*(long_/wide) + dir*dv)*steep*6.5;
      }
      void main(){
        vec2 p = place.xz;
        float pixel = length(fwidth(p));
        vec3 w = swell(p, max(1., pixel*2.));
        vec2 slope = w.yz;
        float chop = 0.;
        float a = 1. - smoothstep(1.6, 8., pixel), b = 1. - smoothstep(.45, 2.6, pixel), c = 1. - smoothstep(.1, .8, pixel);
        slope += ridges(p, vec2(.21, .98), 8.5, 27., 3.6, .85, chop)*a;
        slope += ridges(p, vec2(-.53, .85), 5.2, 15., 2.9, .7, chop)*a;
        if (envHigh > 0.) {
          slope += ridges(p, vec2(.62, .79), 2.1, 5.5, 1.9, .52, chop)*b;
          slope += ridges(p, vec2(-.12, .99), .8, 1.9, 1.1, .34, chop)*c;
        }
        float rough = 1. - a*.45 - b*.55;
        vec3 n = normalize(vec3(-slope.x, 1., -slope.y));
        vec3 eye = normalize(cameraPosition - place);
        vec3 r = reflect(-eye, n);
        r.y = abs(r.y);
        float fresnel = .02 + .98*pow(1. - clamp(dot(n, eye), 0., 1.), 5.);
        vec3 moonColor = vec3(${MOON.join(',')});
        vec3 moon = normalize(envSun);
        vec2 way = normalize(r.xz + 1e-5), to = normalize(moon.xz);
        float toward = max(0., dot(way, to));
        // What the water mirrors: a sky that is dim low down and black away from the moon.
        vec3 above = mix(vec3(.022,.042,.056), vec3(.003,.007,.014), smoothstep(0., .45, r.y))*(.45 + .55*toward)
          + moonColor*pow(toward, 6.)*exp(-r.y*4.)*.09;
        vec3 color = vec3(.0006,.0022,.0034)*(1. - fresnel) + above*fresnel;
        // Light through the thin of a crest, seen only against the moon.
        float behind = pow(max(0., dot(normalize(-eye.xz), to)), 4.);
        color += vec3(.0012,.011,.011)*smoothstep(.6, 2.6, w.x + chop*.6)*behind;
        // The glitter path: narrow across, long toward the eye.
        float across = pow(toward, mix(260., 80., rough));
        float lift = r.y - moon.y;
        float path = across*exp(-lift*lift*mix(48., 15., rough));
        float spark = envHigh > 0.
          ? smoothstep(.5, .9, texture2D(envNoise, p/6. + time*.09).r + texture2D(envNoise, p/9. - time*.07).g - .5)
          : .4;
        color += moonColor*path*(.14 + 3.2*spark*(1. - rough*.6) + rough*.28);
        // A broad sheen on the faces that lean to the moon, so that the swell shapes read.
        color += moonColor*pow(max(0., dot(r, moon)), 9.)*.05;
        // Faces that lean to the moon take its light, those that lean away stay black.
        float face = dot(vec3(-w.y, 1., -w.z), vec3(to.x, 0., to.y));
        color += moonColor*(.016*smoothstep(-.02, .3, face) + .03*max(0., dot(n.xz, to)));
        color *= 1. - .55*smoothstep(.0, .3, -face);
        // Foam in thin torn lines: along the crests, and streaked down their backs.
        vec2 run = vec2(.21, .98), side = vec2(-.98, .21);
        float along = dot(p, side), down = dot(p, run) - time*7.;
        float lace = texture2D(envNoise, vec2(along/9., down/2.6)*.25).b*.65 + texture2D(envNoise, p/3.1 - time*.09).a*.35;
        float crest = w.x + chop*.9 + (texture2D(envNoise, vec2(along/31., down/90.)).g - .5)*1.8;
        float ridge = smoothstep(.75, 1.5, crest)*(1. - smoothstep(.0, .2, abs(dot(w.yz, run)) - .03));
        float tail = smoothstep(.6, 1.6, crest)*smoothstep(.6, .8, texture2D(envNoise, vec2(along/2.2, down/24.)*.25).g);
        float torn = smoothstep(.42, .66, lace);
        float breaking = (ridge + tail*.55)*torn*(1. - smoothstep(2.5, 11., pixel));
        // And boiling round everything that stands in the sea.
        vec4 map = texture2D(chart, (p - vec2(${AREA[0]}., ${AREA[1]}.))/vec2(${AREA[2]}., ${AREA[3]}.));
        float boil = texture2D(envNoise, p/11. + vec2(time*.03, -time*.05) + slope*.3).b*.6
          + texture2D(envNoise, p/4.7 - time*.07).a*.4;
        float surge = .75 + .25*sin(time*1.7 + p.x*.13 + p.y*.11);
        float pier = smoothstep(.9 - map.r*.46, 1.06 - map.r*.4, boil + map.r*.24*surge)*smoothstep(0., .25, map.r);
        float foam = clamp(breaking + pier*.85*(1. - .5*smoothstep(1., 8., pixel)), 0., 1.);
        vec3 froth = vec3(.028,.048,.060) + moonColor*(.02 + .08*max(0., dot(n, moon)) + .12*pow(toward, 4.)) + vec3(.55,.22,.04)*map.g*.3;
        color = mix(color, froth, foam*.85);
        // Sodium on the water below the wall, broken by the chop.
        color += vec3(1., .42, .075)*map.g*map.g*(.01 + fresnel*.4 + .09*smoothstep(.15, .6, slope.y));
        // Without the post chain's lift the water would go to black.
        if (envHigh == 0.) color = color*1.5 + vec3(.003, .0105, .0155)*(1. + .4*w.x);
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(sheet(182, SNAP, 4200), material)
  // It is moved to the eye in its own shader.
  mesh.frustumCulled = false
  mesh.userData.unculled = 'the sea follows the eye'
  mesh.userData.dynamic = true
  mesh.name = 'sea'
  return mesh
}
