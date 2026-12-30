/* The full-screen passes of the high setting. optics.ts runs them in order. */
import { gridShader } from './lights.ts'

export const vertex = `
  varying vec2 tex;
  void main(){ tex = uv; gl_Position = vec4(position.xy, 0., 1.); }
`

/** View-space reconstruction from the linear depth buffer. proj = 1/P00, 1/P11, P02, P12. */
const view = `
  uniform sampler2D depth;
  uniform vec4 proj;
  float depthAt(vec2 p){ return texture2D(depth, p).r; }
  vec3 viewAt(vec2 p, float d){ return vec3((p*2. - 1. + proj.zw)*proj.xy*d, -d); }
  float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056, .00583715)))); }
`
/*
 * A half-size pixel's centre falls between four depth texels, and nearest sampling then flips
 * from row to row. Every half-size pass therefore stands on one named texel of them.
 */
const halved = `
  vec2 snap(vec2 p){ vec2 n = vec2(textureSize(depth, 0)); return (floor(p*n) + .5)/n; }
  vec2 stand(){ return (floor(gl_FragCoord.xy)*2. + .5)/vec2(textureSize(depth, 0)); }
`
const normal = `
  vec3 normalOf(vec2 p, vec3 at){
    vec2 t = 1./vec2(textureSize(depth, 0));
    vec3 r = viewAt(p + vec2(t.x, 0.), depthAt(p + vec2(t.x, 0.))) - at;
    vec3 l = at - viewAt(p - vec2(t.x, 0.), depthAt(p - vec2(t.x, 0.)));
    vec3 u = viewAt(p + vec2(0., t.y), depthAt(p + vec2(0., t.y))) - at;
    vec3 d = at - viewAt(p - vec2(0., t.y), depthAt(p - vec2(0., t.y)));
    vec3 x = abs(r.z) < abs(l.z) ? r : l, y = abs(u.z) < abs(d.z) ? u : d;
    return normalize(cross(x, y));
  }
`
/** Anything this deep is sky. */
export const SKY = 1e5

export const linearize = `
  varying vec2 tex;
  uniform sampler2D source;
  uniform vec2 planes;
  void main(){
    float z = texture2D(source, tex).r;
    float d = z >= .99999995 ? ${SKY.toExponential()} : planes.y / (z*2. - 1. + planes.x);
    gl_FragColor = vec4(d, 0., 0., 1.);
  }
`

/* Horizon-based occlusion with the cosine-weighted arc integral of GTAO. */
export const occlusion = `
  varying vec2 tex;
  uniform vec2 size;
  uniform float focal, frame, radius;
  uniform int steps;
  ${view}
  ${halved}
  ${normal}
  void main(){
    vec2 here = stand();
    float d = depthAt(here);
    if (d > 260.) { gl_FragColor = vec4(1.); return; }
    vec3 at = viewAt(here, d), n = normalOf(here, at), v = normalize(-at);
    float reach = min(radius*focal/d, 90.);
    if (reach < 1.5) { gl_FragColor = vec4(1.); return; }
    float spin = ign(gl_FragCoord.xy + frame*5.588), shift = ign(gl_FragCoord.yx + frame*3.17);
    float seen = 0.;
    for (int s = 0; s < 2; s++) {
      float angle = (float(s) + spin)*1.5707963;
      vec2 dir = vec2(cos(angle), sin(angle));
      vec3 axis = normalize(cross(vec3(dir, 0.), v));
      vec3 flat_ = n - axis*dot(n, axis);
      float len = length(flat_);
      vec3 tangent = cross(v, axis);
      float tilt = sign(dot(flat_, tangent))*acos(clamp(dot(flat_, v)/max(len, 1e-4), -1., 1.));
      vec2 limit = vec2(-1.);
      for (int i = 0; i < 5; i++) {
        if (i >= steps) break;
        float step_ = (float(i) + shift)/float(steps);
        vec2 o = dir*max(1.2, step_*step_*reach)/size;
        for (int side = 0; side < 2; side++) {
          vec2 p = snap(side == 0 ? here + o : here - o);
          vec3 to = viewAt(p, depthAt(p)) - at;
          float l = length(to);
          // What barely rises off the surface is its own slope seen through the depth steps.
          float off = dot(to, n)/max(l, 1e-4);
          float c = mix(dot(to, v)/max(l, 1e-4), -1., max(clamp(l/radius*1.6 - .6, 0., 1.), 1. - smoothstep(.04, .2, off)));
          if (side == 0) limit.x = max(limit.x, c); else limit.y = max(limit.y, c);
        }
      }
      float h0 = -acos(limit.y), h1 = acos(limit.x);
      h0 = tilt + max(h0 - tilt, -1.5707963);
      h1 = tilt + min(h1 - tilt, 1.5707963);
      float a = -cos(2.*h0 - tilt) + cos(tilt) + 2.*h0*sin(tilt);
      float b = -cos(2.*h1 - tilt) + cos(tilt) + 2.*h1*sin(tilt);
      seen += len*(a + b)*.25;
    }
    gl_FragColor = vec4(vec3(clamp(seen*.5, 0., 1.)), 1.);
  }
`

