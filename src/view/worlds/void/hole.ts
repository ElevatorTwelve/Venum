/*
 * The black hole: the one light and the landmark. It stands on the sky to the north east of the
 * course, and everything here turns with AZIMUTH and RISE.
 */
export const AZIMUTH = 0.76
/** Rise of its centre per unit of forward, as `sky.sunY` wants it: about 13 degrees up. */
export const RISE = 0.27
/** Toward it, from the world. */
export const TO_HOLE: [number, number, number] = (() => {
  const flat = Math.hypot(0.63, 1)
  const v = [Math.sin(AZIMUTH) * flat, RISE, -Math.cos(AZIMUTH) * flat]
  const n = Math.hypot(...v)
  return [v[0] / n, v[1] / n, v[2] / n]
})()
/** Angular radius of its shadow, radians. The disk reaches five times as far. */
export const SHADOW = 0.115
/** The cold white violet of the surviving structure: the one accent. */
export const VIOLET = 0xb6a2ff

/*
 * The sky: a Schwarzschild black hole seen from afar with a disk about it, in units of its
 * radius. A photon's path lies in one plane, which the disk's plane cuts along a line, so that the
 * disk is met only at the angle `at` and half a turn on: the path is integrated to those two
 * angles and no further. The disk is its own: seen well from above and rolled out of level, two
 * spiral arms and a dark lane in it, a violet-white inner edge, and on one side a long arm of
 * matter falling in. One thread of that matter crosses the whole sky, so that every heading has
 * a line leading home. Stars are sampled where the lens throws them from.
 *
 * The same text lights the polished plates of the ring (mirrors.ts): it reads `d`, `sunDir`,
 * `time`, `noise`, `cloud` and `stars`, and writes `sky`.
 */
