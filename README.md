# Venum

A single-player anti-gravity drone racer. Pick a ship, race seven rival pilots and spend your winnings in the hangar. Three circuits run in both directions. Nine off-world tracks add loops, corkscrews, jumps, branch routes and obstacles.

**To play, get [venum_launch.html](venum_launch.html) and the [data](data) folder, keep them side by side, and open `venum_launch.html` in a recent desktop browser with WebGL 2 and hardware acceleration enabled.** On GitHub use **Code → Download ZIP** and unpack it. The page is about 3 MiB; models and textures are in `data/`, about 115 MiB, read as a race or the hangar needs them. You can play offline without a server, installer or account.

![A race in Neon Harbor. The Kestrel is drafting the field at 515 km/h on a wet, elevated circuit.](docs/harbor.webp)

## First race

Choose **Quick Race → Neon Harbor → Easy → Start Race**. A short opening cinematic plays before the countdown. Press any key, click, tap or press a gamepad button to skip it, or turn it off under **Options → Intro cinematics**. Hold **W** and tap **Shift** when the countdown turns cyan for a launch boost. Use short steering inputs. The drone maintains altitude and follows the heading of the circuit. You control its racing line, acceleration, drift and energy.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Accelerate | W or ↑ | Right trigger |
| Steer | A / D or ← / → | Left stick or D-pad |
| Airbrake | S or ↓ | Left trigger |
| Boost | Hold Shift | Hold A |
| Drift | Airbrake + steer | Left trigger + stick |
| Pulse, Nova or power weapon | Space (hold for the machine gun) | X |
| Shield | Q | B |
| Toggle chase / pod view | V or C | Y |
| Recenter at a speed cost | R | Left bumper |
| Pause / resume | Esc or P | Start |
| Navigate menus | Arrows, Enter, Esc | Stick or D-pad, A, B |

Mouse navigation works throughout the menus. Drag the ship in **Hangar** to inspect it. Touch controls appear automatically on touch-first devices and enable auto-throttle. Rotate to landscape for a wider view. Set **Touch controls → Off** on a hybrid device to use manual throttle.

- **Corners** reward a tight inside line. Brake before a sharp turn to reduce outward drift. A glancing rail hit costs less speed than a hard impact.
- **Energy** powers boost and shield. Cross cyan arrows for speed and 13 energy. Fly close behind another pilot to draft and recharge faster.
- **Pulse** locks onto a pilot ahead within 175 m. A hit briefly slows the rival. Recharge takes 4.8 seconds.
- **Nova** comes from orange diamonds. Fire to slow nearby pilots within 55 m, including those behind you.
- **Shield** costs 15 energy and lasts 1.9 seconds. Activate it when you see the incoming pulse warning. Blocking returns 10 energy.
- **Hull** drops on hard rail impacts, obstacles and weapon hits. At zero the ship is wrecked and you lose one of three lives. The lit lane after the start line repairs the hull at a small speed cost.
- **Drift** needs the Drift unlock. Hold the airbrake and steer through a real bend to charge it. Release for a short surge. It pays most on Cinder Halo, Glass Tide, Prism Hollow and Redwall Switchbacks.
- **Boost jumps** have amber chevrons and a row of pads. On Normal and Hard you must hold boost at take-off. On Easy the pads carry you over. A failed jump costs a life and restarts the race.
- **Power-ups** cycle on their pad and apply at once for 15 seconds: Auto Shield, Laser Cannon, Machine Gun, Overdrive and Tesla Mine. Gold chips pay 10 credits each.
- **Speed** rises 3.5% for every pilot after each completed lap, up to three laps.

## Race formats

| Neon Harbor | Ember Rift | Polar Crown |
| --- | --- | --- |
| ![The rain-wet causeway into the city](assets/thumbs/harbor.webp) | ![The grid under the works at sunset](assets/thumbs/rift.webp) | ![The drilling crown in the polar night](assets/thumbs/polar.webp) |
| Wide bends, wet pavement and covered sections | Steep climbs through sandstone spires | Narrow turns, luminous gates and ice |

