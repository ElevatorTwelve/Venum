/*
 * The interface between the shared engine and a world. Everything specific to one circuit is a
 * WorldModule in worlds/<key>/, listed in worlds/index.ts. See docs/WORLD_BIBLE.md.
 */
import type * as T from 'three'
import type { Obstacle, Placed, Track } from '../../race/track.ts'
import type { TierName } from '../tiers.ts'
import type { Assets } from '../assets.ts'
import type { Random } from '../rock.ts'
import type { Clearance, Mouth } from '../layout.ts'
import type { Imposters } from '../imposter.ts'
import type { LightGrid } from '../lights.ts'
import type { Pack } from '../packs.ts'
import type { MediumSpec } from '../medium.ts'
import type { Shot } from './shots.ts'

export type WeatherKind = 'rain' | 'snow' | 'embers' | 'dust' | 'spores' | 'none'
export type Ground =
  | {
      kind: 'basin'
      pattern: 'streak' | 'ripple' | 'crack'
      color: number
      roughness: number
      metalness: number
      bump: number
      repeat: number
      /** Colour of light welling up through the cracks. */
      glow?: number
    }
  | { kind: 'sea' | 'clouds'; deep: number; light: number; depth: number }
  | { kind: 'none' }
/** The look of the post chain on the high setting. */
export type PostLook = {
  exposure: number
  /** Share of the frame replaced by its own glow. */
  bloom: number
  /** Strength of the ambient occlusion. */
  occlusion: number
  /** Seconds the shutter stays open, for motion blur. */
  shutter: number
  /** Strength of the sun's beams through the near air. */
  shaft: number
  /**
   * Metres from the lens over which the beams are gathered, 105 unless set. The samples spread
   * over it, so it costs nothing; only the far shadow cascade shades them, and air past its box
   * counts as lit.
   */
  shaftReach?: number
  /** Glow of the lamps in the air, the density of the air they hang in, and how it drifts. */
  glow: number
  haze: number
  drift: number
  /** Strength of the light the lamps throw on surfaces. */
  lamps: number
  lift: [number, number, number]
  gamma: [number, number, number]
  gain: [number, number, number]
  /** Colour added to the shadows. */
  shade: [number, number, number]
  saturation: number
  contrast: number
  vignette: number
  grain: number
  /** Average brightness the eye adapts toward. */
  key: number
  /**
   * Heat shimmer over the distance and the air above a hot surface, never over a ship. High and
   * Medium only, and off with "reduce motion". Off unless set.
   */
  heat?: {
    /** The largest shift of the picture, as a share of the frame's height: 0.002 to 0.008. */
    strength: number
    /** Metres above `floor` over which the shimmer falls to a third. */
    height: number
    /** How fast the cells rise. 1 is a gentle boil. */
    speed: number
    /** World height of the hot surface. The deck under the player unless set. */
    floor?: number
  }
}

