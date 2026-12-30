// Finds each preset's mixer gain (into the compressor) and master drive for its perceived-loudness target,
// (see perception() in analyze.mjs)
// and writes them to levels.mjs. Run after changing a preset or the engine: the rack itself uses
// fixed values, so a song sounds the same live as in the rendered file.
// node tools/music/calibrate.mjs
import { writeFile } from 'node:fs/promises'
import { db, stereo } from '../../src/music/dsp.mjs'
import { renderLoop } from '../../src/music/engine.mjs'
import { createOutput } from '../../src/music/fx.mjs'
import { perception } from './analyze.mjs'
import { SONGS } from '../../src/music/songs.mjs'

const levels = {}
for (const song of SONGS) {
  // A song composed in the workstation keeps the levels it was given there.
  if (song.studio) continue
  // Level the raw mix on its near-peak, so one stray spike does not set the compressor.
  song.master = { ...song.master, gain: 1, drive: 0 }
  const raw = renderLoop(song, { tap: true }).tap
  const n = raw.gain.length
  const peaks = Float32Array.from({ length: Math.floor(n / 8) }, (_, i) =>
    Math.abs(raw.bus[0][i * 8] / raw.gain[i * 8]),
  ).sort()
  song.master.gain = 0.6 / peaks[Math.floor(peaks.length * 0.998)]
  const bus = renderLoop(song, { tap: true }).tap.bus

  const finish = drive => {
    const output = createOutput()
    const out = stereo(n)
    const gain = db(drive)
    for (let i = -44100; i < n + output.latency; i++) {
      const j = (i + n) % n
      const y = output(bus[0][j], bus[1][j], gain)
      if (i >= output.latency) {
        out[0][i - output.latency] = y[0]
        out[1][i - output.latency] = y[1]
      }
    }
    return out
  }
  let drive = 4,
    got,
    previous
  for (let pass = 0; pass < 8; pass++) {
    got = perception(finish(drive)).perceived
    if (Math.abs(got - song.master.target) < 0.1) break
    const slope = previous ? (got - previous.got) / (drive - previous.drive) : 0.8
    previous = { drive, got }
    drive = Math.max(-8, Math.min(24, drive + (song.master.target - got) / Math.min(1, Math.max(0.25, slope || 0.25))))
  }
  levels[song.id] = { gain: Number(song.master.gain.toFixed(4)), drive: Number(drive.toFixed(2)) }
  const p = perception(finish(drive))
  console.log(song.id, levels[song.id], got.toFixed(2), 'LUFS', p.integrated.toFixed(2), 'brightness', p.brightness.toFixed(2))
}
await writeFile(
  new URL('../../src/music/levels.mjs', import.meta.url),
  '// Written by calibrate.mjs.\nexport const LEVELS = ' + JSON.stringify(levels, null, 2) + '\n',
)
