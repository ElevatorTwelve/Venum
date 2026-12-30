/*
 * A drowned chemical works at night. One light: a cold moon low in the south-west behind cloud.
 * Black steel, dead roots and tar are the canvas; the acid green of the liquor is the accent,
 * and it is never in the air or on the ship; the rest is the amber of the works' own lamps.
 */
import { PLAIN } from '../base.ts'
import type { Theme } from '../types.ts'
import { MOON } from './places.ts'

/** Where each fork's ways part, in metres of the lap. */
const FORKS = [590, 1825]

export const theme: Theme = {
  fog: { color: 0x141a22, density: 0.00115, far: 2100 },
  sky: {
    zenith: 0x06090f,
    sunY: 0.42,
    sun: MOON,
    full: true,
    body: `
      vec3 to = normalize(vec3(${MOON.join(',')}));
      vec3 low = normalize(vec3(to.x, .16, to.z));
      float up = d.y;
      float toward = max(0., dot(d, low));
      float wide = pow(toward, 3.);
      // Overcast everywhere, heavy bellies over thin places.
      vec2 q = d.xz/(.17 + h*1.3);
      float warp = cloud(q*1.2 - time*.003);
      float deck = cloud(q*2. + warp*2.2 + time*.0046);
      float billow = cloud(q*5.7 - warp*2.6 + time*.007);
      float body_ = smoothstep(.34, .7, deck*.72 + billow*.3);
      vec3 pale = mix(vec3(.02,.028,.044), vec3(.046,.062,.092), smoothstep(.3, .75, billow*.55 + warp*.45));
      sky = mix(pale, vec3(.007,.01,.017), body_);
      sky = mix(sky, sky*.35, smoothstep(.25, .85, h));
      // One torn break round the moon, wider than tall: what the reactor stands against.
      vec3 off = d - low;
      float torn = length(off*vec3(1., 2.1, 1.)) + (billow - .5)*.62 + (warp - .5)*.45;
      float hole = 1. - smoothstep(.1, .72, torn);
      sky += wide*vec3(.028,.04,.062)*(.5 + billow);
      sky += hole*(1. - body_*.75)*vec3(.085,.12,.18)*(.3 + 1.2*smoothstep(.3, .75, billow*.55 + deck*.45));
      float rim = smoothstep(.03, .3, body_)*(1. - smoothstep(.3, .75, body_));
      sky += rim*(wide*.035 + hole*.14)*vec3(.75,.9,1.15);
      // The moon itself, small and veiled.
      float disc = 1. - smoothstep(.02, .023, r);
      sky += disc*vec3(.55,.66,.85)*(1.1 - body_*.8)*(.6 + .5*cloud(d.xy*90.));
      sky += exp(-r*r*140.)*vec3(.07,.095,.14)*(1. - body_*.6);
      // A thin pale band along the horizon, so that everything stands out black.
      sky += exp(-abs(up)*9.)*(vec3(.012,.018,.028) + wide*vec3(.018,.026,.042));
      // Dead forest and the works, far off.
      float a = atan(d.x, -d.z);
      float crowns = cloud(vec2(a*23., 7.));
      float fine = noise(vec2(a*190., up*130.));
      float tree = .006 + crowns*.02 + (fine - .5)*.009;
      float stacks = step(.86, noise(vec2(floor(a*46.)*1.7, 3.)))*step(abs(fract(a*46.) - .5), .17)
        *(.028 + .03*noise(vec2(floor(a*46.), 9.)));
      float ridge = max(tree, stacks);
      if (up < ridge) sky = mix(sky, vec3(.006,.008,.012) + wide*vec3(.004,.006,.009), smoothstep(0., .0022, ridge - up));
      sky *= 1. - .6*smoothstep(0., -.1, up);
    `,
  },
  light: {
    sun: 0xbdcce4,
    sky: 0x56667e,
    power: 2.7,
    height: 0.56,
    ground: 0x0e100e,
    ambient: 0.42,
    rim: 0x9db4d4,
    environment: 0.55,
    // The unshadowed rim light off the deck, where it lay in pale patches.
    rimDeck: 0,
    // Low has no grade: its blacks are lifted here.
    lowLift: 0x0c0c12,
    // Low has no post chain: the night is in the light itself.
    low: [
      [0.46, 0.55, 0.72],
      [0.62, 0.72, 0.9],
    ],
    lowShadows: [0.45, 0.5, 0.62],
  },
  road: { color: '#2c3034', wall: '#1c1b1c', roughness: 0.36, metalness: 0.45, mirror: 0.5, streak: { length: 1.8, sharpness: 1.2, strength: 0.8 }, probeBlur: 0.5 },
  accent: { ribbon: 0xff7a22, edge: 0xffa348, slick: 0x1a1424 },
  weather: { kind: 'none', color: 0x8fa0b4, opacity: 0, count: 0 },
  // The mire is the world's own.
  ground: { kind: 'none' },
  // Also the colour of the engine's own stone.
  rock: { bottom: 0x131314, top: 0x3a3a3c, lift: 1, snow: false, tint: 0xffffff },
  supports: true,
  gates: 3,
  galleries: [],
  signs: 0,
  area: [-600, 1500, -1100, 850],
  chevrons: {
    // One panel in five, in three round the outside of a bend. A fork's way is left dark for
    // its first sixty metres, so that the two roads do not cross their arrows.
    lit: ({ d, side, turn, index, branch }) =>
      !(branch >= 0 && d < FORKS[branch] + 62) && index % (Math.abs(turn) > 0.0033 && Math.sign(turn) !== side ? 3 : 5) === 0,
    power: 1.8,
    reach: 8,
  },
  hero: {
    // The lamps' share and tint, as tools/shiplight.mjs measures them.
    lift: 0.35,
    tint: 0.35,
    rivals: 0.7,
    key: [0xeef2ff, 34],
    bounce: [0xff8a3a, 9],
    fill: [0xbcd2ff, 18],
    head: [0xdfe8ff, 9],
  },
  heroKey: { shipOnly: true, specular: 0.4 },
  // Wet, but the colour of the works is kept off its white.
  hull: { wet: 1, key: 0.4, low: 0.3 },
  post: {
    ...PLAIN,
    exposure: 1.13,
    bloom: 0.045,
    occlusion: 0.9,
    shutter: 0.0068,
    shaft: 0.03,
    glow: 0.16,
    haze: 0.004,
    drift: 0.8,
    lamps: 1,
    // Blacks lifted toward a cold slate.
    lift: [0.043, 0.057, 0.078],
    gamma: [0.99, 0.99, 1],
    gain: [1.015, 1.01, 1.02],
    shade: [-0.002, 0.0, 0.004],
    saturation: 0.94,
    contrast: 1.07,
    vignette: 0.4,
    grain: 0.022,
    key: 0.125,
  },
  fx: {
    fill: { color: 0x54688a, strength: 0.13 },
    road: { grain: 0.55, grime: 0.9, wear: 0.55 },
    wet: 0.34,
    air: {
      ground: 0,
      fall: 30,
      banks: 0.25,
      scatter: 0x40546e,
      sun: 0.4,
      focus: 4,
      glow: 0x000000,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x000000, glow: 0x000000, strength: 0 },
    rim: 0.07,
    rimSun: 1,
    streak: { color: 0x9fc4ff, strength: 0.3 },
  },
}