export type Theme = {
  /** `far` is the cull distance, for worlds too clear to derive one from density. */
  fog: { color: number; density: number; far?: number }
  /** `full` draws the sky below the horizon too, for worlds without ground. */
  sky: {
    zenith: number
    /** Height of the sun's disc, as rise per unit toward -Z. `body` reads it as `sunHeight`. */
    sunY: number
    full?: boolean
    body: string
    /**
     * Where the sun stands, for the disc (`sunDir` in `body`), the air's glow, the shadow light
     * and its cascades and beams, all at once. A vector [x, y, z] toward it, or radians:
     * `azimuth` from -Z toward +X, and `elevation` above the horizon. Without `elevation` only
     * the heading turns: the disc keeps `sunY` and the light `light.height`. Unless set, the
     * disc is at [0.63, sunY, -1] and the light at [0.68, light.height, -1].
     */
    sun?: [number, number, number] | { azimuth: number; elevation?: number }
  }
  light: {
    sun: number
    /** Sky colour of the hemisphere light, for shadows of another temperature. `sun` unless set. */
    sky?: number
    power: number
    /**
     * Share of the rim light the road deck takes: the light casts no shadow and can lay pale
     * patches on a smooth deck. 0 keeps it off; 1 unless set.
     */
    rimDeck?: number
    /** Elevation of the shadow-casting light. */
    height: number
    ground: number
    ambient: number
    rim: number
    environment: number
    /** Ambient and sun tint of the per-vertex lighting on Low. */
    low: [[number, number, number], [number, number, number]]
    /**
     * Sunlight within reach of the shadow cascades (105 m), High only. Without it, materials
     * built before the first cascade is drawn (most of a world's) read as shaded there, which
     * every world made before this switch was tuned around. Set, they take the sun and cast and
     * receive its near shadows; a world's `sunlit()` patch is then not needed. Off unless set.
     */
    nearSun?: boolean
    /**
     * Low draws no shadows. Set, its scenery reads the cached sun atlas, one tap a pixel, and
     * where the sun does not reach keeps this share of its light, per channel, in linear light: [.2, .25, .4].
     * The atlas is drawn once and held in memory. The road and the ships stay as they are.
     */
    lowShadows?: [number, number, number]
    /**
     * Low has no grade to lift its blacks. Set, pure black becomes this colour on the Low frame
     * (white stays white, mid tones move less), e.g. 0x0a0c12. Off unless set.
     */
    lowLift?: number
  }
  road: {
    color: string
    wall: string
    roughness: number
    metalness: number
    mirror: number
    /**
     * The sheen beside the barriers on Low, on the baked wet deck. Harbor's red unless set; 0 is
     * none.
     */
    gutter?: number
    /**
     * A glossy deck mirrors the surroundings captured at the start line (`probe`) wherever the
     * planar mirror fades, far off and on twisting stretches, and near structures then show there
     * as dark blocks. This is the least roughness, 0 to 1, at which the deck reads them: 0.5 loses
     * the blocks and keeps a soft sheen. Lamps, sun and the planar mirror are not blurred. Off
     * unless set.
     */
    probeBlur?: number
    /** The shape of what the road mirrors. All 1, and a wet film, unless set. */
    streak?: {
      /** A polished dry deck: no puddles, no darkening, no torn film. `mirror` and `strength` set its gloss. */
      dry?: boolean
      /** Of the streak along the eye's line, and across it. */
      length?: number
      width?: number
      /** Above 1 keeps the image crisper, below softer. */
      sharpness?: number
      strength?: number
    }
  }
  accent: { ribbon: number; edge: number; slick: number }
  weather: { kind: WeatherKind; color: number; opacity: number; count: number }
  ground: Ground
  /** `lift` is how quickly the pale top colour takes over a rock face. */
  rock: { bottom: number; top: number; lift: number; snow: boolean; tint: number }
  /** Whether roads stand on piers. */
  supports: boolean
  gates: number
  /** Covered sections as [from, to, roofed], in lap fractions. */
  galleries: [number, number, boolean][]
  signs: number
  /** Fixed scenery extents [x0, x1, z0, z1]. Otherwise they follow the track. */
  area?: [number, number, number, number]
  fx: Effects
  post: PostLook
  /**
   * The far plane in metres, where the world's scenery stands beyond the race camera's 1740 (the
   * cinematic's 3200): up to 8000. Only further, never nearer. Depth precision is set by the near
   * plane and hardly changes. Batched scenery is still culled at `fog.far`, or where the fog
   * hides it: raise `fog.far` too, and keep the density low enough to see that far.
   */
  farPlane?: number
  /** Low banks of mist on the deck, lit toward `toward`. Nothing drifts without it. */
  mist?: { density: number; color: [number, number, number]; lit: [number, number, number]; toward: [number, number, number] }
  /**
   * The player's own lighting, as colour and power. The default suits a cold night. `keyAt` is
   * where the key hangs, in the ship's frame: [right, up, back] metres, [-3.6, 4.4, -2.8].
   */
  hero?: Partial<Hero> & {
    keyAt?: [number, number, number]
    /** The bounce lamp lights hulls only, never the road or the scenery. Off unless set. */
    bounceShipOnly?: boolean
    /**
     * Share of the four lamps' power, 0.15 to 1, so that the hull is no brighter than its scene
     * warrants. 1 unless set; measured by tools/shiplight.mjs.
     */
    lift?: number
    /** `lift` for the opening cinematic, handing over to it as the camera arrives. `lift` unless set. */
    cine?: number
    /**
     * 0 to 0.5: how far the key and the fill take the colour of `light.sun`, at the same
     * brightness. 0 unless set.
     */
    tint?: number
    /**
     * 0 to 1: the share of the key and fill lent to rivals close by, on the grid and in the
     * cinematic only. 0 unless set.
     */
    rivals?: number
  }
  /**
   * Restraint on the hero's key lamp, which else lights the road ahead too and can burn out the
   * white of the number. Off unless set.
   */
  heroKey?: {
    /** It lights hulls only, never the road or the scenery. */
    shipOnly?: boolean
    /** The brightest its highlight may be on a hull, linear radiance per channel: 0.2 to 1. */
    specular?: number
  }
  /** What the hulls collect. Unset, they run with water: `{ wet: 1 }`. */
  hull?: {
    /** Strength of the beads and runs, 0 for a dry world. */
    wet?: number
    /** A frozen world: a pale rime this thick (0 to 1) in place of water. */
    frost?: number
    /** Water beads on the lens where the medium has `falling`. Unless set, only on wet hulls. */
    lens?: boolean
    /**
     * On High and Medium, 0 to 1: how far the colour of the lighting is taken out of the hull,
     * at the same brightness, so that white stays white under a coloured sun. 0 unless set.
     */
    key?: number
    /**
     * On High and Medium, 0 to 1: the share of the world's direct sun the hulls take, for a world
     * where a white hull in hard sun over black space reads as a cut-out. 1 unless set.
     */
    sun?: number
    /**
     * On High and Medium, the most light a hull gives back, linear before exposure: what is
     * brighter rolls off under it, so that white paint under lamp and sun together keeps its
     * form. No limit unless set.
     */
    shoulder?: number
    /** A dry film, thickest on what faces up, which also dulls the clearcoat. `amount` 0 to 1. */
    dust?: { color: number; amount: number }
    /**
     * On Low, the share of the hull lit by a neutral key of its own instead of the world's sun,
     * sky and surroundings, so that white stays white. 0.3 unless set.
     */
    low?: number
  }
  /** The lit chevron panels of module barriers, and their lamps. */
  chevrons?: Chevrons
}

