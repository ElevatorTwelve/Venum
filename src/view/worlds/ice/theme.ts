/*
 * Glass Tide: deep twilight on a frozen ocean moon. One light, the ringed giant low over the ice,
 * lit from beneath; its ringshine is the silver-blue key. Amber work lights and vermilion rail
 * chevrons are the accent, the cyan of the ocean under the ice the relief.
 */
import { CLASSIC, PLAIN } from '../base.ts'
import type { Theme } from '../types.ts'
import { PLANET } from './places.ts'

const vec = (v: { x: number; y: number; z: number }) => `vec3(${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)})`

export const theme: Theme = {
  fog: { color: 0x121e33, density: 0.00128, far: 1900 },
  sky: {
    zenith: 0x010206,
    // The engine's scatter and flare point where the planet stands.
    sunY: 0.42,
    // Disc, air, shadows and beams all from the giant, low enough for long shadows.
    sun: { azimuth: 0.54, elevation: 0.3 },
    body: `
      // Near black: the sky is the canvas, a breath lighter along the horizon.
      sky = mix(vec3(.013,.021,.04), vec3(.0024,.0036,.0095), pow(smoothstep(0.,.6,h),.55));
      // Stars of three magnitudes, sparse and uneven, none low down and none by the giant.
      float open_ = smoothstep(.2,.36,h) * smoothstep(.45,.75, acos(clamp(dot(d, ${vec(PLANET)}), -1., 1.)));
      vec2 st = d.xz/(abs(d.y)+.6);
      vec2 dome = d.y < 0. ? st + 7. : st;
      #define SKY_STARS(K, SHARE, SIZE, LIGHT, SEED) { \
        vec2 g_ = dome*K + SEED; vec2 cell_ = floor(g_); \
        float a_ = hash(cell_), b_ = hash(cell_+17.3), c_ = hash(cell_+41.7); \
        float d_ = length(fract(g_) - .5 - (vec2(b_,c_)-.5)*.7); \
        float w_ = max(SIZE, fwidth(g_.x)*.9); \
        sky += step(a_, SHARE) * (1.-smoothstep(w_*.35, w_, d_)) * min(1., SIZE/w_*1.3) \
          * mix(vec3(1.,.86,.72), vec3(.72,.85,1.), c_) * LIGHT*(.45+b_) * open_; }
      SKY_STARS(15., .045, .045, 1.3, 3.)
      SKY_STARS(44., .03, .09, .34, 11.)
      // Faint dust gathered in one galactic lane.
      float tilt_ = dot(d, normalize(vec3(.62,.5,.6)));
      float lane_ = exp(-tilt_*tilt_*16.);
      SKY_STARS(130., .16*lane_, .16, .09, 29.)
      sky += lane_*open_*vec3(.002,.0028,.006)*(.3 + 1.6*cloud(d.xz*7./(.6+abs(d.y))));

      vec3 c = ${vec(PLANET)};
      vec3 u = normalize(cross(c, vec3(0.,1.,0.)));
      vec3 v = cross(u, c);
      float R = .262, sinR = sin(R);
      vec3 off = d - c*dot(d,c);
      float e = length(off)/sinR;
      float ahead_ = step(0., dot(d,c));
      // Sunlight comes from behind the giant and below it: a crescent along its lower limb.
      vec3 L = normalize(c*.55 - u*.66 - v*.5);
      float under_ = smoothstep(.15, .95, dot(off/max(length(off),1e-4), normalize(-u*.8 - v*.6)));
      // The glow of its air, beyond the limb.
      if(e > 1.) sky += ahead_*exp(-(e-1.)*18.)*under_*vec3(.16,.32,.52);
      float depth_ = 1e3;
      if(ahead_ > 0. && e < 1.){
        float nz = sqrt(max(0., 1. - e*e));
        vec3 n = off/sinR - c*nz;
        depth_ = dot(d,c) - sinR*nz;
        vec3 axis = normalize(v + u*.24);
        float lat = dot(n, axis);
        float swirl = cloud(vec2(lat*5. + dot(n,u)*.6, dot(n,u)*2.3));
        float band = cloud(vec2(lat*13. + swirl*2.6, 3.)) *.75 + cloud(vec2(lat*41. + swirl*5., 9.))*.25;
        vec3 tone = mix(vec3(.3,.42,.62), vec3(.82,.88,.98), smoothstep(.34,.68,band));
        float to_ = dot(n, L);
        float lit = smoothstep(-.02, .5, to_);
        float limb = pow(1. - nz, 3.);
        // The rings lay a soft shadow across the lit side.
        vec3 surf_ = n*sinR;
        vec3 Nr = normalize(v - c*.19 + u*.2);
        float t2_ = -dot(surf_, Nr)/dot(L, Nr);
        if(t2_ > 0.){
          float rr2_ = length(surf_ + L*t2_)/sinR;
          lit *= 1. - .6*smoothstep(1.36,1.5,rr2_)*(1.-smoothstep(2.15,2.3,rr2_))*(.6 + .4*noise(vec2(rr2_*23., 2.)));
        }
        // The night side is nearly the sky's own dark; its bands show only by the terminator.
        float dusk_ = smoothstep(-.28, 0., to_);
        vec3 dark = vec3(.0016,.0025,.0055) + tone*.012*dusk_*dusk_;
        sky = dark + tone*lit*(.35+.95*lit)*1.2 + limb*under_*vec3(.2,.42,.72);
      }
      // The rings: an ellipse tilted across the giant, one thin arc of it catching the sun.
      vec3 N = normalize(v - c*.19 + u*.2);
      float facing_ = dot(d, N);
      if(abs(facing_) > 1e-4){
        float t = dot(c, N)/facing_;
        if(t > 0.){
          vec3 p = d*t - c;
          float rr = length(p)/sinR;
          if(rr > 1.28 && rr < 2.5 && t < depth_){
            float soft = fwidth(rr) + .004;
            float body_ = smoothstep(1.3, 1.42, rr)*(1. - smoothstep(2.28, 2.34, rr));
            float fine = .45 + .75*noise(vec2(rr*61., 1.)) * (.5 + noise(vec2(rr*17., 4.)));
            float division = 1. - .85*(1. - smoothstep(.02, .02+soft, abs(rr - 1.93)));
            float dense = body_*fine*division*(.55 + .45*smoothstep(1.5,1.8,rr));
            // The giant's shadow lies across them.
            float back = dot(p, L);
            float shade = back < 0. ? smoothstep(sinR*.93, sinR*1.07, length(p - L*back)) : 1.;
            vec3 way = p/max(length(p),1e-4);
            float catch_ = smoothstep(-.35, .95, dot(way, normalize(-v*.5 + u*.85)));
            vec3 ring = vec3(.055,.085,.145)*(1. + 1.8*catch_);
            sky = mix(sky, ring*shade + vec3(.004,.006,.012), clamp(dense*.82, 0., 1.));
            // Squared by hand: pow() of a negative number is not a number.
            float outer_ = (rr - 2.2)/(.022 + soft), inner_ = (rr - 1.72)/(.012 + soft);
            float arc = exp(-outer_*outer_) + .4*exp(-inner_*inner_);
            sky += vec3(.82,.92,1.08)*arc*(.03 + 1.6*catch_*catch_*catch_*catch_)*shade;
          }
        }
      }
      // Low has no grade to lift its blacks: the night carries a little more of its own.
      sky += (1.-envHigh)*vec3(.014,.02,.035);
    `,
  },
  light: {
    sun: 0xd0e0fa,
    power: 2.9,
    height: 0.34,
    ground: 0x0c1c2c,
    ambient: 0.55,
    rim: 0x93c8ff,
    environment: 0.75,
    low: [
      [0.66, 0.72, 0.84],
      [0.8, 0.85, 0.94],
    ],
  },
  road: {
    color: '#5d6c84',
    wall: '#2b3b52',
    roughness: 0.2,
    metalness: 0.3,
    mirror: 0.85,
    // Dry polished ice: no puddles or torn water film, long clean streaks.
    streak: { dry: true, length: 1.7, width: 0.8, sharpness: 1.35, strength: 0.9 },
  },
  accent: { ribbon: 0xff8a26, edge: 0xffb060, slick: 0x5f93b8 },
  // Diamond dust is the medium's own falling crystals; Low has these few points of it.
  weather: { kind: 'snow', color: 0xbfe0ff, opacity: 0.16, count: 0 },
  ground: { kind: 'none' },
  rock: { bottom: 0x2a5a7c, top: 0x9fc4dc, lift: 1.4, snow: true, tint: 0xd8f4ff },
  supports: true,
  gates: 3,
  galleries: [],
  signs: 0,
  area: CLASSIC,
  mist: { density: 0.011, color: [0.012, 0.022, 0.042], lit: [0.045, 0.075, 0.13], toward: [PLANET.x, PLANET.y, PLANET.z] },
  // Rime in place of rain, on the hulls; the lens stays dry.
  hull: { frost: 0.3 },
  heroKey: { shipOnly: true, specular: 0.45 },
  hero: { lift: 0.7, tint: 0.35, rivals: 0.7, key: [0xd4e4ff, 40], bounce: [0xff9a32, 11], fill: [0xbcd4ff, 12], head: [0xbfe4ff, 4] },
  post: {
    ...PLAIN,
    exposure: 1.09,
    bloom: 0.045,
    occlusion: 0.85,
    shutter: 0.007,
    shaft: 0.05,
    glow: 0.1,
    haze: 0.005,
    drift: 0.7,
    lamps: 1,
    lift: [0.0135, 0.028, 0.044],
    gamma: [0.97, 0.98, 0.99],
    gain: [1.015, 1.012, 1.012],
    shade: [-0.005, 0.001, 0.008],
    saturation: 0.86,
    contrast: 1.08,
    vignette: 0.38,
    grain: 0.018,
    key: 0.125,
  },
  fx: {
    fill: { color: 0x3c6496, strength: 0.2 },
    road: { grain: 0.35, grime: 0.35, wear: 0.35 },
    wet: 0.88,
    air: {
      ground: 0.45,
      fall: 24,
      banks: 0.3,
      scatter: 0x6e90bc,
      sun: 0.22,
      focus: 7,
      glow: 0x000000,
    },
    caustic: { color: 0x000000, strength: 0, reach: 1, edge: 0 },
    liquid: { color: 0x000000, glow: 0x000000, amount: 0, under: 0 },
    sss: { color: 0x58c4f4, glow: 0x0d4466, strength: 0.55 },
    rim: 0.2,
    streak: { color: 0x7fc0ff, strength: 0.4 },
  },
}
