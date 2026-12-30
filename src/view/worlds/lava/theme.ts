/*
 * A lava moon in eruption, at night. One light: the eruption, low ahead and to the right of the
 * grid. Black basalt and black ash are the canvas; molten orange is the accent; the only other
 * light is the cold white of the citadel's work lamps.
 */
import { PLAIN } from '../base.ts'
import type { Theme } from '../types.ts'

/** Where the eruption stands in the sky, as the shared key light has it. */
export const ERUPTION: [number, number, number] = [0.56, 0.07, -0.83]

export const theme: Theme = {
  fog: { color: 0x1d161e, density: 0.00165, far: 1650 },
  sky: {
    zenith: 0x14111a,
    sunY: 0.2,
    // The eruption: the disc, the air's glow, the shadow light and its beams all from there.
    sun: { azimuth: 0.6, elevation: 0.2 },
    // Below the horizon is drawn too: the lake covers it, and nothing is mixed to haze.
    full: true,
    body: `
      vec3 to = normalize(vec3(.56, .07, -.83));
      float a = atan(d.x, -d.z) - atan(to.x, -to.z);
      a = atan(sin(a), cos(a));
      float up = d.y;
      float toward = max(0., dot(normalize(vec3(d.x, 0., d.z)), normalize(vec3(to.x, 0., to.z))));
      float wide = pow(toward, 4.);

      // The ash deck: heavy billows, black on top, their bellies lit from the eruption.
      vec2 q = d.xz/(.16 + h*1.35);
      float warp = cloud(q*1.5 - time*.004);
      float deck = cloud(q*2.4 + warp*2.3 + time*.006);
      float fold = cloud(q*5.6 - warp*2.8 + time*.009);
      float billow = smoothstep(.34, .7, deck*.7 + fold*.3);
      float belly = smoothstep(.3, .75, fold*.6 + warp*.4);
      sky = mix(vec3(.022,.018,.026), vec3(.0085,.0078,.012), billow);
      float spread = exp(-a*a*4.5)*smoothstep(.02,.14,h)*(1. - smoothstep(.28,.62,h));
      sky += billow*(belly*belly)*(spread*vec3(.2,.04,.005) + wide*vec3(.022,.006,.003));
      sky += wide*vec3(.012,.0035,.002)*(1. - smoothstep(.0,.4,h));

      // The column: ash boiling up out of the fissure, incandescent at the foot and cooling to
      // black as it climbs, then leaning away in a dark crown.
      float lean = a - h*h*.75;
      vec2 boil = vec2(lean*7., h*8. - time*.09);
      float turb = cloud(boil + cloud(boil*1.7)*1.3);
      float fine = cloud(boil*3.1 - vec2(0., time*.12) + turb);
      float crown = smoothstep(.3,.55,h);
      float width = .045 + h*.14 + crown*.2;
      float bent = lean + (turb - .5)*width*1.7 + (fine - .5)*width*.55;
      float column = smoothstep(1.15, .75, abs(bent)/width)*(1. - smoothstep(.48,.75,h + (turb-.5)*.3));
      // Rounded billows: lit from below, dark over their tops.
      vec2 higher = boil + vec2(0., .22);
      float over = cloud(higher + cloud(higher*1.7)*1.3);
      float under = smoothstep(-.09, .13, over - turb);
      // Brightest up its core and near the ground.
      float core = 1. - .65*smoothstep(.1, 1., abs(bent)/width);
      vec3 hot = mix(vec3(3.,.9,.1), vec3(1.05,.15,.008), smoothstep(.03,.17,h));
      hot = mix(hot, vec3(.17,.022,.005), smoothstep(.16,.4,h));
      vec3 ash = hot*core*(.12 + .85*under + .3*fine) + vec3(.006,.0035,.004);
      sky = mix(sky, ash, column);
      // The glow round it, on the murk.
      sky += exp(-a*a*14.)*(1. - smoothstep(.0,.42,h))*vec3(.085,.017,.003)*(1. - column);

      // The fountain itself: thrown rock in bright threads at the column's foot.
      float threads = noise(vec2(a*150. + noise(vec2(h*30., time))*2., h*26. - time*1.7));
      float jet = exp(-a*a/.0011)*(1. - smoothstep(.04,.14,h + threads*.03));
      sky += jet*(.25 + 2.2*pow(threads,3.))*vec3(1.5,.6,.1);
      sky += exp(-(a*a*26. + h*h*130.))*vec3(.75,.19,.02);
      // Lightning inside the ash, rare and brief.
      float strike = step(.9965, hash(vec2(floor(time*7.), 3.)));
      sky += strike*column*smoothstep(.1,.3,h)*pow(fine,3.)*vec3(1.6,1.1,1.5);

      // The mountain it comes from and the ranges round the caldera, against the glow.
      float ragged = cloud(vec2(atan(d.x, -d.z)*9., 3.));
      float ridge = max(.012 + ragged*.03, .085 - abs(a)*.34 + (ragged - .5)*.022 - exp(-a*a/.0006)*.016);
      if (up < ridge) {
        vec3 rock = vec3(.0048,.0032,.0036) + wide*vec3(.009,.002,.001);
        float run = noise(vec2(a*75. + noise(vec2(up*30., a*9.))*1.6, up*9.));
        float flows = smoothstep(.79,.9,run)*exp(-a*a/.006)*smoothstep(-.01,.03,up);
        rock += flows*vec3(2.4,.42,.02)*(.6 + .4*sin(time*.8 + up*90.));
        float rim_ = smoothstep(.006,.0, ridge - up);
        rock += rim_*vec3(.16,.03,.004)*(.15 + wide);
        sky = mix(sky, rock, smoothstep(.0, .0025, ridge - up));
      }
      // Heat on the horizon all round, from the lakes below.
      sky += vec3(.05,.01,.002)*exp(-abs(up)*17.)*(.5 + .8*noise(vec2(a*5., time*.05)));
      sky *= 1. - .5*smoothstep(0., -.12, up);
    `,
  },
  light: {
    sun: 0xff8a4a,
    // What the ash sky throws back is cold: warm on one side only.
    sky: 0x4a5684,
    power: 1.5,
    height: 0.2,
    ground: 0x341006,
    ambient: 0.55,
    rim: 0xff7a34,
    environment: 0.55,
    // Low has no post chain: the night and the glow are in the light itself.
    low: [
      [0.66, 0.66, 0.9],
      [0.6, 0.44, 0.38],
    ],
  },
  road: { color: '#b9b5c4', wall: '#1b181c', roughness: 0.3, metalness: 0.45, mirror: 0.45, streak: { dry: true, length: 1.3, sharpness: 1.3 } },
  accent: { ribbon: 0xff6a14, edge: 0xff7a2a, slick: 0x150c1c },
  weather: { kind: 'embers', color: 0xff7a22, opacity: 0.75, count: 240 },
  // The lake is the world's own.
  ground: { kind: 'none' },
  // Also the colour of the rock obstacles.
  rock: { bottom: 0x120e10, top: 0x3a3034, lift: 1, snow: false, tint: 0xffffff },
  supports: true,
  gates: 4,
  // Lava tubes, as lap shares; true closes the roof.
  galleries: [
    [0.3727, 0.4, true],
    [0.5475, 0.59, true],
    [0.945, 0.975, true],
  ],
  signs: 0,
  area: [-650, 1250, -1500, 800],
  mist: { density: 0.022, color: [0.035, 0.028, 0.04], lit: [0.16, 0.05, 0.016], toward: ERUPTION },
  hero: {
    // The lamps' share and tint, as tools/shiplight.mjs measures them.
    lift: 0.64,
    tint: 0.35,
    rivals: 0.7,
    // The key stays near neutral, so that a white ship still reads white under an orange sky.
    key: [0xf4ecea, 40],
    bounce: [0xff4a10, 24],
    fill: [0xbcd2ff, 16],
    head: [0xffd2b0, 9],
  },
  // Its white stays white, the eruption's glare does not burn the number, and on a dry moon
  // it gathers ash, not water.
  heroKey: { shipOnly: true, specular: 0.4 },
  hull: { wet: 0, dust: { color: 0x6a564e, amount: 0.3 }, low: 0.3 },
  post: {
    ...PLAIN,
    exposure: 1.06,
    bloom: 0.045,
    occlusion: 0.85,
    shutter: 0.0065,
    shaft: 0.02,
    glow: 0.16,
    haze: 0.005,
    drift: 0.8,
    lamps: 1,
    // Blacks lifted toward a cold plum, so that the orange has something to sit against.
    lift: [0.028, 0.029, 0.055],
    gamma: [0.99, 0.99, 1],
    gain: [1.015, 1.0, 1.0],
    shade: [-0.002, 0.0, 0.008],
    saturation: 0.85,
    contrast: 1.04,
    vignette: 0.4,
    grain: 0.022,
    key: 0.135,
  },
  fx: {
    fill: { color: 0x5a6498, strength: 0.55 },
    road: { grain: 0.4, grime: 0.6, wear: 0.5 },
    wet: 0.16,
    air: {
      ground: 0.25,
      fall: 24,
      banks: 0.35,
      scatter: 0x8a2806,
      sun: 0.5,
      focus: 4,
      glow: 0x140300,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x000000, glow: 0x000000, strength: 0 },
    rim: 0.16,
    streak: { color: 0xff7a30, strength: 0.4 },
  },
}