/** The spatial filter over the occlusion's noise, kept to surfaces at one depth. */
export const soften = `
  varying vec2 tex;
  uniform sampler2D source;
  ${view}
  ${halved}
  void main(){
    ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(source, 0) - 1;
    float d = depthAt(stand());
    float sum = 0., total = 0.;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      ivec2 q = clamp(at + ivec2(x, y), ivec2(0), last);
      float other = texelFetch(depth, q*2, 0).r;
      float w = max(0., 1. - abs(other - d)/(d*.03 + .08))*(3. - .5*float(abs(x) + abs(y)));
      sum += texelFetch(source, q, 0).r*w;
      total += w;
    }
    gl_FragColor = vec4(vec3(total > 0. ? sum/total : texelFetch(source, at, 0).r), 1.);
  }
`

/*
 * Screen-space reflections for whatever the scene marked with alpha below one: the wet road
 * away from the mirror's plane, and the mirror's gaps.
 */
export const reflections = `
  varying vec2 tex;
  uniform sampler2D source, noiseMap;
  uniform mat4 projection;
  uniform mat4 world;
  uniform vec2 size;
  uniform float frame, on;
  ${view}
  ${halved}
  ${normal}
  vec2 screen(vec3 p){
    vec4 c = projection*vec4(p, 1.);
    return c.xy/c.w*.5 + .5;
  }
  void main(){
    gl_FragColor = vec4(0.);
    vec2 here = stand();
    float gloss = clamp(1. - texture2D(source, here).a, 0., 1.);
    if (on == 0. || gloss < .03) return;
    float d = depthAt(here);
    if (d > 400.) return;
    vec3 at = viewAt(here, d), n = normalOf(here, at);
    vec3 spot = (world*vec4(at, 1.)).xyz;
    // Ripples break the image up between the puddles.
    vec2 ripple = texture2D(noiseMap, spot.xz/2.3).rg + texture2D(noiseMap, spot.zx/6.1).ba - 1.;
    n = normalize(n + mat3(viewMatrix)*vec3(ripple.x, 0., ripple.y)*.09*(1.2 - gloss));
    vec3 eye = normalize(at), ray = reflect(eye, n);
    float travel = .25 + d*.01, step_ = travel;
    travel += step_*ign(gl_FragCoord.xy + frame*5.588);
    float last = 0.;
    for (int i = 0; i < 34; i++) {
      vec3 p = at + ray*travel;
      if (p.z > -.2) break;
      vec2 uv = screen(p);
      if (any(greaterThan(abs(uv - .5), vec2(.5)))) break;
      float behind = -p.z - depthAt(uv);
      if (behind > 0. && behind < max(step_*1.4, .7)) {
        float low = last, high = travel;
        for (int k = 0; k < 5; k++) {
          float mid = (low + high)*.5;
          vec3 q = at + ray*mid;
          if (-q.z > depthAt(screen(q))) high = mid; else low = mid;
        }
        uv = screen(at + ray*high);
        // Rough water drags a light into a vertical streak, longer the farther it came.
        float smear = min(.07, .004 + high*.0009)*(1.35 - gloss);
        vec3 sum = vec3(0.);
        float weight = 0.;
        for (int k = -3; k <= 3; k++) {
          float w = 1. - abs(float(k))/4.;
          vec2 o = vec2(0., (float(k) + ign(gl_FragCoord.yx + frame*2.11) - .5)*smear*.4);
          sum += min(texture2D(source, uv + o).rgb, vec3(6.))*w;
          weight += w;
        }
        float fresnel = .16 + .84*pow(1. - clamp(dot(-eye, n), 0., 1.), 3.);
        float edge = smoothstep(0., .08, uv.x)*smoothstep(1., .92, uv.x)*smoothstep(1., .9, uv.y);
        float a = gloss*fresnel*edge*(1. - smoothstep(260., 400., d));
        gl_FragColor = vec4(sum/weight*a, a);
        return;
      }
      last = travel;
      step_ *= 1.13;
      travel += step_;
    }
  }
`

/*
 * The air. Extinction and colour follow the fog of the materials (see atmosphere.ts), so that
 * worlds keep their look. On top: the sun's beams through the near shadow map, drifting
 * banks, and the glow of every lamp, integrated along the ray in closed form.
 */