export type Chevrons = {
  /** One module in so many is lit: [on straights, round the outside of a bend]. [3, 2]. */
  every?: [number, number]
  /** In place of `every`, choose each module: `turn` is the bend ahead, `index` counts them. */
  lit?: (module: {
    d: number
    side: -1 | 1
    turn: number
    index: number
    /** -1 the main line, otherwise an index into `track.branches`; `d` and `index` are its own. */
    branch: number
  }) => boolean
  /** Of the lamp before each lit panel: power (12), reach in metres (11). */
  power?: number
  reach?: number
  /** Cosine of the half angle of its hood: 0.05 is wide, 0.7 a tight pool with a soft rim. */
  edge?: number
}

/** Lamps held on the player's ship: the key high on the sky side, the road's bounce, a fill and the headlight. */
export type Hero = Record<'key' | 'bounce' | 'fill' | 'head', [number, number]>

/** Surface and air treatment. Everything but `fill` shows only on the higher settings. */
export type Effects = {
  /** Light on road surfaces that face away from the sun, as on loops and rolls. */
  fill: { color: number; strength: number }
  /** Noise across the deck: patchiness, dirt beside the rails and rubbed streaks. */
  road: { grain: number; grime: number; wear: number }
  /** Share of the deck under puddles, where the road has a mirror. */
  wet: number
  /**
   * `ground` thickens the fog below, fading over `fall` metres. `scatter` tints it toward
   * the sun with strength `sun` and tightness `focus`. `banks` drift and carry `glow`.
   */
  air: {
    ground: number
    fall: number
    banks: number
    scatter: number
    sun: number
    focus: number
    glow: number
  }
  /** Moving water light on rock, piers and growths. `edge` puts it on the road borders. */
  caustic: { color: number; strength: number; reach: number; edge: number }
  /** Pools on the ground. `under` also lights the dry surface from beneath. */
  liquid: { color: number; glow: number; amount: number; under: number }
  /** Light through ice, crystal and growths. `glow` is what shines from nearby. */
  sss: { color: number; glow: number; strength: number }
  /** Strength of the fresnel rim, in the colour of light.rim. */
  rim: number
  /**
   * 0 to 1: how far that rim keeps to the side facing the key light. 0 unless set, which rims
   * every silhouette alike.
   */
  rimSun?: number
  /** Anamorphic streak through the brightest lights. */
  streak: { color: number; strength: number }
}

