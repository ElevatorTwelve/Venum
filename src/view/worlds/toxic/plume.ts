/*
 * What the stacks still breathe out: a leaning column marched through a cylinder, so that it has
 * depth from any side. Lit cold by the moon, and green only at the mouth, by the liquor below.
 */
import * as T from 'three'
import { env } from '../../shading.ts'
import { MOON } from './places.ts'

export function plume(mouth: T.Vector3, tall: number, wide: number, lean: T.Vector2, skin: T.Texture, density: number) {
  const radius = wide * 3.4 + lean.length() * tall * 0.5
  const material = new T.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    side: T.BackSide,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      skin: { value: skin },
      time: env.time,
      high: env.high,
      mouth: { value: mouth },
      lean: { value: lean },
      size: { value: new T.Vector4(tall, wide, density, radius) },
    },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 spot;
      void main(){
        spot = (modelMatrix*vec4(position, 1.)).xyz;
        vec4 mvPosition = viewMatrix*vec4(spot, 1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D skin;
      uniform float time, high;
      uniform vec3 mouth;
      uniform vec2 lean;
      uniform vec4 size;
      varying vec3 spot;
      // Density at a point; 'up' returns its height in the column.
      float body(vec3 p, out float up){
        vec3 q = p - mouth;
        up = q.y/size.x;
        if (up <= 0. || up >= 1.) return 0.;
        q.xz -= lean*up*up*size.x;
        float wide = size.y*(1. + 2.3*up);
        float r = length(q.xz)/wide;
        if (r > 1.35) return 0.;
        vec3 w = q/(size.y*2.6);
        w.y -= time*.05;
        float a = texture2D(skin, w.xy*.42 + w.z*.13).r + texture2D(skin, w.zy*.47 - w.x*.11).r;
        float b = texture2D(skin, w.xy*1.37 - w.z*.29).g;
        float boil = a*.95 + b*.35 - 1.;
        return smoothstep(1., .35, r - boil*1.25)*smoothstep(0., .04, up)*(1. - smoothstep(.55, 1., up));
      }
      void main(){
        vec3 way = normalize(spot - cameraPosition);
        // Enter and leave the upright cylinder that bounds it.
        vec2 o = cameraPosition.xz - mouth.xz - lean*size.x*.4;
        float a = dot(way.xz, way.xz), b = dot(o, way.xz), c = dot(o, o) - size.w*size.w;
        float disc = b*b - a*c;
        if (disc <= 0.) discard;
        float root = sqrt(disc);
        float near = max((-b - root)/a, 0.), far = (-b + root)/a;
        if (abs(way.y) > 1e-4) {
          float low = (mouth.y - cameraPosition.y)/way.y, top = (mouth.y + size.x - cameraPosition.y)/way.y;
          near = max(near, min(low, top));
          far = min(far, max(low, top));
        }
        if (far <= near) discard;
        float steps = mix(12., 28., high);
        float step_ = (far - near)/steps;
        float jitter = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
        vec3 moon = normalize(vec3(${MOON.join(',')}));
        vec3 sum = vec3(0.);
        float through = 1.;
        for (float i = 0.; i < 28.; i++) {
          if (i >= steps || through < .06) break;
          vec3 p = cameraPosition + way*(near + (i + jitter)*step_);
          float up, unused;
          float d = body(p, up);
          if (d <= .003) continue;
          float lit = clamp((d - body(p + moon*size.y*.7, unused))*1.8 + .25, 0., 1.);
          vec3 color = mix(vec3(.009,.012,.018), vec3(.11,.14,.19), lit);
          color += vec3(.025,.095,.002)*exp(-up*22.);
          float share = 1. - exp(-d*step_*size.z);
          sum += color*share*through;
          through *= 1. - share;
        }
        if (through > .995) discard;
        float alpha = 1. - through;
        gl_FragColor = vec4(sum/alpha, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #ifdef USE_FOG
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, .35);
        #endif
      }
    `,
  })
  const mesh = new T.Mesh(new T.CylinderGeometry(radius, radius, tall, 14), material)
  mesh.position.set(mouth.x + lean.x * tall * 0.4, mouth.y + tall / 2, mouth.z + lean.y * tall * 0.4)
  mesh.renderOrder = 510
  return mesh
}
