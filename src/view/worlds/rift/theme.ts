import { PLAIN, CLASSIC } from '../base.ts'
import type { Theme } from '../types.ts'

/* One light: a low amber sun, ahead of the grid. Everything it does not touch is teal-violet. */
export const theme: Theme = {
  fog: { color: 0x2a2c48, density: 0.00135, far: 1700 },
  sky: {
    zenith: 0x0f2034,
    sunY: 0.15,
    body: `
      float side = max(0., dot(normalize(d.xz + 1e-5), normalize(sunDir.xz)));
      // Cloud lies in strata round the horizon: placed by bearing and height, long and thin at
      // every heading. The bearing wraps behind the sun's back, where a second count of it, which
      // wraps at the front instead, is faded in so that no seam shows.
      float bearing = atan(d.x, -d.z);
      float high_ = h/(.55 + h);
      float over_ = smoothstep(2.1, 2.9, abs(bearing));
      float bars = 0., fine = 0.;
      for (int k = 0; k < 2; k++) {
        float w = k == 0 ? 1. - over_ : over_;
        if (w <= 0.) continue;
        float a = k == 1 && bearing < 0. ? bearing + 6.2831853 : bearing;
        float warp = cloud(vec2(a*.9, high_*7.) + time*.0012);
        bars += w*cloud(vec2(a*1.25 + time*.0016, high_*21.) + warp*1.6);
        fine += w*cloud(vec2(a*3.4 - time*.002, high_*58.) + warp*3.1);
      }
      // One torn opening under the sun, where the light comes through.
      float torn = exp(-pow(length(vec2((1. - side)*3.4, (h - sunDir.y)*5.5)), 2.)*2.4);
      float body_ = smoothstep(.56, .78, bars*.76 + fine*.24)*smoothstep(.03, .1, h)*(1. - smoothstep(.42, .8, h))*(1. - .85*torn);
      // Deep teal-violet everywhere the sun is not.
      sky = mix(vec3(.055,.05,.1), vec3(.008,.026,.05), smoothstep(.03, .42, h));
      // The earth's own shadow, a dim band on the far side.
      sky *= 1. - .35*(1. - smoothstep(.02, .13, h))*(1. - side);
      // The burn: amber under the sun, blood red away from it, gone behind.
      vec3 burn = mix(vec3(.2,.022,.022), vec3(.82,.24,.026), pow(side, 6.));
      sky = mix(sky, burn, exp(-h*(12. - side*5.))*pow(side, 2.2));
      sky += vec3(.34,.09,.012)*pow(max(0., dot(d, sunDir)), 9.);
      // Cloud: dark against the light, its underside lit within a quarter turn of the sun.
      vec3 dark = mix(vec3(.022,.022,.044), vec3(.07,.02,.028), pow(side, 3.));
      sky = mix(sky, dark, body_*.9);
      float lip = smoothstep(.02, .28, body_)*(1. - smoothstep(.3, .8, body_));
      float facing = smoothstep(.62, .98, side);
      sky += lip*facing*mix(vec3(.3,.022,.012), vec3(.9,.27,.022), pow(side, 8.))*(1. - smoothstep(.12, .5, h));
      // The sun: large, pressed flat by the air, cut by two bars of dust.
      vec3 across = normalize(cross(sunDir, vec3(0., 1., 0.)));
      vec3 over = cross(across, sunDir);
      float away_ = length(vec2(dot(d, across), dot(d, over)*1.13));
      float disc = (1. - smoothstep(.062, .066, away_))*step(0., dot(d, sunDir));
      float rise = d.y - sunDir.y;
      float cut = 1. - .85*(1. - smoothstep(.004, .011, abs(rise + .012 + (noise(vec2(bearing*22., 1.)) - .5)*.012)))
        - .7*(1. - smoothstep(.002, .006, abs(rise - .022)));
      sky = mix(sky, mix(vec3(1.25,.22,.012), vec3(2.3,1.05,.22), smoothstep(-.06, .06, rise))*cut, disc*(1. - body_*.5));
      sky += vec3(.9,.27,.03)*exp(-away_*11.)*.55*step(0., dot(d, sunDir));
      // Away from the sun the high cloud keeps a cold violet edge, so that half of the sky is not blank.
      sky += lip*(1. - facing)*vec3(.022,.026,.062);
      // Two ranges of mesas standing in the haze on the horizon.
      for (int k = 0; k < 2; k++) {
        float n = noise(vec2(bearing*(k == 0 ? 9. : 17.) + float(k)*31., 2.7));
        float top = (k == 0 ? .016 : .005) + floor(n*5.)/5.*(k == 0 ? .07 : .045) + noise(vec2(bearing*90., 5.))*.004;
        float land = 1. - smoothstep(top, top + .0016, d.y);
        vec3 rock = mix(vec3(.03,.028,.055), vec3(.12,.035,.03), pow(side, 4.));
        rock = mix(rock, vec3(.016,.016,.034), float(k)*.6);
        rock = mix(haze*1.05 + burn*.2*side, rock, smoothstep(-.005, .03, d.y));
        sky = mix(sky, rock, land);
      }
    `,
  },
  light: {
    sun: 0xffa45c,
    // Low reads the cached sun: what High has in shade, it has in shade.
    lowShadows: [0.42, 0.52, 0.85],
    // Shadow is the sky's colour, not a dimmer amber.
    sky: 0x4a62a8,
    power: 3.4,
    height: 0.42,
    ground: 0x16203a,
    ambient: 0.32,
    rim: 0x4b96b8,
    environment: 0.3,
    low: [
      [1.2, 1.45, 2.1],
      [0.95, 0.66, 0.46],
    ],
  },
  // Polished dry metal: what it shows is drawn out long and thin toward the eye, with no wet film.
  road: {
    color: '#a49ca0',
    wall: '#4a3630',
    roughness: 0.55,
    metalness: 0.5,
    mirror: 0.16,
    streak: { dry: true, length: 1.7, width: 0.8, sharpness: 1.3, strength: 0.55 },
  },
  // The number stays white under the key, and the lamp keeps off the deck.
  heroKey: { shipOnly: true, specular: 0.3 },
  hull: { wet: 0, dust: { color: 0x9a6a46, amount: 0.3 }, key: 0.4 },
  // On the straights one panel in six; dense only round the outside of a bend, so that it says something.
  chevrons: { every: [6, 2], power: 4, reach: 8, edge: 0.05 },
  accent: { ribbon: 0xff7a1e, edge: 0xff8a30, slick: 0x5a3d2a },
  weather: { kind: 'dust', color: 0xc8743a, opacity: 0.18, count: 200 },
  ground: { kind: 'none' },
  rock: { bottom: 0x56281f, top: 0xc47650, lift: 0.97, snow: false, tint: 0xffffff },
  supports: true,
  gates: 3,
  // The shored cutting, open overhead where plates are missing.
  galleries: [[0.19, 0.242, false]],
  signs: 0,
  area: CLASSIC,
  mist: { density: 0.008, color: [0.022, 0.024, 0.052], lit: [0.12, 0.043, 0.01], toward: [0.53, 0.11, -0.84] },
  post: {
    ...PLAIN,
    exposure: 0.85,
    bloom: 0.045,
    occlusion: 0.9,
    shutter: 0.007,
    shaft: 0.07,
    glow: 0.2,
    haze: 0.005,
    drift: 0.7,
    lamps: 0.9,
    // Violet-teal blacks, amber kept out of the shadows.
    lift: [0.009, 0.027, 0.053],
    gamma: [0.99, 0.985, 0.98],
    gain: [1.02, 1.0, 1.0],
    shade: [-0.016, 0.0, 0.022],
    saturation: 0.96,
    contrast: 1.07,
    vignette: 0.42,
    grain: 0.022,
    key: 0.13,
    heat: { strength: 0.0022, height: 5, speed: 0.8 },
    // The beams are gathered far enough to stand in a slot's mouth.
    shaftReach: 220,
  },
  // The key hangs higher and further off the beam, paler and at half strength: its glint misses the number.
  hero: { lift: 1, tint: 0.35, rivals: 0.7, key: [0xffe4cc, 26], keyAt: [-5.2, 4.2, -0.6], bounce: [0xff7422, 18], fill: [0x8cc0d8, 18], head: [0xffd8b0, 13] },
  fx: {
    fill: { color: 0x3a62a0, strength: 0.34 },
    road: { grain: 0.35, grime: 0.6, wear: 0.4 },
    wet: 0,
    air: {
      ground: 0.2,
      fall: 40,
      banks: 0.7,
      scatter: 0x6e3018,
      sun: 0.5,
      focus: 4,
      glow: 0x000000,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x000000, glow: 0x000000, strength: 0 },
    rim: 0.22,
    streak: { color: 0xff8a3a, strength: 0.3 },
  },
}
