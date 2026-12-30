import { PLAIN } from '../base.ts'
import type { Theme } from '../types.ts'
import { AZIMUTH, ELEVATION } from './moon.ts'

export const theme: Theme = {
  fog: { color: 0x0b1a23, density: 0.00092, far: 2600 },
  sky: {
    zenith: 0x040a14,
    sunY: 0.25,
    sun: { azimuth: AZIMUTH, elevation: ELEVATION },
    // Broken cloud over a low moon, which lights the edges of every break near it.
    body: `
      float toward = max(0., dot(d, sunDir));
      vec2 q = d.xz/(.16 + h*1.25);
      float warp = cloud(q*1.1 - time*.0022);
      float deck = cloud(q*1.9 + warp*1.9 + vec2(time*.0036, 0.));
      float billow = cloud(q*5.6 - warp*2.4 + time*.005);
      float body_ = smoothstep(.45, .7, deck*.7 + billow*.3)*smoothstep(-.01, .07, h);
      vec3 clear = mix(vec3(.022,.052,.068), vec3(.0025,.007,.017), pow(smoothstep(0., .6, h), .7));
      clear += vec3(.045,.08,.1)*pow(toward, 9.) + vec3(.07,.11,.13)*pow(toward, 90.);
      clear += stars(d)*.16*smoothstep(.06, .3, h)*(1. - pow(toward, 6.))*(1. - smoothstep(0., .2, body_));
      // The moon: a disc with its seas, and the halo of the wet air.
      vec3 side = normalize(cross(sunDir, vec3(0., 1., 0.)));
      vec3 over = cross(side, sunDir);
      vec2 on = vec2(dot(d, side), dot(d, over))/.047;
      float disc = smoothstep(1.015, .975, length(on))*step(0., dot(d, sunDir));
      float seas = smoothstep(.42, .66, cloud(on*1.6 + 4.));
      float limb = sqrt(max(0., 1. - dot(on, on)));
      clear = mix(clear, vec3(1.25,1.45,1.5)*(.55 + .45*limb)*(1. - .5*seas), disc);
      clear += vec3(.09,.15,.18)*exp(-max(0., r - .047)*24.)*(1. - disc);
      // Cloud: black in its thick, silver where it thins before the moon.
      float thin = smoothstep(0., .32, body_)*(1. - smoothstep(.32, .9, body_));
      vec3 slate = mix(vec3(.004,.010,.017), vec3(.017,.034,.047), billow) + vec3(.022,.04,.05)*pow(toward, 4.);
      sky = mix(clear, slate, body_*(1. - .55*disc));
      sky += thin*(vec3(.008,.015,.022) + vec3(.34,.48,.55)*pow(toward, 11.))*(.4 + billow);
      // The sea's own mist along the horizon, lit under the moon.
      sky = mix(sky, vec3(.012,.031,.041) + vec3(.09,.15,.18)*pow(toward, 7.), exp(-h*15.)*.92);
      // The half of the night away from the moon is far darker than the half about it.
      float about = .5 + .5*dot(normalize(d.xz + 1e-5), normalize(sunDir.xz));
      sky *= mix(mix(.4, 1., pow(about, 3.)), 1., disc);
      // The low setting has no grade to hold its blacks up.
      sky += (1. - envHigh)*vec3(.005, .0145, .022);
    `,
  },
  light: {
    sun: 0xb4d8e6,
    sky: 0x3a6488,
    power: 1.55,
    height: 0.6,
    ground: 0x081820,
    ambient: 0.75,
    rim: 0x86b8c8,
    environment: 0.7,
    low: [
      [0.42, 0.66, 0.82],
      [0.62, 0.8, 0.92],
    ],
    lowShadows: [0.55, 0.65, 0.78],
    // The unshadowed rim light lays pale patches with no source on a wet deck.
    rimDeck: 0,
  },
  road: {
    color: '#26323a',
    wall: '#1c2a30',
    roughness: 0.48,
    metalness: 0.3,
    mirror: 0.95,
    // The sheen beside the barriers on Low is the night's, not a city's red.
    gutter: 0x1c3a4c,
    // The far deck keeps a soft sheen of the start line's surroundings, not dark blocks.
    probeBlur: 0.5,
    streak: { length: 1.5, width: 0.9, sharpness: 1.2, strength: 1 },
  },
  accent: { ribbon: 0xff9a34, edge: 0xffa850, slick: 0x1d5060 },
  weather: { kind: 'none', color: 0xc6eeff, opacity: 0, count: 0 },
  ground: { kind: 'none' },
  rock: { bottom: 0x0d1a1e, top: 0x485858, lift: 1, snow: false, tint: 0xffffff },
  supports: false,
  gates: 2,
  galleries: [],
  signs: 0,
  hull: { wet: 1, low: 0.3, key: 0.4 },
  // The key lights the hull alone and holds its highlight down, so that the number is not burnt.
  heroKey: { shipOnly: true, specular: 0.25 },
  // Softer than the city's: against this dark the number burns out under a strong key.
  hero: { lift: 0.66, tint: 0.35, rivals: 0.7, key: [0xd8e8f0, 16], keyAt: [-5.5, 3.4, -1], bounce: [0xff8a30, 18], fill: [0xc8dce6, 11], head: [0xcfe6ff, 10] },
  mist: { density: 0.022, color: [0.02, 0.045, 0.058], lit: [0.1, 0.17, 0.2], toward: [0.33, 0.23, -0.92] },
  chevrons: { every: [6, 3], power: 9, reach: 10, edge: 0.3 },
  post: {
    ...PLAIN,
    exposure: 1.02,
    bloom: 0.045,
    occlusion: 0.9,
    shutter: 0.007,
    shaft: 0.06,
    shaftReach: 200,
    glow: 0.14,
    haze: 0.004,
    drift: 1,
    lamps: 1,
    lift: [0.021, 0.057, 0.078],
    gamma: [0.97, 0.985, 0.99],
    gain: [1.015, 1.02, 1.02],
    shade: [-0.006, 0.002, 0.005],
    saturation: 0.93,
    contrast: 1.08,
    vignette: 0.4,
    grain: 0.022,
    key: 0.11,
  },
  fx: {
    fill: { color: 0x3a6a80, strength: 0.22 },
    road: { grain: 0.55, grime: 0.8, wear: 0.55 },
    wet: 0.8,
    air: {
      ground: 1.2,
      fall: 30,
      banks: 0.6,
      scatter: 0x4a7486,
      sun: 0.5,
      focus: 4,
      glow: 0x000000,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x000000, glow: 0x000000, strength: 0 },
    rim: 0.14,
    streak: { color: 0x70b8d0, strength: 0.4 },
  },
}