export const volume = `
  varying vec2 tex;
  uniform mat4 world;
  uniform vec3 eye;
  uniform vec3 fogColor;
  uniform float fogDensity, frame, time;
  uniform vec4 fogAir[4];
  uniform sampler2D noiseMap, cascadeMap;
  uniform mat4 cascadeMatrix[2];
  uniform vec4 cascadeState;
  uniform vec3 sunColor;
  uniform vec4 haze;  // shaft strength, lamp strength, haze density, noise
  uniform float reach; // metres of air the beams are gathered over
  uniform vec3 steps; // of the beams and of the mist, and the most lamps that glow
  uniform vec4 mist;  // deck height, density, 0, 0
  uniform vec3 mistColor, mistLit, mistToward;
  ${view}
  ${halved}
  ${gridShader}
  float sunAt(vec3 p){
    if (cascadeState.x == 0.) return 1.;
    vec4 c = cascadeMatrix[1]*vec4(p, 1.);
    vec3 q = c.xyz*.5 + .5;
    if (any(greaterThan(abs(q.xy - .5), vec2(.49))) || q.z > 1.) return 1.;
    return step(q.z - .0005, texture2D(cascadeMap, vec2(q.x*.5 + .5, q.y)).r);
  }
  float bank(vec3 p){
    float a = texture2D(noiseMap, p.xz/97. + vec2(p.y/61. + time*.011, -time*.007)).r;
    float b = texture2D(noiseMap, p.xy/43. + vec2(p.z/53. - time*.019, time*.005)).g;
    return clamp((a*.65 + b*.35 - .5)*3.2 + 1., 0., 2.6);
  }
  void main(){
    vec2 here = stand();
    float d = depthAt(here);
    bool sky = d > ${(SKY / 2).toExponential()};
    vec3 ray = mat3(world)*viewAt(here, 1.);
    float perDepth = length(ray);
    vec3 dir = ray/perDepth;
    float far = sky ? 600. : d;
    vec3 rel = ray*far;
    float dist = far*perDepth;
    vec3 tint = fogColor;
    float thick = fogDensity;
    float low = 0.;
    float scatter = 0.;
    if (fogAir[0].x + fogAir[0].w + fogAir[1].w > 0.) {
      low = exp(-max(eye.y + rel.y - fogAir[0].y, 0.)/fogAir[0].z);
      vec3 mid = eye + rel*.6;
      float drift = max(0.,
        sin(mid.x*.031 + fogAir[2].w*.23 + 2.*sin(mid.z*.017)) *
        sin(mid.z*.027 - fogAir[2].w*.14 + 2.*sin(mid.y*.041 + mid.x*.011)));
      thick *= 1. + fogAir[0].x*low + fogAir[0].w*drift*smoothstep(25., 140., far);
      float toward = pow(max(0., dot(dir, fogAir[2].xyz)), max(1., fogAir[3].w));
      tint = mix(tint, fogAir[1].rgb, toward*fogAir[1].w);
      tint += fogAir[3].rgb*(drift*.8 + low*.35);
    }
    float through = sky ? 1. : exp(-thick*thick*far*far);
    vec3 light = tint*(1. - through);
    float jitter = ign(gl_FragCoord.xy + frame*5.588);
    if (haze.x > 0.) {
      // Lit and shadowed stretches of the near air, in drifting banks.
      float end = min(dist, reach);
      float sum = 0., total = 0.;
      for (int i = 0; i < 12; i++) {
        if (i >= int(steps.x)) break;
        float t = (float(i) + jitter)/steps.x;
        float at = t*t*end;
        vec3 p = eye + dir*at;
        float amount = t*bank(p)*(.35 + exp(-max(p.y - fogAir[0].y - 40., 0.)/55.));
        sum += amount*sunAt(p);
        total += amount;
      }
      float lit = sum/max(total, 1e-3);
      float phase = .35 + 1.5*pow(max(0., dot(dir, fogAir[2].xyz)), 3.);
      light += sunColor*haze.x*phase*lit*total/steps.x*(1. - exp(-end*.02));
    }
    if (mist.y > 0.) {
      // Low banks roll over the deck and between the towers, from a ship's length out.
      float end = min(dist, 260.);
      float sum = 0.;
      for (int i = 0; i < 10; i++) {
        if (i >= int(steps.y)) break;
        float t = (float(i) + jitter)/steps.y;
        float at = 10. + t*t*(end - 10.);
        if (at > end) continue;
        vec3 p = eye + dir*at;
        float high = p.y - mist.x;
        // One layer on the deck, a deeper one in the streets below it.
        float layer = exp(-max(high - .6, 0.)/2.6)*smoothstep(-9., -1., high) + .7*exp(-abs(high + 26.)/11.);
        float roll = texture2D(noiseMap, p.xz/61. + vec2(time*.023, p.y/37.)).r;
        sum += layer*smoothstep(.42, .72, roll)*t*smoothstep(10., 55., at);
      }
      float cover = 1. - exp(-sum*mist.y*(end - 10.)*2./steps.y);
      float toward = pow(max(0., dot(dir, mistToward)), 3.);
      vec3 pale = mistColor + mistLit*toward;
      light = light*(1. - cover) + pale*cover;
      through *= 1. - cover;
    }
    if (haze.y > 0.) {
      int count = int(min(gridFrame.w, steps.z));
      vec3 glow = vec3(0.);
      for (int i = 0; i < count; i++) {
        vec4 a = texelFetch(gridLights, ivec2(0, i), 0);
        vec4 along_ = texelFetch(gridLights, ivec2(1, i), 0);
        if (along_.w > .5) continue;
        vec3 b = along_.xyz;
        vec3 from = a.xyz - eye;
        float aligned = dot(dir, b);
        float s = clamp((dot(dir, from)*aligned - dot(from, b))/max(dot(b, b) - aligned*aligned, 1e-4), 0., 1.);
        from += b*s;
        float along = dot(from, dir);
        float away = sqrt(max(dot(from, from) - along*along, .3));
        float spread = a.w*.8;
        if (away >= spread) continue;
        float window = 1. - away*away/(spread*spread);
        float inside = (atan((min(dist, along + spread) - along)/away)
          - atan((max(0., along - spread) - along)/away))/away;
        // A hooded lamp glows in the air only inside its cone.
        vec4 cone = texelFetch(gridLights, ivec2(3, i), 0);
        if (cone.w > -1.) {
          vec3 near_ = dir*clamp(along, 0., dist) - from;
          float off = length(near_);
          // Below zero are a lamp's ways in the air: -1 soft, -2 eased, -3 both.
          int ways = int(max(-along_.w, 0.) + .5);
          // A ray passing close by a lamp would jump from inside its hood to outside it, and draw
          // a hard stepped edge across the air. An eased lamp takes the test more gently there.
          float hooded = (ways & 2) != 0
            ? (dot(near_, cone.xyz) + .6*max(0., 3. - off))/max(off, 3.)
            : dot(near_, cone.xyz)/max(off, 1e-3);
          window *= smoothstep(cone.w - .25, mix(cone.w, 1., .45), hooded);
          // A soft lamp fades for an eye in or near its hood.
          if ((ways & 1) != 0) {
            vec3 seen = eye - a.xyz;
            seen -= b*clamp(dot(seen, b)/max(dot(b, b), 1e-4), 0., 1.);
            float gone = max(length(seen), 1e-3);
            window *= 1. - (1. - smoothstep(a.w*.6, a.w*1.4, gone))*smoothstep(cone.w - .35, cone.w + .15, dot(seen, cone.xyz)/gone);
          }
        }
        // Alpha is the share of the lamp that shows in the air (Lamp.glow).
        vec4 shine = texelFetch(gridLights, ivec2(2, i), 0);
        glow += shine.rgb*shine.a*window*window*max(inside, 0.);
      }
      // Lamps hang in thicker air near the deck and in the banks.
      light += glow*haze.y*haze.z*(.6 + haze.w*bank(eye + dir*min(dist*.5, 40.)));
    }
    gl_FragColor = vec4(light, through);
  }
`