The **Off-world** group adds Cinder Halo, Glass Tide, Thunderhead Run, Prism Hollow, Leviathan Causeway, Vitriol Mire, Redwall Switchbacks, Halo Station and Event Horizon. They run one way. Each has an obvious fork, and seven hide a second route with no signs.

**Quick Race** lets you choose a track, direction, difficulty and one to five laps. **Easy** gives more cornering assistance and calmer steering. **Normal** and **Hard** increase rival pace, steering precision, aggression and shield use, and Hard steers sharper.

**Grand Prix** saves after each round. Choose the **Circuit** or the **Off-world** series. The nine-round Circuit calendar includes reverse races and three longer finals. The Off-world calendar visits each new track once. The format and difficulty lock when you enter the first race. You can change ships, buy upgrades or play a Quick Race between rounds.

- **Best of 9** is the default. Five wins clinch the title early. If nobody reaches five, the most wins after nine races takes the title. Championship points break ties.
- **9-race points** runs all nine rounds. First through eighth earn 15, 12, 10, 8, 6, 4, 2 and 1 championship points. Highest total wins, with wins breaking ties.
- In either format the latest finish breaks a remaining tie. Quitting a race leaves that round available to retry. Ending a season clears standings and keeps your upgrades and currency.

## Ships and progress

**Kestrel** balances speed and handling. **Mantis** accelerates and turns fastest. **Stratos** has the highest top speed and a larger energy reserve. Each ship remembers its own paint. The **Paint** tab offers six themes, 16 colors and six parts to recolor: hull, panels, frame, trim, canopy and glow.

Finish any race to earn credits based on position, difficulty and laps. A new personal lap record earns 15 extra credits and a championship title pays 200. Spending credits does not affect championship standings. Each fleet upgrade has three levels costing 60, 125 and 200 credits. Choose top speed, acceleration, grip or energy capacity.

The **Unlocks** tab lists Drift, the Laser Cannon, Machine Gun and Tesla Mine power-ups, and five paint themes. Each needs a number of completed races and a credit price. A locked weapon does not appear on your power-up pads.

**Options → Pilot Data** shows lap records for all routes. Saves use browser storage under `venum.profile.1`. A different browser, file path or origin may have a different save. **Export Save** before moving the game. **Import Save** checks the JSON backup and asks before replacing your current data. If storage is unavailable the game keeps your changes until the page closes.

## Graphics and sound

Start with **Auto**. It begins on High and, if frames run long, lowers the resolution and then the tier; it does not climb back until the next race.

| | High | Medium | Low |
| --- | --- | --- | --- |
| Internal resolution, at most | 3.8 M pixels (2560 × 1440) | 1.6 M pixels | 0.52 M pixels, 0.8 of CSS size |
| Lit air, occlusion, motion blur, bloom, grade | yes | yes, half the samples | no |
| Sun shadows | cached atlas and 2048 px cascades | cached atlas and 1024 px cascades | none |
| Wet road | 640 px mirror every frame, screen-space reflections | 384 px mirror every other frame | none |
| Reflections on the ships | follow the player | from the start line | from the start line |
| Spray, dust, rain | yes | yes | plain streaks |
| Textures: your ship / rivals / world | 4K / 1K / full | 2K / 1K / 1K | 1K |
| Texture memory, Neon Harbor | about 910 MB at 1440p | about 450 MB at 1080p | about 260 MB |

Local lamps cast no shadows on any tier. Auto draws at most 2 M pixels. The table is `src/view/tiers.ts`.

Options also cover default camera, auto-throttle, steering sensitivity, camera shake, music and effects. Audio starts after a click, tap or keypress. The game pauses when the window loses focus. If the 3D view fails, enable hardware acceleration and reopen the file in a WebGL 2 browser.

**Kent-338** (main menu, Music) is the built-in music workstation: two acid basses, two drum machines, a mixer and a song chain. Save a song and the races can play it.

## Build and share

Use Node.js 22.18 or newer and npm. The ready-to-play `venum_launch.html` is generated. Edit the TypeScript, CSS and HTML template in `src/`.

```sh
npm ci
npm run build
```

Open `dist/index.html`, which reads from `dist/data/`. For development, `npm run dev` rebuilds it on changes. Refresh the browser to pick up edits.

