# World bible

How to bring one world up to the approved baseline, Neon Harbor, in one sitting. Read all of it
before you touch a file.

## 1. Taste

One subject, one light, one accent.

1. **Darkness is the canvas.** Most of the frame is quiet mass in one dark hue. Light has to earn
   its place by describing the ship, the road or the distance. If a glow has no source, delete it.
2. **The ship is the sharpest, cleanest, most contrasted thing in frame.** Everything else gives way
   to it through mist, streak or shadow. Judge every change from the chase camera first.
3. **Big shapes before small detail.** A canyon that opens on to one monument. A road that smears
   light rather than copying the scenery. When a frame feels weak, remove something before adding.

The owner said of Harbor: "The look and playability were incredible. That is what we need to take
into the rest of the circuits and worlds." The cover, `assets/venum.webp`, is the target for quality
and restraint, not for colour: each world keeps its own palette, held to three families (a base about
85 %, one accent about 10 %, one cold or warm relief about 5 %).

Look at these before you start: the cover, `artifacts/draft2-*.png` (if present), and your own world's
first stills.

## 2. What you own

| Yours | Holds |
| --- | --- |
| `src/view/worlds/<key>/` | theme, shots, scene, furniture, lamps, kit loader, shaders |
| `tools/models/worlds/<key>/` (or `<key>.py`) | Blender code with `build(assets, tex)` |
| `assets/worlds/<key>.glb`, `<key>.json`, `assets/tex/<key>/` | what that code writes |
| `tests/worlds/<key>.test.mjs` | your world's own expectations |

**Do not edit** anything else. In particular: every other file in `src/view/` (including
`worlds/index.ts`, `worlds/types.ts`, `worlds/base.ts`, `worlds/shots.ts`, `worlds/shared/`),
`src/race/`, `src/game.ts`, `src/ui/`, `tools/*.mjs`, `tools/models/*.py`, `tests/*.mjs`,
`package.json`. Other agents are working at the same time, so also do not edit another world.

**Work in your own git worktree.** Every world is in one bundle, so a half-written file of one agent
breaks the build and the tests of all, and two builds into one `artifacts/` overwrite each other.
`git worktree add ../venum-<key> <branch>`, link `node_modules` into it, and hand back a diff that
touches only the paths above.

**Engine changes.** If you cannot do something through your folder, do not work around it in shared
code. Finish what you can, then report: the file, the smallest change you need (a new optional field
on `WorldModule` or `Theme` is usual), why, and what the world looks like without it. Defaults must
leave every other world unchanged.

**Ask with a figure.** Name the still and the place in it that the missing hook costs you, and check
the list in section 3 first: most requests so far are now hooks. Every hook is optional, and left out
it draws what it drew before.

`npm run build` writes `dist/` for everyone. If another agent may be building, work from the frames
page: it goes to `artifacts/`.

**Never commit the packaged game.** The repository tracks `venum_launch.html` and `data/*.js` at its
root. A world branch must not commit either: the architect regenerates them with `npm run package`
after merging.

## 3. The interface

`src/view/worlds/types.ts` is the source of truth. A world is one `WorldModule`, exported as `world`
from `worlds/<key>/index.ts` and already listed in `worlds/index.ts`.

```ts
import { DUST } from '../../medium.ts'
import type { WorldModule } from '../types.ts'
import { scene } from './scene.ts'
import { shots } from './shots.ts'
import { theme } from './theme.ts'

export const world: WorldModule = {
  key: 'rift',                                          // Route.world
  theme,                                                // sky, fog, light, road, air, grade
  shots,                                                // 3 to 5 cinematic shots
  budget: { high: 160, low: 90, textureMB: 64 },        // draw calls and your texture memory
  scenery: scene,                                       // compose the backdrop
  medium: DUST,                                         // what the ships throw up
}
```