/** Lay occlusion, reflections and air over the opaque scene: out = src + dst*src.a. */
export const apply = `
  varying vec2 tex;
  uniform sampler2D aoMap, mirrorMap, airMap, depth;
  uniform vec2 halfTexel;
  uniform float aoStrength;
  void main(){
    float d = texture2D(depth, tex).r;
    // Take from the half-size buffers only texels that lie at this pixel's depth.
    vec2 base = (floor(tex/halfTexel - .5) + .5)*halfTexel;
    vec2 f = (tex - base)/halfTexel;
    vec4 air = vec4(0.), mirror = vec4(0.);
    float occlusion = 0., total = 0., occTotal = 0.;
    for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) {
      vec2 p = base + vec2(x, y)*halfTexel;
      float near = 1./(.02 + abs(texelFetch(depth, ivec2(floor(p/halfTexel))*2, 0).r - d)/max(d*.04, .05));
      vec2 o = vec2(x, y) - f;
      float tent = max(0., 2. - abs(o.x))*max(0., 2. - abs(o.y));
      float w = tent*near;
      occlusion += texture2D(aoMap, p).r*w;
      occTotal += w;
      if (x >= 0 && x <= 1 && y >= 0 && y <= 1) {
        float inner = ((x == 0 ? 1. - f.x : f.x)*(y == 0 ? 1. - f.y : f.y) + .02)*near;
        air += texture2D(airMap, p)*inner;
        mirror += texture2D(mirrorMap, p)*inner;
        total += inner;
      }
    }
    occlusion = mix(1., occlusion/max(occTotal, 1e-5), aoStrength);
    air /= max(total, 1e-5);
    mirror /= max(total, 1e-5);
    float through = air.a*occlusion*(1. - .35*mirror.a);
    gl_FragColor = vec4(air.rgb + mirror.rgb*air.a, through);
  }
`

/*
 * One velocity and ship number per pixel: the camera's own travel from the depth, and for the
 * ships what their meshes wrote. Temporal resolve and motion blur both read it.
 */
export const movingVertex = `
  uniform mat4 viewProj, prevViewProj, prevModel;
  varying vec4 now, was;
  varying float along;
  void main(){
    vec4 spot = modelMatrix*vec4(position, 1.);
    now = viewProj*spot;
    was = prevViewProj*prevModel*vec4(position, 1.);
    vec4 seen = viewMatrix*spot;
    along = -seen.z;
    gl_Position = projectionMatrix*seen;
  }
`
export const movingFragment = `
  uniform float ship;
  varying vec4 now, was;
  varying float along;
  void main(){
    vec2 v = was.w > 0. ? (now.xy/now.w - was.xy/was.w)*.5 : vec2(0.);
    gl_FragColor = vec4(v, along, ship);
  }
`