```sh
npm test
npm run package
```

Packaging type-checks the code, builds `dist/` and copies the playable set to the repository root: `venum_launch.html` and `data/`. Commit both together. To share the game, ZIP the two or serve them from any static host. No chunk may exceed 80 MiB; the build stops if one does. Keep `node_modules/`, `dist/` and `artifacts/` out of source control.

### Verification

With [just](https://just.systems) installed, `just install`, `just check` and `just run` wrap these steps. `just check` verifies the packages against the lockfile and registry signatures, builds, tests, checks that every data file is beside the page and whole, and starts a race in a browser. Set `VENUM_GPU=1` to run a browser check on your graphics card.

`npm test` covers the flight model, all routes, power-ups, cinematics, combat, AI, controller input, progression, both championship formats, model dimensions and road visibility. `npm run balance` compares reproducible driving strategies on each difficulty. Browser tests use an offline Chromium session and the packaged page. Install the Playwright browser once, then run the checks you need.

```sh
npx playwright install chromium
npm run test:browser
npm run test:controls
npm run test:champion
npm run test:season
```

- `test:browser` drives a race through results and a reload.
- `test:controls` checks input, layouts, graphics changes and backups.
- `test:champion` simulates the first four wins, imports the earned save and drives the deciding race in the browser.
- `test:season` drives all nine rounds in real time and reloads between rounds. Allow about 12–15 minutes. Run `npm run test:season -- --best` to check Best of 9.

Screenshots go in `artifacts/`. Use `VENUM_PAGE=venum_launch.html` to check the repository copy.

For looks and speed: `node tools/build.mjs --frames` then `node tools/stills.mjs <world>` renders the fixed views, `tools/metrics.mjs` measures them, `tools/sheet.mjs` lays them out, and `tools/perf.mjs` records frame intervals of a live race. Restricted headless runners can set `VENUM_SINGLE_PROCESS=1`.

### How it works

Three.js gives the game physically based materials and custom shaders in a portable WebGL build. A fixed 120 Hz flight model follows the same banked 3D centerline used by the renderer. This keeps controls predictable and lets the game simulate all eight finish times and test AI without a separate physics engine.

| Location | Responsibility |
| --- | --- |
| `src/race/` | Track frames, input physics, AI, combat, results and saved progression |
| `src/view/` | The shared engine: loading, track, cameras, lighting, reflections, effects |
| `src/view/worlds/<key>/` | One module per world. [docs/WORLD_BIBLE.md](docs/WORLD_BIBLE.md) is the guide |
| `src/ui/` | Menus, HUD, controls guide and responsive layouts |
| `src/race/routes.ts` | All twelve tracks as data. The header explains the format |
| `src/game.ts`, `src/input.ts`, `src/audio.ts` | Game flow, input and synthesized effects |
| `src/music/`, `tools/music/` | The acid soundtrack: the live rack and its songs; renders and measurements |
| `tools/`, `tests/` | Build, asset generation, tuning and automated checks |

### Rebuild the 3D assets

The repository includes the finished assets. Only asset work requires Blender. With Blender 5.3 installed, run `npm run models` followed by `npm run package`, or name a group: `npm run models -- harbor`, `ships`, `surfaces` or `furniture`. Set `BLENDER` to the executable path if Blender is outside the usual macOS app location or your system path.

[tools/models.py](tools/models.py) builds track furniture (`assets/kit.glb`, `surface.png`), the three hulls (`assets/ships/`, `assets/tex/`), the shared surface sets, and each world's own kit (`tools/models/worlds/<key>/` to `assets/worlds/<key>.glb` and `assets/tex/<key>/`). The title backdrop [venum.webp](assets/venum.webp) was generated with built-in ImageGen using [this prompt](tools/cover-prompt.txt). The circuit previews and gameplay screenshot come from the 3D renderer.

## License

Venum's original code and assets use the [MIT license](LICENSE). The build includes Three.js under MIT and [Barlow](assets/Barlow-OFL.txt), [Barlow Condensed](assets/BarlowCondensed-OFL.txt) and [Play](assets/Play-OFL.txt) under the SIL Open Font License. The page embeds the license notices.
