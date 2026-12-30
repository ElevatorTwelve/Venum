// The workstation's page and its parameters. The page is built once; kent.ts keeps it up to
// date in place, so that nothing moves or loses focus while a song plays.
import { INSTRUMENTS } from '../music/drums.mjs'
import { BANKS, PER_BANK, RANGES, pieceDefaults, type Device, type StudioSong } from '../music/model.mjs'
import { icon } from './icons.ts'

export const NAMES: Record<Device, string> = { a: 'Bass A', b: 'Bass B', d8: 'Drum 8', d9: 'Drum 9' }
export const VOICES: Record<string, string> = {
  kick: 'Kick',
  snare: 'Snare',
  clap: 'Clap',
  closed: 'Closed hat',
  open: 'Open hat',
  ride: 'Ride',
  crash: 'Crash',
  rim: 'Rim',
  clave: 'Clave',
  low: 'Low tom',
  high: 'High tom',
  cowbell: 'Cowbell',
}
export const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']

export type Param = {
  label: string
  min: number
  max: number
  def: number
  /** Turn by ratio rather than by difference, for frequencies and times. */
  log?: boolean
  step: number
  format(v: number): string
  get(song: StudioSong): number
  set(song: StudioSong, v: number): void
  /** The automation lane this knob takes over from. */
  lane?: string
}

const percent = (v: number) => Math.round(v * 100) + '%'
const hertz = (v: number) => (v >= 1000 ? (v / 1000).toFixed(2) + ' kHz' : Math.round(v) + ' Hz')
const seconds = (v: number) => (v < 1 ? Math.round(v * 1000) + ' ms' : v.toFixed(2) + ' s')
const pan = (v: number) => (Math.abs(v) < 0.01 ? 'C' : (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100))
const semitones = (v: number) => (v > 0 ? '+' : '') + v.toFixed(1) + ' st'

type Extra = Partial<Pick<Param, 'log' | 'step' | 'format' | 'def' | 'lane'>>
function param(
  label: string,
  range: string,
  get: Param['get'],
  set: Param['set'],
  { def, step, format, ...extra }: Extra = {},
): Param {
  const [min, max, fallback] = RANGES[range]
  return {
    label,
    min,
    max,
    def: def ?? fallback,
    step: step ?? (max - min) / 100,
    format: format ?? percent,
    get,
    set,
    ...extra,
  }
}

