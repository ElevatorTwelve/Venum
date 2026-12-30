/*
 * The shader every racer wears: a rim light that keeps it readable against dark worlds, and
 * wear driven by hull integrity. Uniforms are per ship, the program is shared by all of them.
 */
import * as T from 'three'
import { own } from './livery.ts'

/** Materials that are lights: no wear map, and their colour is what they emit. */
export const LAMPS = ['Ion', 'Hot', 'Light']

/** Each hull's mask texture, set by the loader: stripes (R), ink and chips (G), wear (B). */
export const skins: T.Texture[] = []

/** Water on the hulls: beads, and runs drawn back by the speed. The loader sets the map. */
export const hullWet = { map: { value: null as T.Texture | null }, time: { value: 0 } }

/** How much water and dust the hulls of the world in hand collect. See Theme.hull. */
export const hullAir = {
  wet: { value: 1 },
  dust: { value: 0 },
  color: { value: new T.Color() },
  /** Share of the hull under the neutral key of the low setting. 0 on the others. */
  low: { value: 0 },
  /** How far the colour of the lighting is taken out of the hull on High and Medium. */
  key: { value: 0 },
  /** Share of the world's direct sun the hulls take. */
  sun: { value: 1 },
  /** The most light a hull gives back, nothing for no limit. */
  shoulder: { value: 0 },
}

const water = `
  #include <clearcoat_normal_fragment_maps>
  #ifdef USE_CLEARCOAT
  {
    vec2 bead = texture2D(wetMap, hullAt.xz*3.3).xy*2.-1.;
    vec2 run = texture2D(wetMap, vec2(hullAt.x*4.6 + hullAt.y*2., hullAt.z*.45 - wetTime*2.6)).xy*2.-1.;
    vec3 tilt = (wetX*(bead.x + run.x*.8) + wetZ*bead.y*.6)*wetAmount;
    clearcoatNormal = normalize(clearcoatNormal + tilt*.4);
    normal = normalize(normal + tilt*.06);
  }
  #endif
`

// The hulls' own share of the sun, which three lists first of the directional lights.
const SUNLIGHT = 'getDirectionalLightInfo( directionalLight, directLight );'
const sunned = `${SUNLIGHT}
    #if ( UNROLLED_LOOP_INDEX == 0 )
      directLight.color *= hullSun;
    #endif`

export const damageOf = (integrity: number) => Math.max(0, Math.min(1, 1 - integrity / 100))

// The lighting's own colour, taken out at the same brightness: diffuse light falls back on the
// paint's colour, highlights and reflections on grey.
const neutral = `
  if(whiteKey>0.){
    vec3 lum=vec3(.21,.72,.07);
    float albedo=dot(diffuseColor.rgb,lum);
    if(albedo>1e-4){
      reflectedLight.directDiffuse=mix(reflectedLight.directDiffuse,diffuseColor.rgb*(dot(reflectedLight.directDiffuse,lum)/albedo),whiteKey);
      reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,diffuseColor.rgb*(dot(reflectedLight.indirectDiffuse,lum)/albedo),whiteKey);
    }
    reflectedLight.directSpecular=mix(reflectedLight.directSpecular,vec3(dot(reflectedLight.directSpecular,lum)),whiteKey);
    reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,vec3(dot(reflectedLight.indirectSpecular,lum)),whiteKey);
    #ifdef USE_CLEARCOAT
      clearcoatSpecularDirect=mix(clearcoatSpecularDirect,vec3(dot(clearcoatSpecularDirect,lum)),whiteKey);
      clearcoatSpecularIndirect=mix(clearcoatSpecularIndirect,vec3(dot(clearcoatSpecularIndirect,lum)),whiteKey);
    #endif
  }
`

