/*
 * The one material of the land: glacier ice, firn crust, glossy black refrozen melt and the black
 * rock that breaks through them, all dark in the polar night. Every map is laid on in world space
 * from three sides, so that all forms share one grain: the kit's and the swept ones. A second,
 * finer lay of the same normals carries the frost. A negative `thin` is rock.
 *
 * Frozen into the ice are the station's light tubes. The `tube` attribute places a vertex against
 * them: x is its height (or its distance along) plus TUBE, nought for none; y and z are where the
 * two tubes run, z nought for one alone, z under nought for rings every y metres whose fixture is
 * the tunnel's own. The ice glows blue about each and falls off to black. Kit ice that is
 * instanced wears one about its foot.
 */
import * as T from 'three'
import { noise, patch, env } from '../../shading.ts'
import { TUBE } from './sweep.ts'

export type Maps = { map: T.Texture; normalMap: T.Texture; orm: T.Texture }

/** The crown's foot and height, for the light it lays on the black ice: set by the scenery. */
export const CROWN_AT = { value: new T.Vector4(0, 0, 0, 0) }

/** The frozen lake's centre in the ground plane and its radius: set by the scenery. */
export const LAKE_AT = { value: new T.Vector3(0, 0, 0) }

/**
 * The lake, 0 to 1 over a place, and the crown's light that black ice gives back: long, broken in
 * hoops as the derrick's strips are, and stronger the flatter the eye looks.
 */
const lakeShader = `
  uniform vec4 iceCrown;
  uniform vec3 iceLake;
  float iceFrozen(vec3 at, float ragged) {
    return iceLake.z > 0. ? smoothstep(iceLake.z, iceLake.z*.8, length(at.xz - iceLake.xy) + ragged*90.) : 0.;
  }
  vec3 iceTower(vec3 at, vec3 ray, vec2 wobble) {
    if (iceCrown.w <= 0.) return vec3(0.);
    vec3 back = reflect(ray, normalize(vec3(wobble.x, 1., wobble.y)));
    vec2 to = iceCrown.xz - at.xz;
    float t = dot(to, back.xz)/max(1e-4, dot(back.xz, back.xz));
    float off = length(at.xz + back.xz*t - iceCrown.xz);
    float y = at.y + back.y*t - iceCrown.y;
    // Narrow at the derrick's head, broad at its decks, smeared downward by the ice.
    float wide = mix(120., 26., smoothstep(170., iceCrown.w*.9, y));
    float legs = exp(-pow((off - wide*.55)/9., 2.))*.9 + exp(-pow(off/wide, 2.))*.35;
    float hoops = .5 + .5*smoothstep(.55, .95, abs(fract(y/68.) - .5)*2.);
    float tall = smoothstep(20., 60., y)*smoothstep(iceCrown.w*1.25, iceCrown.w*.75, y);
    return vec3(.36,.55,.85)*legs*hoops*tall*step(0., t)*(.25 + .75*pow(1. - max(0., -ray.y), 3.));
  }
`

/** The tubes' vertex shader part, the same for both forms of the material. */
const tubeVertex = `
  iceTube = tube;
  #ifdef USE_INSTANCING
    // Three seracs and ridges in four hold a tube about their feet.
    if (tube.x == 0. && fract(instanceMatrix[3].x*.137 + instanceMatrix[3].z*.071) < .75)
      iceTube = vec3(${TUBE}. + transformed.y, ${TUBE + 2}., 0.);
  #endif`

/**
 * What a tube gives the ice about it: `add.rgb` of light. `value` is the ice's own map, so that
 * veins and cracks stand dark against it.
 */
const tubeShader = `
  varying vec3 iceTube;
  vec3 iceGlow(vec3 at, float value, float shade, float far_) {
    if (iceTube.x < 1.) return vec3(0.);
    float d, core = 0.;
    if (iceTube.z < 0.) {
      d = abs(mod(iceTube.x - ${TUBE}. + iceTube.y*.5, iceTube.y) - iceTube.y*.5);
    } else {
      d = abs(iceTube.x - iceTube.y);
      if (iceTube.z > 0.) d = min(d, abs(iceTube.x - iceTube.z));
      // The tube itself: a thin line in lengths, held to its own brightness when a pixel is wider.
      float wide = max(fwidth(iceTube.x), .01);
      core = clamp((.11 - d)/wide + .5, 0., 1.)*min(1., .5/wide + .25);
      core *= smoothstep(.0, .03, abs(fract((at.x + at.z*.8)/6.4) - .5));
    }
    float rough = d + (value - .6)*2.6;
    float deep = exp(-max(0., rough)*.42);
    float near_ = exp(-max(0., rough)*1.9);
    float clear_ = (.15 + 1.7*value*value)*shade;
    // The tunnel's vault wraps the eye: its rings' glow is held lower than the walls'.
    return (vec3(.022,.072,.165)*deep + vec3(.12,.25,.4)*near_)*clear_*(iceTube.z < 0. ? .65 : 1.) + vec3(1.1,1.9,3.)*core;
  }
`

