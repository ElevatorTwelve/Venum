import { PLAIN, CLASSIC } from '../base.ts'
import type { Theme } from '../types.ts'

export const theme: Theme = {
  fog: { color: 0x3a4f5e, density: 0.0021, far: 1600 },
  sky: {
    zenith: 0x1c2a36,
    sunY: 0.2,
    // Slate overcast everywhere, with one torn break fixed in the world behind the first arch.
    body: `
      vec2 q = d.xz/(.2 + h*1.5);
      float warp = cloud(q*1.3 - time*.0035);
      float deck = cloud(q*2.1 + warp*2.1 + time*.0051);
      float billow = cloud(q*6.3 - warp*2.6 + time*.007);
      float body_ = smoothstep(.36, .68, deck*.72 + billow*.28);
      vec3 to = normalize(vec3(.34, .2, -.92));
      float toward = max(0., dot(d, to));
      float wide = pow(toward, 5.);
      // The break is wider than it is tall, and ragged along its edge.
      vec3 off = d - to;
      float torn = length(off*vec3(1., 2.3, 1.)) + (billow - .5)*.55 + (warp - .5)*.4;
      float hole = 1. - smoothstep(.05, .62, torn);
      vec3 slate = mix(vec3(.052,.078,.102), vec3(.135,.182,.228), smoothstep(.3, .72, billow*.6 + warp*.4));
      sky = mix(slate, slate*.5 + wide*vec3(.03,.05,.07), body_*smoothstep(-.03, .12, h));
      sky = mix(sky, zenith, pow(smoothstep(.3, .95, h), 1.5)*.6);
      // The side away from the break is the dark side of the city.
      sky *= 1. - .45*pow(max(0., dot(d, -to)), 1.5);
      sky += wide*vec3(.075,.11,.145)*(.5 + billow);
      float rim = smoothstep(.02, .3, body_)*(1. - smoothstep(.3, .75, body_));
      sky += rim*(wide*.2 + hole*.3)*vec3(.75,.92,1.1);
      // Cloud keeps its modelling inside the bright core.
      float inside = smoothstep(.25, .75, billow*.55 + deck*.45);
      sky += hole*(1. - body_*.7)*vec3(.55,.7,.82)*(.25 + 1.25*inside);
      sky += exp(-h*7.)*(vec3(.05,.082,.11) + wide*vec3(.22,.29,.36));
    `,
  },
  light: {
    sun: 0xbfdfff,
    power: 1.25,
    height: 0.82,
    ground: 0x222833,
    ambient: 0.34,
    rim: 0x9ccbe8,
    environment: 0.62,
    // Low has no post chain: the night's colour is in the light itself, steel blue and dim.
    low: [
      [0.3, 0.47, 0.66],
      [0.34, 0.42, 0.55],
    ],
  },
  road: { color: '#343d49', wall: '#2b333f', roughness: 0.4, metalness: 0.45, mirror: 0.95 },
  accent: { ribbon: 0x45e6ff, edge: 0x64e5ff, slick: 0x3a6a8c },
  weather: { kind: 'rain', color: 0xc6eeff, opacity: 0.18, count: 900 },
  ground: {
    kind: 'basin',
    pattern: 'streak',
    color: 0x1d3547,
    roughness: 0.32,
    metalness: 0.47,
    bump: 0.37,
    repeat: 42,
  },
  rock: { bottom: 0x56281f, top: 0xe6905c, lift: 0.97, snow: false, tint: 0xffffff },
  supports: true,
  gates: 4,
  galleries: [
    [0.176, 0.238, true],
    [0.718, 0.764, true],
  ],
  signs: 29,
  area: CLASSIC,
  // Harbor's approved Low look: its own sun and sky light the hulls.
  hull: { wet: 1, low: 0 },
  mist: { density: 0.05, color: [0.06, 0.095, 0.125], lit: [0.2, 0.27, 0.33], toward: [0.34, 0.2, -0.92] },
  post: {
    ...PLAIN,
    exposure: 0.95,
    bloom: 0.045,
    occlusion: 0.9,
    shutter: 0.007,
    shaft: 0.07,
    glow: 0.17,
    haze: 0.006,
    drift: 0.9,
    lamps: 1,
    // Teal blacks, never crushed: the punch comes from the light in the scene.
    lift: [0.004, 0.028, 0.042],
    gamma: [0.97, 0.98, 0.985],
    gain: [1.02, 1.015, 1.02],
    shade: [-0.006, 0.002, 0.004],
    saturation: 0.92,
    contrast: 1.09,
    vignette: 0.42,
    grain: 0.022,
    key: 0.12,
  },
  fx: {
    fill: { color: 0x5a7aa0, strength: 0.1 },
    road: { grain: 0.55, grime: 0.8, wear: 0.6 },
    wet: 0.74,
    air: {
      ground: 1.6,
      fall: 34,
      banks: 0.9,
      scatter: 0x7396ad,
      sun: 0.55,
      focus: 3,
      glow: 0x000000,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x000000, glow: 0x000000, strength: 0 },
    rim: 0.12,
    streak: { color: 0x4aa8ff, strength: 0.5 },
  },
}