export const velocity = `
  varying vec2 tex;
  uniform sampler2D ships;
  uniform mat4 world, previous;
  ${view}
  void main(){
    float d = depthAt(tex);
    vec2 t = 1./vec2(textureSize(ships, 0));
    // A ship's edge may miss its own depth by the frame's jitter: look one texel round.
    for (int i = 0; i < 5; i++) {
      vec2 o = i == 0 ? vec2(0.) : vec2(i < 3 ? (i == 1 ? -t.x : t.x) : 0., i < 3 ? 0. : (i == 3 ? -t.y : t.y));
      vec4 m = texture2D(ships, tex + o);
      if (m.w > 0. && abs(m.z - d) < .12 + d*.012) { gl_FragColor = vec4(m.xy, d, m.w); return; }
    }
    vec3 at = (world*vec4(viewAt(tex, min(d, 3000.)), 1.)).xyz;
    vec4 c = previous*vec4(at, 1.);
    gl_FragColor = vec4(c.w > 0. ? tex - (c.xy/c.w*.5 + .5) : vec2(0.), min(d, 60000.), 0.);
  }
`

/** The streak a pixel leaves over the shutter. The player's ship is never given the rush. */
const streak = `
  uniform float shutter, rush;
  uniform vec2 centre;
  vec2 flowOf(vec4 m, vec2 p){
    vec2 flow = m.xy*shutter;
    // At speed the edges of the frame stretch out from the road ahead.
    if (abs(m.w - 1.) > .5) {
      vec2 out_ = p - centre;
      flow += out_*smoothstep(.08, .6, dot(out_, out_))*rush;
    }
    return flow*min(1., .075/max(length(flow), 1e-6));
  }
`
export const TILE = 24

/** The longest streak in each tile, taken one axis at a time. */
export const tileAcross = `
  varying vec2 tex;
  uniform sampler2D source;
  ${streak}
  void main(){
    ivec2 size = textureSize(source, 0), at = ivec2(gl_FragCoord.xy);
    vec2 best = vec2(0.);
    for (int i = 0; i < ${TILE}; i++) {
      ivec2 q = min(ivec2(at.x*${TILE} + i, at.y), size - 1);
      vec2 flow = flowOf(texelFetch(source, q, 0), (vec2(q) + .5)/vec2(size));
      if (dot(flow, flow) > dot(best, best)) best = flow;
    }
    gl_FragColor = vec4(best, 0., 1.);
  }
`
export const tileDown = `
  varying vec2 tex;
  uniform sampler2D source;
  void main(){
    ivec2 size = textureSize(source, 0), at = ivec2(gl_FragCoord.xy);
    vec2 best = vec2(0.);
    for (int i = 0; i < ${TILE}; i++) {
      vec2 flow = texelFetch(source, min(ivec2(at.x, at.y*${TILE} + i), size - 1), 0).xy;
      if (dot(flow, flow) > dot(best, best)) best = flow;
    }
    gl_FragColor = vec4(best, 0., 1.);
  }
`

export const temporal = `
  varying vec2 tex;
  uniform sampler2D source, history, speeds, before;
  uniform vec2 jitter;
  uniform float keep;
  ${view}
  vec3 squash(vec3 c){ return c/(1. + max(c.r, max(c.g, c.b))); }
  vec3 unsquash(vec3 c){ return c/max(1. - max(c.r, max(c.g, c.b)), 1e-3); }
  // Five-tap Catmull-Rom, which keeps the history from going soft as it is resampled.
  vec3 sharpHistory(vec2 p){
    vec2 size = vec2(textureSize(history, 0)), at = p*size, c = floor(at - .5) + .5, f = at - c;
    vec2 w0 = f*(-.5 + f*(1. - .5*f)), w1 = 1. + f*f*(-2.5 + 1.5*f);
    vec2 w2 = f*(.5 + f*(2. - 1.5*f)), w3 = f*f*(-.5 + .5*f);
    vec2 w12 = w1 + w2;
    vec2 t0 = (c - 1.)/size, t3 = (c + 2.)/size, t12 = (c + w2/w12)/size;
    vec4 sum = vec4(texture2D(history, vec2(t12.x, t0.y)).rgb, 1.)*(w12.x*w0.y)
      + vec4(texture2D(history, vec2(t0.x, t12.y)).rgb, 1.)*(w0.x*w12.y)
      + vec4(texture2D(history, t12).rgb, 1.)*(w12.x*w12.y)
      + vec4(texture2D(history, vec2(t3.x, t12.y)).rgb, 1.)*(w3.x*w12.y)
      + vec4(texture2D(history, vec2(t12.x, t3.y)).rgb, 1.)*(w12.x*w3.y);
    return max(vec3(0.), sum.rgb/sum.a);
  }
  void main(){
    vec2 t = 1./vec2(textureSize(source, 0));
    vec2 here = tex - jitter;
    vec3 c = squash(max(texture2D(source, here).rgb, vec3(0.)));
    vec3 low = c, high = c, mean = c, square = c*c;
    // The nearest of the neighbours decides the motion, so that edges keep their own.
    float d = depthAt(tex);
    vec2 front = tex;
    for (int i = 0; i < 8; i++) {
      vec2 o = i < 4 ? vec2(i < 2 ? (i == 0 ? -1 : 1) : 0, i < 2 ? 0 : (i == 2 ? -1 : 1))
        : vec2(i == 4 || i == 6 ? -1 : 1, i < 6 ? -1 : 1);
      vec3 s = squash(max(texture2D(source, here + o*t).rgb, vec3(0.)));
      low = min(low, s); high = max(high, s);
      mean += s; square += s*s;
      float near = depthAt(tex + o*t);
      if (near < d) { d = near; front = tex + o*t; }
    }
    vec4 m = texture2D(speeds, front);
    vec2 past = tex - m.xy;
    mean /= 9.;
    vec3 spread = sqrt(max(vec3(0.), square/9. - mean*mean))*1.15;
    vec3 bottom = max(low, mean - spread), top = min(high, mean + spread);
    float inside = step(abs(past.x - .5), .5)*step(abs(past.y - .5), .5);
    vec3 old = clamp(squash(sharpHistory(past)), bottom, top);
    float speed = length(m.xy/t);
    // History that belonged to another ship, or to the road a ship now covers, is mostly let go.
    float other = abs(texture2D(before, past).w - m.w) > .5 ? .4 : 1.;
    float share = keep*inside*other*(1. - .12*clamp(speed/24., 0., 1.));
    gl_FragColor = vec4(unsquash(mix(c, old, share)), 1.);
  }
`