/** What `scenery` composes with. The sky, the sun and the fog are already in place. */
export type SceneContext = {
  scene: T.Scene
  track: Track
  assets: Assets
  theme: Theme
  random: Random
  /** Ground positions that are clear of every road. */
  sites: T.Vector3[]
  level: number
  center: T.Vector3
  /** Distance of the horizon ring from the centre. */
  radius: number
  clear: Clearance
  /** Present when far rocks are to be drawn as quads. */
  imposters?: Imposters
  /** Where fixed lamps are listed. */
  lamps?: LightGrid
}

/** What a track's furniture is built with. */
export type Build = {
  scene: T.Scene
  track: Track
  assets: Assets
  theme: Theme
  clear: Clearance
  /** Where forks pass through the main rails. */
  openings: Mouth[]
  /**
   * `name` is the tier the world was loaded for. `live` is that of the frame, 0 Low, 1 Medium,
   * 2 High, as a uniform for shaders: `Auto` steps down in mid-race without rebuilding.
   */
  tier: { name: TierName; live: T.IUniform<number> }
}

/**
 * Every material of the engine's markings. `boost` parts stand before a gap that needs speed,
 * `free` ones before one that does not; `alt`, `cushion` and `gore` mark forks.
 */
export type MarkingPart =
  | 'steel'
  | 'hazard'
  | 'warn'
  | 'caution'
  | 'free'
  | 'chevron-boost'
  | 'chevron-free'
  | 'banner-boost'
  | 'alt'
  | 'cushion'
  | 'gore'
  | 'arrow'
  | 'sign-arrow'
  | 'banner-alt'
  | 'repair-cross'
  | 'repair-curtain'
  | 'repair-edge'
  | 'repair-mote'

/** Colours of the jumps, forks and repair zones. Each left out keeps the engine's own. */
export type Markings = {
  /** Gantries and posts. */
  steel?: number
  /** A hard gap's lip, posts and bars, and the second colour that alternates with it. */
  warn?: number
  caution?: number
  /** The lip, posts and chevrons of a gap any speed clears. */
  free?: number
  /** The run-up chevrons and the BOOST board before a hard gap. */
  boost?: number
  /** Fork arrows, boards and lettering. */
  alt?: number
  /** The dashed paint along a fork. */
  gore?: number
  /** Light stripes on a hard lip and on the cushion at a divider. */
  hazard?: number
  /**
   * Both ends of a jump. `color` of the hazard slab's stripes (else `hazard`) and its
   * `brightness` (1.5); `depth` (1.7) and `height` (0.34) of the slab; `bar` scales the lit bars
   * along the edge, 0 removing them. Keep a hard gap readable from 70 m.
   *
   * With a `modules.lip` of the world's own, the slab, its posts and the bars are all left to the
   * module; `withModule` draws the lit bars (at `bar`) along it too: one 0.2 m above the deck,
   * 0.12 m to the solid side of the break, one 1.55 m under it.
   */
  lip?: {
    color?: number
    brightness?: number
    depth?: number
    height?: number
    bar?: number
    withModule?: boolean
  }
  /** The BOOST gantry: `shown` false drops it, `back` metres before the lip (46), board `brightness` (1.9). */
  gantry?: { shown?: boolean; back?: number; brightness?: number }
  /** Metres before the lip over which the run-up chevrons fade out. 0, none. */
  chevronFade?: number
  /** A repair zone's crosses, borders, curtains and motes. */
  repair?: number
  /**
   * The world's own structures, by module name, in place of the engine's boxes. The engine still
   * hangs its boards and arrows on them, in the colours above.
   *
   * `boostGantry` and `altGantry`: deck-centre pivot, spanning the road with posts at |x| = 13.3
   * (stretched across to fit narrower and wider roads), face +Z toward the ships; the board hangs
   * at y = 8.6 (boost) or 8.9 (alt), z = 0.3. `board`: post for the two arrow boards of a fork,
   * pivot at deck height, the 5.6 x 1.9 arrow plane at y = 3.6, z = 0.14. `lip`: both ends of a
   * jump, pivot on the break at road height, the solid side toward +Z, 26.6 wide (stretched).
   */
  modules?: Partial<Record<'boostGantry' | 'altGantry' | 'board' | 'lip', string>>
  /**
   * Last say over any marking material, after the colours: change it in place, or return another
   * in its place. 'warn', 'caution' have their colour written every frame.
   */
  material?: (material: T.Material, part: MarkingPart, build: Build) => T.Material | void
}

