# The Venum acid rack

A software rack in the spirit of ReBirth RB-338: two TB-303 style voices, a sine sub, TR-909 and
TR-808 style drums, delay, reverb, a pattern-controlled filter, compressor and limiter, driven by
16-step patterns in strict 4/4. Everything is synthesized. No samples.

## Files

The engine is in `src/music/`, and the game and these tools run the same files. This folder holds the
Node tools.

| File | Job | Runs in |
| --- | --- | --- |
| `src/music/engine.mjs` | The rack, sequencer and `renderLoop` | anywhere |
| `src/music/tb303.mjs`, `drums.mjs`, `fx.mjs`, `dsp.mjs` | Voices and effects | anywhere |
| `src/music/songs.mjs`, `levels.mjs` | The soundtrack and its calibrated levels | anywhere |
| `src/music/race-tron.json` | The main theme (menus and hangar), as the owner exported it | anywhere |
| `src/music/deck.mjs` | Plays one song at a time from plain messages, with fades | anywhere |
| `src/music/worklet.mjs` | The `AudioWorkletProcessor` around the deck | audio thread |
| `src/music/player.ts` | The game's side: loads the worklet, sends cues | browser |
| `render.mjs`, `calibrate.mjs`, `docs.mjs` | Files, levels and the audition page | Node |
| `analyze.mjs`, `instruments.mjs` | Measurements | anywhere |
| `src/music/model.mjs`, `library.mjs` | The workstation's song editing, checks, saving and race choices | anywhere |
| `src/music/meter.mjs` | K-weighting, loudness and true peak, live and offline | anywhere |

"Anywhere" means no Node or browser APIs.

`tools/build.mjs` bundles `worklet.mjs` into a string inside the page. The player loads it from a data
URL, which works from `file://` (a Blob URL does not there). If a browser has no AudioWorklet, the deck runs on the main thread
through a `ScriptProcessorNode`.

```sh
node tools/music/render.mjs [name...]   # rebuild music-options/ (all of it, or matching names)
node tools/music/calibrate.mjs          # after changing a song or the engine
```

## Engine API

```js
import { setRate } from './src/music/dsp.mjs'
import { createRack, renderLoop, timing } from './src/music/engine.mjs'

setRate(sampleRate)          // before createRack; default 44100
const rack = createRack(song)
rack.process(left, right, frames)          // next frames, any block size, sample accurate
rack.setParam('a.cutoff', 800)             // glides to the value
rack.seek(step)                            // jump to a step (16 per bar)
rack.loop(from, to)                        // repeat those bars; playing from before `from` runs in
rack.jump(bar)                             // move there at the next bar line
rack.refresh()                             // after editing song.chain
rack.latency                               // samples of limiter look-ahead
rack.position                              // current step, for a playhead
rack.update(song)                          // swap in an edited song while it plays
rack.hold(on)                              // stop the sequencer; tails and auditions still sound
rack.audition(name, { note, accent, through }) // one drum ('909.kick') or bass note ('a', 'b');
                                           // `through` sounds a drum even while muted
rack.reduction()                           // compressor gain reduction in dB since last asked

renderLoop(song, { stems: true })          // { audio: [L, R], stems } as one seamless loop
timing(song)                               // { bars, step, length, seconds }
```

Patterns are read from `song` at each step, so editing a step or a drum lane takes effect at the
next step. `process` also accepts a `stems` object (`{ '303a': [L, R], ... }`) filled from index 0.

## Song format (`kent-338/1`, plain JSON)

Songs tagged with the earlier format name (see `FORMERLY` in `model.mjs`) load as before and are written
with the current one.

