import * as T from 'three'
import type { Theme } from './theme.ts'
import { env } from './shading.ts'
import { sunOf, weatherAir } from './atmosphere.ts'
import { grade } from './optics.ts'

export function lighting(scene: T.Scene, theme: Theme, bounds: T.Box3, floor: number) {
  const { fog, sky, light, fx } = theme
  weatherAir(theme, floor)
  grade(theme.fx.streak)
  const toSun = sunOf(theme)
  env.sun.value.copy(toSun.light).normalize()
  env.sunColor.value.set(light.sun)
  env.rimSun.value = fx.rimSun ?? 0
  scene.background = new T.Color(fog.color)
  scene.fog = new T.FogExp2(fog.color, fog.density)
  scene.userData.far = fog.far
  const sunny = new T.DirectionalLight(light.sun, light.power)
  sunny.position.copy(env.sun.value)
  const hemi = new T.HemisphereLight(light.sky ?? light.sun, light.ground, light.ambient)
  const edge = new T.DirectionalLight(light.rim, 0.68)
  edge.position.set(-0.4, 0.32, 0.58)
  edge.name = 'Rim'
  sunny.name = 'Sun'
  const center = bounds.getCenter(new T.Vector3())
  sunny.target.position.set(center.x, 10, center.z)
  sunny.position.multiplyScalar(1470).add(sunny.target.position)
  sunny.castShadow = true
  sunny.shadow.autoUpdate = false
  sunny.shadow.needsUpdate = true
  // A wide filter softens the edges. The offsets keep it free of acne without
  // lifting shadows off the foot of what casts them.
  sunny.shadow.bias = -0.0002
  sunny.shadow.normalBias = 0.16
  sunny.shadow.radius = 3.2
  sunny.shadow.mapSize.set(2048, 2048)
  // One cached atlas covers the whole circuit and the scenery beside it.
  const span = bounds.getSize(new T.Vector3())
  const reach = Math.max(500, Math.hypot(span.x, span.z) * 0.5 + 190)
  Object.assign(sunny.shadow.camera, {
    left: -reach,
    right: reach,
    top: reach,
    bottom: -reach,
    near: 1,
    far: 3000,
  })
  sunny.shadow.camera.updateProjectionMatrix()
  scene.add(sunny, sunny.target, hemi, edge)
  scene.environmentIntensity = light.environment
  const material = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    fog: false,
    defines: {
      ...(sky.full && { FULL: '' }),
      // Further than the usual far plane, or the dome would hide what a longer one shows.
      ...(theme.farPlane && { DEEP: '' }),
    },
    uniforms: {
      zenith: { value: new T.Color(sky.zenith) },
      haze: { value: new T.Color(fog.color) },
      time: { value: 0 },
      // Kept for sky bodies that read it; `sunDir` is what places the disc.
      sunHeight: { value: sky.sunY },
      toSun: { value: toSun.disc },
      envHigh: env.high,
      mirrorSky: env.mirrorSky,
      scatter: { value: new T.Vector4() },
    },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        #ifdef DEEP
          gl_Position.z = gl_Position.w * .9999998;
        #else
          gl_Position.z = gl_Position.w * .99999;
        #endif
      }
    `,
    fragmentShader: `
      varying vec3 direction;
      uniform vec3 zenith;
      uniform vec3 haze;
      uniform float time;
      uniform float sunHeight;
      uniform vec3 toSun;
      uniform float envHigh, mirrorSky;
      uniform vec4 scatter;
      float hash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * .1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float noise(vec2 p) {
        vec2 f=fract(p);
        f=f*f*(3.-2.*f);
        vec2 c=floor(p);
        return mix(mix(hash(c),hash(c+vec2(1.,0.)),f.x),
            mix(hash(c+vec2(0.,1.)),hash(c+vec2(1.)),f.x),f.y);
      }
      float cloud(vec2 p) {
        mat2 spin=mat2(1.62,1.24,-1.24,1.62);
        float v=0.;
        float a=.53;
        for(int i=0;i<5;i++){
          v+=a*noise(p);
          p = spin*p+vec2(13.,11.);
          a*=.5;
        }
        return v;
      }
      vec3 stars(vec3 d){
        vec2 st = d.xz/(abs(d.y)+.58)*390. + step(d.y,0.)*91.;
        float star = pow(hash(floor(st)),70.)*(1.-smoothstep(.06,.43,length(fract(st)-.5)));
        return vec3(1.5,1.7,2.)*star;
      }
      // A lit sphere of angular radius R. Returns its coverage.
      float planet(vec3 d, vec3 c, float R, vec3 low, vec3 high, vec3 sun, inout vec3 sky){
        if(dot(d,c)<=0.) return 0.;
        vec3 off = d-c*dot(d,c);
        float e = length(off)/R;
        if(e>1.) return 0.;
        vec3 n = off/R - c*sqrt(max(0.,1.-e*e));
        float lit = max(0.,dot(n,normalize(sun+vec3(-.2,.3,1.3))))*.95+.05;
        float band = cloud(vec2(n.y*9.+noise(n.xz*3.)*1.4, n.x*1.6));
        sky = mix(low,high,smoothstep(.3,.68,band))*lit;
        return 1.;
      }
      void main(){
        vec3 d=normalize(direction);
        #ifdef FULL
          float h=abs(d.y);
        #else
          float h=max(0.,d.y);
        #endif
        vec3 sky=mix(haze,zenith,pow(smoothstep(0.,.74,h),.56));
        vec2 p=d.xz/(.12+h);
        float clouds=cloud(p*1.46 + time*.002);
        vec3 sunDir = normalize(toSun);
        float r=length(d-sunDir);
        ${sky.body}
        #ifndef FULL
          // The same glow toward the sun that the air near the ground has.
          vec3 lit = mix(haze, scatter.rgb, pow(max(0.,dot(d,sunDir)),5.)*scatter.w*envHigh);
          sky = mix(sky, lit, exp(-h*7.)*scatter.w*envHigh*.6);
          sky=mix(lit,sky,smoothstep(0.,.13,h));
        #endif
        gl_FragColor=vec4(sky*mirrorSky,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const glow = new T.Color(fx.air.scatter)
  material.uniforms.scatter.value.set(glow.r, glow.g, glow.b, fx.air.sun)
  const dome = new T.Mesh(new T.SphereGeometry(400, 36, 18), material)
  dome.frustumCulled = false
  dome.userData.unculled = 'surrounds every camera'
  dome.renderOrder = 500
  scene.userData.sky = material
  scene.add(dome)
  return material.uniforms.time
}