/** A world's own obstacle: the name of a module, or a builder that fills `group`. */
export type ObstacleLook = string | ((group: T.Group, obstacle: Placed<Obstacle>, build: Build) => void)

/** What the engine adds to an obstacle of one kind, so that it reads against its surroundings. */
export type ObstacleMarks = {
  /** The blinking beacons and their halos. Engine models of pylons and drones have them. */
  beacon?: boolean
  /** The hazard band or lit collars. Engine models have them; a world's own gets one if true. */
  collar?: boolean
  /** A lit outline of this colour round the whole silhouette, to lift it off rock or cliff. */
  outline?: number
  /** Colour of the warning ring on the deck. */
  ring?: number
}

/**
 * How a world dresses the shared track: deck, rails, gates, covered stretches, pads and the
 * things lying on the road. Each part left out keeps the engine's procedural default.
 * Every callback is handed the `Build`, and with it the quality tier.
 */
export type TrackSkin = {
  /** Change the deck's material before the engine patches it. Returns the wet deck's maps, if any. */
  road?: (material: T.MeshStandardMaterial, build: Build) => { grime: T.Texture; droplets: T.Texture } | void
  /**
   * The wall below the deck's edge where the rails are modules of the world's own, placed by
   * `furniture`. Without it the engine sweeps its own walls, light strips and posts. Without
   * `cap`, the deck's edge caps and underside wear this material too (not on Harbor).
   */
  skirt?: (build: Build) => T.MeshStandardMaterial
  /** Gates, galleries, barriers and piers. The default hangs the procedural galleries. */
  furniture?: (build: Build) => void
  /** Show the underside of the deck on a circuit whose road can be seen from below. */
  underside?: boolean
  /** Procedural gantries with their banners, `theme.gates` of them. On unless set false. */
  gantries?: boolean
  pads?: {
    /** Brightness of the boost and nova decals (2.3) and of the nova cell's ring (3.2). */
    decal?: number
    ring?: number
    /** Width and height of the glow of a nova cell, [6, 5]. */
    flare?: [number, number]
    /** Share of the decal's brightness left within 12 m of the lens, back to full by 40 m. 1. */
    near?: number
    /** 'outline' draws a boost or nova pad as a thin frame with one mark, without its dark plate. */
    style?: 'outline'
    /** False leaves pads and pickups out of the opening cinematic. */
    cinematic?: boolean
    /**
     * A colour in place of each kind's own: boost decals; nova decals, cell and glow; the ring
     * under a power pad; the ring and glow of a credit coin.
     */
    tint?: Partial<Record<'boost' | 'nova' | 'power' | 'credit', number>>
    /**
     * The badge that floats over a power pad (`tint.power` colours only the ring under it).
     * `color` draws every kind's badge in one colour, their marks still telling them apart;
     * `scale` sizes it (1 is 2.7 m across), and a larger one is raised to clear the deck.
     */
    pickup?: { color?: number; scale?: number }
  }
  /**
   * The world's own obstacles by kind ('pylon', 'rock', 'drone', 'barrier'; 'other' catches the
   * rest), built to a collision radius of 1 m, foot at the origin, facing +Z. The engine scales
   * them by the radius times 1.08, adds the warning ring and moves them. A drone's first child
   * spins. Keep the half width within 15 % of 1 m: the test warns otherwise.
   */
  obstacles?: Partial<Record<string, ObstacleLook>>
  /** By kind, as above; works on the engine's models and the world's own. */
  obstacleMarks?: Partial<Record<string, ObstacleMarks>>
  markings?: Markings
  slick?: {
    /** Keep the lit border round a slick on a road with a mirror, where it is left off. */
    border?: boolean
    /** The sheet lying on the road: change its colour, maps or shader. Called once. */
    material?: (material: T.MeshStandardMaterial, build: Build) => void
  }
  /**
   * The material of the deck's underside and of the caps along its edges, named DECK_CAP
   * (skins.ts). Called once, after the engine's own treatment.
   */
  cap?: (material: T.MeshStandardMaterial, build: Build) => void
  /** Brightness of the fork, jump and obstacle markings and pickups, 1 as built. */
  dim?: number
}

