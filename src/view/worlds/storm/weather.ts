/*
 * The storm's lightning, as data and as GLSL shared by the sky dome and the cloud masses, so
 * that a flash lights the painted distance and the sculpted walls at the same moment. A cell is
 * a place inside the cloud where light stands or flashes. The first is the heart of the storm,
 * behind the spire: it never goes dark, and the course's key light comes from it.
 */
import * as T from 'three'
import { burstGLSL } from './clock.ts'

/** About where the course's middle lies: the sky dome looks at the cells from here. */
export const MIDDLE = new T.Vector3(400, 40, -100)

/** Where each cell stands, how far its light carries in the cloud, its resting glow and power. */
export const CELLS = [
  { at: [-520, 90, -1700], reach: 560, hold: 0.21, power: 2 },
  { at: [1780, 0, -1050], reach: 430, hold: 0.05, power: 1.6 },
  { at: [2020, 90, 420], reach: 470, hold: 0.1, power: 1.5 },
  { at: [760, -40, 1540], reach: 480, hold: 0.12, power: 1.5 },
  { at: [-1100, 30, 680], reach: 430, hold: 0.04, power: 1.4 },
  { at: [-1180, 60, -620], reach: 420, hold: 0.07, power: 1.4 },
  { at: [520, -330, -160], reach: 420, hold: 0.1, power: 1 },
] as const

/** Toward the heart from the middle of the course. */
export const HEART = new T.Vector3(...CELLS[0].at).sub(MIDDLE).setY(0).normalize()
export const HEART_AZIMUTH = Math.atan2(HEART.x, -HEART.z)

const float = (v: number) => v.toFixed(4)
const vec3 = (v: readonly number[]) => `vec3(${v.map(float).join(',')})`

/** A statement block that sets `a` to cell `i`'s brightness at `time`. */
export const flash = (i: number, a: string) => `{
  float burst;
  ${burstGLSL(i, 'burst')}
  ${a} = ${float(CELLS[i].hold)}*(.86 + .14*sin(time*${float(0.6 + i * 0.17)})) + burst*${float(CELLS[i].power)};
}`

/** The colour of lightning seen through cloud. */
export const BOLT = [0.55, 0.52, 1.0] as const

/*
 * The vault and the far storm wall, painted: gas bands overhead, two ranks of cloud on the
 * horizon whose folds are lit from within. Uses `d`, `time`, `noise`, `cloud`, `hash`.
 * Sets `sky`.
 */
export const SKY = `
  float up = d.y;
  sky = mix(vec3(.012,.0135,.03), vec3(.0056,.007,.018), pow(smoothstep(0., .6, up), .6));
  vec2 flat_ = d.xz/(1. + abs(up)*1.4);
  float wind = cloud(flat_*2.1 + vec2(time*.004, 0.));
  float band = noise(vec2(up*26. + wind*3.4, 3.7));
  sky *= .62 + .85*band*smoothstep(-.1, .25, up);
  float high = cloud(flat_*4.2 + wind*2.4 + vec2(0., up*6.));
  sky *= 1. - .55*smoothstep(.42, .68, high)*smoothstep(.04, .3, up);

  // Two ranks of towers, the far one paler with the air before it. Each is read from the two
  // sides of a box, blended, so that there is no seam and no streak.
  float side = smoothstep(.3, .7, d.z*d.z/max(.001, dot(d.xz, d.xz)));
  #define BILLOWS(k, w) mix(cloud(vec2(d.z*k + w, up*k*1.6)), cloud(vec2(d.x*k + w + 17., up*k*1.6 + 9.)), side)
  float shape = BILLOWS(3.4, 0.);
  float fold = BILLOWS(9.5, shape*2.2);
  float fine = BILLOWS(25., fold*1.8);
  float crest = .03 + .26*smoothstep(.34, .7, shape) + .09*(fold - .5) + .03*(fine - .5);
  float wall = smoothstep(crest + .006, crest - .012, up);
  float shape2 = BILLOWS(5.6, 31.);
  float crest2 = -.02 + .15*smoothstep(.34, .72, shape2) + .07*(fold - .5) + .03*(fine - .5);
  float near_ = smoothstep(crest2 + .004, crest2 - .01, up);
  float relief = smoothstep(.34, .68, fold*.65 + fine*.35);
  #undef BILLOWS
  sky = mix(sky, vec3(.0058,.0062,.015)*(.6 + relief*.9), wall);
  sky = mix(sky, vec3(.0024,.0027,.0075)*(.5 + relief), near_);

  float lit = 0.;
  ${CELLS.map((cell, i) => {
    const to = new T.Vector3(...cell.at).sub(MIDDLE).normalize()
    return `{
    float a;
    ${flash(i, 'a')}
    float c = max(0., dot(d, ${vec3(to.toArray())}));
    lit += a*(pow(c, ${float(i ? 22 : 9)}) + .06*pow(c, 3.));
  }`
  }).join('\n')}
  float crease = pow(1. - relief, 2.4);
  float edge = smoothstep(.03, .0, abs(up - crest)) * step(.0, crest);
  float inside = mix(.12 + .7*smoothstep(.45, .8, high), .1 + 1.6*crease + .5*smoothstep(.55, .9, shape), wall);
  inside = mix(inside, .03 + .45*crease, near_);
  sky += vec3(${BOLT.map(float).join(',')})*lit*(inside + .3*edge*(1. - near_))*.34*(1. + 1.6*(1. - envHigh));
  // Under the horizon the deep swallows everything but the glow of what strikes in it.
  sky *= 1. - .55*smoothstep(-.02, -.3, up);
  // Low has no grade to lift its blacks: the murk itself is brighter there.
  sky = sky*(1. + .5*(1. - envHigh)) + vec3(.0035,.0045,.01)*(1. - envHigh);
`