/** The parameter a knob's path names. */
export function paramOf(path: string): Param {
  const [head, ...rest] = path.split('.')
  if (head === 'a' || head === 'b') {
    const key = rest[0]
    if (key === 'level' || key === 'pan' || key === 'delaySend' || key === 'reverbSend')
      return param(
        { level: 'Volume', pan: 'Pan', delaySend: 'Delay', reverbSend: 'Reverb' }[key],
        key,
        s => s.tb303[head][key],
        (s, v) => (s.tb303[head][key] = v),
        key === 'pan' ? { format: pan } : key === 'level' ? { def: head === 'a' ? 0.45 : 0.24 } : {},
      )
    const knob = key as 'tune' | 'cutoff' | 'resonance' | 'envMod' | 'decay' | 'accent' | 'dist'
    const label = {
      tune: 'Tune',
      cutoff: 'Cutoff',
      resonance: 'Resonance',
      envMod: 'Env mod',
      decay: 'Decay',
      accent: 'Accent',
      dist: 'Drive',
    }[knob]
    const extra: Extra =
      knob === 'cutoff'
        ? { log: true, format: hertz }
        : knob === 'decay'
          ? { log: true, format: seconds }
          : knob === 'tune'
            ? { step: 0.1, format: semitones }
            : {}
    return param(
      label,
      knob,
      s => s.tb303[head].knobs[knob],
      (s, v) => (s.tb303[head].knobs[knob] = v),
      { ...extra, lane: head + '.' + knob },
    )
  }
  if (head === 'kit') {
    const [machine, instrument, key] = rest
    const name = machine + '.' + instrument
    const field = key as 'level' | 'pan' | 'send' | 'tune' | 'decay' | 'drive'
    const range = field === 'tune' ? 'drumTune' : field === 'decay' ? 'drumDecay' : field
    const fallback = field === 'drive' ? (machine === '909' ? 2.2 : 1.3) : (pieceDefaults(name)[field] ?? 0)
    return param(
      { level: 'Level', pan: 'Pan', send: 'Reverb', tune: 'Tune', decay: 'Decay', drive: 'Drive' }[field],
      range,
      s => s.drums.kit[name]?.[field] ?? fallback,
      (s, v) => ((s.drums.kit[name] ??= pieceDefaults(name))[field] = v),
      {
        def: fallback,
        ...(field === 'pan'
          ? { format: pan }
          : field === 'tune'
            ? { step: 0.5, format: semitones }
            : field === 'decay'
              ? { log: true, format: v => '×' + v.toFixed(2) }
              : field === 'drive'
                ? { step: 0.1, format: v => v.toFixed(1) }
                : {}),
      },
    )
  }
  if (head === 'mix') {
    const device = rest[0] as Device
    const field = rest[1] as 'level' | 'pan' | 'delaySend' | 'dist'
    return param(
      { level: 'Level', pan: 'Pan', delaySend: 'Delay', dist: 'Drive' }[field],
      field === 'level' ? 'channel' : field,
      s => s.mixer[device][field],
      (s, v) => (s.mixer[device][field] = v),
      field === 'pan' ? { format: pan } : {},
    )
  }
  const key = rest[0]
  const block = (
    label: string,
    group: 'delay' | 'reverb' | 'pcf' | 'compressor' | 'master' | 'sub',
    range: string,
    extra: Extra = {},
  ) =>
    param(
      label,
      range,
      s => (s[group] as unknown as Record<string, number>)[key],
      (s, v) => ((s[group] as unknown as Record<string, number>)[key] = v),
      extra,
    )
  switch (path) {
    case 'tempo':
      return {
        ...param(
          'Tempo',
          'bpm',
          s => s.bpm,
          (s, v) => (s.bpm = Math.round(v)),
          { step: 1, format: v => String(Math.round(v)) },
        ),
        min: 80,
        max: 160,
      }
    case 'shuffle':
      return param(
        'Shuffle',
        'shuffle',
        s => s.shuffle,
        (s, v) => (s.shuffle = v),
        { format: v => Math.round(v * 500) + '%' },
      )
    case 'delay.steps':
      return block('Time', 'delay', 'steps', { step: 1, format: v => Math.round(v) + '/16' })
    case 'delay.feedback':
      return block('Feedback', 'delay', 'feedback')
    case 'delay.level':
      return block('Return', 'delay', 'delayLevel')
    case 'reverb.level':
      return block('Reverb', 'reverb', 'reverbLevel')
    case 'sub.level':
      return block('Sub bass', 'sub', 'sub')
    case 'pcf.cutoff':
      return block('Cutoff', 'pcf', 'pcfCutoff', { log: true, format: hertz })
    case 'pcf.resonance':
      return block('Resonance', 'pcf', 'pcfResonance', { log: true, format: v => v.toFixed(1) })
    case 'compressor.threshold':
      return block('Threshold', 'compressor', 'threshold', { step: 0.5, format: v => v.toFixed(1) + ' dB' })
    case 'compressor.ratio':
      return block('Ratio', 'compressor', 'ratio', { log: true, step: 0.1, format: v => v.toFixed(1) + ':1' })
    case 'compressor.attack':
      return block('Attack', 'compressor', 'attack', { log: true, format: seconds })
    case 'compressor.release':
      return block('Release', 'compressor', 'release', { log: true, format: seconds })
    case 'master.volume':
      return block('Master', 'master', 'volume')
  }
  throw new Error('Unknown knob ' + path)
}

// ---- Markup ----

export const button = (act: string, label: string, extra = '', cls = '') =>
  `<button type="button" class="kent-key ${cls}" data-kent="${act}" ${extra}>${label}</button>`

export const knob = (path: string, size = '') => {
  const { label } = paramOf(path)
  return `<div class="kent-control ${size}"><button type="button" class="kent-knob" role="slider" data-knob="${path}" aria-label="${label}"><i></i></button><span>${label}</span><output></output></div>`
}

const lamps = `<div class="kent-row kent-lamps" aria-hidden="true"><span></span><div>${Array.from(
  { length: 16 },
  (_, s) => `<i data-s="${s}"></i>`,
).join('')}</div></div>`

const row = (label: string, cells: string, cls = '') =>
  `<div class="kent-row ${cls}" role="row">${label}<div>${cells}</div></div>`

const cells = (kind: string, r: string | number) =>
  Array.from(
    { length: 16 },
    (_, s) =>
      `<button type="button" class="kent-cell" tabindex="-1" data-cell="${kind}" data-r="${r}" data-s="${s}" aria-pressed="false"></button>`,
  ).join('')