```jsonc
{
  "format": "kent-338/1", "id": "...", "name": "...",
  "slot": "harbor",    // where the game plays it: a world key, "menu", "results", or "" for no set place
  "bpm": 122,          // 60 to 200
  "shuffle": 0,        // 0 to 0.2 of a step; delays every second sixteenth
  "seed": 1,           // noise sweeps repeat exactly
  "tb303": {
    "a": {             // "b" has the same shape
      "base": 33,      // MIDI note that step note 0, octave 0 plays
      "level": 0.5, "pan": 0, "delaySend": 0, "reverbSend": 0.04,
      "knobs": { "waveform": "saw", "tune": 0, "cutoff": 400, "resonance": 0.75,
                 "envMod": 0.55, "decay": 0.35, "accent": 0.75, "dist": 0.1 },
      "patterns": {
        "A1": [ /* exactly 16 steps */
          { "gate": "note", "note": 0, "octave": 0, "accent": true, "slide": false },
          { "gate": "tie" },
          { "gate": "rest" }
        ]
      }
    }
  },
  "drums": {
    "kit": { "909.kick": { "level": 0.68, "pan": 0, "send": 0, "tune": 0, "decay": 1, "drive": 2.2 } },
    "patterns": { "block1": { "909.kick": "x...x...x...x..." } }
  },
  "sub": { "level": 0.42 },
  "delay": { "steps": 3, "feedback": 0.45, "level": 0.3 },
  "reverb": { "level": 0.18, "seconds": 1.4 },
  "pcf": { "steps": "9372946293729578" },
  "compressor": { "threshold": -10, "ratio": 3, "attack": 0.012, "release": 0.13 },
  "master": { "gain": 0.45, "drive": 5.9 },
  "automation": [ { "target": "a.cutoff", "points": [[0, 220], [8, 420]] } ],  // [bar, value]
  "chain": [
    { "bars": 8, "a": ["A1"], "b": [], "drums": ["block1"],
      "crash": true, "pcf": false, "bed": false, "rise": 0 }
  ],
  "cues": { "hold": 4, "drop": 8, "peak": 40 },  // bars: intro repeat, GO, last lap
  "loop": [8, 64]                                // bars that repeat
}
```

- **Step.** `note` 0 to 12 semitones above `base`, `octave` -2 to 2. `slide` means "slide into this
  step from the one before" (the hardware marks the step before). `tie` holds the previous note.
- **Chain.** Each entry plays for `bars`, cycling through its pattern lists one bar at a time.
  An empty list is silent. `pcf` filters both 303s with `pcf.steps` (0 to 9 per step). `rise` is the
  number of bars at the end of the entry with a noise sweep. `bed` adds a quiet noise floor.
- **Drum lanes.** 16 characters: `X` accent, `x` hit, `o` soft, `.` rest. Instruments: `kick snare
  clap closed open ride crash rim clave low high cowbell`, each as `808.name` or `909.name`.

Optional fields, absent in the built-in tracks (the dark style ones set `mixer.d9.delaySend` for the echo on the kick):

- A chain entry may name each drum machine's pattern apart, in `d8` and `d9`, and may set `sweep`:
  a run of such bars carries one rising noise. Patterns shorter than 16 steps (steps, or lane
  characters) start over within the bar.
- `mixer`: `{ a, b, d8, d9 }`, each `{ level, pan, delaySend, dist, distOn, mute, solo }`. The basses
  take `level`, `pan`, `delaySend` and `dist` from their own part; `mixer` holds their mute, solo and
  distortion switch. Kit entries may also hold `mute` and `solo`. A soloed voice narrows its machine's
  channel solo to itself. A hit that cannot be heard does nothing else either: a muted kick ducks
  nothing (the sub belongs to bass A and keeps playing) and a muted closed hat cuts off no open hat.