// The hulls' maps carry rain drops of their own (tools/models/bake.py): small smooth beads, far
// glossier than the finish round them. On a dry world their gloss and relief are taken out again.
const dried = `
  #ifdef USE_ROUGHNESSMAP
  if(hullWetness<1.){
    // Over the pixel's footprint, from sharper levels than its own, where a drop is still a drop.
    vec2 along=dFdx(vRoughnessMapUv), down=dFdy(vRoughnessMapUv);
    vec2 reach=max(fwidth(vRoughnessMapUv), 2./vec2(textureSize(roughnessMap,0)));
    float glossiest=1.;
    for(int i=0;i<9;i++){
      vec2 way=vec2(float(i%3-1), float(i/3-1));
      glossiest=min(glossiest,textureGrad(roughnessMap,vRoughnessMapUv+way*reach,along*.25,down*.25).g);
    }
    // Glossier than the plate around it: a finish glossy all over, as carbon, is left alone.
    float around=textureLod(roughnessMap,vRoughnessMapUv,5.).g;
    bead=smoothstep(.06,.16,around-glossiest)*(1.-clamp(hullWetness,0.,1.));
    roughnessFactor=mix(roughnessFactor,roughness*.58,bead);
  }
  #endif
`

const noise = `
  uniform float damage, clock, matte, dust, lowKey, whiteKey, hullWetness, hullSun, hullShoulder;
  float bead=0.;
  uniform vec3 seed, rimColor, dustColor;
  float film=0.;
  float inked=0.;
  varying vec3 hullAt;
  float worn=0.;
  float hash3(vec3 p){
    p=fract(p*.3183099+.1);
    p*=17.;
    return fract(p.x*p.y*p.z*(p.x+p.y+p.z));
  }
  float noise3(vec3 x){
    vec3 i=floor(x), f=fract(x);
    f=f*f*(3.-2.*f);
    return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
`

// Soot starts on the nose, wing tips and tail, then spreads. Cracks open inside it.
const marks = `
  #include <color_fragment>
  float soot=0., scratch=0., crack=0.;
  if(damage>.001){
    // The first knocks have to read: extra cover between 100 and 60 integrity, none when nearly spent.
    float wear=damage+.14*smoothstep(0.,.3,damage)*(1.-smoothstep(.4,.8,damage));
    vec3 q=hullAt+seed;
    float prone=max(smoothstep(.8,1.8,abs(hullAt.x)),max(smoothstep(1.6,3.2,-hullAt.z),smoothstep(1.5,2.6,hullAt.z)*.8));
    float n=noise3(q*1.9)*.64+noise3(q*6.1)*.36;
    // Edges that were already rubbed go first.
    float edge=.72-wear*.39-prone*.13-worn*.1*wear;
    soot=smoothstep(edge,edge+.13,n)*min(1.,wear*3.);
    scratch=smoothstep(.8-wear*.14,.86-wear*.14,noise3(q*vec3(17.,17.,1.5)))*step(.42,noise3(q*1.4+7.));
    crack=(1.-smoothstep(.006,.024,abs(noise3(q*2.7+11.)-.5)))*smoothstep(.62,.84,damage)*smoothstep(edge-.16,edge+.06,n);
    // A grey film of grime takes the life out of the paint well before soot covers it.
    float luma=dot(diffuseColor.rgb,vec3(.21,.72,.07));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(luma*.62)+vec3(.05,.042,.032),.7*smoothstep(0.,.6,wear));
    diffuseColor.rgb*=1.-.42*wear;
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.3,.28,.25),scratch*.8);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.014,.011,.009),soot*.93);
  }
  if(dust>0.){
    film=dust*(.35+.65*noise3(hullAt*2.3+seed))*smoothstep(-.4,.7,hullAt.y);
    diffuseColor.rgb=mix(diffuseColor.rgb,dustColor,film);
  }
`