export const BODY = /* glsl */ `
  vec3 C = sunDir;
  vec3 X = normalize(cross(C, vec3(0., 1., 0.)));
  vec3 Y = cross(X, C);
  float front = dot(d, C);
  vec2 side = vec2(dot(d, X), dot(d, Y));
  float theta = acos(clamp(front, -1., 1.));
  vec2 way = side/max(length(side), 1e-5);
  // The disk rolls 24 degrees out of level.
  vec2 rolled = mat2(.914, -.407, .407, .914)*way;
  float b = theta*${(2.598 / SHADOW).toFixed(3)};

  // What lies behind: thrown outward round the hole, so that it wraps into a ring.
  float bent = theta - ${(SHADOW * SHADOW * 2.2).toFixed(5)}/max(theta, .02);
  vec3 from = normalize(C*cos(bent) + (X*way.x + Y*way.y)*sin(bent));
  vec3 behind = vec3(0.);
  float lane = dot(from, normalize(vec3(.34, .86, .38)));
  float band = exp(-lane*lane*26.);
  float dust = cloud(vec2(from.x*5. + from.y*3., from.z*5. - from.y*4.));
  behind += band*(vec3(.0045, .0043, .0078) + vec3(.015, .012, .024)*dust*dust);
  // Few stars, of several sizes.
  behind += smoothstep(.22, 1.3, stars(from).r)*vec3(.8, .86, 1.)*(.3 + .5*band);
  behind += smoothstep(.5, 1.4, stars(from.zxy*.23 + .11).r)*vec3(1., .9, .8)*.75;

  vec3 lit = vec3(0.);
  float clear = 1.;
  if (front > 0. && theta < 1.25) {
    vec3 n = vec3(0., .906, .423);
    vec3 p = vec3(rolled, 0.);
    float at = atan(-n.z, dot(p, n));
    if (at < 0.) at += 3.14159265;
    vec3 e1 = normalize(cross(n, vec3(0., 0., 1.)));
    vec3 e2 = cross(n, e1);
    float u = 0., du = 1./max(b, .05), phi = 0.;
    float fell = 0.;
    for (int leg = 0; leg < 2; leg++) {
      float step_ = leg == 0 ? at/14. : 3.14159265/22.;
      for (int i = 0; i < 22; i++) {
        if (leg == 0 && i >= 14) break;
        du += .5*step_*(1.5*u*u - u);
        u += step_*du;
        du += .5*step_*(1.5*u*u - u);
        phi += step_;
        if (u >= 1.) { fell = 1.; break; }
        if (u < 0.) break;
      }
      if (fell > 0. || u <= 0.) break;
      float rad = 1./u;
      if (rad > 2.8 && rad < 30.) {
        vec3 P = rad*(cos(phi)*vec3(0., 0., 1.) + sin(phi)*p);
        float az = atan(dot(P, e2), dot(P, e1));
        float turn = log(rad);
        // Two broad arms, and filaments wound finer, the inner turning faster.
        float arms = pow(.5 + .5*cos(2.*az + 6.4*turn - time*.5), 2.);
        float a1 = az + 2.6*turn - time*.34;
        float a2 = az + 4.4*turn - time*.66;
        float f1 = noise(vec2(cos(a1), sin(a1))*2.3 + rad*vec2(1.15, -.95));
        float f2 = noise(vec2(cos(a2), sin(a2))*5.5 + rad*vec2(2.6, 2.2) + 7.);
        float thread = smoothstep(.35, 1.25, f1*.8 + f2*.45 + arms*.55);
        float gap = 1. - .92*exp(-pow((rad - 6.1 - .5*(f1 - .5))/.55, 2.));
        float body_ = smoothstep(2.9, 3.3, rad)*(1. - smoothstep(9., 13.5, rad + 3.*(f1 - .5)))*gap;
        float heat = pow(3.1/max(rad, 3.1), 1.5);
        vec3 tone = mix(vec3(.20, .022, .010), vec3(.86, .27, .045), smoothstep(.12, .42, heat));
        tone = mix(tone, vec3(1., .79, .46), smoothstep(.42, .84, heat));
        // The innermost edge burns past gold into violet-white.
        tone = mix(tone, vec3(.82, .74, 1.15), 1. - smoothstep(3.2, 3.75, rad));
        float toward = dot(normalize(cross(n, P)), vec3(0., 0., 1.));
        float beam = 1. + .42*toward;
        float power = (.07 + 1.7*heat*heat + .26*heat)*(.22 + 1.6*thread)*beam*beam;
        float cover = body_*clamp(.4 + .8*thread + .5*heat, 0., 1.);
        lit += clear*tone*power*body_*(leg == 0 ? 1. : .55);
        // On one side only, a long arm of matter winding in from far out.
        float wind = az + 2.3*turn - time*.07 + .35*(f1 - .5);
        float off_ = atan(sin(wind - .6), cos(wind - .6));
        float tail = exp(-off_*off_*7.)*smoothstep(7.5, 11., rad)*(1. - smoothstep(19., 29., rad));
        float knot = .25 + 1.5*f2*f2;
        lit += clear*mix(vec3(.62, .17, .035), vec3(.22, .03, .015), smoothstep(12., 24., rad))*tail*knot*(leg == 0 ? 1.1 : .4);
        clear *= 1. - .96*cover - .5*tail*knot*(1. - cover);
      }
      if (leg == 1) break;
    }
    float far_ = 1. - smoothstep(1., 1.25, theta);
    lit *= far_;
    clear = mix(1., clamp(clear, 0., 1.), far_);
    // The shadow, and the thin broken ring of light that has gone once round it.
    behind *= smoothstep(2.5, 3.1, b)*mix(.25, 1., smoothstep(7., 15., b));
    float ring = exp(-abs(b - 2.69)*16.) + .2*exp(-abs(b - 2.96)*11.);
    lit += clear*ring*vec3(.95, .72, .66)*(.75 - .5*rolled.x);
  }

  // The thread: matter torn off far out and still falling, round the whole sky back to the hole.
  float az_ = atan(d.x, -d.z);
  float run = mod(${AZIMUTH.toFixed(3)} - az_, 6.2831853);
  float rise = asin(clamp(d.y, -1., 1.));
  float course = .20 + .13*smoothstep(.4, 1.9, run) + .035*sin(run*2.3) - .06*smoothstep(4.6, 5.8, run);
  float out_ = rise - course - .014*sin(run*11. - time*.12);
  float wide = .0085 + .008*smoothstep(1., 4., run);
  float grain_ = noise(vec2(run*26. - time*.9, out_/wide*1.3));
  float strand = exp(-out_*out_/(wide*wide))*(.35 + 1.1*grain_*grain_)
    + .55*exp(-pow((out_ - wide*1.9 - .006*sin(run*7.))/(wide*.35), 2.))*noise(vec2(run*60. - time*1.6, 3.))
    + .06*exp(-abs(out_)/(wide*4.));
  float ends = smoothstep(.32, .75, run)*(1. - smoothstep(5.0, 5.9, run));
  vec3 thread_ = mix(vec3(1., .66, .34)*.62, vec3(.52, .16, .08)*.42, smoothstep(.6, 3.2, run))*strand*ends;

  // The disk's own glare, faint: nothing else in the sky glows.
  float off = max(theta - ${(SHADOW * 1.1).toFixed(4)}, 0.);
  vec3 glare = vec3(.026, .012, .004)*exp(-off*7.) + vec3(.0035, .0018, .0009)*exp(-off*2.2);
  glare *= mix(1., smoothstep(2.6, 3.6, b), step(0., front));
  float inside = mix(1., smoothstep(2.5, 2.75, b), step(0., front));
  sky = behind*clear + thread_*clear*inside + lit*.64 + glare;
`