/*
 * Motion blur after McGuire: gather along the longest streak nearby, and let each sample count
 * only as far as its own depth and speed say that it covers this pixel.
 */
export const motion = `
  varying vec2 tex;
  uniform sampler2D source, speeds, tiles;
  uniform float frame;
  ${view}
  ${streak}
  float cone(float x, float reach){ return clamp(1. - x/max(reach, 1e-3), 0., 1.); }
  float cylinder(float x, float reach){ return 1. - smoothstep(.9*reach, 1.1*reach + 1e-3, x); }
  void main(){
    vec2 size = vec2(textureSize(source, 0));
    vec3 color = texture2D(source, tex).rgb;
    vec2 t = 1./vec2(textureSize(tiles, 0));
    vec2 widest = vec2(0.);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 n = texture2D(tiles, tex + vec2(x, y)*t).xy;
      if (dot(n, n) > dot(widest, widest)) widest = n;
    }
    if (length(widest*size) < 1.2) { gl_FragColor = vec4(color, 1.); return; }
    vec4 mine = texture2D(speeds, tex);
    vec2 flow = flowOf(mine, tex);
    float reach = length(flow*size)*.5;
    bool hero = abs(mine.w - 1.) < .5;
    float jitter = ign(gl_FragCoord.xy + frame*3.7) - .5;
    float total = 1./max(reach, 1.);
    vec3 sum = color*total;
    for (int i = 0; i < 14; i++) {
      float s = (float(i) + .5 + jitter)/14. - .5;
      vec2 along = (i == 1*(i/2)*2 || reach < 1.) ? widest : flow;
      vec2 p = tex + along*s;
      vec4 other = texture2D(speeds, p);
      // The player's ship stays sharp and never bleeds into what streaks past it.
      if (!hero && abs(other.w - 1.) < .5) continue;
      float dist = length((p - tex)*size);
      float theirs = length(flowOf(other, p)*size)*.5;
      float soft = .05*mine.z + .3;
      float front = clamp(1. - (other.z - mine.z)/soft, 0., 1.);
      float back = clamp(1. - (mine.z - other.z)/soft, 0., 1.);
      float w = front*cone(dist, theirs) + back*cone(dist, reach) + 2.*cylinder(dist, theirs)*cylinder(dist, reach);
      vec3 c = texture2D(source, p).rgb;
      // Bright points leave the longer trail, as on a real exposure.
      w *= 1. + .25*min(6., max(c.r, max(c.g, c.b)));
      w *= .2;
      sum += c*w;
      total += w;
    }
    gl_FragColor = vec4(sum/total, 1.);
  }
`

/*
 * Heat shimmer: the picture shifted by cells of noise that rise, only far off and low over the
 * hot surface. A ship's pixels stay, and none is ever pulled out of one.
 */
export const heat = `
  varying vec2 tex;
  uniform sampler2D source, speeds, noiseMap;
  uniform mat4 world;
  uniform vec3 eye;
  uniform float strength, rise, speed, floorAt, time, aspect;
  ${view}
  void main(){
    float d = depthAt(tex);
    vec3 color = texture2D(source, tex).rgb;
    gl_FragColor = vec4(color, 1.);
    if (texture2D(speeds, tex).w > 0.) return;
    float far = min(d, 600.);
    vec3 spot = eye + mat3(world)*viewAt(tex, far);
    float amount = smoothstep(25., 110., d) * exp(-max(spot.y - floorAt, 0.)/max(rise, .1));
    if (amount < .01) return;
    // Cells fixed to the heading, so that they do not swim as the camera turns.
    vec3 ray = normalize(spot - eye);
    vec2 at = vec2(atan(ray.x, ray.z)*5., ray.y*14. - time*speed*.35);
    vec2 bend = texture2D(noiseMap, at).rg + texture2D(noiseMap, at*2.3 + vec2(.37, -time*speed*.41)).ba - 1.;
    vec2 p = tex + bend*vec2(1./aspect, 1.)*strength*amount*1.6;
    // What stands well in front of this pixel is never smeared into it.
    if (texture2D(speeds, p).w > 0. || depthAt(p) < d*.8) return;
    gl_FragColor = vec4(texture2D(source, p).rgb, 1.);
  }
`