export type ShipUniforms = {
  damage: T.IUniform<number>
  clock: T.IUniform<number>
  seed: T.IUniform<T.Vector3>
  rimColor: T.IUniform<T.Color>
  numberMap: T.IUniform<T.Texture | null>
  /**
   * A key and a fill of this ship's own, for a rival lit beside the player (world.ts): their
   * ways in the world, their light, and the key's highlight limit or -1.
   */
  rig?: { way: T.IUniform<T.Vector3[]>; light: T.IUniform<T.Color[]>; gloss: T.IUniform<number> }
}

// The two lamps of `ShipUniforms.rig`, shaded as lamps of the grid are.
const rigged = `
  #include <lights_fragment_maps>
  #if defined( RE_Direct )
  for(int i=0;i<2;i++){
    if(rigLight[i].r+rigLight[i].g+rigLight[i].b<=0.) continue;
    IncidentLight lent;
    lent.direction=normalize(mat3(viewMatrix)*rigWay[i]);
    lent.color=rigLight[i];
    lent.visible=true;
    vec3 glossBefore=reflectedLight.directSpecular;
    #ifdef USE_CLEARCOAT
      vec3 coatBefore=clearcoatSpecularDirect;
    #endif
    RE_Direct(lent,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
    if(i==0 && rigGloss>=0.){
      reflectedLight.directSpecular=min(reflectedLight.directSpecular,glossBefore+rigGloss);
      #ifdef USE_CLEARCOAT
        clearcoatSpecularDirect=min(clearcoatSpecularDirect,coatBefore+rigGloss);
      #endif
    }
  }
  #endif
`

/** A place on a hull that takes the pilot's number, in the model's own space. */
export type Mark = { at: number[]; right: number[]; up: number[]; size: number[]; swap: boolean }
const MARKS = 8

// The number, drawn onto whichever of the hull's decals the part belongs to.
const numbers = `
  uniform sampler2D numberMap;
  uniform vec3 markAt[${MARKS}], markRight[${MARKS}], markUp[${MARKS}];
  uniform vec3 markSize[${MARKS}]; // width, height, swaps the paints rather than inking
  uniform int markCount;
  varying vec3 hullNormal;
  varying float hullZone;
  vec2 printed(){
    int zone = int(hullZone + .5);
    for (int i = 0; i < ${MARKS}; i++) {
      if (i >= markCount || zone == 0) break;
      if (((zone >> i) & 1) == 0) continue;
      vec3 rel = hullAt - markAt[i], out_ = cross(markRight[i], markUp[i]);
      vec2 uv = vec2(dot(rel, markRight[i]), dot(rel, markUp[i]))/markSize[i].xy + .5;
      if (any(greaterThan(abs(uv - .5), vec2(.5))) || dot(normalize(hullNormal), out_) < .3 || abs(dot(rel, out_)) > .3) continue;
      vec2 dx = vec2(dot(dFdx(hullAt), markRight[i]), dot(dFdx(hullAt), markUp[i]))/markSize[i].xy;
      vec2 dy = vec2(dot(dFdy(hullAt), markRight[i]), dot(dFdy(hullAt), markUp[i]))/markSize[i].xy;
      float ink_ = textureGrad(numberMap, uv, dx, dy).r;
      return markSize[i].z > .5 ? vec2(ink_, 0.) : vec2(0., ink_);
    }
    return vec2(0.);
  }
`


// Markings from the hull's mask, laid over the part's own colour before wear.
const paint = `
  #include <map_fragment>
  {
    vec3 mask=texture2D(maskMap,vMapUv).rgb;
    worn=mask.b;
    vec2 number_=printed();
    inked=number_.y;
    mask.rg=max(mask.rg,number_);
    diffuseColor.rgb=mix(diffuse,stripe,mask.r)*sampledDiffuseColor.rgb;
    // Dark print on light paint, light print on dark.
    vec3 ink=dot(mix(diffuse,stripe,mask.r),vec3(.21,.72,.07))<.06 ? vec3(.15,.16,.18) : vec3(.008,.011,.016);
    diffuseColor.rgb=mix(diffuseColor.rgb,ink,mask.g);
  }
`