| Field | Use it for |
| --- | --- |
| `models(pack, { anisotropy, limit, core })` | Load `model.glb` and your textures from your chunk, return the Object3Ds. They are found with `assets.model(name)` and released with the world. |
| `sites { spacing, clear, share }` | How `context.sites` (free ground) is scattered. |
| `scenery(context)` | Everything that is not on the road. `context` has `scene, track, assets, theme, random, sites, level, center, radius, clear, imposters, lamps`. |
| `track` (`TrackSkin`) | `road`, `skirt`, `furniture`, `underside`, `gantries`, `pads`, `dim`. |
| `lamps(grid, track, theme)` | Fixed lamps. Default: rail strips, galleries, pads, gates. Helpers in `src/view/lamps.ts`; `padLamps` and `trackLamps` take a pad tint. |
| `medium` (`MediumSpec`) | `WATER`, `DUST`, `SNOW`, `EMBERS`, `SPORES`, `ION` in `src/view/medium.ts`; spread and tune one. |
| `probe` | Capture the surroundings for metal and canopy reflections. Turn it on. |
| `reserved { paints, swap }` | Keep the hero's colours off rivals on this course. |
| `theme.mist` | Low banks of mist on the deck, lit toward a direction. |
| `theme.hero` | Colour and power of the four lamps on the player's ship. The default is cold-night. Set `lift` and `tint` so that the ship belongs to the scene (below). |

### Theme hooks

```ts
sky: { ..., sun: { azimuth: -0.6, elevation: 0.3 } },   // or [x, y, z]: disc, air, light, shadows, beams
light: { ..., sky: 0x2a4a8a },                          // cold shadows under a warm sun
road: { ..., streak: { dry: true, length: 1.5, width: 1, sharpness: 1.5, strength: 0.7 } },
heroKey: { shipOnly: true, specular: 0.35 },            // the key lamp off the road, the number not burnt
hull: { wet: 0, dust: { color: 0x8a6a4a, amount: 0.4 }, low: 0.3, key: 0.4 },  // or frost: 0.3; lens: false
hero: { keyAt: [-3.6, 5.5, -1] },                       // where the key lamp hangs
hero: { bounceShipOnly: true },                         // the coloured bounce on the hull, not the road
hero: { lift: 0.5, tint: 0.35, rivals: 0.7 },           // the lamps' share, the sun's hue, rivals on the grid
hero: { lift: 0.4, cine: 0.85 },                        // more for the cinematic than for the race
chevrons: { every: [6, 2], power: 9, reach: 10, edge: 0.4 },  // or lit: ({ d, side, turn }) => ...
post: { ..., heat: { strength: 0.004, height: 6, speed: 1 } },  // shimmer: High and Medium only
post: { ..., shaftReach: 250 },                          // beams gathered further than 105 m
light: { ..., lowShadows: [0.2, 0.25, 0.4] },            // Low scenery in shade where High has it
light: { ..., lowLift: 0x0c0c12 },                       // Low: black becomes this colour
light: { ..., rimDeck: 0 },                              // the unshadowed rim light off the deck
light: { ..., nearSun: true },                           // the sun within 105 m, with its near shadows
fx: { ..., rimSun: 1 },                                  // fresnel rim on the sun's side only
road: { ..., gutter: 0x204060, probeBlur: 0.5 },         // Low's gutter sheen; no blocks far off
```

- `nearSun` mends a fault that every earlier world was tuned around: most materials read as
  shaded within the shadow cascades' 105 m, so the deck, rails and near scenery get no sun (High).
  New worlds under a sun should set it before tuning light. On a tuned world it can put strong
  glare on a glossy deck: compare stills, then retune. It replaces a world's own `sunlit()` patch.
- `sun` without `elevation` only turns the heading. `sunDir` in `sky.body` follows it.
- A reflection is never brighter than what it shows, on every road. `streak.dry` leaves your deck's
  roughness alone and needs `road.mirror` above 0.
- `hull` unset runs with water. A dry world sets `wet: 0`, a frozen one `frost`; either also stops
  the water beads on the lens (`lens` overrides). `low` is the share of the hull under a
  neutral white key on the Low setting (0.3 unless set), so the ship stays white under any sun.
  `key` (0 unless set) does the like on High and Medium: it takes the colour out of the hull's
  lighting, not its brightness or its reflections. `wet: 0` and `frost` also take out the rain
  drops baked into the hulls' maps.