/**
 * The brightest of the land is rolled off, linear before exposure, so that no snow or lit face
 * out-shines the ships. Shade and mid tones are untouched.
 */
const shoulder = (fragment: string, knee: number, most: number) =>
  fragment.replace(
    '#include <tonemapping_fragment>',
    `{
      float lum = dot(gl_FragColor.rgb, vec3(.2126,.7152,.0722));
      if (lum > ${knee}) gl_FragColor.rgb *= (${knee} + (lum - ${knee})/(1. + (lum - ${knee})/${(most - knee).toFixed(3)}))/lum;
    }
    #include <tonemapping_fragment>`,
  )

export function iceMaterial({ ice, snow, rock }: { ice: Maps; snow: Maps; rock: Maps }, firn: boolean) {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: T.DoubleSide })
  noise()
  patch(material, firn ? 'polar firn' : 'polar ice', shader => {
    Object.assign(shader.uniforms, {
      iceNoise: env.noise,
      iceSun: env.sun,
      iceAll: { value: Number(firn) },
      iceMap: { value: ice.map },
      iceNormal: { value: ice.normalMap },
      iceOrm: { value: ice.orm },
      snowNormal: { value: snow.normalMap },
      rockMap: { value: rock.map },
      rockNormal: { value: rock.normalMap },
      iceCrown: CROWN_AT,
      iceLake: LAKE_AT,
    })
    shader.vertexShader =
      'attribute float thin;\nattribute vec3 tube;\nvarying float iceThin;\nvarying vec3 iceAt, iceTube;\n' +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 iceSpot = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          iceSpot = instanceMatrix*iceSpot;
        #endif
        iceAt = (modelMatrix*iceSpot).xyz;
        iceThin = thin;${tubeVertex}`,
      )
    shader.fragmentShader =
      `uniform sampler2D iceNoise, iceMap, iceNormal, iceOrm, snowNormal, rockMap, rockNormal;
      uniform vec3 iceSun;
      uniform float iceAll;
      varying float iceThin;
      varying vec3 iceAt;
      vec3 iceLit = vec3(0.);
      float occlusionAo = 1.;
      float iceBlack = 0.;
      ${tubeShader}
      ${lakeShader}
      /* A tangent normal of each of three planes, bent on to the surface's own. */
      vec3 iceBend(sampler2D map, vec3 p, vec3 n, vec3 w, float strength) {
        vec3 x = texture2D(map, p.zy).xyz*2. - 1., y = texture2D(map, p.xz).xyz*2. - 1., z = texture2D(map, p.xy).xyz*2. - 1.;
        vec3 a = vec3(0., x.y, x.x), b = vec3(y.x, 0., y.y), c = vec3(z.x, z.y, 0.);
        return (a*w.x + b*w.y + c*w.z)*strength;
      }
      vec4 iceThree(sampler2D map, vec3 p, vec3 w) {
        return texture2D(map, p.zy)*w.x + texture2D(map, p.xz)*w.y + texture2D(map, p.xy)*w.z;
      }
      ` +
      shader.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          vec3 iceN = normalize((vec4(normal, 0.)*viewMatrix).xyz);
          vec3 iceW = pow(abs(iceN), vec3(4.));
          iceW /= iceW.x + iceW.y + iceW.z;
          float far_ = smoothstep(30., 160., length(vViewPosition));
          // Three tones of noise: tens of metres, metres and upright runs of melt water.
          float blot = texture2D(iceNoise, (iceAt.xz + iceAt.y*vec2(.7,.5))/83.).r;
          float spot = texture2D(iceNoise, (iceAt.zx + iceAt.y*vec2(.3,-.8))/19.).g;
          float flow = texture2D(iceNoise, vec2((iceAt.x + iceAt.z*.9)/11., iceAt.y/70.)).b;
          vec3 lay = iceAt/6.;
          vec3 value = iceThree(iceMap, lay, iceW).rgb;
          vec4 orm = iceThree(iceOrm, lay, iceW);
          float wide = iceThree(iceMap, iceAt/31. + .37, iceW).r;
          float rock_ = smoothstep(.25, .75, -iceThin + (spot - .5)*.7);
          float snow_ = max(iceAll, smoothstep(.62, .82, iceN.y + (spot - .5)*.6 + (value.r - .6)*.3));
          // Snow only where the form can hold it: ledges and the lee of ribs, never a patch on a face.
          snow_ = max(snow_, smoothstep(.18, .46, iceN.y + (blot - .5)*.5 + (value.r - .6)*.25)*.9*(1. - rock_));
          float melt = smoothstep(.6, .76, flow + (spot - .5)*.3)*(1. - snow_);
          // Blue ice is clear and deep where its map is dark, white where bubbles fill it.
          // The open sheet lies bare in places: black ice, glassy, where the light lies long.
          iceBlack = iceAll*smoothstep(.4, .56, blot + (spot - .5)*.45)*smoothstep(.86, .97, iceN.y);
          float lake_ = iceFrozen(iceAt, spot - .5 + (blot - .5)*.6)*smoothstep(.93, .985, iceN.y);
          iceBlack = max(iceBlack, lake_);
          snow_ *= 1. - iceBlack;
          melt = max(melt, iceBlack);
          vec3 body = mix(vec3(.008,.028,.07), vec3(.07,.15,.27), smoothstep(.42, .95, value.r*(.55 + .9*wide)));
          body = mix(body, vec3(.003,.009,.022)*(.4 + 1.8*value.r), melt);
          body = mix(body, vec3(.14,.17,.235)*(.45 + .95*value.r), snow_);
          // Glacier ice lies in beds, a few metres apart and folded: old snow between clear blue,
          // and a cut shows them on any face that stands.
          float bed_ = texture2D(iceNoise, vec2((iceAt.x + iceAt.z)/170., (iceAt.y + blot*13. + spot*2.5)/44.)).r;
          float fine_ = texture2D(iceNoise, vec2((iceAt.x - iceAt.z)/90., (iceAt.y + blot*13.)/13.)).g;
          float side_ = smoothstep(.75, .5, iceN.y)*(1. - rock_)*(1. - snow_);
          float seam = smoothstep(.56, .64, fine_)*side_;
          body *= 1. - .42*smoothstep(.55, .68, bed_)*side_;
          body = mix(body, vec3(.16,.21,.3)*(.6 + .7*value.r), seam*.6);
          float rough = mix(.04 + .5*orm.g, .025 + .1*orm.g, melt);
          rough = mix(rough, .55 + .4*orm.g, snow_);
          vec3 bend = iceBend(iceNormal, lay, iceN, iceW, mix(1.9, .3, melt));
          bend += iceBend(iceNormal, iceAt/.83 + .21, iceN, iceW, mix(1., .1, melt)*(1. - far_));
          // The beds stand out and fall back.
          bend.y += (smoothstep(.56, .64, fine_) - smoothstep(.36, .44, 1. - fine_))*.35*side_*(1. - far_*.6);
          bend = mix(bend, iceBend(snowNormal, iceAt/5., iceN, iceW, 1.7) + iceBend(snowNormal, iceAt/.9, iceN, iceW, 1.2*(1. - far_)), snow_);
          // The maps' hollows, deepened: with light this low they are what gives a face its depth.
          float occlusion_ = mix(orm.r*orm.r*mix(1., .55 + .75*value.r, 1. - snow_), orm.r, snow_*.5);
          if (rock_ > .01) {
            // Snow lies on whatever of the rock faces up, and in its joints.
            vec3 stone = iceThree(rockMap, lay, iceW).rgb;
            vec3 rockBend = iceBend(rockNormal, lay, iceN, iceW, 1.8) + iceBend(rockNormal, iceAt/1.1, iceN, iceW, .8*(1. - far_));
            occlusion_ = mix(occlusion_, iceThree(rockMap, iceAt/2.3, iceW).r*2.2, rock_*.5);
            float cap = smoothstep(.55, .72, iceN.y + rockBend.y*.5 + (spot - .5)*.35);
            // Far off, where its own grain is lost, snow streaks the gullies instead.
            float gully = texture2D(iceNoise, vec2((iceAt.x - iceAt.z)/61., iceAt.y/170.) + iceN.xz*.3).g;
            cap = max(cap, smoothstep(.56, .66, gully)*smoothstep(.18, .5, iceN.y)*.8*smoothstep(60., 200., length(vViewPosition)));
            // Mountains carry their own snow (\`thin\` under -1), its edges broken here, and keep
            // strata and fall lines in the rock that no distance washes out.
            float baked = -iceThin - 1.05;
            if (baked > -.02) {
              float fall = texture2D(iceNoise, vec2((iceAt.x - iceAt.z)/29., iceAt.y/210.)).b;
              // The beds are tipped and folded, never level stripes.
              float bed = texture2D(iceNoise, vec2((iceAt.x + iceAt.z)/310., (iceAt.y + (iceAt.x - iceAt.z*.6)*.32 + wide*46.)/47.)).r;
              cap = smoothstep(.36, .62, baked + (spot - .5)*.55 + (fall - .5)*.55);
              // Thin lines of snow along the beds, and fall lines in the couloirs.
              cap = max(cap, smoothstep(.66, .78, bed + (baked - .4)*.35 + (spot - .5)*.35)*.75);
              // From afar the rock's own grain reads as cloth: give way to its strata.
              stone = mix(stone, vec3(.3 + .5*bed + .3*(fall - .5)), smoothstep(150., 500., length(vViewPosition)));
              wide = clamp(wide + (bed - .5)*.8 + (fall - .5)*.7, 0., 1.);
              rockBend *= 1. - .8*smoothstep(150., 500., length(vViewPosition));
            }
            // Close to, the rock breaks along its beds too, with snow caught in the joints.
            if (baked <= -.02) {
              float joint = smoothstep(.62, .7, fine_)*smoothstep(.02, .3, iceN.y + .2);
              cap = max(cap, joint*.55);
              stone *= .7 + .75*smoothstep(.3, .7, bed_) + .2*joint;
              rockBend.y += (smoothstep(.56, .64, fine_) - .3)*.4*(1. - far_);
            }
            vec3 black = mix(stone*stone*vec3(.2,.25,.34)*(.6 + .8*wide), vec3(.13,.17,.25)*(.6 + .7*stone.r)*(baked > -.02 ? .7 : 1.), cap);
            body = mix(body, black, rock_);
            rough = mix(rough, mix(.8, .7, cap), rock_);
            bend = mix(bend, rockBend, rock_);
            snow_ = mix(snow_, cap, rock_);
          }
          occlusionAo = clamp(occlusion_, 0., 1.);
          diffuseColor.rgb *= body*(.82 + .36*blot)*clamp(occlusion_, 0., 1.);
          roughnessFactor = clamp(rough, .04, 1.);
          // The lake lies all but flat.
          bend *= 1. - .85*lake_;
          iceN = normalize(iceN + bend);
          normal = normalize((viewMatrix*vec4(iceN, 0.)).xyz);
          iceLit = iceGlow(iceAt, value.r, clamp(occlusion_, 0., 1.)*(1. - .85*rock_)*(1. - .55*snow_), far_);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `{
            vec3 ray = normalize(iceAt - cameraPosition);
            // The night sky on whatever faces up: enough that no form is lost entirely.
            outgoingLight += diffuseColor.rgb*vec3(.02,.045,.12)*(.35 + .65*max(0., iceN.y))*occlusionAo;
            // Deep in a crevasse the whole body of the ice holds light and gives it back blue.
            float deep = max(0., iceThin - 1.);
            outgoingLight += vec3(.004,.04,.17)*deep*deep*(.2 + 1.7*value.r*value.r)*(.6 + .8*spot);
            // Frost sparkle: single crystals that flash, only where a lamp lands.
            vec3 cell = floor(iceAt*11.);
            float flake = fract(sin(dot(cell, vec3(127.1,311.7,74.7)) + dot(floor(ray*40.), vec3(19.7,47.3,71.9)))*43758.55);
            float lit = dot(reflectedLight.directDiffuse, vec3(.33));
            outgoingLight += vec3(.7,.85,1.)*step(.994, flake)*min(1.2, lit*14.)*(1. - rock_)*(1. - smoothstep(12., 50., length(vViewPosition)));
            // The crown, thrown back by whatever black ice lies flat before it.
            if (iceBlack > 0.) outgoingLight += iceTower(iceAt, ray, bend.xz*.16)*iceBlack;
          }
          #include <opaque_fragment>`,
        )
    shader.fragmentShader = shoulder(shader.fragmentShader, 0.1, 0.24)
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb += iceLit;\n#include <tonemapping_fragment>')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= occlusionAo;\nreflectedLight.indirectSpecular *= occlusionAo;')
  })
  return material
}