export const focus = `
  varying vec2 tex;
  uniform sampler2D source;
  uniform vec2 size;
  uniform float focusAt, aperture, frame;
  ${view}
  float blurOf(float d){ return clamp(aperture*abs(1./focusAt - 1./max(d, .1))*size.y, 0., size.y*.016); }
  void main(){
    float d = depthAt(tex);
    float own = blurOf(d);
    vec3 color = texture2D(source, tex).rgb;
    float turn = 6.2831853*fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + frame*.618);
    vec3 sum = color;
    float total = 1.;
    float widest = size.y*.016;
    for (int i = 1; i < 40; i++) {
      float r = sqrt(float(i)/40.)*widest, a = turn + float(i)*2.39996;
      vec2 p = tex + vec2(cos(a), sin(a))*r/size;
      float other = depthAt(p);
      float reach = blurOf(other);
      // What is farther may spread only as far as this pixel is itself blurred.
      if (other > d) reach = min(reach, own*2.);
      float w = smoothstep(r - 1.5, r + 1.5, reach);
      vec3 c = texture2D(source, p).rgb;
      sum += mix(sum/total, c, w);
      total += 1.;
    }
    gl_FragColor = vec4(sum/total, 1.);
  }
`

/** Settle the depth of field's sampling noise, as wide as the blur it was drawn with. */
export const defocus = `
  varying vec2 tex;
  uniform sampler2D source;
  uniform vec2 size;
  uniform float focusAt, aperture;
  ${view}
  void main(){
    float r = min(clamp(aperture*abs(1./focusAt - 1./max(depthAt(tex), .1))*size.y, 0., size.y*.016)*.28, 6.);
    vec3 color = texture2D(source, tex).rgb;
    if (r < .5) { gl_FragColor = vec4(color, 1.); return; }
    vec3 sum = color*2.;
    for (int i = 0; i < 8; i++) {
      float a = float(i)*.7853982;
      sum += texture2D(source, tex + vec2(cos(a), sin(a))*r*(i == (i/2)*2 ? 1. : .6)/size).rgb;
    }
    gl_FragColor = vec4(sum/10., 1.);
  }
`

/* A thirteen-tap downsample. The first step tames single bright pixels (Karis average). */
export const shrink = `
  varying vec2 tex;
  uniform sampler2D source;
  uniform bool first;
  vec3 at(vec2 o, vec2 t){
    vec3 c = texture2D(source, tex + o*t).rgb;
    // One broken or runaway pixel would otherwise spread over the whole pyramid.
    return any(isnan(c)) || any(isinf(c)) ? vec3(0.) : min(c, vec3(40.));
  }
  float weight(vec3 c){ return first ? 1./(1. + max(c.r, max(c.g, c.b))*.35) : 1.; }
  void main(){
    vec2 t = 1./vec2(textureSize(source, 0));
    vec3 a = at(vec2(-2, 2), t), b = at(vec2(0, 2), t), c = at(vec2(2, 2), t);
    vec3 d = at(vec2(-2, 0), t), e = at(vec2(0), t), f = at(vec2(2, 0), t);
    vec3 g = at(vec2(-2, -2), t), h = at(vec2(0, -2), t), i = at(vec2(2, -2), t);
    vec3 j = at(vec2(-1, 1), t), k = at(vec2(1, 1), t), l = at(vec2(-1, -1), t), m = at(vec2(1, -1), t);
    vec3 boxes[5] = vec3[5]((j + k + l + m)*.25, (a + b + d + e)*.25, (b + c + e + f)*.25,
      (d + e + g + h)*.25, (e + f + h + i)*.25);
    vec3 sum = vec3(0.);
    float total = 0.;
    for (int n = 0; n < 5; n++) {
      float w = (n == 0 ? .5 : .125)*weight(boxes[n]);
      sum += boxes[n]*w;
      total += w;
    }
    gl_FragColor = vec4(sum/total, 1.);
  }
`

/** Added onto the next size up: each level keeps its share, so the light is conserved. */
export const spread = `
  varying vec2 tex;
  uniform sampler2D source;
  uniform float amount;
  void main(){
    vec2 t = 1./vec2(textureSize(source, 0));
    vec3 sum = texture2D(source, tex).rgb*4.;
    sum += (texture2D(source, tex + vec2(t.x, 0.)).rgb + texture2D(source, tex - vec2(t.x, 0.)).rgb
      + texture2D(source, tex + vec2(0., t.y)).rgb + texture2D(source, tex - vec2(0., t.y)).rgb)*2.;
    sum += texture2D(source, tex + t).rgb + texture2D(source, tex - t).rgb
      + texture2D(source, tex + vec2(t.x, -t.y)).rgb + texture2D(source, tex - vec2(t.x, -t.y)).rgb;
    gl_FragColor = vec4(sum/16.*amount, 1.);
  }
`