/** What a world's textures are to be loaded with: `limit` is the tier's widest, `core` the shared chunk. */
export type Quality = { anisotropy: number; limit: number; core: Pack }

/** What WorldModule.flash fills in. All start each frame at no light. */
export type Flash = {
  /** Intensity added to the rim light; up to 1 it also turns that light toward `color` and `from`. */
  power: number
  color: T.Color
  /** Toward the flash, from the world. */
  from: T.Vector3
  /** Share added to the sky's light, the surroundings, the air's scatter and Low's stand-ins. */
  ambient: number
}

/*
 * Clearance: nothing that `scenery` builds may stand over the deck between 0.3 and 6 m
 * (tests/clearance.test.mjs). A mesh that is meant to, the roof of a cave say, sets
 * `mesh.userData.cover = true`.
 */
export type WorldModule = {
  /** Route.world. */
  key: string
  theme: Theme
  /** The opening cinematic: 3 to 5 shots of 3 to 5 s, 15 s in all at most. */
  shots: Shot[]
  /** Worst draw calls of a frame on High and Low, and the video memory its own textures may take on High. */
  budget: { high: number; low: number; textureMB: number }
  /**
   * Read the world's own models from data/world-<key>.js and dress them. Each Object3D is found
   * by name with assets.model(). Geometry, materials and textures made here are released with
   * the world.
   */
  models?: (pack: Pack, quality: Quality) => Promise<T.Object3D[]>
  /** How the free ground sites are scattered for `scenery`. */
  sites?: { spacing: number; clear: number; share: number }
  scenery: (context: SceneContext) => void
  track?: TrackSkin
  /** The fixed lamps of the course. The default lights the rail strips, galleries, pads and gates. */
  lamps?: (grid: LightGrid, track: Track, theme: Theme) => void
  /** What the ships throw up, and what falls, on the higher settings. */
  medium?: MediumSpec
  /**
   * Lightning, or any sudden light over the whole world. Called once a frame with the world's
   * clock in seconds and the eye's place; leave `out` alone for none. No new light or shadow.
   * "Reduce motion" keeps a quarter of it and fades it slowly. Off unless set.
   */
  flash?: (time: number, eye: T.Vector3, out: Flash) => void
  /**
   * How much air hangs where the eye is, 0 to 1, for a space world with pressurised halls: `d` is
   * the lap distance of the road nearest the eye. It scales `post.shaft`, `post.glow`,
   * `post.haze`, `theme.mist` and `theme.fx.air`'s ground, banks, scatter and glow, for the whole
   * frame, so ramp it over a few tens of metres. The plain fog stays. 1 unless set.
   */
  air?: (d: number, eye: T.Vector3) => number
  /** Capture the surroundings from the start line, for what metal and wet surfaces reflect. */
  probe?: boolean
  /** Paints kept for the player on this course: a rival in one of them, or in the player's own, wears `swap`. */
  reserved?: { paints: number[]; swap: number }
}
