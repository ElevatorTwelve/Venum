import { PLAIN } from '../base.ts'
import type { Theme } from '../types.ts'
import { HALLS, SUN } from './layout.ts'

/** Metres of the lap, to turn the halls into the engine's lap fractions. */
const LAP = 4379.9

export const theme: Theme = {
  // Vacuum: nothing between the eye and the far side of the ring.
  fog: { color: 0x010206, density: 0.000012, far: 9000 },
  farPlane: 8000,
  sky: {
    zenith: 0x020203,
    sunY: 0.45,
    sun: [SUN.x, SUN.y, SUN.z],
    full: true,
    // Space, a few hard stars, the sun, and the night side of the planet with its cities.
    body: `
      sky = vec3(.0031,.0034,.0042) + vec3(.0004,.0006,.0016)*pow(max(0.,1.-abs(d.y)),3.);
      float near = max(0., dot(d, sunDir));
      // A few hard stars, most of them faint and a handful bright.
      vec2 field = d.xz/(abs(d.y)+.58)*230. + step(d.y,0.)*91.;
      vec2 cell = floor(field);
      vec2 offset = vec2(hash(cell+7.), hash(cell+13.)) - .5;
      float star = step(.975, hash(cell)) * (.05 + 3.2*pow(hash(cell+3.), 9.));
      star *= 1. - smoothstep(.04, .2, length(fract(field) - .5 - offset*.6));
      sky += mix(vec3(1.,.9,.8), vec3(.8,.9,1.15), hash(cell+29.))*star*(1. - smoothstep(.7,.97,near));
      sky += vec3(16.,15.,13.4)*(1.-smoothstep(.0105,.0118,r)) + vec3(.4,.36,.3)*exp(-r*48.) + vec3(.012,.011,.01)*exp(-r*9.);

      vec3 pc = normalize(vec3(-.56,-.77,-.3));
      const float R = 1.24;
      float a = acos(clamp(dot(d, pc), -1., 1.));
      vec3 off = normalize(d - pc*dot(d, pc) + 1e-5);
      vec3 toLimb = normalize(vec3(-.45,.45,-.78) - pc*dot(vec3(-.45,.45,-.78), pc));
      float dawn = max(0., dot(off, toLimb));
      float sharp = pow(dawn, 6.);
      if (a < R) {
        float e = sin(a)/sin(R);
        // Distance over the ground from under the eye, so that the land crowds toward the limb.
        vec3 east = normalize(cross(pc, vec3(0.,0.,1.)));
        vec2 q = vec2(dot(off, east), dot(off, cross(east, pc)))*asin(min(e, 1.));
        float land = smoothstep(.47,.56, cloud(q*3.4 + 5.));
        float cover = smoothstep(.46,.8, cloud(q*vec2(3.,7.) + cloud(q*5.)*2.1));
        vec3 ground = mix(vec3(.0009,.0017,.0042), vec3(.0016,.0018,.0026), land);
        ground += vec3(.0028,.0045,.0095)*cover;
        // Cities: points of light crowded into clusters, and the roads strung between them.
        float town = smoothstep(.55,.8, cloud(q*17. + 2.))*(.2 + .8*land);
        float roads = smoothstep(.016,.0, abs(cloud(q*21.) - .5))*smoothstep(.45,.7, cloud(q*5. + 9.));
        vec2 lot = q*430.;
        vec2 site = floor(lot);
        float point = step(1. - .46*town*town - .3*roads, hash(site+31.))
          * (1. - smoothstep(.12, .5, length(fract(lot) - .5 - (vec2(hash(site), hash(site+5.)) - .5)*.5)));
        ground += (vec3(2.3,1.16,.33)*point*(.15 + 1.3*pow(hash(site+2.), 3.)) + vec3(.009,.0045,.0012)*town*town)*(1. - cover*.8)*smoothstep(1., .97, e);
        // Air over the night side: nothing but a breath of it near the edge, and a dark gap
        // below the line of the limb.
        ground += vec3(.006,.024,.07)*exp(-(R-a)*40.)*(.3 + dawn)*smoothstep(.004, .02, R-a);
        ground += vec3(.05,.14,.34)*pow(smoothstep(R-.04, R-.004, a), 3.)*sharp;
        sky = ground;
      } else {
        sky += vec3(.01,.045,.15)*exp(-(a-R)*130.)*(.12 + dawn*dawn);
      }
      sky += vec3(.5,.85,1.5)*exp(-abs(a-R)*950.)*(.035 + .12*dawn*dawn + .85*sharp*sharp);
    `,
  },
  light: {
    sun: 0xfff1de,
    sky: 0x2c4068,
    power: 4.4,
    height: 0.6,
    ground: 0x141c2e,
    // The sun is the one light: shade keeps only a trace of the planet's blue.
    ambient: 0.26,
    rim: 0x181c20,
    // The unshadowed rim light lays pale patches with no source on a dry deck.
    rimDeck: 0,
    environment: 0.2,
    nearSun: true,
    low: [
      [0.2, 0.24, 0.36],
      [1.2, 1.08, 0.94],
    ],
    lowShadows: [0.24, 0.27, 0.36],
    lowLift: 0x090c14,
  },
  road: {
    color: '#454a53',
    wall: '#272c34',
    roughness: 0.56,
    metalness: 0.35,
    mirror: 0.2,
    gutter: 0x7a4a14,
    probeBlur: 0.5,
    // Polished dry plate: it mirrors lamps and nothing else brightly.
    streak: { dry: true, length: 0.4, width: 0.7, sharpness: 3, strength: 0.45 },
  },
  accent: { ribbon: 0xffa238, edge: 0xffb860, slick: 0x1c2a4a },
  weather: { kind: 'none', color: 0xffffff, opacity: 0, count: 0 },
  ground: { kind: 'none' },
  rock: { bottom: 0x20242c, top: 0x8a919c, lift: 1, snow: false, tint: 0xffffff },
  supports: false,
  gates: 3,
  galleries: HALLS.map(h => [h.from / LAP, h.to / LAP, true]),
  signs: 0,
  // Black ground and black sky: a white hull in the whole of the sun reads as a cut-out. So the
  // hulls take under half of it and roll off what is brightest, and the lamps all but go out in
  // the race, coming back for the cinematic.
  hull: { wet: 0, low: 0.3, key: 0.4, sun: 0.45, shoulder: 0.42 },
  heroKey: { shipOnly: true, specular: 0.3 },
  hero: { lift: 0.15, cine: 1, tint: 0.35, key: [0xfff0dc, 25.5], keyAt: [-4.6, 4, -1.4], bounce: [0xffa040, 14], fill: [0xb8ccf0, 17.5], head: [0xd8e8ff, 10], bounceShipOnly: true },
  chevrons: { every: [6, 3], power: 9, reach: 10, edge: 0.3 },
  post: {
    ...PLAIN,
    exposure: 1.14,
    bloom: 0.04,
    occlusion: 0.95,
    shutter: 0.006,
    // These and fx.air are felt only where WorldModule.air lets them: inside the halls.
    shaft: 0.07,
    shaftReach: 140,
    glow: 0.3,
    haze: 0.0035,
    drift: 0.7,
    lamps: 1,
    lift: [0.068, 0.069, 0.073],
    gamma: [0.99, 0.995, 1],
    gain: [1.02, 1.01, 1],
    shade: [0, 0, 0.002],
    saturation: 0.96,
    contrast: 1.1,
    vignette: 0.36,
    grain: 0.018,
    key: 0.11,
  },
  fx: {
    fill: { color: 0x3a5a98, strength: 0.05 },
    road: { grain: 0.45, grime: 0.55, wear: 0.6 },
    wet: 0,
    air: {
      ground: 0.12,
      fall: 16,
      banks: 0.12,
      scatter: 0x5a4024,
      sun: 0.2,
      focus: 6,
      glow: 0x0c0803,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x000000, glow: 0x000000, strength: 0 },
    rim: 0.5,
    rimSun: 1,
    streak: { color: 0xffb060, strength: 0.35 },
  },
}