/** A long horizontal smear of the brightest cores. */
export const smear = `
  varying vec2 tex;
  uniform sampler2D source;
  uniform float stepX;
  void main(){
    vec3 sum = vec3(0.);
    for (int i = -8; i <= 8; i++) {
      vec3 c = texture2D(source, tex + vec2(float(i)*stepX, 0.)).rgb;
      float peak = max(c.r, max(c.g, c.b));
      sum += c*smoothstep(.55, 2.2, peak)*(1. - abs(float(i))/9.);
    }
    gl_FragColor = vec4(sum/5., 1.);
  }
`

/** The eye's adaptation: a slow average of the frame's brightness, held in one pixel. */
export const adapt = `
  varying vec2 tex;
  uniform sampler2D source, last;
  uniform float rate;
  void main(){
    float sum = 0.;
    for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) {
      vec2 p = (vec2(x, y) + .5)/8.;
      float l = dot(texture2D(source, p).rgb, vec3(.21, .72, .07));
      sum += log(max(l, .004));
    }
    float now = exp(sum/64.);
    float old = texture2D(last, vec2(.5)).r;
    gl_FragColor = vec4(mix(old, now, old > 0. ? rate : 1.), 0., 0., 1.);
  }
`

export const display = `
  varying vec2 tex;
  uniform sampler2D source, glow, flare, level;
  uniform vec3 streakColor, lift, gain, gamma, shade;
  uniform float bloom, exposure, saturation, contrast, vignette, grain, fringe, time, key;
  uniform sampler2D dropMap;
  uniform float lens;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
  void main(){
    vec2 o = tex - vec2(.5, .52);
    float radius = dot(o, o);
    vec2 split = o*radius*fringe;
    vec2 at = tex;
    float wetEdge = 0.;
    if (lens > 0.) {
      // Water on the lens: a sparse field of drops, blown outward by the airflow and wiped away.
      vec2 wide = o*vec2(1.78, 1.);
      float away = length(wide);
      vec2 way = wide/max(away, 1e-3);
      for (int k = 0; k < 2; k++) {
        float s = float(k);
        vec2 p = wide*(.55 + .25*s) - way*time*(.045 + .02*s) + s*.37;
        vec2 cell = floor(p*7.);
        float born = hash(cell + 17.*s);
        float live = fract(time*(.13 + .1*born) + born*7.);
        float here = step(.87, born)*smoothstep(0., .08, live)*smoothstep(1., .5, live);
        vec2 bead = texture2D(dropMap, p).xy*2. - 1.;
        // One soft lens-shaped bead in its cell, a little ragged.
        vec2 q = fract(p*7.) - .5 - (vec2(hash(cell + 3.), hash(cell + 9.)) - .5)*.4;
        float size = .12 + .2*hash(cell + 5.);
        float drop = here*smoothstep(size, size*.45, length(q*vec2(1.15, 1.) + bead*.04))*smoothstep(.25, .66, away);
        bead = q/size*.8;
        at -= bead*drop*.022*lens;
        wetEdge += drop;
      }
    }
    vec3 color = vec3(texture2D(source, at - split).r, texture2D(source, at).g, texture2D(source, at + split).b);
    vec3 light = texture2D(glow, tex).rgb;
    // Water and dust on the lens show only where light falls on them.
    float dirt = smoothstep(.55, 1., hash(floor(tex*vec2(48., 27.))))*(1. - smoothstep(.1, .5,
      length(fract(tex*vec2(48., 27.)) - .5)));
    color = mix(color, light, min(1., bloom + wetEdge*lens*.12));
    color += light*dirt*bloom*radius*1.4;
    color += texture2D(flare, tex).rgb*streakColor*.16;
    float average = texture2D(level, vec2(.5)).r;
    float adapted = average > 0. ? clamp(pow(key/average, .45), .72, 1.3) : 1.;
    color *= exposure*adapted*(1. - vignette*smoothstep(.06, .68, radius));
    gl_FragColor = vec4(color, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    vec3 c = gl_FragColor.rgb;
    float l = dot(c, vec3(.21, .72, .07));
    // Cold shadows under warm lights.
    c += shade*(1. - smoothstep(0., .55, l));
    c = pow(max(vec3(0.), c*gain + lift*(1. - c)), 1./gamma);
    c = mix(vec3(dot(c, vec3(.21, .72, .07))), c, saturation);
    c = (c - .38)*contrast + .38;
    float n = hash(gl_FragCoord.xy + fract(time*13.7)*97.);
    c += (n - .5)*(grain*(1. - l*.7) + 1./255.);
    gl_FragColor.rgb = clamp(c, 0., 1.);
  }
`