const patternBar = (d: Device) => `<div class="kent-patterns">
  <div class="kent-group" role="group" aria-label="${NAMES[d]} pattern bank">${BANKS.map((b, i) => button('bank', b, `data-d="${d}" data-v="${i}" aria-label="Bank ${b}"`)).join('')}</div>
  <div class="kent-group" role="group" aria-label="${NAMES[d]} pattern">${Array.from({ length: PER_BANK }, (_, i) => button('pattern', String(i + 1), `data-d="${d}" data-v="${i}" aria-label="Pattern ${i + 1}"`, 'kent-pad')).join('')}</div>
  <div class="kent-group kent-length" role="group" aria-label="${NAMES[d]} pattern length">${button('shorter', '−', `data-d="${d}" aria-label="Shorter pattern"`)}<output data-length="${d}" title="Pattern length">16</output>${button('longer', '+', `data-d="${d}" aria-label="Longer pattern"`)}</div>
</div>`

const tools = (d: Device) => `<div class="kent-group kent-tools">
  ${button('copy', 'Copy', `data-d="${d}"`)}${button('paste', 'Paste', `data-d="${d}"`)}${button('clear', 'Clear', `data-d="${d}"`)}${button('random', 'Random', `data-d="${d}"`)}
  ${button('left', '◀', `data-d="${d}" aria-label="Shift pattern left"`)}${button('right', '▶', `data-d="${d}" aria-label="Shift pattern right"`)}
  ${d === 'a' || d === 'b' ? button('down', '♭', `data-d="${d}" aria-label="Transpose down a semitone"`) + button('up', '♯', `data-d="${d}" aria-label="Transpose up a semitone"`) : ''}
</div>`

// The whole machine's mute and solo, under its name. The same switches as its mixer channel.
const machineSwitches = (d: Device) =>
  `<div class="kent-group kent-machine" role="group" aria-label="${NAMES[d]}, the whole machine"><span aria-hidden="true">${NAMES[d]}</span>${button('mute-channel', 'Mute', `data-d="${d}" aria-label="Mute ${NAMES[d]}"`)}${button('solo', 'Solo', `data-d="${d}" aria-label="Solo ${NAMES[d]}"`)}</div>`

const unit = (id: string, title: string, head: string, body: string, attrs = '') =>
  `<section class="kent-unit" id="kent-${id}" aria-label="${title}" ${attrs}><div class="kent-head"><h2>${title}</h2>${head}</div>${body}</section>`

const FLAGS: [string, string][] = [
  ['octdown', 'Oct −'],
  ['octup', 'Oct +'],
  ['accent', 'Accent'],
  ['slide', 'Slide'],
  ['tie', 'Hold'],
]

const bass = (d: 'a' | 'b') =>
  unit(
    d,
    NAMES[d],
    `${machineSwitches(d)}${tools(d)}<div class="kent-group" role="group" aria-label="${NAMES[d]} waveform">${button('wave', 'Saw', `data-d="${d}" data-v="saw"`)}${button('wave', 'Square', `data-d="${d}" data-v="square"`)}</div>`,
    `${patternBar(d)}
    <div class="kent-knobs">${['tune', 'cutoff', 'resonance', 'envMod', 'decay', 'accent', 'level'].map(k => knob(d + '.' + k)).join('')}</div>
    <div class="kent-grid kent-notes" role="grid" aria-label="${NAMES[d]} steps" data-d="${d}">
      ${lamps}
      ${Array.from({ length: 13 }, (_, i) => row(`<span class="kent-note" data-note="${12 - i}"></span>`, cells('note', 12 - i), 'kent-pitch')).join('')}
      ${FLAGS.map(([kind, label]) => row(`<span>${label}</span>`, cells(kind, kind), 'kent-flag')).join('')}
    </div>`,
    `data-d="${d}"`,
  )

const drum = (d: 'd8' | 'd9') => {
  const machine = d === 'd8' ? '808' : '909'
  return unit(
    d,
    NAMES[d],
    machineSwitches(d) + tools(d),
    `${patternBar(d)}
    <div class="kent-grid kent-drums" role="grid" aria-label="${NAMES[d]} steps" data-d="${d}">
      ${lamps}
      ${INSTRUMENTS.map(name =>
        row(
          `<button type="button" class="kent-voice" data-kent="voice" data-d="${d}" data-v="${name}">${VOICES[name]}</button>`,
          cells('drum', machine + '.' + name),
        ),
      ).join('')}
    </div>
    <div class="kent-strip" data-strip="${d}"></div>`,
    `data-d="${d}"`,
  )
}