/**
 * Low's stand-in: no maps of relief and no lamps, but the same three states, the same grain in
 * world space, the faint starlight on whatever faces it and the same tubes in the ice.
 */
export function lowMaterial({ ice, rock }: { ice: Maps; rock: Maps }, firn: boolean) {
  const material = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
  patch(material, firn ? 'polar firn low' : 'polar ice low', shader => {
    Object.assign(shader.uniforms, {
      iceSun: env.sun,
      iceAll: { value: Number(firn) },
      iceMap: { value: ice.map },
      rockMap: { value: rock.map },
      iceCrown: CROWN_AT,
      iceLake: LAKE_AT,
    })
    shader.vertexShader =
      `attribute float thin;
      attribute vec3 tube;
      varying float iceThin;
      varying vec3 iceAt, iceUp, iceTube;
      ` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 iceSpot = vec4(transformed, 1.);
        vec3 iceTurn = normal;
        #ifdef USE_INSTANCING
          iceSpot = instanceMatrix*iceSpot;
          iceTurn = mat3(instanceMatrix)*iceTurn;
        #endif
        iceAt = (modelMatrix*iceSpot).xyz;
        iceUp = normalize(mat3(modelMatrix)*iceTurn);
        iceThin = thin;${tubeVertex}`,
      )
    shader.fragmentShader =
      `uniform sampler2D iceMap, rockMap;
      uniform float iceAll;
      uniform vec3 iceSun;
      varying float iceThin;
      varying vec3 iceAt, iceUp;
      vec3 iceLit = vec3(0.);
      ${tubeShader}
      ${lakeShader}
      ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // A swept sheet may wind either way: the face in view is the one that is lit and snowed,
        // or an underside would stand white.
        vec3 face_ = normalize(iceUp)*(gl_FrontFacing ? 1. : -1.);
        // The night sky from above and the starlight from its side.
        vec3 iceLight = vec3(.14,.22,.4)*(.75 + .25*face_.y) + vec3(.16,.24,.42)*max(0., dot(face_, iceSun));
        vec3 up_ = abs(iceUp);
        vec2 lay = up_.y > max(up_.x, up_.z) ? iceAt.xz : up_.x > up_.z ? iceAt.zy : iceAt.xy;
        float value = texture2D(iceMap, lay/9.).r, wide = texture2D(iceMap, lay/37. + .37).r;
        float snow_ = max(iceAll, smoothstep(.45, .75, face_.y + (wide - .55)*.9));
        snow_ = max(snow_, smoothstep(.18, .46, face_.y + (wide - .55)*.5)*.9);
        // Without relief a tipped facet of blue ice turns white as a whole: leave those blue.
        if (iceAll < .5) snow_ *= 1. - .85*smoothstep(.2, .6, iceThin);
        float black_ = iceAll*smoothstep(.5, .66, wide)*smoothstep(.86, .97, face_.y);
        vec3 body = mix(vec3(.01,.033,.08), vec3(.07,.15,.27), smoothstep(.35, .85, value*(.55 + .9*wide)));
        body = mix(body, vec3(.14,.17,.235)*(.5 + .9*value), snow_);
        float lake_ = iceFrozen(iceAt, wide - .55)*smoothstep(.93, .985, face_.y);
        black_ = max(black_, lake_);
        body = mix(body, vec3(.003,.009,.022), black_);
        float rock_ = smoothstep(.25, .75, -iceThin);
        float stone = texture2D(rockMap, lay/6.).r;
        float cap = smoothstep(.6, .8, face_.y);
        float baked = -iceThin - 1.05;
        if (baked > -.02) cap = smoothstep(.36, .62, baked + (wide - .55)*.6);
        body = mix(body, mix(vec3(.008,.012,.02) + vec3(stone*stone*.1), vec3(.14,.17,.25), cap), rock_);
        diffuseColor.rgb *= body*iceLight*(.5 + value) + vec3(.004,.04,.17)*pow(max(0., iceThin - 1.), 2.)*(.3 + 1.4*value*value);
        iceLit = iceGlow(iceAt, value, (1. - .85*rock_)*(1. - .55*snow_), 0.);
        if (black_ > 0.) iceLit += iceTower(iceAt, normalize(iceAt - cameraPosition), vec2((value - .6)*.05, (wide - .55)*.05))*black_;`,
      )
    shader.fragmentShader = shoulder(shader.fragmentShader, 0.14, 0.3).replace(
      '#include <tonemapping_fragment>',
      // The whole of the land is held back from ultraviolet blue, the walls' own included.
      'gl_FragColor.rgb = mix(vec3(dot(gl_FragColor.rgb + iceLit, vec3(.2126,.7152,.0722))), gl_FragColor.rgb + iceLit, .68);\n#include <tonemapping_fragment>',
    )
  })
  return material
}