- `pcf.cutoff` (220 Hz), `pcf.resonance` (3), `pcf.on` (overrides the bars' `pcf`), `master.volume`.
- `base`: the built-in track a saved song is a version of. `studio: 1`: one chain entry per bar,
  patterns named by bank slot (`A1` to `D8`; `d8.A1`, `d9.A1` for the drum machines).

`model.sanitizeSong` rebuilds any song from outside field by field, with every value clamped; it
caps a song at 256 bars and 128 patterns a device, and an imported file at 512 KB.

## The main theme

`15-race-tron` plays in the menus and the hangar. It is the owner's workstation song, read from
`src/music/race-tron.json` through `model.sanitizeSong`; `songs.mjs` adds only its id, place,
target and empty cues. Change the music there, not in code. It has no entry in `levels.mjs`: its own
master already meets the -10.55 target, and `calibrate.mjs` skips workstation songs. "Hangar Light"
(`13-hangar-light`), which had the menus before, stays built in with no set place. A player's "my
version" of it still plays in the menus until they have a version of the theme.

## Race-Tron style sheet

Measured from the owner's track `Race-Tron` (rendered with this engine) on 2026-12-29. Tracks in this
style follow it; `tests/music.test.mjs` guards the starred lines. Write new lines in its manner, never
its own patterns.

| | Race-Tron | For tracks in the style |
| --- | --- | --- |
| Tempo | 120 BPM, shuffle 0, D minor | 114-124 * |
| Form | 21 bars (42 s): basses alone 3, + 909 kick 4, + 808 kit 5, basses 3, + kick 3, + kit 3 | basses start alone *; 8 and 16 bar phrases, one element added or removed |
| 303 A notes a bar | 7 (MIDI 26-33, median 28) | 4.9-9.1 * |
| 303 B notes a bar | 5 (MIDI 50-53, median 52) | 3.5-6.5 *; B rarely starts on a step where A does * |
| Waveform, distortion | square, 0 (both) | the same * |
| 303 A | cutoff 162 Hz, resonance 0.95, env mod 0.42, decay 0.57 s, accent 0.63, level 0.61; no accented or slid steps | cutoff 110-220, resonance 0.85-0.95 |
| 303 B | cutoff 420 Hz, resonance 0.08, env mod 0.28, decay 0.58 s, accent 0.69, level 0.27 | cutoff 300-560, resonance under 0.15 |
| Filter moves | none | slow, over 8 bars or more |
| Sends | 303s: delay 0, reverb 0.04 | B may take a little of both |
| 909 kick | four to the floor, level 0.97, tune -1, decay 1.15, reverb send 0.45, channel delay send 0.62 | level 0.8-0.98, delay send 0.5 or more * |
| 808 kick | pickup `....x...x...xxxx`, level 0.68 | a pickup in the last bar of a phrase at most |
| 808 closed hat | `X..XX.X..XX.....`, level 0.43 | syncopated, 2-6 a bar |
| 808 low tom | `...x.x.x.x..x.x.`, level 0.34 | off the beat, 1-4 a bar |
| 808 open hat | `.x...x..x..xx...`, level 0.34 | sparse |
| 808 snare | one accented hit on the first beat of each kit bar, level 0.34; no ride | rare and quiet; no ride * |
| Delay | 3 steps (375 ms), feedback 0.4, level 0.3 | 3 steps, feedback 0.4-0.55 |
| Reverb | level 0.18, 1.4 s | up to 0.24 and 2.4 s for the calm one |
| Sub, compressor | 0.5; -10 dB, 2:1, 25 ms, 200 ms | the same |
| Loudness | integrated -11.6, short-term 95th -10.5, max -10.4 LUFS, crest 9.6 dB | perceived target -10.55 |
| Spectrum (share of power) | below 80 Hz 75 %, 80-250 Hz 20 %, 250 Hz-2 kHz 4 %, 2-6 kHz 0.05 %, above 6 kHz 0.3 % | close to this: under 0.3 % at 2-6 kHz |
| Stems (LUFS) | kick -6.7, 303b -14.2, 303a -15.3, sub -17.1, drums -17.1, fx -26.8 | the kick leads by 6 dB or more |

## Levelling

Equal integrated LUFS did not sound equal. `calibrate.mjs` levels each track on `perception().perceived`
from `analyze.mjs`:

1. `level`: the 95th percentile of 3 s (short-term) K-weighted loudness over the loop.
2. `harsh`: the same figure for 2-6 kHz alone, where rides, open hats, snare wires and resonance sit.
3. `brightness = harsh - level`. Each dB above -11 adds half a dB to `perceived` (dark tracks are
   not turned up to compensate).

Each track's master `drive` is set so that `perceived` meets `master.target` (-10.3; a track's `trim`
lowers it; the dark style tracks and the main theme are set to -10.55, where Race-Tron measures). `tests/music.test.mjs` guards it: perceived within 0.4 dB of target, brightness under
-9.5, short-term spread across tracks, true peak under -1 dBFS, and the second bass within 7 LU of the
first.