export function patch(material: T.MeshStandardMaterial, uniforms: ShipUniforms) {
  const skin = material.userData.skin as number | undefined
  const stripe = material.userData.stripe as number | undefined
  const mask = skin === undefined ? undefined : skins[skin]
  const matte = { value: (material.userData.matte as number) || 0 }
  const places = (material.userData.marks as Mark[] | undefined) ?? []
  const each = (pick: (m: Mark) => number[]) => ({
    value: Array.from({ length: MARKS }, (_, i) => new T.Vector3().fromArray(places[i] ? pick(places[i]) : [0, 1, 0])),
  })
  const wet = !!hullWet.map.value && (material as T.MeshPhysicalMaterial).isMeshPhysicalMaterial === true
  const { rig, ...own_ } = uniforms
  material.onBeforeCompile = shader => {
    if (rig) {
      Object.assign(shader.uniforms, { rigWay: rig.way, rigLight: rig.light, rigGloss: rig.gloss })
      shader.fragmentShader =
        'uniform vec3 rigWay[2], rigLight[2];\nuniform float rigGloss;\n' +
        shader.fragmentShader.replace('#include <lights_fragment_maps>', rigged)
    }
    Object.assign(shader.uniforms, own_, {
      matte,
      dust: hullAir.dust,
      dustColor: hullAir.color,
      lowKey: hullAir.low,
      whiteKey: hullAir.key,
      hullSun: hullAir.sun,
      hullShoulder: hullAir.shoulder,
      hullWetness: hullAir.wet,
    })
    if (wet) {
      Object.assign(shader.uniforms, { wetMap: hullWet.map, wetTime: hullWet.time, wetAmount: hullAir.wet })
      shader.vertexShader =
        'varying vec3 wetX, wetZ;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nwetX=normalize(normalMatrix*vec3(1.,0.,0.));\nwetZ=normalize(normalMatrix*vec3(0.,0.,1.));',
        )
      shader.fragmentShader =
        'uniform sampler2D wetMap;\nuniform float wetTime, wetAmount;\nvarying vec3 wetX, wetZ;\n' +
        shader.fragmentShader.replace('#include <clearcoat_normal_fragment_maps>', water)
    }
    shader.vertexShader =
      'varying vec3 hullAt;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nhullAt=position;')
    if (mask) {
      // A part with no partner keeps its own colour under the stripes.
      shader.uniforms.maskMap = { value: mask }
      shader.uniforms.stripe = { value: new T.Color(stripe ?? material.color.getHex()) }
      Object.assign(shader.uniforms, {
        markCount: { value: Math.min(MARKS, places.length) },
        markAt: each(m => m.at),
        markRight: each(m => new T.Vector3().fromArray(m.right).normalize().toArray()),
        markUp: each(m => new T.Vector3().fromArray(m.up).normalize().toArray()),
        markSize: each(m => [m.size[0], m.size[1], Number(m.swap)]),
      })
      shader.vertexShader =
        'attribute float _zone;\nvarying vec3 hullNormal;\nvarying float hullZone;\n' +
        shader.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nhullNormal=normal;\nhullZone=_zone;')
      // After the noise and its hullAt, which every chunk below shares.
      shader.fragmentShader =
        'uniform sampler2D maskMap;\nuniform vec3 stripe;\n' +
        shader.fragmentShader
          .replace('#include <map_fragment>', paint)
          .replace('void main() {', numbers + '\nvoid main() {')
    }
    // SHIP_HULL: lamps held for the ships alone light these and nothing else (lights.ts).
    shader.fragmentShader =
      '#define SHIP_HULL\n' +
      noise +
      shader.fragmentShader
        // Read here, not at load: the cascades have written their own line into the chunk.
        .replace('#include <lights_fragment_begin>', T.ShaderChunk.lights_fragment_begin.replace(SUNLIGHT, sunned))
        .replace('#include <color_fragment>', marks)
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          ${dried}
          roughnessFactor=mix(roughnessFactor,1.,clamp(damage*.75+soot+scratch*damage+film*.6,0.,1.));`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          if(bead>0.) normal=normalize(mix(normal,nonPerturbedNormal,bead));`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
          metalnessFactor*=(1.-.8*soot)*(1.-.6*damage);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance=totalEmissiveRadiance*(1.-.85*soot)
            + crack*vec3(3.6,.85,.1)*(.75+.25*sin(clock*9.+hullAt.z*5.));`,
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
          #ifdef USE_CLEARCOAT
            material.clearcoat*=1.-clamp(damage+soot+film,0.,1.);
          #endif`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          float dull=max(matte,min(.96,damage*1.6));
          reflectedLight.directSpecular*=1.-dull;
          reflectedLight.indirectSpecular*=1.-dull;
          // The number's dark print lies flat: a lamp's highlight would burn it out to white.
          reflectedLight.directSpecular*=1.-.9*inked;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularDirect*=1.-.9*inked;
          #endif
          ${neutral}`,
        )
        .replace(
          '#include <opaque_fragment>',
          `float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
          // Low has none of the hero's lamps and a world's sun may be any colour: a plain white
          // key from high behind the camera keeps the paint true.
          if(lowKey>0.){
            float facing=.5+.5*clamp(dot(normal,normalize(vec3(-.35,.75,.55))),0.,1.);
            outgoingLight=mix(outgoingLight,diffuseColor.rgb*facing*.95+totalEmissiveRadiance,lowKey);
          }
          // Held back on matte black, which a tinted rim would turn brown.
          outgoingLight+=mix(rimColor,vec3(dot(rimColor,vec3(.21,.72,.07))),whiteKey)*pow(grazing,4.)*(1.-.75*soot)*(1.-.72*matte)*(1.-.7*lowKey);
          // What is brighter than the shoulder rolls off under it, at the same hue. Lights of
          // the ship's own stay as they are.
          if(hullShoulder>0.){
            vec3 lit=outgoingLight-totalEmissiveRadiance;
            float y=dot(lit,vec3(.21,.72,.07)), knee=.65*hullShoulder, room=hullShoulder-knee;
            if(y>knee) outgoingLight=totalEmissiveRadiance+lit*((knee+room*(1.-exp((knee-y)/room)))/y);
          }
          #include <opaque_fragment>`,
        )
  }
  material.customProgramCacheKey = () => (mask ? 'ship painted' : 'ship') + (wet ? ' wet' : '') + (rig ? ' rig' : '')
}

/** Gives one ship its own materials and drives their wear. */
export class ShipSkin {
  uniforms: ShipUniforms

  /** `strength` of the rim light, which dark worlds turn up. `rig` gives the hull two lamps of its own. */
  constructor(body: T.Object3D, id: number, rim: T.ColorRepresentation = 0x77c5ff, strength = 0.55, number?: T.Texture, rig = false) {
    this.uniforms = {
      damage: { value: 0 },
      clock: { value: 0 },
      // Stable for a ship, different between ships.
      seed: { value: new T.Vector3(id * 7.31, id * 3.17 + 1.3, id * 5.53) },
      rimColor: { value: new T.Color(rim).multiplyScalar(strength) },
      numberMap: { value: number ?? null },
    }
    if (rig)
      this.uniforms.rig = {
        way: { value: [new T.Vector3(0, 1, 0), new T.Vector3(0, 1, 0)] },
        light: { value: [new T.Color(0), new T.Color(0)] },
        gloss: { value: -1 },
      }
    body.traverse(o => {
      if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial) patch(own(o), this.uniforms)
    })
  }

  update(integrity: number, time: number) {
    this.uniforms.damage.value = damageOf(integrity)
    this.uniforms.clock.value = time
  }
}