/** The knobs of the selected drum voice. */
export const voiceStrip = (d: 'd8' | 'd9', voice: string) => {
  const name = (d === 'd8' ? '808.' : '909.') + voice
  // The buttons name the voice, so that none of them reads as the whole machine's.
  const one = VOICES[voice].toLowerCase()
  return `<h3>${VOICES[voice]}</h3>
    <p class="kent-silenced">${NAMES[d]} is muted</p>
    ${['level', 'pan', 'tune', 'decay', 'send', ...(voice === 'kick' ? ['drive'] : [])].map(k => knob(`kit.${name}.${k}`, 'small')).join('')}
    <div class="kent-group">${button('voice-mute', `Mute ${one}`, `data-n="${name}" data-d="${d}"`)}${button('voice-solo', `Solo ${one}`, `data-n="${name}" data-d="${d}"`)}${button('voice-hear', `Hear ${one}`, `data-n="${name}" data-d="${d}"`)}</div>`
}

const channel = (d: Device) => {
  const bassline = d === 'a' || d === 'b'
  const path = (field: string) =>
    bassline ? `${d}.${field === 'dist' ? 'dist' : field}` : `mix.${d}.${field}`
  return `<div class="kent-channel" data-channel="${d}"><h3>${NAMES[d]}</h3>
    ${['level', 'pan', 'delaySend'].map(f => knob(path(f), 'small')).join('')}
    ${button('dist', 'Dist', `data-d="${d}" aria-label="${NAMES[d]} distortion"`)}
    ${knob(path('dist'), 'small')}
    <div class="kent-group">${button('mute-channel', 'Mute', `data-d="${d}" aria-label="Mute ${NAMES[d]}"`)}${button('solo', 'Solo', `data-d="${d}" aria-label="Solo ${NAMES[d]}"`)}</div>
  </div>`
}

const mixer = unit(
  'mixer',
  'Mixer',
  '',
  `<div class="kent-channels">${(['a', 'b', 'd8', 'd9'] as const).map(channel).join('')}</div>`,
)

const master = unit(
  'master',
  'Master',
  '',
  `<div class="kent-master">
    <fieldset><legend>Delay</legend>${['delay.steps', 'delay.feedback', 'delay.level'].map(p => knob(p, 'small')).join('')}</fieldset>
    <fieldset><legend>Space &amp; low end</legend>${['reverb.level', 'sub.level'].map(p => knob(p, 'small')).join('')}</fieldset>
    <fieldset class="kent-pcf"><legend>Pattern filter (basses)</legend>
      <div class="kent-group" role="group" aria-label="Pattern filter">${button('pcf', 'By bar', 'data-v="bar"')}${button('pcf', 'On', 'data-v="on"')}${button('pcf', 'Off', 'data-v="off"')}</div>
      ${knob('pcf.cutoff', 'small')}${knob('pcf.resonance', 'small')}
      <div class="kent-pcf-steps" role="group" aria-label="Filter pattern, 16 steps">${Array.from({ length: 16 }, (_, i) => `<button type="button" data-pcf="${i}" role="slider" aria-label="Filter step ${i + 1}" aria-valuemin="0" aria-valuemax="9"><i></i></button>`).join('')}</div>
    </fieldset>
    <fieldset><legend>Compressor</legend>${['compressor.threshold', 'compressor.ratio', 'compressor.attack', 'compressor.release'].map(p => knob(p, 'small')).join('')}
      <div class="kent-gr"><span>Gain reduction</span><div role="meter" aria-label="Gain reduction" aria-valuemin="0" aria-valuemax="12"><i></i></div><output>0.0 dB</output></div>
    </fieldset>
    <fieldset><legend>Output</legend>${knob('master.volume')}</fieldset>
  </div>`,
)

const chain = unit(
  'song',
  'Song',
  `<div class="kent-group">${button('bar-add', 'Add bar')}${button('bar-copy', 'Copy')}${button('bar-paste', 'Paste')}${button('bar-duplicate', 'Duplicate')}${button('bar-delete', 'Delete')}</div>
   <div class="kent-group">${button('flag', 'Filter', 'data-v="pcf"')}${button('flag', 'Crash', 'data-v="crash"')}${button('flag', 'Riser', 'data-v="sweep"')}</div>
   <div class="kent-group">${button('cue', 'Set GO bar', 'data-v="drop"')}${button('cue', 'Set last-lap bar', 'data-v="peak"')}${button('cue', 'No sections', 'data-v="none"')}</div>
   ${button('follow', 'Follow')}`,
  `<p class="kent-sections"></p><div class="kent-chain" role="grid" aria-label="Song chain"><div class="kent-chain-labels" aria-hidden="true"><span>Bar</span>${['Bass A', 'Bass B', 'Drum 8', 'Drum 9'].map(n => `<span>${n}</span>`).join('')}</div><div class="kent-bars"></div></div>`,
)

