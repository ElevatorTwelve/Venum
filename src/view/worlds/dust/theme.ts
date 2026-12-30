import { PLAIN } from '../base.ts'
import type { Theme } from '../types.ts'
import { SUN_AZIMUTH } from './places.ts'

export const theme: Theme = {
  fog: { color: 0x1d1214, density: 0.00072, far: 2600 },
  farPlane: 3200,
  sky: {
    zenith: 0x141016,
    sunY: 0.085,
    sun: { azimuth: SUN_AZIMUTH },
    // The storm: one leaning wall of dust from the slit at the horizon to over the head, its
    // value falling steadily upward, with billows at three sizes rolling slowly in it.
    body: `
      vec2 flat_ = normalize(d.xz + vec2(1e-5));
      float toward = dot(flat_, normalize(sunDir.xz))*.5 + .5;
      // Noise is read on the compass circle, so that there is no seam behind.
      float roll = cloud(flat_*4.6 + vec2(time*.010, 3.));
      float ragged = cloud(flat_*19. + vec2(h*11., time*.02));
      // The foot of the wall hangs over the slit, lower in the east where the storm has come.
      float foot = mix(.085, .17, toward) + (roll - .5)*.08 + (ragged - .5)*.028;
      float above = h - foot;

      // The slit: blood red, hot about the sun.
      vec3 slit = mix(vec3(.11,.022,.020), vec3(.66,.095,.034), pow(toward, 3.));
      slit += vec3(.95,.19,.035)*pow(max(0., dot(d, sunDir)), 24.);
      slit *= .7 + .3*smoothstep(0., .07, h);
      // Far curtains of dust hanging in it.
      float curtain = cloud(flat_*11. + vec2(h*5., -time*.006));
      slit *= 1. - .5*smoothstep(.5, .72, curtain)*smoothstep(.01, .08, h);
      float disc = 1. - smoothstep(.026, .03, r);
      slit = mix(slit, vec3(3.4,.62,.13), disc);
      slit += vec3(.9,.17,.04)*exp(-r*13.)*(1. - disc);

      // Three upright sheets round the compass and overhead, blended, so nothing is smeared:
      // each leans with height, and rolls down and forward.
      float over = smoothstep(.5, .82, h);
      vec2 share = flat_*flat_;
      vec2 lean = vec2(h*1.3 + time*.006, h*2.1 + time*.009);
      vec2 east = vec2(flat_.x*1.45, 0.) + lean;
      vec2 south = vec2(flat_.y*1.45 + 17., 0.) + lean;
      vec2 up_ = d.xz/(abs(d.y) + .25)*1.5 + vec2(31., time*.009);
      float big = mix(noise(east)*share.y + noise(south)*share.x, noise(up_), over);
      vec2 midE = east*2.6 + big*1.3, midS = south*2.6 + big*1.3, midU = up_*2.3 + big*1.3;
      float mid = mix(cloud(midE)*share.y + cloud(midS)*share.x, cloud(midU), over);
      // Lit from below: the difference to a sample a little lower is each head's underside.
      vec2 step_ = vec2(.1, .34);
      float low_ = mix(cloud(midE - step_)*share.y + cloud(midS - step_)*share.x, cloud(midU - step_), over);
      float fine = mix(cloud(east*7.3 - mid*1.7)*share.y + cloud(south*7.3 - mid*1.7)*share.x, cloud(up_*6.4 - mid*1.7), over);
      float billow = (big - .5)*.62 + (mid - .5)*.55 + (fine - .5)*.3;

      // Value: falls from the foot to the crown. No billow differs from its neighbour by much.
      float rise = smoothstep(0., .42, above);
      vec3 dust = mix(vec3(.028,.0135,.0115), vec3(.0040,.0034,.0048), pow(rise, .55));
      dust *= 1. + clamp(billow*2.6, -.25, .36);
      dust *= 1. + clamp((mid - low_)*3.6, -.2, .34);
      // Red only low down, on the undersides that face the slit.
      float lowly = exp(-max(0., above)*19.);
      dust += vec3(.15,.022,.008)*lowly*(.25 + .75*toward*toward)*(.45 + 1.6*max(0., mid - low_ + .08));
      // Black in its very foot, where it is thickest.
      dust *= 1. - .45*smoothstep(.07, .015, above)*smoothstep(-.005, .015, above);

      float edge = smoothstep(-.008, .012, above);
      sky = mix(slit, dust, edge);
      // Shreds torn off the foot by the wind.
      float torn = cloud(flat_*14. + vec2(h*40. - time*.03, 9.));
      sky = mix(sky, vec3(.026,.009,.008), smoothstep(.55, .76, torn)*smoothstep(.07, .0, abs(above + .016))*.8);
      // The low setting has no grade to hold its blacks up.
      sky += (1. - envHigh)*vec3(.004,.003,.004);
    `,
  },
  light: {
    sun: 0xff5a30,
    sky: 0x66708e,
    power: 2.9,
    height: 0.2,
    ground: 0x161214,
    ambient: 1.15,
    rim: 0xc04a34,
    rimDeck: 0,
    // The low sun reaches the deck and the near walls, with their own shadows.
    nearSun: true,
    environment: 0.5,
    low: [
      [0.58, 0.54, 0.68],
      [1.1, 0.42, 0.24],
    ],
    lowShadows: [0.3, 0.32, 0.42],
    lowLift: 0x1c1822,
  },
  road: {
    color: '#f4ece4',
    wall: '#3a2420',
    roughness: 0.62,
    metalness: 0.15,
    mirror: 0,
  },
  accent: { ribbon: 0x9cc0ff, edge: 0xb8d0ff, slick: 0x6a3a28 },
  weather: { kind: 'dust', color: 0xc06a48, opacity: 0.22, count: 420 },
  ground: { kind: 'none' },
  rock: { bottom: 0x2a0e0a, top: 0x8a4030, lift: 1, snow: false, tint: 0xffffff },
  supports: false,
  gates: 1,
  galleries: [],
  signs: 0,
  hull: { wet: 0, dust: { color: 0x8a4a34, amount: 0.22 }, low: 0.3, key: 0.4 },
  heroKey: { shipOnly: true, specular: 0.3 },
  hero: { lift: 0.35, tint: 0.35, rivals: 0.5, key: [0xffe4d6, 17], keyAt: [-4.6, 4, -1.6], bounce: [0xff8a50, 10], bounceShipOnly: true, fill: [0xb8ccff, 12], head: [0xcfdcff, 10] },
  chevrons: { every: [5, 2], power: 8, reach: 10, edge: 0.35 },
  post: {
    ...PLAIN,
    exposure: 1.62,
    bloom: 0.045,
    occlusion: 0.9,
    shutter: 0.007,
    shaft: 0.07,
    shaftReach: 200,
    glow: 0.13,
    haze: 0.0035,
    drift: 1,
    lamps: 1,
    lift: [0.044, 0.036, 0.048],
    gamma: [1, 0.99, 0.99],
    gain: [1.03, 1, 1.01],
    shade: [0.004, -0.001, 0.002],
    saturation: 0.76,
    contrast: 1.07,
    vignette: 0.36,
    grain: 0.022,
    key: 0.15,
  },
  fx: {
    fill: { color: 0x7a3a2c, strength: 0.2 },
    road: { grain: 0.75, grime: 0.9, wear: 0.6 },
    wet: 0,
    air: {
      ground: 0.9,
      fall: 34,
      banks: 0.4,
      scatter: 0x481c16,
      sun: 0.5,
      focus: 6,
      glow: 0x000000,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x000000, glow: 0x000000, strength: 0 },
    rim: 0.16,
    rimSun: 1,
    streak: { color: 0xa0b8ff, strength: 0.3 },
  },
}
