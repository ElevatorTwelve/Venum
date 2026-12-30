// Writes music-options/README.md and index.html from the presets and the measured numbers.
import { readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SONGS } from '../../src/music/songs.mjs'
import { timing, STEMS } from '../../src/music/engine.mjs'
import { filterResponse, sequencer, kickSweep, hats } from './instruments.mjs'
import { BANDS } from './analyze.mjs'
import { ROUTES } from '../../src/race/routes.ts'

/** Where the game plays a song. */
export const world = slot =>
  ({ '': 'Not used in the game', menu: 'Menus and hangar', results: 'Results screen' })[slot] ??
  ROUTES.find(r => r.world === slot).name

const clock = s => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0')
const table = (head, rows) =>
  [head, head.map(() => '---'), ...rows].map(r => '| ' + r.join(' | ') + ' |').join('\n')
const kitName = song => [...new Set(Object.keys(song.drums.kit).map(k => k.split('.')[0]))].length === 1
  ? Object.keys(song.drums.kit).find(k => k.endsWith('.kick')).split('.')[0]
  : Object.keys(song.drums.kit).find(k => k.endsWith('.kick')).split('.')[0] + ' kick, mixed'

function knobs(song, id) {
  const { knobs, delaySend, base } = song.tb303[id]
  const span = name => {
    const lane = song.automation.find(a => a.target === id + '.' + name)
    if (!lane) return String(Number(knobs[name].toFixed(2)))
    const values = lane.points.map(p => p[1])
    return Math.min(...values).toFixed(name === 'cutoff' ? 0 : 2) + '-' + Math.max(...values).toFixed(name === 'cutoff' ? 0 : 2)
  }
  return `${id.toUpperCase()}: ${knobs.waveform}, base MIDI ${base}, cut ${span('cutoff')} Hz, res ${span('resonance')}, dist ${span('dist')}${delaySend ? ', delay' : ''}`
}

async function size(dir) {
  let total = 0
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    total += entry.isDirectory() ? await size(path) : (await stat(path)).size
  }
  return total
}

function instruments() {
  const filter = []
  for (const cutoff of [200, 500, 1500])
    for (const knob of [0, 0.5, 0.8, 0.9]) {
      const r = filterResponse(cutoff, knob)
      filter.push([cutoff, knob, r.peakHz ?? 'none', r.height === null ? '-' : r.height.toFixed(1), r.slope.toFixed(1)])
    }
  const s = sequencer()
  const k9 = kickSweep('909'),
    k8 = kickSweep('808')
  const h9 = hats('909'),
    h8 = hats('808')
  return `${table(['Cutoff set (Hz)', 'Resonance', 'Peak at (Hz)', 'Peak above level at cutoff/4 (dB)', 'Roll-off 4x to 8x cutoff (dB/oct)'], filter)}

${table(['Measured', 'Value', 'Hardware, as I understand it'], [
    ['Slide: time to 90% of an octave', s.slideMs.toFixed(0) + ' ms, envelope not retriggered', 'about 60 ms, no retrigger'],
    ['Filter envelope fall to 37%, decay at minimum / maximum', `${s.decayShort.toFixed(0)} / ${s.decayLong.toFixed(0)} ms`, '200 ms to 2 s'],
    ['Same, accented note with decay at maximum', s.decayAccent.toFixed(0) + ' ms', 'fixed, about 200 ms'],
    ['Accented against plain note, peak / RMS', `+${s.accentPeakDb.toFixed(1)} / +${s.accentRmsDb.toFixed(1)} dB`, 'clearly louder; exact figure depends on the accent knob'],
    ['Peak filter cutoff over four accents in a row', s.climb.join(', ') + ' Hz', 'climbs, the "wow"'],
    ['909 kick pitch at 3 / 20 / 50 / 120 ms', `${k9.first} / ${k9.ms20} / ${k9.ms50} / ${k9.ms120} Hz, ${k9.tailMs.toFixed(0)} ms long`, 'sweeps from about 200 Hz to about 50 Hz'],
    ['808 kick pitch at 3 / 20 / 50 / 120 ms', `${k8.first} / ${k8.ms20} / ${k8.ms50} / ${k8.ms120} Hz, ${k8.tailMs.toFixed(0)} ms long`, 'near 50 Hz, short drop, long boom'],
    ['909 hats: energy above 6 kHz, closed / open; length', `${h9.closed.above6k.toFixed(0)}% / ${h9.open.above6k.toFixed(0)}%; ${h9.closed.ms.toFixed(0)} / ${h9.open.ms.toFixed(0)} ms`, 'bright, short closed, longer open'],
    ['808 hats: energy above 6 kHz, closed / open; length', `${h8.closed.above6k.toFixed(0)}% / ${h8.open.above6k.toFixed(0)}%; ${h8.closed.ms.toFixed(0)} / ${h8.open.ms.toFixed(0)} ms`, 'bright, very short closed'],
  ])}`
}