- The hero's lamps know nothing of your world unless told. `lift` (0.15 to 1) scales all four;
  `tint` (0 to 0.5) gives the key and the fill that share of `light.sun`'s colour at the same
  brightness; `rivals` lends the key and fill to ships close by on the grid and in the cinematic;
  `cine` is the lift of the cinematic where the race's is too dim for a hero shot. Measure with
  `node tools/shiplight.mjs <key> --fit`, which prints the lift your light asks for. Keep
  `hull.key` at 0.4 or less, or the scene's colour is bleached from the hull.
- In hard sun over black space a white hull reads as a cut-out, and dimming the lamps cannot help:
  the sun is what lights it. `hull.sun` (1 unless set) is the share of it the hulls take, and
  `hull.shoulder` (none unless set) rolls off what is brighter than that, linear before exposure,
  where station lamps add to the sun. Both are of High and Medium, and of every ship. Hold the
  whole lap to it (`LAP` in tools/shiplight.mjs), not the grid alone.
- `shaftReach` costs no frame time, but only the far cascade shades the beams: air past its box
  counts as lit.
- `lowShadows` is the light a shaded pixel keeps, in linear light, so keep it low. It reads the
  cached atlas (already drawn while loading on most machines) on everything Low draws with a stand-in, your own
  `userData.simple` too; not on the road, the ships or what glows.
- `lowLift` screens its colour over the finished Low frame, sky, road and ships alike, so it works
  on any material. 0x0c0c12 takes Cinder Halo's Low start from 17.6 % near black to none. It costs
  one pass over the screen.
- `rimDeck` and `rimSun` are two rims. `light.rim` is also a real light (power 0.68) with no shadow;
  `rimDeck` is the share of it the road takes, 0 where pale patches with no source lie on the deck.
  `rimSun` (0 to 1) keeps `fx.rim`, the fresnel edge, to surfaces that face the key light.
- `gutter` replaces Harbor's red in the sheen beside the barriers on Low (wet deck only); 0 is none.
- `probeBlur` (0.5) is for dark blocks on the far deck of a `probe` world: the deck mirrors what
  stands round the start line, sharp, wherever the planar mirror fades.
- `farPlane` (a theme field, 1740 m in the race, 3200 in the cinematic) lets scenery stand
  further, to about 8000. Raise `fog.far` with it, or the batched scenery is culled as before, and
  thin the fog. Depth precision comes from the near plane, so it hardly changes; shadows stay as
  they are (atlas round the course, cascades to 105 m); the cost is what you now draw.
- `chevrons` is read by the `barriers` placer; pass the same to `chevronLamps(grid, track, colour,
  theme.chevrons)` or the lamps and the lit panels part company.

### Air in places

`WorldModule.air(d, eye)` returns 0 to 1, the share of the air there is where the eye stands: `d`
is the lap distance of the road nearest to it. It scales the beams, the lamps' glow in the air,
haze, mist and `fx.air`, not the plain fog. It applies to the whole frame, so ramp at the doors.

```ts
/** Air in the halls alone, fading over 30 m at each door. */
const HALLS = [[800, 1100], [2400, 2700]]
air: d => Math.max(0, ...HALLS.map(([a, b]) => Math.min(1, (d - a + 30) / 30, (b + 30 - d) / 30))),
```

### Lightning

`WorldModule.flash(time, eye, out)` lights the world for one frame. It borrows lights that exist,
so it costs next to nothing, draws no shadow and rebuilds no program:

| `out` | Does |
| --- | --- |
| `power` | Added to the rim light (at rest 0.68). Up to 1 it also turns that light toward `color` and `from`. It lights road, ships and scenery, and passes `rimDeck`. |
| `color`, `from` | Its colour, and the way toward it. Put `from` behind the eye or to one side to light the faces seen. |
| `ambient` | Share added to the hemisphere light, the surroundings, the air's scatter and Low's stand-ins. |

```ts
/** A double strike every nine seconds or so, from behind and to the left. */
flash: (t, _eye, out) => {
  const at = (t + 4) % 9.3
  const s = at < 0.09 ? 1 - at / 0.09 : at > 0.16 && at < 0.45 ? 0.6 * (1 - (at - 0.16) / 0.29) : 0
  if (!s) return
  out.power = 6 * s
  out.ambient = 1.5 * s
  out.color.set(0xc9c4ff)
  out.from.set(-0.5, 0.6, 0.6)
},
```

