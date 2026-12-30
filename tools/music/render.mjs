// node tools/music/render.mjs [name...]   rebuild music-options/ from the presets
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, unlink, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RATE, randomSource } from '../../src/music/dsp.mjs'
import { renderLoop, timing, STEMS } from '../../src/music/engine.mjs'
import { drumSound } from '../../src/music/drums.mjs'
import { createVoice } from '../../src/music/tb303.mjs'
import { measure, kickGrid } from './analyze.mjs'
import { SONGS } from '../../src/music/songs.mjs'
import { writeDocs } from './docs.mjs'

const OUT = fileURLToPath(new URL('../../music-options/', import.meta.url))
const PRESETS = fileURLToPath(new URL('./presets/', import.meta.url))

function wav(bus, seed = 1) {
  const n = bus[0].length
  const file = Buffer.alloc(44 + n * 4)
  file.write('RIFF', 0)
  file.writeUInt32LE(36 + n * 4, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(2, 22)
  file.writeUInt32LE(RATE, 24)
  file.writeUInt32LE(RATE * 4, 28)
  file.writeUInt16LE(4, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(n * 4, 40)
  const random = randomSource(seed)
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 2; c++) {
      const v = Math.round(bus[c][i] * 32767 + random() - random())
      file.writeInt16LE(Math.max(-32768, Math.min(32767, v)), 44 + i * 4 + c * 2)
    }
  return file
}

const ffmpeg = args => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args])
const EXACT = ['-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact']

const spectrogram = (source, png, stop = 16000) =>
  ffmpeg(['-i', source, '-lavfi', `aformat=channel_layouts=mono,showspectrumpic=s=1400x600:legend=1:fscale=log:scale=log:color=intensity:start=25:stop=${stop}:drange=90`, png])

/** An independent reading from ffmpeg's EBU R128 meter. */
function ebur128(source) {
  const run = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', source, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' })
  const summary = run.stderr.slice(run.stderr.lastIndexOf('Summary:'))
  return {
    lufs: Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)[1]),
    peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)[1]),
  }
}

/** One low note repeated while the cutoff knob is swept up and down, to see the filter move. */
function sweep() {
  const synth = createVoice({ cutoff: 200, resonance: 0.85, envMod: 0, accent: 0 })
  const out = new Float32Array(RATE * 8)
  for (let at = 0; at < out.length; at += 4410) {
    if (at % RATE === 0) synth.noteOn(33, RATE)
    const t = at / out.length
    synth.knobs.cutoff.target = 200 * 16 ** (1 - Math.abs(2 * t - 1))
    synth.process(out, at, Math.min(out.length, at + 4410))
  }
  return [out.map(v => v * 0.4), out.map(v => v * 0.4)]
}

const args = process.argv.slice(2)
const picked = args.length ? SONGS.filter(s => args.some(name => s.id.includes(name))) : SONGS
if (!picked.length) throw new Error('No preset matches. Known: ' + SONGS.map(s => s.id).join(' '))
for (const dir of [join(OUT, 'spectrograms'), PRESETS, ...SONGS.map(s => join(OUT, 'stems', s.id))])
  await mkdir(dir, { recursive: true })
const metricsFile = join(OUT, 'metrics.json')
const metrics = JSON.parse(await readFile(metricsFile, 'utf8').catch(() => '{}'))
const scratch = await mkdtemp(join(tmpdir(), 'venum-music-'))
const temp = join(scratch, 'render.wav')

// Heard on the audition page only, next to the restyled tracks: what each of them replaced.
const readSong = path => readFile(new URL(path, import.meta.url), 'utf8').then(JSON.parse)
const references = []
for (const id of ['01-pit-lane-acid', '09-final-lap', '13-hangar-light']) {
  if (!picked.some(s => s.id === id)) continue
  const song = await readSong('./before/' + id + '.json')
  references.push([id + '-before', song])
}
for (const [name, song] of references) {
  const { audio } = renderLoop(song)
  await writeFile(temp, wav(audio, song.seed))
  const file = join(OUT, name + '.flac')
  ffmpeg(['-i', temp, '-c:a', 'flac', ...EXACT, file])
  metrics['ref-' + name] = { bpm: song.bpm, key: song.key, ...measure(audio), seconds: timing(song).seconds, ebur: ebur128(file) }
  console.log(name.padEnd(28), 'rendered for comparison')
}
delete metrics['ref-00-race-tron']

for (const song of picked) {
  const started = performance.now()
  // Render from the serialised preset, which is exactly what the game would load.
  const text = JSON.stringify(song)
  await writeFile(join(PRESETS, song.id + '.json'), text + '\n')
  const preset = JSON.parse(text)
  const { audio, stems } = renderLoop(preset, { stems: true })
  await writeFile(temp, wav(audio, preset.seed))
  const file = join(OUT, song.id + '.flac')
  ffmpeg(['-i', temp, '-c:a', 'flac', ...EXACT, file])
  spectrogram(file, join(OUT, 'spectrograms', song.id + '.png'))
  const { bars, length, seconds } = timing(preset)
  const m = {
    world: preset.slot,
    bpm: preset.bpm,
    key: preset.key,
    ...measure(audio),
    bars,
    seconds,
    samples: audio[0].length,
    lengthError: audio[0].length - (bars * 4 * 60 * RATE) / preset.bpm,
    kicks: kickGrid(stems.kick, audio, drumSound(...preset.drums.kit['909.kick'] ? ['909', 'kick', preset.drums.kit['909.kick']] : ['808', 'kick', preset.drums.kit['808.kick']]), preset.bpm),
    ebur: ebur128(file),
  }
  if (length !== m.samples) throw new Error('Wrong loop length')
  metrics[song.id] = m
  for (const name of STEMS) {
    await writeFile(temp, wav(stems[name], preset.seed))
    ffmpeg(['-i', temp, '-c:a', 'libopus', '-b:a', '128k', ...EXACT, join(OUT, 'stems', song.id, name + '.ogg')])
  }
  // Two tracks also get a picture of the 303 A line alone.
  if (/^0[18]-/.test(song.id)) {
    await writeFile(temp, wav(stems['303a'], preset.seed))
    spectrogram(temp, join(OUT, 'spectrograms', song.id + '-303a.png'))
  }
  console.log(
    `${song.id.padEnd(20)} perceived ${m.perception.perceived.toFixed(1)} short ${m.perception.short.toFixed(1)} bright ${m.perception.brightness.toFixed(1)} ${m.lufs.toFixed(1)} LUFS (ffmpeg ${m.ebur.lufs}) crest ${m.crest.toFixed(1)} TP ${m.ebur.peak} sub ${m.bands[0].toFixed(1)} ` +
      `kicks ${m.kicks.count} off ${m.kicks.maxMs.toFixed(1)}/${m.kicks.mixMaxMs.toFixed(1)} ms match ${m.kicks.mixMatch.toFixed(2)} seam ${m.seam.toFixed(2)} ${((performance.now() - started) / 1000).toFixed(0)}s`,
  )
}
await writeFile(temp, wav(sweep()))
spectrogram(temp, join(OUT, 'spectrograms', '303-filter-sweep.png'), 8000)
await unlink(temp)
await rmdir(scratch)
await writeFile(metricsFile, JSON.stringify(metrics, null, 2) + '\n')
await writeDocs(OUT, metrics)