## Parameters for `setParam`

| Path | Range | Notes |
| --- | --- | --- |
| `tempo` | 60 to 200 BPM | |
| `shuffle` | 0 to 0.2 | |
| `a.waveform` | `'saw'`, `'square'` | crossfades |
| `a.tune` | -12 to 12 semitones | |
| `a.cutoff` | 60 to 5000 Hz | taking a knob over stops its automation lane |
| `a.resonance`, `a.envMod`, `a.accent`, `a.dist` | 0 to 1 | resonance never fully self-oscillates |
| `a.decay` | 0.2 to 2 s | accented notes always use 0.2 s |
| `a.level`, `a.delaySend`, `a.reverbSend` | 0 to 1 | |
| `a.pan` | -1 to 1 | |
| `drum.909.kick.level` | 0 to 1 | |
| `drum.909.kick.tune` | -12 to 12 semitones | rebuilds the sound, next hit onward |
| `drum.909.kick.decay` | 0.25 to 3 | multiplier; rebuilds the sound |
| `drum.909.kick.drive` | 1 to 6 | kick only |
| `sub.level`, `delay.level`, `reverb.level` | 0 to 1 | |
| `delay.feedback` | 0 to 0.9 | |
| `delay.steps` | 1 to 8 sixteenths | |
| `pcf.steps` | 16 digits | |
| `compressor.threshold` | -30 to 0 dB | |
| `compressor.ratio` | 1 to 10 | |
| `compressor.attack`, `compressor.release` | 0.001 to 0.5 s | |
| `master.gain` | 0 to 2 | into the compressor |
| `master.drive` | -12 to 24 dB | into the saturator and limiter |

The `b` paths mirror `a`. Four more are for playing live, and are neutral until moved:

| Path | Range | Notes |
| --- | --- | --- |
| `perform.cutoff` | 0.25 to 4 | multiplies both 303 cutoffs |
| `perform.lowpass` | 100 to 20000 Hz | over the whole mix; 20000 is out of the way |
| `perform.level` | 0 to 1 | output level |
| `perform.lift` | 0 or 1 | adds the song's `lift` drum pattern |

## Deck messages

`createDeck().apply(message)`, or `Music.send(message)` in the game. Bars count from 0.

| Message | Effect |
| --- | --- |
| `{type:'load', song, loop, seek}` | Fade the current song out and start this one |
| `{type:'cue', loop, seek, jump}` | Set the loop, move now, or move at the next bar line |
| `{type:'set', path, value}` | `setParam`; `perform.*` values carry over to the next song |
| `{type:'pattern', part, id, value}` | Replace a 303 pattern (`part` `'a'`, `'b'`) or a drum pattern (`'drums'`) |
| `{type:'chain', value}` | Replace the song's chain |
| `{type:'run', on}` | Stop and resume without losing the place |

## Workstation messages

The deck also takes `{type:'update', song, loop}`, `{type:'transport', playing}`,
`{type:'audition', name, note, accent, through}`, `{type:'sound', name, set, buffer}` (a drum sound built on the
main thread) and `{type:'meters', on, reset}`. With meters on, the worklet reports position, time,
tempo, peak, loudness and gain reduction about 40 times a second.