Use `t`, never `Math.random`, so that stills repeat, and `t=` to shoot a still at a strike. The sky
is the world's own: flash it from the same function of time. A stand-in of your own
(`userData.simple`) reads `env.flash`, the ambient share now applied. The eye's adaptation holds
during a flash, so the frame does not sink into the dark after it. "Reduce motion" keeps a quarter
and fades it slowly; keep to two pulses a burst.

### Track hooks

```ts
track: {
  road: (material, { tier }) => ...,              // tier.name at load, tier.live (0 1 2) for shaders
  cap: material => material.color.set(0x2a262c),  // underside and edge caps, named DECK_CAP
  obstacles: { rock: 'Boulder', pylon: (group, o, build) => ... },  // authored at radius 1 m
  obstacleMarks: { rock: { outline: 0x35f0ff, ring: 0x35f0ff, beacon: true, collar: false } },
  markings: {
    alt: 0xffc040, boost: 0xff5040, warn: 0xff2000, free: 0x40ffd0, steel: 0x30282a, repair: 0x40a0ff,
    modules: { altGantry: 'RouteArch', boostGantry: 'RouteArch', board: 'ArrowPost', lip: 'JumpLip' },
    material: (material, part) => ...,            // last say, part by part (MarkingPart)
  },
  pads: { near: 0.35, style: 'outline', cinematic: false, tint: { boost: 0xffa040 } },
  // tint.power is the ring under a power pad; the badge over it is pads.pickup: { color, scale }.
  // The lamps over the pads are told apart: padLamps(grid, track, { boost, nova }) in `lamps`.
  slick: { border: true, material: material => ... },
}
```

Under `markings`, also `lip: { color, brightness, depth, height, bar, withModule }`, `gantry: { shown, back,
brightness }` and `chevronFade` (metres), for a jump whose run-up or lip swamps the pod view. A `modules.lip` of your own replaces the
slab, posts and lit bars, and `color`, `brightness`, `depth` and `height` then have nothing to act
on; `lip.withModule: true` draws the lit bars along your module (`bar` scales them).