// The names the restyled tracks had before.
const before = id => ({ name: { '09-final-lap': 'Final Lap' }[id] ?? SONGS.find(s => s.id === id).name })

export async function writeDocs(out, metrics) {
  const songs = SONGS.filter(s => metrics[s.id])
  const number = s => s.id.slice(0, 2)
  const options = table(
    ['#', 'Name', 'Plays in', 'BPM', 'Key', 'Bars', 'Length', 'Kit', '303 settings', 'Hook'],
    songs.map(s => [
      number(s), `[${s.name}](${s.id}.flac)<br>${s.style}`, world(s.slot), s.bpm, s.key, timing(s).bars, clock(timing(s).seconds),
      kitName(s), knobs(s, 'a') + '<br>' + knobs(s, 'b'), s.hook,
    ]),
  )
  const grid = table(
    ['#', 'BPM', 'Bars', 'File samples', 'Error from bars x 4 beats (samples)', 'Kicks found', 'Worst kick off the beat, kick track / full mix (ms)', 'Loop step'],
    songs.map(s => {
      const m = metrics[s.id]
      return [number(s), s.bpm, m.bars, m.samples, Math.abs(m.lengthError).toFixed(2), m.kicks.count,
        `${m.kicks.maxMs.toFixed(1)} / ${m.kicks.mixMaxMs.toFixed(1)}`, m.seam.toFixed(2)]
    }),
  )
  const levels = table(
    ['#', 'LUFS (own / ffmpeg)', 'True peak dBFS', 'Crest dB', 'Below 80 Hz %', ...BANDS.map(b => b[0]), 'Stereo / bass corr.', 'DC'],
    songs.map(s => {
      const m = metrics[s.id]
      return [number(s), `${m.lufs.toFixed(1)} / ${m.ebur.lufs}`, m.ebur.peak, m.crest.toFixed(1), m.below80.toFixed(0),
        ...m.bands.map(v => v.toFixed(0)), `${m.correlation.toFixed(2)} / ${m.bassCorrelation.toFixed(2)}`, m.dc.toFixed(4)]
    }),
  )
  const loud = table(
    ['#', 'Perceived', 'Short-term 95th / max', 'Momentary max', 'Integrated', 'Range LU', 'Crest dB', '2-6 kHz (3 s)', 'Brightness dB'],
    songs.map(s => {
      const m = metrics[s.id]
      const p = m.perception
      return [number(s), p.perceived.toFixed(1), `${p.level.toFixed(1)} / ${p.short.toFixed(1)}`, p.momentary.toFixed(1),
        p.integrated.toFixed(1), p.range.toFixed(1), m.crest.toFixed(1), p.harsh.toFixed(1), p.brightness.toFixed(1)]
    }),
  )
  const measured = instruments()

  // The restyled tracks, each beside the owner's Race-Tron and the version it replaced.
  const owner = metrics['15-race-tron']
  const groups = ['01-pit-lane-acid', '13-hangar-light', '09-final-lap']
    .map(id => ({ song: songs.find(s => s.id === id), before: metrics['ref-' + id + '-before'] }))
    .filter(g => g.song && g.before)
  const figures = (name, m) => {
    const p = m.perception
    return [name, m.bpm, p.integrated.toFixed(1), p.level.toFixed(1), p.short.toFixed(1), m.share2to6.toFixed(2),
      p.harsh.toFixed(1), m.crest.toFixed(1), m.below80.toFixed(0)]
  }
  const beside = table(
    ['Track', 'BPM', 'Integrated LUFS', 'Short-term 95th', 'Short-term max', '2-6 kHz share %', '2-6 kHz (3 s)', 'Crest dB', 'Below 80 Hz %'],
    [
      ...(owner ? [figures('Race-Tron (reference)', owner)] : []),
      ...groups.flatMap(g => [
        figures(before(g.song.id).name + ' (before)', g.before),
        figures(g.song.name + ' (after)', metrics[g.song.id]),
      ]),
    ],
  )

  const readme = folder => `# The Venum soundtrack

${songs.length} original acid tracks in the style of the Propellerhead ReBirth RB-338: two 303 bass lines, 909 and
808 drums, sub, delay, pattern filter and compressor. These are the songs the game plays, live, from the
same code. Open \`index.html\` by double-clicking it.

Strict 4/4 throughout: 16 steps per bar, sections of 8 bars, kick on the quarter notes, one tempo
per track, loop on a bar line. No vocals. Everything is synthesized by \`src/music\`; no samples,
recordings or external services.

## Tracks

${options}

Each file is the whole arrangement once. In the game the first 8 bars are the intro (bars 5 to 8 repeat
while the grid waits, and GO cuts to bar 9), bars 9 onwards repeat for as long as the race lasts, the last
lap jumps to the peak with an extra ride (the three restyled tracks add a soft open hat instead) and a
wider filter, boost opens the 303 filters, and a wreck or the pause screen closes a low-pass over
everything. Those reactions are not in the files. Race-Tron, the main theme, has no intro or named
sections and is not in blocks of 8: in the menus and hangar all of it repeats from the top.

Knob ranges are automated over the track. "Delay" is a dotted-eighth echo. Each FLAC is a lossless seamless loop.
Every track also has stems (\`stems/<name>/\`: ${STEMS.join(', ')}; Opus). Stems add up to the mix as it was
before the compressor's saturation and limiter, so their sum needs a limiter. In the eleven unrestyled tracks the
second bass (303b) joins after the first four bars, so its stem starts silent.

## Restyled after Race-Tron, to compare

${beside}

Race-Tron is the owner's own track, the game's main theme (\`src/music/race-tron.json\`). The "before" versions are kept in \`tools/music/before/\` for this comparison only. The
file names keep the old id (\`09-final-lap\` is Thunderhead) so saved versions of the track still match.
The other 11 tracks are unchanged. The three restyled ones start with the basses alone, so their stems
other than 303a, 303b and sub start silent.

## Regenerate

\`\`\`sh
node tools/music/render.mjs               # everything here
node tools/music/render.mjs undercroft    # only matching names
node tools/music/calibrate.mjs            # after changing a preset or the engine
\`\`\`

Needs \`ffmpeg\`. The same code gives the same bytes on the same Node and ffmpeg versions.
The songs are written in \`src/music/songs.mjs\` and saved as JSON in \`tools/music/presets/\`; the
engine is described in \`tools/music/README.md\`.
Folder size: ${folder} MB.

## Time and loop checks

${grid}

Kicks are found by matching the kick drum against the rendered kick track, so one off the beat
would show. The full-mix figure searches for the same kicks under the bass within 40 ms either way;
overlapping bass blurs it, so treat figures above a few milliseconds as limits of the method, not as
timing (the rack places every kick from one clock). "Loop step" under 1 means the jump at the loop point is smaller than ordinary
sample-to-sample steps.

## Loudness

${loud}

Tracks are levelled on "perceived": the 95th percentile of 3 s loudness, plus half of however much more
2-6 kHz energy a track has than usual (see \`tools/music/README.md\`). Integrated LUFS is allowed to differ.

## Level and spectrum

${levels}

Targets: every track near -10.3 perceived (the three restyled ones a quarter dB under, where Race-Tron is), crest 8 to 11 dB, true peak under -1 dBFS, DC near 0, bass mono.
"Below 80 Hz" is the share of total power there (kick and sub). The band columns are each band's share of
total power in dB.

## Instruments against the hardware

${measured}

The right-hand column is from my knowledge of the machines, not a measurement of real units. The
filter is a diode-ladder model: at resonance 0 it is very soft, and the peak grows and tracks the
knob as resonance rises, weakening at low cutoff settings. It approaches 24 dB per octave far above
cutoff and is gentler close to it.

## Pictures

\`spectrograms/303-filter-sweep.png\` shows one low note while the cutoff goes up and down: the bright
band is the resonant peak moving. \`spectrograms/\` has one image per track, and the 303 A line alone
for 01 and 08.

## Limits

- Nobody has listened to these while making them. The numbers above are the checks.
- The 303, 909 and 808 are models. They follow the machines' behaviour but are not circuit
  simulations, and they were not compared against recordings. The 909 hats and cymbals on the real
  machine are samples; these are synthesized and will sound different.
- ReBirth's distortion and compressor have their own character. These are simple equivalents.
- The riffs were written without hearing them. Expect to like some more than others, and treat
  this round as a way to choose a direction.
- The lowest notes are around 33 to 55 Hz. Small laptop speakers will not reproduce them.
`

  const card = (s, name = number(s) + '  ' + s.name) => ({
    id: s.id, name, lufs: metrics[s.id].lufs, hook: s.hook,
    info: [world(s.slot), s.style, s.bpm + ' BPM', s.key, timing(s).bars + ' bars', clock(timing(s).seconds), kitName(s), metrics[s.id].lufs.toFixed(1) + ' LUFS'].join(' · '),
    stems: STEMS,
  })
  const plain = (id, name, m, hook) => ({
    id, name, lufs: m.lufs, hook,
    info: [m.bpm + ' BPM', m.key, clock(m.seconds), m.lufs.toFixed(1) + ' LUFS'].join(' · '),
  })
  const reference = owner && plain('15-race-tron', 'Race-Tron (reference)', owner, "The owner's own track")
  const sections = [
    ...groups.map(g => ({
      title: g.song.name + ': reference, before, after',
      cards: [
        ...(reference ? [reference] : []),
        plain(g.song.id + '-before', before(g.song.id).name + ' (before)', g.before, 'The version this replaces'),
        card(g.song, g.song.name + ' (after)'),
      ],
    })),
    { title: groups.length ? 'The other tracks, unchanged' : 'Tracks', cards: songs.filter(s => !groups.some(g => g.song === s)).map(s => card(s)) },
  ]
  const page = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Venum soundtrack</title>
<style>
  body { font: 15px/1.45 system-ui, sans-serif; background: #0c0f0c; color: #e6eee4; max-width: 62rem; margin: 0 auto; padding: 1rem 1rem 10rem }
  article { display: grid; grid-template-columns: 1fr auto; gap: .2rem 1rem; padding: .8rem; border-bottom: 1px solid #263026 }
  article.on { background: #172017 }
  h2 { font-size: 1.05rem; margin: 0 } p { margin: 0; color: #9fae9c }
  button { font: inherit; color: inherit; background: #202a20; border: 1px solid #435543; border-radius: 6px; padding: .35rem .8rem; cursor: pointer }
  button[aria-pressed=true] { background: #7a9a12; border-color: #c4f03a; color: #0c0f0c }
  .stems { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: .8rem; align-items: center }
  footer { position: fixed; inset: auto 0 0 0; background: #141c14; padding: .7rem 1rem; display: flex; flex-wrap: wrap; gap: .8rem; align-items: center; justify-content: center }
  audio { width: min(34rem, 100%) }
</style>
<h1>Venum soundtrack</h1>
<p>To compare two tracks, mark one A and one B, then press X. "Match loudness" keeps the louder one
from winning. Use headphones or speakers with real bass. A browser may hiccup when a track repeats;
the files themselves loop cleanly.</p>
<main></main>
<footer>
  <strong id="now">Nothing playing</strong>
  <audio id="player" controls loop></audio>
  <button id="switch">Switch A/B (X)</button>
  <label><input type="checkbox" id="match"> match loudness</label>
</footer>
<script>
const SECTIONS = ${JSON.stringify(sections)}
const TRACKS = SECTIONS.flatMap(s => s.cards)
const player = document.getElementById('player')
const slots = { A: null, B: null }
let current = null
let layers = []
const quietest = Math.min(...TRACKS.map(t => t.lufs))
const volume = () => {
  player.volume = current && document.getElementById('match').checked ? 10 ** ((quietest - current.lufs) / 20) : 1
}
function stopStems() {
  for (const a of layers) a.pause()
  for (const b of document.querySelectorAll('.stemplay')) b.textContent = 'Play stems'
  layers = []
}
function play(track, at = 0) {
  stopStems()
  if (track.id !== current?.id) {
    current = track
    player.src = track.id + '.flac'
    player.onloadedmetadata = () => { player.currentTime = at % player.duration }
  }
  volume()
  player.play()
  paint()
}
function paint() {
  document.getElementById('now').textContent = current ? current.name : 'Nothing playing'
  for (const card of document.querySelectorAll('article')) {
    const id = card.dataset.id
    const on = current?.id === id
    card.classList.toggle('on', on)
    card.querySelector('.play').textContent = on && !player.paused ? 'Pause' : 'Play'
    for (const slot of ['A', 'B']) card.querySelector('.' + slot).setAttribute('aria-pressed', slots[slot]?.id === id)
  }
}
for (const section of SECTIONS) {
  const heading = document.createElement('h3')
  heading.textContent = section.title
  document.querySelector('main').append(heading)
  for (const t of section.cards) {
    const card = document.createElement('article')
    card.dataset.id = t.id
    card.innerHTML = '<div><h2></h2><p></p><p></p></div><div><button class="play">Play</button> <button class="A">A</button> <button class="B">B</button></div>'
    card.querySelector('h2').textContent = t.name
    const [info, hook] = card.querySelectorAll('p')
    info.textContent = t.info
    hook.textContent = t.hook
    card.querySelector('.play').onclick = () => (current?.id === t.id && !player.paused ? player.pause() : play(t, player.currentTime))
    for (const slot of ['A', 'B']) card.querySelector('.' + slot).onclick = () => { slots[slot] = t; paint() }
    if (t.stems) {
      const row = document.createElement('div')
      row.className = 'stems'
      row.innerHTML = '<button class="stemplay">Play stems</button>'
      for (const s of t.stems) {
        const label = document.createElement('label')
        const input = document.createElement('input')
        input.type = 'checkbox'
        input.checked = true
        input.setAttribute('checked', '')
        input.value = String(s)
        label.append(input, ' ' + s)
        row.append(label)
      }
      const button = row.querySelector('button')
      const boxes = [...row.querySelectorAll('input')]
      const mute = () => layers.forEach((a, i) => { a.muted = !boxes[i].checked })
      button.onclick = () => {
        const running = button.textContent === 'Stop stems'
        stopStems()
        if (running) return
        player.pause()
        layers = t.stems.map(s => {
          const a = new Audio('stems/' + t.id + '/' + s + '.ogg')
          a.loop = true
          a.volume = 0.7
          return a
        })
        mute()
        Promise.all(layers.map(a => new Promise(r => { a.oncanplaythrough = r; a.load() })))
          .then(() => layers.forEach(a => a.play()))
        button.textContent = 'Stop stems'
      }
      for (const box of boxes) box.onchange = mute
      card.append(row)
    }
    document.querySelector('main').append(card)
  }
}
// Separate audio elements drift a little; pull the layers back to the first.
setInterval(() => {
  const [lead, ...rest] = layers
  if (!lead || lead.paused) return
  for (const a of rest) if (Math.abs(a.currentTime - lead.currentTime) > 0.04 && lead.currentTime > 0.5) a.currentTime = lead.currentTime
}, 1000)
function swap() {
  const next = current && current.id === slots.A?.id ? slots.B : slots.A || slots.B
  if (next) play(next, player.currentTime)
}
document.getElementById('switch').onclick = swap
document.addEventListener('keydown', e => { if (e.key.toLowerCase() === 'x') swap() })
document.getElementById('match').onchange = volume
player.onplay = player.onpause = paint
</script>
`
  await writeFile(join(out, 'index.html'), page)
  await writeFile(join(out, 'README.md'), readme('...'))
  await writeFile(join(out, 'README.md'), readme(Math.round((await size(out)) / 1e6)))
}