export function page() {
  return `<section class="kent" aria-label="Kent-338 music workstation">
    <header class="kent-top">
      <button type="button" class="back" data-action="back">${icon('left')} Back</button>
      <h1>Kent<b>-</b><i>338</i></h1>
      <p class="kent-song"><strong></strong> <span></span></p>
      <nav class="kent-group" aria-label="Song">
        ${button('new', 'New')}${button('open', 'Open')}${button('save', 'Save')}${button('save-as', 'Save as')}${button('rename', 'Rename')}${button('delete', 'Delete')}${button('revert', 'Revert')}${button('export', 'Export')}${button('import', 'Import')}
      </nav>
      <div class="kent-group">${button('race', 'Race to this', '', 'kent-hot')}${button('help', 'How it works')}</div>
    </header>
    <div class="kent-transport">
      <button type="button" class="kent-play" data-kent="play" aria-label="Play">${icon('play')}</button>
      <div class="kent-group" role="group" aria-label="Playback mode">${button('mode', 'Pattern', 'data-v="pattern"')}${button('mode', 'Song', 'data-v="song"')}</div>
      ${knob('tempo')}
      ${button('tap', 'Tap')}
      ${knob('shuffle')}
      <div class="kent-group">${button('undo', 'Undo')}${button('redo', 'Redo')}</div>
      ${knob('master.volume')}
      <div class="kent-meters">
        <div class="kent-peak" role="meter" aria-label="Peak level" aria-valuemin="-48" aria-valuemax="0"><span>Peak</span><div><i></i><b></b></div><output>—</output></div>
        <dl class="kent-lufs" aria-label="Loudness in LUFS">
          <div><dt>Momentary</dt><dd data-lufs="momentary">—</dd></div>
          <div><dt>Short</dt><dd data-lufs="short">—</dd></div>
          <div><dt>Integrated</dt><dd data-lufs="integrated">—</dd></div>
        </dl>
        <canvas class="kent-spectrum" width="160" height="48" aria-label="Spectrum"></canvas>
      </div>
    </div>
    <nav class="kent-jump" aria-label="Rack sections">${[
      ['a', 'Bass A'],
      ['b', 'Bass B'],
      ['d8', 'Drum 8'],
      ['d9', 'Drum 9'],
      ['mixer', 'Mixer'],
      ['master', 'Master'],
      ['song', 'Song'],
    ]
      .map(([id, label]) => button('jump', label, `data-v="${id}"`))
      .join('')}<span class="kent-status" role="status"></span></nav>
    <div class="kent-rack">${bass('a')}${bass('b')}${drum('d8')}${drum('d9')}${mixer}${master}${chain}</div>
    <div class="kent-dialog" hidden></div>
  </section>`
}

export const help = `<h2>How it works</h2>
<div class="kent-help">
  <p><b>Steps.</b> A bar has 16 steps, four to a beat. On a bass, click a square to put that note on that step; click it again to make the step silent. Drag to draw a line of notes.</p>
  <p><b>Accent</b> makes a step louder and sharper. Several in a row climb higher. <b>Slide</b> glides into the note from the one before without restarting it. <b>Hold</b> lets the previous note ring on. <b>Oct</b> moves a step an octave down or up.</p>
  <p><b>Drums.</b> Click a square: hit, then accent, then off. Click a drum's name for its level, tune and decay.</p>
  <p><b>Patterns.</b> Each device has four banks of eight. In <b>Pattern</b> mode the selected patterns loop. A pattern shorter than 16 steps starts over inside the bar.</p>
  <p><b>Songs.</b> In <b>Song</b> mode the chain plays bar by bar. Click a bar number to choose it (Shift-click for a range), then click a device's square in a bar to put the pattern you have selected there; click again to silence it. With <b>Follow</b> on, the panels show what is playing, except the one you are working in.</p>
  <p><b>Racing.</b> Save your song, then press <b>Race to this</b>. Your intro loops on the grid, the song starts on GO, the last lap adds a ride and opens the filters, boost opens the basses and pausing dulls everything.</p>
  <p><b>Keys.</b> Space play or stop. In a bass grid the letters A W S E D F T G Y H U J K are a piano octave, Z and X octave down and up, C accent, V slide, − hold, Delete rest. In a drum grid Enter cycles, C accent, Delete clears, M mutes and O solos the voice. Shift with M or O mutes or solos the whole machine you are working in. 1–8 pick a pattern, [ and ] a bank. Ctrl or ⌘ with Z undo, Y redo, C copy, V paste, S save. Knobs: arrows, Page Up and Down, Delete for the default; drag up and down, Shift for fine, double-click to reset.</p>
</div>`