- **Deck edge.** A skin with a `skirt` and no `cap` wears the skirt on its edge caps and underside
  too (Harbor alone keeps the engine's cap, as approved). A `skirt` material is drawn both sides.
- **Repair zones.** `markings.repair` colours the crosses, their floor, the borders, curtains and
  motes.
- **Chevron modules.** `chevrons.lit` is told `branch` too (-1 the main line), so that a fork may
  have a pattern of its own.
- **Forks.** `barriers` covers the main line and every branch: openings at the mouths, the divider
  from the cushion nose. Do not sweep rails of your own. `chevronLamps` covers them too.
- **Power badges.** `pads.pickup.color` draws all five badges in one colour (the marks still tell
  them apart); `pads.pickup.scale` sizes them (1 is 2.7 m), a larger one raised so its foot stays.
- **Bounce lamp.** `theme.hero.bounce` hangs low beside the ship and pools on the deck.
  `bounceShipOnly` keeps it to the hulls.
- **Keep the deck clear.** Nothing `scenery` builds may stand over the road, any branch included,
  from 0.3 to 6 m above the deck along its own up: not terrain on the inside of a banked bend, not
  a lamp arm, not a post. `tests/clearance.test.mjs` (part of `npm test`) probes every track both
  ways and prints where, how high and what. Track furniture, pads and obstacles are not looked at.
  Cover that is meant to hang that low sets `mesh.userData.cover = true`. Opaque meshes count;
  transparent ones and those never culled (`frustumCulled = false`, placed by their shader) do not.
  Lines in its `KNOWN` table are old faults: lower one when you fix it, and remove it at zero.
- **Open rail.** `barriers(build, { ..., skip: m => ... })` leaves a module out: `m` is `{ d, step,
  side, branch, chevron }`, `branch` -1 on the main line, `d + step / 2` its middle. The kerb
  stays. Hand the same `skip` to `chevronLamps(grid, track, colour, theme.chevrons, skip)`.
- **Gates.** `gates()` returns the stations it placed, `gateStations(track, theme)` in `lamps.ts`
  gives the same list. Hang lamps on those alone.
- **Obstacles.** Collision is the radius whatever you draw. Keep a model within 1 m +- 15 % to
  either side at radius 1; `npm test` prints a warning otherwise. Fallen rock on a rock world needs
  an `outline` or a `collar`: it must read at 100 m.
- **Gates** are never stood in a gallery, on a gap or at a fork; the grid's always stands.
- **Soft lamps.** A hooded lamp with `soft = true` fades its glow in the air for an eye inside or
  near its cone, so haze does not fill the frame with no lamp in sight. `eased = true` takes the hard,
  stepped edge off a hood seen from the side across open sky, as `gateLamps` does.
- **Modules** in a skin are named in your kit, like any other. Their pivots are in the doc comment of
  `Markings.modules` in `types.ts`.

### Shadows and the air

Two sets of sun shadows exist:

| Map | Covers | Holds | Read by |
| --- | --- | --- | --- |
| Cached atlas | the whole course, drawn once, coarse | everything that casts | surfaces |
| Two cascades | 0 to 26 m and 22 to 105 m from the lens, every frame | meshes on the casters layer | surfaces; **the far one alone by the sun-beam (air) pass** |

`mesh.userData.atlasOnly = true` leaves a mesh out of the cascades: it saves triangles, and it also
lets the beams shine through it, so that lit dust is drawn over ground that should be shaded. For
big terrain, keep `atlasOnly` and add a **shadow-only proxy**: a coarse mesh in `scenery` with
`userData.shadowOnly = true`. No eye, mirror or probe draws it; it casts into the atlas and both
cascades. Keep it inside the real surface, or it shadows that surface itself. Beyond 105 m the air
counts as lit.

`theme.ts` is yours entirely. `theme.sky.body` is GLSL run inside the sky dome (`src/view/sky.ts`
declares `d`, `h`, `r`, `sky`, `zenith`, `haze`, `time`, `noise`, `cloud`, `stars`, `planet`).

A shader of your own (sea, lava, cloud deck) goes in your folder: make the mesh in `scenery`, use
`env.time` from `shading.ts` as its clock, include the fog chunks so the air applies to it, and set
`theme.ground` to `{ kind: 'none' }` if it replaces the floor.

### Engine geometry and ships

Not world hooks, but what a world or a ship agent meets.

- **Deck in a roll.** A route with `rolls` has its main-line deck swept in panels about 2 m wide
  (`geometry.userData.columns` of them), because one quad from edge to edge leaves the surface flown
  by up to half a metre and shades in pleats. Do not assume two vertices to a cross section. A full
  strip of your own that is wider than 6 m is panelled alike.
- **Branch heading.** Where a branch leaves its peel the path itself may turn sharply (Glass Tide,
  branch 1, at 2234 m) while the road frame eases over 60 m, so `forward` is up to 27 degrees off
  the way the path runs there. To lay a thing along the path, take the difference of `pos`.
- **Burners.** A hull's flames follow its mouths in `EXHAUSTS` (`src/view/vehicles.ts`): wider than
  high is a flat slot, equal sides a round nozzle, sized to the mouth. Its own look goes in
  `EXHAUST_STYLES` beside it, by hull number: `{ core, ring, color, hot }`
  (`ExhaustStyle` in `exhaust.ts`): core tightness, a hollow ring 0 to 1, the flame's colour, the
  core's colour temperature. Only the Stratos sets one (orange).
- **Trim.** The LED lines, pipes and straps of the paint themes are traced over the hull
  (`livery.ts`). A piece is left out where the hull does not carry it from end to end. A hull
  that is not one solid gives its lines in plan in `TRIM_PATHS` (the Mantis does).

## 4. How Harbor is built

Read `src/view/worlds/harbor/` and `tools/models/worlds/harbor/` side by side.

**Asset pipeline.** All art is code: Blender Python writes `assets/worlds/harbor.glb` and
`assets/tex/harbor/*`, with fixed seeds, so a rebuild is byte for byte the same.

```sh
npm run models -- harbor        # about a minute; your world alone
npm run build                   # packs it into dist/data/world-harbor.js
```

Shared helpers: `common.py` (parts, bevels, shells, plates, vertex occlusion, atlases, export),
`tex.py` (tiling noise, normal maps, WebP), `surfaces.py` (the shared tiling sets). Copy from
`harbor/kit.py`: its `Kit` class has boxes, prisms, sweeps, tubes, lathes, panels and glow strips.

**Kit contract.** The header of `harbor/kit.ts` lists every module with size and triangle count, and
a test holds the glb to it. Write yours the same way. Rules that made it work:

- Metres, +Y up in glTF, forward -Z, pivot at the base centre unless said.
- A module is at most six meshes, one per shared material (`<xx>_concrete`, `<xx>_metal`, ...), so
  that hundreds of placements batch.
- UVs are box projections in metres over tiling textures. Vertex colours carry tint and occlusion.
- Anything large has a `name_far` form under half the triangles.
- Height comes from adding blocks, never from stretching them. Stretched UVs change window and panel
  size and the world reads as a toy.

**Texel density.** Track furniture 256 to 512 px/m, deck 512 px/m, buildings about 53 px/m (19.2 x
48 m atlases at 1024 px). Do not buy sharpness with bigger maps: tiling and trim sheets first.

**Triangle budgets.** Harbor draws about 1.9 M triangles and 500 draw calls a frame over all passes
at 1440p High. A rail module under 2.5 k, a landmark under 30 k, a far form under 0.5 k. No module
over 30 k.

**Composition** (`city.ts`):

- **Canyon and reveal.** Walls close on both sides for 150 to 250 m, then stop and the distance
  opens. Five canyons a lap (`CANYONS`). Between them only low things, under the skyline.
- **One landmark**, ahead of the grid, where the light is, visible from about half the lap. Keep
  everything else out of its ground.
- **Near, middle, far.** Something within 10 m of the lens (posts, gantry legs) for speed, mid masses
  that overlap into one wall, far silhouettes lost in the air. No isolated chess pieces with sky
  between them.
- At least four silhouettes among the big masses. Never a visible row of one shape.
- Leave quiet darkness. Harbor's canyons are mostly black wall with 6 % of window panes lit.

**Track furniture** (`furniture.ts`, using `src/view/skins.ts`): `barriers` (4 m modules bent along
the road, a lit panel in every second or third), `piers`, `gates`, `galleries`, `moduleSkirt`. They
take module names, so a new world supplies its own modules and calls the same placers. Keep the
road's clear width: a module's inner face stands on the simulation's rail limit. Nothing may stand
within |x| <= 13 m of the centre line below 8 m.

**Road.** `track.road: wetDeck` for a wet world. For another deck, make the maps in your `models()`,
hang them on a material of a module, and read it from `assets.model(...)` inside your own `road`
hook, as `moduleSkirt` does. Set `theme.road` (colour, roughness, metalness, mirror 0 to 1) and
`theme.fx.road` / `fx.wet`. The road must show light as long broken streaks, never as a legible copy
of the scenery, and never a tiled grid at mid distance.

**Lamps and fixtures.** A strong bare lamp draws a round glow in the air. `lamp.glow`, 0 to 1,
is the share that shows there, without dimming what the lamp lights (`dry` shows none). Every lamp
has a visible fixture and, where it has a hood, a cone (`aimed(lamp, x, y, z, edge)`). Lamps that only light surfaces are `dry`. Up to 255 reach a frame.
Point at any glow and name what makes it.

**Sky and light script.** One break or one source, fixed in the world, behind the landmark;
everywhere else quieter. Two or three headings a lap genuinely dark. The key on the ship comes from
high behind and toward the sky side, a warm or contrasting bounce from low (`theme.hero`).

**Air.** `theme.fog` for distance, `theme.fx.air` for height fog, sun scatter and drifting banks,
`theme.mist` for low banks on the deck, `post.shaft` / `glow` / `haze` for beams and lamp glow.
Good far away is not enough: there must be air between 10 and 80 m.

**Medium.** The sheet along the hull (`sheet`), the plume (`wake`), fine grains (`grains`), what
falls (`falling`, `rings`). At 95 m/s the lower hull edge should be partly lost in lit mist, dust or
powder, with no hard-edged flecks. Dry worlds need a brighter unlit `color` in daylight.

**Grade** (`theme.post`). Start from `PLAIN`, then: blacks lifted toward the world's dark hue, never
crushed; contrast about 1.09; saturation below 1; `exposure`, `bloom` small (0.045). Fix light in
the scene before you fix it in the grade.

**Cinematic** (`shots.ts`, grammar in `worlds/shots.ts`). 3 to 5 shots of 3 to 5 s, 15 s in all at
most. Establish from inside a mass sliding out to reveal the landmark; one long lens at rail height;
one move onto the leader; a held hero frame (camera about 0.8 to 1.5 m up, nose to lower left, roll
about 9 degrees, held 1.5 s) before moving into the race camera. Never start on empty sky or end
with the hero out of frame.

**A strip with no width is a trap.** A swept strip whose cross section closes to nothing, as at a
fork's mouth, has triangles of no area. `computeVertexNormals` gives their vertices no normal, a lit
material makes NaN of that, and bloom turns whole ships solid black. `strip()` now gives such
vertices the road's up; a geometry you sweep yourself must do the same, or be unlit. A strip flat on
the deck and shorter or narrower than it is cut out of the deck's own triangles, so it cannot sink
into a twisting road; a mesh of your own lying on the deck must do likewise.

## 5. Budgets per world

| Budget | Limit | Harbor |
| --- | --- | --- |
| Draw calls, worst main pass (headless count) | declare in `budget`; keep High under 420 | 400 / 130 |
| Triangles, all passes, 1440p High | 2.2 M | 1.9 M |
| Your own textures | `budget.textureMB`; 200 at most | ~110 MB |
| All textures and targets, High at 1440p | 950 MB | 909 MB |
| Low, all textures | 300 MB | 257 MB |
| Your chunk `data/world-<key>.js` | 15 MiB (the build refuses 80) | 6.1 MiB |
| CPU frame, M-series laptop, 1440p High | p95 under 13 ms | p50 7, p95 11 |
| Whole frame, GPU unthrottled, moving | median under 14 ms | 13.4 ms |

Draw calls are counted by `tests/headless.mjs`, which sees one mesh a glb material; print yours with
`VENUM_BUDGET=1 node --test --test-name-pattern=<key> tests/worlds.test.mjs`. Load on demand means
only your world's chunk and the hulls are in memory.

## 6. Stills

Fixed views, the same for every world, seeded so that the same code gives the same pixels. Every
world is judged with the cover's ship: the Kestrel (hull 0) in factory livery, whatever its track's
own default. `tools/sheet.mjs` puts 36 images to a page and writes `-2.png` and on for more.
A still's eye adapts and its particles move: compare two settings by stills, never by two
screenshots of one running page.

```sh
node tools/build.mjs --frames
VENUM_GPU=1 node tools/stills.mjs <key> --out artifacts/<key>-draft1
# every view flies the Kestrel in factory livery; --hull 1, --paint 3, --reverse for others
# views: start mid gal far pod boost s0 s1 s2 s3 low hangar  (--views a,b to pick)
VENUM_GPU=1 node tools/stills.mjs <key> --extra 'strip:at=0.41&high&strip=12&cols=4&cell=480&every=3'
VENUM_GPU=1 node tools/stills.mjs <key> --extra 'close:at=0.2&high&cam=6,2,-5&aim=0,1.2,2'
node tools/sheet.mjs artifacts/<key>-sheet.png artifacts/<key>-draft1
```

Quote a `$variable` before a colon in zsh as `"${key}:..."`. The header of `tools/frames.ts` lists
every query. `gal` shows a gallery only where the world has one; pick another `at` with `--extra`.
A still at a fixed camera (`cam=`) does not move the ship, so grains fly ahead of it: judge the
medium from `mid`, `boost` and the strip. In pictures, view them at full size, not only on the sheet.

## 7. Verification

Run all of it, then hand the stills to a separate critic before your second pass.

| Test | Pass | How |
| --- | --- | --- |
| Clipped pixels (>235) | 3 % at most in every still | `node tools/metrics.mjs artifacts/<key>-draft1/*.png` |
| Near black (<8) | 6 % at most; `p5` between 8 and 24 | same |
| Saturated colour | 5 % at most; ultrablue under 0.3 % | same |
| Palette | three families; compare `mean rgb` across views | same, and by eye |
| Road | no road pixel brighter than its emitters; no legible sign or window in it | `--region 0,0.62,1,0.38`, then look |
| Tone against the cover | note the distance per channel; Harbor's chase views run 13 to 30 | `node tools/metrics.mjs --hist stills... assets/venum.webp` |
| Fixtures | name the fixture for every glow | by eye at full size |
| Ship against the scene | at the grid: white paint 6 to 11 times the light round it (Harbor 7.7), 20 % of it over 235 at most, 175 at most on Low; the space worlds have ranges and lap limits of their own | `npm run test:shiplight` (needs a GPU; run alone) |
| Ship | a stranger says "white and orange ship, number 07" (or your hull) at 480 px | `node tools/sheet.mjs x.png --cols 1 --cell 480 artifacts/<key>-draft1/mid.png` |
| Scale | no window or panel larger than 20 px beyond 40 m | by eye |
| Motion | no pops, ghost trails, shimmer | the `strip=` still |
| Deck clear | no scenery over the road, 0.3 to 6 m up | `node --test tests/clearance.test.mjs` |
| Clearance | no cinematic path crosses geometry | `--extra 'clear:clear'` prints `Clear <key> {}` |
| Contract and budgets | pass | `npm test` |
| Frame time | section 5 | `npm run build && VENUM_GPU=1 node tools/perf.mjs <track id>`; `bench=0.02,0.42,0.8` still for GPU passes |
| Low and Medium | same mood, nothing broken | `low` view and `--extra 'medium:at=0.41&medium'` |

Reference figures (cover, then Harbor `start / mid / pod / boost`): clipped 2.4, then 1.5 / 0.5 /
0.5 / 1.2; black 3.1, then 0.2 / 0.2 / 2.7 / 1.0; saturated 3.1, then 1.6 / 0.6 / 1.3 / 2.0;
median 61, then 96 / 75 / 55 / 46. Daylight worlds will sit higher; the clipping limit still holds.

## 8. What draft 1 got wrong

The critic's ten, as rules. Check each against your stills.

1. **White-patched mirror road.** Keep skies dim in the mirror, puddles soft, roughness 0.2 at least,
   streaks several times longer than wide.
2. **Blown sky.** One bright place, structure visible inside it, at most 3 % clipped.
3. **The chase view shows the ship's worst side.** Judge from behind: colour, number, silhouette.
4. **Sharp disc of road stuck to the ship.** (Engine, fixed.) Watch for anything that exempts an area
   from motion blur.
5. **Window scale.** Small panes, floors in clusters, 5 to 8 % lit, cold mostly; add storeys, never
   stretch.
6. **Flat quads as glow.** No additive planes under or around things; light the surface with a lamp.
7. **Scanlines and speckle.** (Engine, fixed.) New normal maps need specular anti-aliasing: check a
   close still.
8. **Unshadowed coloured lamps flood everything.** Fixture, cone, `dry` for fills, modest power and
   reach. A colour that fills half a frame is a lamp bug.
9. **Silhouette.** Big forms must read in black; bevel what catches light; fewer, larger details.
10. **No air around the ship.** Layered soft medium, lit, plus low mist at deck height.

Also: gallery ribs or arches that end in mid-air, modules meeting with no support, billboards as
prop-kit filler, full-height neon edge strips that outline boxes, one prop era that does not belong.

## 9. Order of work

1. Stills of the world as it is. Write three sentences: the one subject, the one light, the accent.
2. Theme first: sky, fog, light, grade. Stills. This is most of the distance.
3. Composition with grey boxes: canyon rhythm, landmark, skyline. Stills.
4. Kit in Blender. Barriers and deck before backdrop. Lamps with fixtures.
5. Medium, mist, hero light.
6. Cinematic.
7. Section 7, then the critic, then a second pass, then section 7 again.
8. Report: stills, figures, budgets, engine changes wanted, what is still weak.
