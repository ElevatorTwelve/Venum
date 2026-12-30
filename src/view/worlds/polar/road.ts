/*
 * The deck under ice glaze: its own maps, black ice where the mask lies, frost close up. Over
 * each crevasse a span of clear ice and grating, lit blue from below.
 */
import * as T from 'three'
import { env, patch } from '../../shading.ts'
import { dressSurface } from '../../surfaces.ts'
import { wetSurface } from '../../reflection.ts'
import type { Build } from '../types.ts'
import { slots } from './crevasse.ts'
import { DECK } from './kit.ts'
import { CROSSINGS } from './places.ts'

export function road(material: T.MeshStandardMaterial, { assets, theme, track, tier }: Build) {
  const carrier = assets.model(DECK) as T.Mesh | undefined
  if (!carrier || !Array.isArray(carrier.material)) return
  const [deck, extras] = carrier.material as T.MeshStandardMaterial[]
  material.color.set(theme.road.color)
  material.roughness = material.metalness = 1
  material.normalScale.set(1.1, 1.1)
  const set = { map: deck.map!, normalMap: deck.normalMap!, orm: deck.roughnessMap!, metres: 8 } as Parameters<typeof dressSurface>[1]
  dressSurface(material, set, track.route.halfWidth * 2, 24)
  wetSurface.puddles.value = extras.emissiveMap
  spans(material, track, tier.live)
  return { grime: extras.map!, droplets: extras.normalMap! }
}

function spans(material: T.MeshStandardMaterial, track: Build['track'], live: T.IUniform<number>) {
  // Each crevasse as a point and the direction across it: the span follows its slant.
  const cuts = slots(track).map(line => {
    const mid = line.length >> 1
    const p = line[mid],
      q = line[mid + 1]
    const length = Math.hypot(q.x - p.x, q.z - p.z) || 1
    return new T.Vector4(p.x, p.z, -(q.z - p.z) / length, (q.x - p.x) / length)
  })
  const half = slots(track).map((line, n) => new T.Vector2(line[line.length >> 1].half, track.at(CROSSINGS[n] * track.length).pos.y))
  patch(material, 'polar deck', shader => {
    Object.assign(shader.uniforms, {
      spanCut: { value: cuts },
      spanHalf: { value: half },
      spanTier: live,
      spanTime: env.time,
    })
    shader.fragmentShader =
      `// Noise worked out here: the deck has no texture unit to spare.
      float spanRand(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.55); }
      float spanNoise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3. - 2.*f);
        return mix(mix(spanRand(i), spanRand(i + vec2(1., 0.)), f.x), mix(spanRand(i + vec2(0., 1.)), spanRand(i + 1.), f.x), f.y);
      }
      // Distance to the nearest joint of a broken sheet: straight fractures, not ripples.
      float spanCrack(vec2 p){
        vec2 i = floor(p), f = fract(p);
        float one = 8., two = 8.;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(x, y), o = vec2(spanRand(i + g), spanRand(i + g + 17.3));
          float d = length(g + o - f);
          if (d < one) { two = one; one = d; } else two = min(two, d);
        }
        return two - one;
      }
      uniform vec4 spanCut[3];
      uniform vec2 spanHalf[3];
      uniform float spanTier, spanTime;
      vec3 spanAt;
      float spanGlass = 0., spanSteel = 0., spanEdge = 0.;
      ` +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          spanAt = cameraPosition - vViewPosition*mat3(viewMatrix);
          for (int i = 0; i < 3; i++) {
            vec2 rel = spanAt.xz - spanCut[i].xy;
            float off = abs(dot(rel, spanCut[i].zw));
            if (dot(rel, rel) > 3600. || abs(spanAt.y - spanHalf[i].y) > 14. || off > spanHalf[i].x*.62 + 1.) continue;
            vec2 frame = vec2(dot(rel, spanCut[i].zw), dot(rel, vec2(spanCut[i].w, -spanCut[i].z)));
            // Panels of clear ice in a steel lattice, and a heavy frame at either end.
            vec2 cell = abs(fract(frame/vec2(4.2, 3.4)) - .5)*vec2(4.2, 3.4);
            vec2 soft = fwidth(frame) + .01;
            float bar = max(1. - smoothstep(.1, .1 + soft.x, 2.1 - cell.x), 1. - smoothstep(.1, .1 + soft.y, 1.7 - cell.y));
            float reach = spanHalf[i].x*.62;
            float end_ = smoothstep(reach - 1.3, reach - 1.2, off);
            spanSteel = max(bar, end_);
            spanGlass = (1. - spanSteel);
            spanEdge = 1. - smoothstep(reach*.25, reach, off);
          }
          if (spanGlass + spanSteel > 0.) {
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.01,.028,.055), spanGlass);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.16,.18,.21), spanSteel);
            roughnessFactor = mix(roughnessFactor, .16, spanGlass);
            roughnessFactor = mix(roughnessFactor, .5, spanSteel);
          }`,
        )
        // The deck map's hollows (seams, slats, pitted ice) hold back the lamps' light and the
        // glaze's shine.
        .replace(
          '#include <aomap_fragment>',
          `#include <aomap_fragment>
          #ifdef USE_ROUGHNESSMAP
            float hollow = mix(texelRoughness.r*texelRoughness.r, 1., spanGlass);
            reflectedLight.directDiffuse *= hollow;
            reflectedLight.indirectDiffuse *= hollow;
            reflectedLight.directSpecular *= hollow;
            reflectedLight.indirectSpecular *= hollow;
          #endif`,
        )
        .replace(
          '#include <tonemapping_fragment>',
          `{
            if (spanGlass > 0.) {
              // The light sunk in the crevasse wells up blue through the ice: veined, brightest over the middle.
              vec3 eye = normalize(spanAt - cameraPosition);
              vec2 lean = eye.xz/max(.2, -eye.y);
              // Fractures at two depths in the clear ice, which slide against each other as the
              // eye passes, over a blue that darkens to nothing at the sides.
              vec2 a = spanAt.xz + lean*1.2, b = spanAt.xz + lean*4.;
              float high_ = spanCrack(a/3.1 + spanNoise(a/1.4)*.12);
              float crack = (1. - smoothstep(.012, .03 + fwidth(high_), high_))*smoothstep(.3, .7, spanNoise(a/4.7));
              float body = spanNoise(b/6.)*.65 + spanNoise(b/2.3)*.35;
              vec3 glow = vec3(.001,.014,.075) + vec3(.004,.07,.24)*smoothstep(.35,.8, body)*spanEdge
                + vec3(.035,.14,.27)*crack*(.3 + .7*spanEdge);
              // Low has no grade to hold the blue back, so it is greyed here further.
              gl_FragColor.rgb += mix(vec3(dot(glow, vec3(.2126,.7152,.0722))), glow, spanTier < .5 ? .3 : .55)*spanGlass*(.3 + .55*spanEdge);
            }
            // The lattice catches the light from below along its sides.
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.018,.024,.034) + vec3(.03,.05,.09)*spanEdge, spanSteel*.7);
          }
          // The night lies faintly in the glaze: the deck is dark, never a hole.
          gl_FragColor.rgb += vec3(.0016,.0032,.008);
          #include <tonemapping_fragment>`,
        )
  })
}
