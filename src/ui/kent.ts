// Kent-338, the workstation: two acid basses, two drum machines, a mixer and a song chain over
// the same rack that plays the soundtrack. It holds one document, a song in the editable form, and
// sends the rack a fresh copy after every change.
import './kent.css'
import type { Sound } from '../audio.ts'
import type { Command } from '../input.ts'
import type { Meter, Status } from '../music/player.ts'
import { setRate } from '../music/dsp.mjs'
import { INSTRUMENTS, MACHINES, drumSound } from '../music/drums.mjs'
import { SONGS, type Song } from '../music/songs.mjs'
import {
  DEVICES,
  LIMITS,
  MACHINE_OF,
  BANKS,
  SLOTS,
  blankSong,
  copy,
  createHistory,
  deleteBar,
  editPattern,
  emptySteps,
  insertBar,
  knobsAt,
  lengthOfLanes,
  newId,
  patternOf,
  pieceDefaults,
  playable,
  randomLanes,
  randomSteps,
  resizeLanes,
  resizeSteps,
  rest,
  scaleOf,
  setPattern,
  shiftLanes,
  shiftSteps,
  songLength,
  studioSong,
  transposeSteps,
  upgradeSnapshot,
  type Bar,
  type Device,
  type Selection,
  type StudioSong,
} from '../music/model.mjs'
import {
  MAX_IMPORT,
  MAX_SONGS,
  PLACES,
  builtinSong,
  importSong,
  putSong,
  removeSong,
  versionOf,
  mineAt,
  type Library,
} from '../music/library.mjs'
import { ROUTES } from '../race/routes.ts'
import { icon } from './icons.ts'
import { button, help, page, paramOf, voiceStrip, NAMES, NOTE_NAMES, VOICES, type Param } from './kent-view.ts'

const DRAFT_KEY = 'venum.music.draft'
type Host = {
  library: Library
  save(): boolean
  sound: Sound
  notify(label: string): void
}
type Audio = NonNullable<ReturnType<Sound['openStudio']>>

const placeName = (place: string) =>
  !place
    ? 'No set place'
    : place === 'menu'
    ? 'Menus and hangar'
    : place === 'results'
      ? 'Results screen'
      : (ROUTES.find(r => r.world === place)?.name ?? place)

const escape = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

// The piano row: two key rows of the keyboard as one octave from C to C.
const PIANO = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK']
const LUFS = ['momentary', 'short', 'integrated'] as const

const setAttr = (el: Element, name: string, value: string) => {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}
const setText = (el: Element, value: string) => {
  if (el.textContent !== value) el.textContent = value
}

export class Workstation {
  private el: HTMLElement
  private host: Host
  private doc: StudioSong
  /** The id of the song in the library this document saves over, if it has one. */
  private savedId: string | null = null
  private saved = ''
  private history: ReturnType<typeof createHistory<StudioSong>>
  private audio?: Audio
  private analyser?: AnalyserNode
  private spectrum = new Uint8Array(32)
  private wave = new Float32Array(512)
  private mode: 'pattern' | 'song' = 'pattern'
  private playing = false
  private select: Selection = { a: 'A1', b: 'A1', d8: 'A1', d9: 'A1' }
  private bank: Record<Device, number> = { a: 0, b: 0, d8: 0, d9: 0 }
  private voice = { d8: 'kick', d9: 'kick' }
  private bar = 0
  private range = 0 // the other end of a range of bars
  private playBar = -1
  private follow = true
  private focused: Device = 'a'
  private clipboard: { steps?: ReturnType<typeof emptySteps>; lanes?: Record<string, string>; bars?: Bar[] } = {}
  private taps: number[] = []
  private status?: Status
  private peakShown = -48
  private frame = 0
  private pushing = 0
  private draftTimer = 0
  private built = new Map<string, string>() // drum voice to the settings the rack has a sound for
  private listeners: (() => void)[] = []
  private paint?: { kind: string; value: unknown; pointer: number; touched: Set<Element>; before: string }
  private drag?: { pointer: number; path: string; y: number; at: number; fine: boolean }
  private returnFocus?: HTMLElement
  private confirmed?: () => void

  constructor(root: HTMLElement, host: Host) {
    this.host = host
    const draft = this.readDraft()
    this.doc = draft?.song ?? this.fromBuiltin('01-pit-lane-acid')
    this.savedId = draft?.savedId ?? null
    this.saved = draft ? draft.saved : JSON.stringify(this.doc)
    this.history = createHistory(this.doc)
    root.innerHTML = page()
    this.el = root.querySelector('.kent')!
    this.listen()
    this.arrive()
    this.connect()
    this.refresh()
    root.querySelector<HTMLElement>('[data-kent="play"]')!.focus({ preventScroll: true })
    this.frame = requestAnimationFrame(this.tick)
  }

  /** Start a song where its groove does: in song mode, at the bar GO would take it to. */
  private arrive() {
    this.mode = this.doc.chain.length > 1 ? 'song' : 'pattern'
    this.bar = this.range = Math.min(this.doc.cues?.drop ?? 0, this.doc.chain.length - 1)
    this.playBar = -1
    this.select = { a: 'A1', b: 'A1', d8: 'A1', d9: 'A1' }
    this.bank = { a: 0, b: 0, d8: 0, d9: 0 }
    this.show(this.bar)
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    cancelAnimationFrame(this.pushing)
    this.saveDraft()
    for (const off of this.listeners.splice(0)) off()
    if (this.audio) {
      this.audio.music.onStatus = undefined
      if (this.analyser) this.audio.output.disconnect(this.analyser)
    }
  }

  // ---- The rack ----

  private connect() {
    this.audio = this.host.sound.openStudio()
    if (!this.audio) return this.say('This browser has no Web Audio, so nothing can play.')
    const { ctx, music, output, muted } = this.audio
    if (muted) this.say('Sound is muted. Turn it on with the speaker button in the menu.')
    setRate(ctx.sampleRate)
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 512
    this.analyser.smoothingTimeConstant = 0.6
    output.connect(this.analyser)
    music.onStatus = status => (this.status = status)
    music.send({ type: 'transport', playing: false })
    music.send({ type: 'meters', on: true, reset: true })
    this.load()
  }

  private rackSong() {
    const song = playable(this.doc, { mode: this.mode, select: this.select, bar: this.bar })
    // Voices the song has not used yet sound as their knobs show them.
    for (const machine of MACHINES)
      for (const instrument of INSTRUMENTS) {
        const name = machine + '.' + instrument
        song.drums.kit[name] ??= pieceDefaults(name)
      }
    return song
  }

  private loopOf(song: StudioSong) {
    return [0, songLength(song)] as const
  }

  /** Put the document in the rack as a new song. */
  private load() {
    const song = this.rackSong()
    const seek = this.mode === 'song' ? this.bar : 0
    this.built = new Map(
      Object.entries(this.doc.drums.kit).map(([name, set]) => [name, [set.tune, set.decay, set.drive].join()]),
    )
    this.audio?.music.send({ type: 'load', song: song as unknown as Song, loop: this.loopOf(song), seek })
  }

  /** Hand the rack the document as it now is, once per frame at most. */
  private push() {
    this.pushing ||= requestAnimationFrame(() => {
      this.pushing = 0
      // Drum sounds are built here, so that turning a knob never synthesizes on the audio thread.
      for (const [name, set] of Object.entries(this.doc.drums.kit)) {
        const key = [set.tune, set.decay, set.drive].join()
        if (this.built.get(name) === key) continue
        this.built.set(name, key)
        const [machine, instrument] = name.split('.')
        const settings = { tune: set.tune, decay: set.decay, drive: set.drive }
        this.audio?.music.send({
          type: 'sound',
          name,
          set: settings,
          buffer: drumSound(machine, instrument, settings),
        })
      }
      const song = this.rackSong()
      this.audio?.music.send({ type: 'update', song, loop: this.loopOf(song) })
    })
  }

  private transport(playing: boolean) {
    this.playing = playing
    const music = this.audio?.music
    if (playing) {
      if (this.audio?.ctx.state === 'suspended') void this.audio.ctx.resume()
      music?.send({ type: 'meters', on: true, reset: true })
    }
    music?.send({ type: 'transport', playing })
    if (playing && this.mode === 'song') music?.send({ type: 'cue', seek: this.bar })
    this.playBar = -1
    this.refreshTransport()
    if (!playing) this.drawPlayhead(-1)
  }

  private audition(name: string, extra: { note?: number; accent?: boolean } = {}) {
    if (!this.playing) this.audio?.music.send({ type: 'audition', name, ...extra })
  }

  // ---- Editing ----

  private edit(change: (doc: StudioSong) => void, commit = true) {
    change(this.doc)
    this.push()
    if (commit) this.commit()
  }

  private commit() {
    if (this.history.commit(this.doc)) {
      clearTimeout(this.draftTimer)
      this.draftTimer = window.setTimeout(() => this.saveDraft(), 400)
    }
    this.refreshTitle()
  }

  private step(back: boolean) {
    const next = back ? this.history.undo() : this.history.redo()
    if (!next) return
    this.doc = next
    this.bar = Math.min(this.bar, this.doc.chain.length - 1)
    this.range = this.bar
    this.push()
    this.saveDraft()
    this.refresh()
  }

  private readDraft() {
    try {
      const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null')
      const song = raw && studioSong(raw.song)
      if (!song) return null
      const savedId = this.host.library.songs.some(s => s.id === raw.savedId) ? (raw.savedId as string) : null
      return { song, savedId, saved: typeof raw.saved === 'string' ? upgradeSnapshot(raw.saved) : '' }
    } catch {
      return null
    }
  }

  /** The work in hand survives leaving the screen and reloading the page. */
  private saveDraft() {
    clearTimeout(this.draftTimer)
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ song: this.doc, savedId: this.savedId, saved: this.saved }))
    } catch {
      this.say('No room to keep the draft. Export the song to keep it.')
    }
  }

  private get dirty() {
    return JSON.stringify(this.doc) !== this.saved
  }

  private fromBuiltin(id: string) {
    const source = builtinSong(id)!
    const song = studioSong(source)!
    song.base = id
    return song
  }

  private open(song: StudioSong, savedId: string | null) {
    this.doc = copy(song)
    this.savedId = savedId
    this.saved = JSON.stringify(this.doc)
    this.history = createHistory(this.doc)
    this.arrive()
    this.load()
    this.saveDraft()
    this.refresh()
  }

  /** Go ahead, asking first if there are changes that would be lost. */
  private replace(then: () => void) {
    if (!this.dirty) return then()
    this.confirm('Discard unsaved changes to ' + this.doc.name + '?', then)
  }

  // ---- Saving ----

  private store(name?: string) {
    const song = copy(this.doc)
    if (this.savedId && name === undefined) song.id = this.savedId
    else {
      // Also after an undo has brought back the id from before the first save.
      song.id = newId()
      song.name = (name ?? this.defaultName()).slice(0, LIMITS.name)
    }
    const { library } = this.host
    const before = copy(library)
    if (!putSong(library, song)) return this.say(`The library holds ${MAX_SONGS} songs. Delete one first.`)
    // A first version of a built-in track takes its place in the game.
    const origin = song.base && builtinSong(song.base)
    const first = origin && origin.slot && !before.songs.some(s => s.base === song.base)
    if (first) library.race.assign[origin.slot] = 'mine'
    if (!this.host.save()) {
      Object.assign(library, before)
      return
    }
    this.doc.id = song.id
    this.doc.name = song.name
    this.savedId = song.id
    this.saved = JSON.stringify(this.doc)
    this.history.commit(this.doc)
    this.saveDraft()
    this.say(first ? `Saved. ${placeName(origin.slot)} now plays your version.` : 'Saved ' + song.name)
    this.refreshTitle()
  }

  private defaultName() {
    const origin = this.doc.base && builtinSong(this.doc.base)
    return origin && this.doc.name === origin.name ? origin.name + ' (mine)' : this.doc.name
  }

  private rename(name: string) {
    this.edit(doc => (doc.name = name.slice(0, LIMITS.name)))
    if (!this.savedId) return
    const stored = this.host.library.songs.find(s => s.id === this.savedId)
    if (!stored) return
    stored.name = this.doc.name
    this.host.save()
    // The name is saved; any other changes are still waiting.
    this.saved = JSON.stringify({ ...(JSON.parse(this.saved || 'null') ?? this.doc), name: this.doc.name })
    this.saveDraft()
    this.refreshTitle()
  }

  private export() {
    const link = document.createElement('a')
    const url = URL.createObjectURL(new Blob([JSON.stringify(this.doc)], { type: 'application/json' }))
    link.href = url
    link.download = (this.doc.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'song') + '.kent-338.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  private import() {
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.accept = '.json,application/json'
    picker.onchange = async () => {
      const file = picker.files?.[0]
      if (!file) return
      const song = file.size <= MAX_IMPORT ? importSong(await file.text().catch(() => '')) : null
      if (!this.el.isConnected) return
      if (!song) return this.say('That file is not a Kent-338 song.')
      this.replace(() => {
        // An import is a new song of its own, even if it came from this library.
        this.open({ ...song, id: newId() }, null)
        this.saved = ''
        this.refreshTitle()
        this.say('Imported ' + song.name + '. Save to keep it.')
      })
    }
    picker.click()
  }

  // ---- Dialogs ----

  private dialog(html: string) {
    const box = this.el.querySelector<HTMLElement>('.kent-dialog')!
    if (box.hidden) this.returnFocus = document.activeElement as HTMLElement
    box.innerHTML = `<div class="kent-panel" role="dialog" aria-modal="true">${html}</div>`
    box.hidden = false
    box.querySelector<HTMLElement>('input,[data-first],button')?.focus()
    for (const child of this.el.children) if (child !== box) child.setAttribute('inert', '')
  }

  private close() {
    const box = this.el.querySelector<HTMLElement>('.kent-dialog')!
    if (box.hidden) return false
    box.hidden = true
    box.innerHTML = ''
    for (const child of this.el.children) child.removeAttribute('inert')
    this.confirmed = undefined
    this.returnFocus?.focus({ preventScroll: true })
    return true
  }

  private confirm(question: string, then: () => void) {
    this.dialog(
      `<h2>${escape(question)}</h2><div class="kent-actions">${button('close', 'Cancel', 'data-first')}${button('yes', 'Yes', '', 'kent-hot')}</div>`,
    )
    this.confirmed = then
  }

  private ask(title: string, value: string, act: 'save-as' | 'rename') {
    this.dialog(
      `<h2>${title}</h2><input type="text" aria-label="Song name" maxlength="${LIMITS.name}" value="${escape(value)}">
       <div class="kent-actions">${button('close', 'Cancel')}${button('name', 'OK', `data-v="${act}"`, 'kent-hot')}</div>`,
    )
    this.el.querySelector<HTMLInputElement>('.kent-dialog input')!.select()
  }

  private openDialog() {
    const mine = this.host.library.songs
    this.dialog(`<h2>Open a song</h2>
      <h3>Your songs</h3>
      <div class="kent-list">${
        mine.length
          ? mine.map(s => button('load-mine', `<b>${escape(s.name)}</b><span>${s.bpm} BPM</span>`, `data-v="${escape(s.id)}"`)).join('')
          : '<p>None saved yet.</p>'
      }</div>
      <h3>Built-in tracks</h3>
      <div class="kent-list">${SONGS.map(s => button('load-built', `<b>${s.name}</b><span>${placeName(s.slot)}${versionOf(this.host.library, s.id) ? ' · you have a version' : ''}</span>`, `data-v="${s.id}"`)).join('')}</div>
      <div class="kent-actions">${button('close', 'Close')}</div>`)
  }

  private choiceName(place: string) {
    const choice = this.host.library.race.assign[place]
    if (choice === 'mine') return 'My version'
    const song = choice && this.host.library.songs.find(s => s.id === choice.slice(5))
    return song ? song.name : 'Circuit default'
  }

  private choices(place: string) {
    const { library } = this.host
    return [
      '',
      ...(mineAt(library, place) ? ['mine'] : []),
      ...library.songs.map(s => 'song:' + s.id),
    ]
  }

  private raceDialog(focus?: string) {
    const { race, songs } = this.host.library
    const saved = this.savedId && !this.dirty
    const forced = songs.find(s => s.id === race.override)
    const cues = this.doc.cues
    const sections = cues
      ? `Sections of this song: grid loops bars ${cues.hold + 1}–${Math.max(cues.drop, cues.hold + 1)}, GO at bar ${cues.drop + 1}, last lap at bar ${cues.peak + 1}.`
      : 'This song has no named sections: the grid loops its first four bars, GO plays the whole chain, and the last lap adds a ride and opens the filters.'
    this.dialog(`<h2>Race to this</h2>
      <p>${saved ? `Choose where <b>${escape(this.doc.name)}</b> plays.` : 'Save this song to race to it. Your choices below still apply to saved songs.'} ${sections}</p>
      <div class="kent-race-top">
        ${button('always', forced ? 'Always playing: ' + escape(forced.name) : 'Always play this song: off', saved || forced ? '' : 'disabled')}
        ${button('reactive', 'Reactive music: ' + (race.reactive ? 'on' : 'off'), `aria-pressed="${race.reactive}"`)}
      </div>
      <div class="kent-places">${PLACES.map(
        place => `<div><span>${placeName(place)}</span>
        ${button('place', escape(this.choiceName(place)), `data-v="${place}" aria-label="${placeName(place)}: ${escape(this.choiceName(place))}. Change"`)}
        ${saved ? button('use', 'Use this', `data-v="${place}" aria-label="Use this song at ${placeName(place)}"`) : '<i></i>'}</div>`,
      ).join('')}</div>
      <div class="kent-actions">${button('close', 'Done', 'data-first', 'kent-hot')}</div>`)
    if (focus) this.el.querySelector<HTMLElement>(focus)?.focus()
  }

  // ---- Actions ----

  private act(act: string, el: HTMLElement) {
    const d = el.dataset.d as Device
    const v = el.dataset.v ?? ''
    const { library } = this.host
    switch (act) {
      case 'play':
        return this.transport(!this.playing)
      case 'mode':
        this.mode = v as 'pattern' | 'song'
        this.push()
        if (this.mode === 'song') {
          this.selectBar(this.bar)
          if (this.playing) this.audio?.music.send({ type: 'cue', seek: this.bar })
        }
        return this.refresh()
      case 'tap':
        return this.tap()
      case 'undo':
      case 'redo':
        return this.step(act === 'undo')
      case 'jump': {
        const target = this.el.querySelector<HTMLElement>('#kent-' + v)!
        target.scrollIntoView({ block: 'start' })
        return target.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
      }
      case 'bank':
        this.bank[d] = Number(v)
        return this.choose(d, BANKS[Number(v)] + this.select[d].slice(1))
      case 'pattern':
        return this.choose(d, BANKS[this.bank[d]] + (Number(v) + 1))
      case 'shorter':
      case 'longer':
        return this.resize(d, act === 'longer' ? 1 : -1)
      case 'wave':
        this.edit(doc => (doc.tb303[d as 'a'].knobs.waveform = v as 'saw' | 'square'))
        return this.refreshDevice(d)
      case 'copy':
        return this.copyPattern(d)
      case 'paste':
        return this.pastePattern(d)
      case 'clear':
      case 'random':
      case 'left':
      case 'right':
      case 'down':
      case 'up':
        return this.patternOp(d, act)
      case 'voice':
        this.voice[d as 'd8'] = v
        this.audition((MACHINE_OF[d as 'd8'] + '.' + v) as string)
        return this.refreshDevice(d)
      case 'voice-mute':
      case 'voice-solo': {
        const key = act === 'voice-mute' ? 'mute' : 'solo'
        const name = el.dataset.n!
        this.edit(doc => {
          const set = doc.drums.kit[name]
          if (set) set[key] = !set[key]
          else this.ensureVoice(doc, name)[key] = true
        })
        return this.refreshDevice(d)
      }
      case 'voice-hear':
        return this.audio?.music.send({ type: 'audition', name: el.dataset.n!, through: true })
      case 'mute-channel':
      case 'solo': {
        const key = act === 'mute-channel' ? 'mute' : 'solo'
        this.edit(doc => (doc.mixer[d][key] = !doc.mixer[d][key]))
        return this.refresh()
      }
      case 'dist': {
        const path = d === 'a' || d === 'b' ? d + '.dist' : `mix.${d}.dist`
        const drive = this.shown(paramOf(path))
        const on = this.doc.mixer[d].distOn && drive > 0
        this.edit(doc => (doc.mixer[d].distOn = !on))
        // Switching on a channel with no drive gives it some.
        if (!on && !drive) this.setKnob(path, 0.3, true)
        return this.refresh()
      }
      case 'pcf':
        this.edit(doc => {
          if (v === 'bar') delete doc.pcf.on
          else doc.pcf.on = v === 'on'
        })
        return this.refreshMaster()
      case 'bar':
        return this.pickBar(Number(v), false)
      case 'assign':
        return this.assign(Number(v), d)
      case 'bar-add':
      case 'bar-copy':
      case 'bar-paste':
      case 'bar-duplicate':
      case 'bar-delete':
        return this.barOp(act.slice(4))
      case 'flag': {
        const key = v as 'pcf' | 'crash' | 'sweep'
        const on = !this.doc.chain[this.bar][key]
        this.edit(doc => this.eachBar(i => (doc.chain[i][key] = on)))
        return this.refreshChain()
      }
      case 'cue':
        this.edit(doc => {
          if (v === 'none') return void delete doc.cues
          const cues = doc.cues ?? { hold: 0, drop: 0, peak: 0 }
          if (v === 'peak') cues.peak = this.bar
          else {
            cues.drop = this.bar
            cues.hold = Math.max(0, this.bar - 4)
          }
          doc.cues = cues
          doc.loop = [cues.drop, songLength(doc)]
        })
        return this.refreshChain()
      case 'follow':
        this.follow = !this.follow
        return this.refreshChain()
      case 'new':
        return this.replace(() => this.open(blankSong(), null))
      case 'open':
        return this.openDialog()
      case 'load-mine': {
        const song = library.songs.find(s => s.id === v)
        this.close()
        return song && this.replace(() => this.open(song, song.id))
      }
      case 'load-built':
        this.close()
        return this.replace(() => this.open(this.fromBuiltin(v), null))
      case 'save':
        return this.store()
      case 'save-as':
        return this.ask('Save as', this.defaultName(), 'save-as')
      case 'rename':
        return this.ask('Rename', this.doc.name, 'rename')
      case 'name': {
        const name = this.el.querySelector<HTMLInputElement>('.kent-dialog input')!.value.trim()
        if (!name) return
        this.close()
        return v === 'save-as' ? this.store(name) : this.rename(name)
      }
      case 'delete':
        if (!this.savedId) return this.say('This song is not in your library.')
        return this.confirm('Delete ' + this.doc.name + ' from your songs?', () => {
          removeSong(library, this.savedId!)
          this.host.save()
          this.savedId = null
          this.saved = ''
          this.saveDraft()
          this.refreshTitle()
          this.say('Deleted. The song stays on screen until you open another.')
        })
      case 'revert': {
        const base = this.doc.base
        if (!base || !builtinSong(base)) return this.say('This song did not start from a built-in track.')
        return this.confirm('Replace this song’s content with the built-in track?', () => {
          const { id, name } = this.doc
          this.doc = { ...this.fromBuiltin(base), id, name }
          this.selectBar(0)
          this.load()
          this.commit()
          this.refresh()
        })
      }
      case 'export':
        return this.export()
      case 'import':
        return this.import()
      case 'race':
        return this.raceDialog()
      case 'always':
        library.race.override = library.race.override ? null : this.savedId
        this.host.save()
        return this.raceDialog('[data-kent="always"]')
      case 'reactive':
        library.race.reactive = !library.race.reactive
        this.host.save()
        return this.raceDialog('[data-kent="reactive"]')
      case 'place': {
        const choices = this.choices(v)
        const next = choices[(choices.indexOf(library.race.assign[v] ?? '') + 1) % choices.length]
        if (next) library.race.assign[v] = next
        else delete library.race.assign[v]
        this.host.save()
        return this.raceDialog(`[data-kent="place"][data-v="${v}"]`)
      }
      case 'use':
        library.race.assign[v] = 'song:' + this.savedId
        this.host.save()
        return this.raceDialog(`[data-kent="use"][data-v="${v}"]`)
      case 'help':
        return this.dialog(help + `<div class="kent-actions">${button('close', 'Got it', 'data-first', 'kent-hot')}</div>`)
      case 'close':
        return this.close()
      case 'yes': {
        const then = this.confirmed
        this.close()
        return then?.()
      }
    }
  }

  private ensureVoice(doc: StudioSong, name: string) {
    const [machine] = name.split('.')
    const device = machine === '808' ? 'd8' : 'd9'
    const lanes = editPattern(doc, device, this.select[device])
    lanes[name] ??= '.'.repeat(lengthOfLanes(lanes))
    setPattern(doc, device, this.select[device], lanes)
    return doc.drums.kit[name]
  }

  private choose(d: Device, slot: string) {
    this.select[d] = slot
    this.bank[d] = BANKS.indexOf(slot[0])
    this.focused = d
    if (this.mode === 'pattern') this.push()
    this.refreshDevice(d)
    this.refreshChain()
  }

  private tap() {
    const now = performance.now()
    if (now - (this.taps.at(-1) ?? 0) > 2000) this.taps = []
    this.taps.push(now)
    this.taps = this.taps.slice(-5)
    if (this.taps.length < 2) return
    const beat = (now - this.taps[0]) / (this.taps.length - 1)
    const [lo, hi] = LIMITS.tempo
    this.edit(doc => (doc.bpm = Math.round(Math.max(lo, Math.min(hi, 60000 / beat)))))
    this.refreshKnob('tempo')
  }

  private lengthOf(d: Device) {
    if (d === 'a' || d === 'b') return patternOf(this.doc, d, this.select[d])?.length ?? 16
    return lengthOfLanes(patternOf(this.doc, d, this.select[d]))
  }

  private resize(d: Device, by: number) {
    const length = Math.max(1, Math.min(16, this.lengthOf(d) + by))
    this.edit(doc => {
      const slot = this.select[d]
      if (d === 'a' || d === 'b') setPattern(doc, d, slot, resizeSteps(editPattern(doc, d, slot), length))
      else setPattern(doc, d, slot, resizeLanes(editPattern(doc, d, slot), length))
    })
    this.refreshDevice(d)
  }

  private copyPattern(d: Device) {
    const slot = this.select[d]
    if (d === 'a' || d === 'b') this.clipboard.steps = copy(patternOf(this.doc, d, slot) ?? emptySteps())
    else
      this.clipboard.lanes = Object.fromEntries(
        // Lanes travel without their machine, so a beat can be pasted onto the other one.
        Object.entries(patternOf(this.doc, d, slot) ?? {}).map(([name, lane]) => [name.split('.')[1], lane]),
      )
    this.say(`Copied ${NAMES[d]} ${slot}`)
  }

  private pastePattern(d: Device) {
    const slot = this.select[d]
    if (d === 'a' || d === 'b') {
      const steps = this.clipboard.steps
      if (!steps) return this.say('No bass pattern copied yet.')
      this.edit(doc => setPattern(doc, d, slot, copy(steps)))
    } else {
      const lanes = this.clipboard.lanes
      if (!lanes || !Object.keys(lanes).length) return this.say('No drum pattern copied yet.')
      this.edit(doc =>
        setPattern(
          doc,
          d,
          slot,
          Object.fromEntries(Object.entries(lanes).map(([name, lane]) => [MACHINE_OF[d] + '.' + name, lane])),
        ),
      )
    }
    this.refreshDevice(d)
    this.say(`Pasted into ${NAMES[d]} ${slot}`)
  }

  private patternOp(d: Device, op: string) {
    const slot = this.select[d]
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]
    const length = this.lengthOf(d)
    this.edit(doc => {
      if (d === 'a' || d === 'b') {
        const steps = editPattern(doc, d, slot)
        setPattern(
          doc,
          d,
          slot,
          op === 'clear'
            ? emptySteps(length)
            : op === 'random'
              ? randomSteps(seed, doc.key, length)
              : op === 'left' || op === 'right'
                ? shiftSteps(steps, op === 'left' ? -1 : 1)
                : transposeSteps(steps, op === 'up' ? 1 : -1),
        )
      } else {
        const lanes = editPattern(doc, d, slot)
        setPattern(
          doc,
          d,
          slot,
          op === 'clear'
            ? { [MACHINE_OF[d] + '.kick']: '.'.repeat(length) }
            : op === 'random'
              ? randomLanes(seed, MACHINE_OF[d], length)
              : shiftLanes(lanes, op === 'left' ? -1 : 1),
        )
      }
    })
    this.refreshDevice(d)
  }

  // ---- Bars ----

  private selectBar(bar: number) {
    this.bar = this.range = Math.max(0, Math.min(this.doc.chain.length - 1, bar))
    if (this.mode === 'song') this.show(this.bar)
  }

  /** Show the patterns a bar plays. A device that is silent there keeps what it shows. */
  private show(bar: number) {
    const entry = this.doc.chain[bar]
    if (!entry) return
    for (const d of DEVICES) {
      const name = entry[d][0]?.split('.').at(-1)
      if (!name || !SLOTS.includes(name)) continue
      this.select[d] = name
      this.bank[d] = BANKS.indexOf(name[0])
    }
  }

  private pickBar(bar: number, extend: boolean) {
    if (extend) this.bar = bar
    else {
      this.selectBar(bar)
      if (this.playing && this.mode === 'song') this.audio?.music.send({ type: 'cue', jump: bar })
    }
    // Pattern mode takes its knob positions from the chosen bar.
    if (this.mode === 'pattern') this.push()
    this.refresh()
  }

  private eachBar(fn: (i: number) => void) {
    for (let i = Math.min(this.bar, this.range); i <= Math.max(this.bar, this.range); i++) fn(i)
  }

  private assign(bar: number, d: Device) {
    const slot = this.select[d]
    const name = d === 'a' || d === 'b' ? slot : d + '.' + slot
    const silent = this.doc.chain[bar][d][0] === name
    this.edit(doc => {
      if (silent) return void (doc.chain[bar][d] = [])
      setPattern(doc, d, slot, editPattern(doc, d, slot) as never)
      doc.chain[bar][d] = [name]
    })
    this.bar = this.range = bar
    this.refreshChain()
  }

  private barOp(op: string) {
    const from = Math.min(this.bar, this.range),
      to = Math.max(this.bar, this.range)
    const picked = () => copy(this.doc.chain.slice(from, to + 1))
    if (op === 'copy') {
      this.clipboard.bars = picked()
      return this.say(`Copied ${to - from + 1} bar${to > from ? 's' : ''}`)
    }
    const put = op === 'paste' ? this.clipboard.bars : op === 'duplicate' ? picked() : undefined
    if (op === 'paste' && !put) return this.say('No bars copied yet.')
    this.edit(doc => {
      if (op === 'delete') for (let i = to; i >= from; i--) deleteBar(doc, i)
      else if (op === 'add') {
        // A new bar carries on with what is selected.
        const entry = doc.chain[to]
        insertBar(doc, to + 1, { ...entry, crash: false, sweep: false })
      } else put!.forEach((entry, i) => insertBar(doc, to + 1 + i, entry))
    })
    this.selectBar(op === 'delete' ? from : to + 1)
    this.refresh()
  }

  // ---- Steps ----

  private cellValue(d: Device, kind: string, r: string, s: number): unknown {
    if (d === 'a' || d === 'b') {
      const step = patternOf(this.doc, d, this.select[d])?.[s]
      const note = step?.gate === 'note' ? step : null
      if (kind === 'note') return !!note && note.note === Number(r)
      if (kind === 'tie') return step?.gate === 'tie'
      if (kind === 'octdown') return !!note && note.octave < 0
      if (kind === 'octup') return !!note && note.octave > 0
      return !!note && (kind === 'accent' ? note.accent : note.slide)
    }
    return patternOf(this.doc, d, this.select[d])?.[r]?.[s] ?? '.'
  }

  /** What a press on a cell turns it into. */
  private nextValue(d: Device, kind: string, r: string, s: number) {
    const now = this.cellValue(d, kind, r, s)
    if (kind !== 'drum') return !now
    return now === '.' ? 'x' : now === 'x' ? 'X' : '.'
  }

  private setCell(d: Device, kind: string, r: string, s: number, value: unknown) {
    const slot = this.select[d]
    if (s >= this.lengthOf(d)) return
    this.edit(doc => {
      if (d === 'a' || d === 'b') {
        const steps = editPattern(doc, d, slot)
        const step = steps[s]
        if (kind === 'note') {
          const note = Number(r)
          if (value)
            steps[s] =
              step.gate === 'note'
                ? { ...step, note }
                : { gate: 'note', note, octave: 0, accent: false, slide: false }
          else if (step.gate === 'note' && step.note === note) steps[s] = rest()
        } else if (kind === 'tie') {
          if (value) steps[s] = { gate: 'tie' }
          else if (step.gate === 'tie') steps[s] = rest()
        } else if (step.gate === 'note') {
          if (kind === 'accent' || kind === 'slide') step[kind] = !!value
          else step.octave = value ? (kind === 'octup' ? 1 : -1) : 0
        }
      } else {
        const lanes = editPattern(doc, d, slot)
        const lane = lanes[r] ?? '.'.repeat(lengthOfLanes(lanes))
        lanes[r] = lane.slice(0, s) + String(value) + lane.slice(s + 1)
        setPattern(doc, d, slot, lanes)
      }
    }, false)
    this.refreshColumn(d, s)
  }

  private press(cell: HTMLElement, value?: unknown) {
    const d = cell.closest<HTMLElement>('[data-d]')!.dataset.d as Device
    const { cell: kind, r, s } = cell.dataset as Record<string, string>
    const next = value ?? this.nextValue(d, kind, r, Number(s))
    this.setCell(d, kind, r, Number(s), next)
    if (next && next !== '.') {
      if (kind === 'note' && (d === 'a' || d === 'b')) this.audition(d, { note: Number(r) })
      else if (kind === 'drum') this.audition(r, { accent: next === 'X' })
    }
    return next
  }

  private moveTo(cell: HTMLElement | null | undefined) {
    if (!cell) return
    const grid = cell.closest('.kent-grid')!
    for (const other of grid.querySelectorAll<HTMLElement>('.kent-cell[tabindex="0"]')) other.tabIndex = -1
    cell.tabIndex = 0
    cell.focus()
  }

  private moveCell(cell: HTMLElement, dx: number, dy: number) {
    const grid = cell.closest<HTMLElement>('.kent-grid')!
    const rows = [...grid.querySelectorAll<HTMLElement>('.kent-row:not(.kent-lamps)')]
    const row = rows.indexOf(cell.closest('.kent-row')!)
    const s = (Number(cell.dataset.s) + dx + 16) % 16
    const next = rows[Math.max(0, Math.min(rows.length - 1, row + dy))]
    this.moveTo(next.querySelector<HTMLElement>(`[data-s="${s}"]`))
  }

  // ---- Knobs ----

  private setKnob(path: string, value: number, commit: boolean) {
    const p = paramOf(path)
    const v = Math.max(p.min, Math.min(p.max, value))
    this.edit(doc => {
      // Turning a knob takes it over from its automation.
      if (p.lane) doc.automation = doc.automation.filter(a => a.target !== p.lane)
      p.set(doc, v)
    }, commit)
    this.refreshKnob(path)
    if (path.endsWith('.dist')) this.refreshMixer()
  }

  private shown(p: Param) {
    if (!p.lane || !this.doc.automation.some(a => a.target === p.lane)) return p.get(this.doc)
    const [id, knob] = p.lane.split('.')
    const bar = this.mode === 'song' && this.playBar >= 0 ? this.playBar : this.bar
    return (knobsAt(this.doc, id as 'a', bar) as unknown as Record<string, number>)[knob]
  }

  private position(p: Param, value: number) {
    const v = Math.max(p.min, Math.min(p.max, value))
    return p.log ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min)
  }

  private atPosition(p: Param, at: number) {
    const x = Math.max(0, Math.min(1, at))
    return p.log ? p.min * (p.max / p.min) ** x : p.min + x * (p.max - p.min)
  }

  private nudge(path: string, steps: number) {
    const p = paramOf(path)
    const now = this.shown(p)
    const next = p.log
      ? this.atPosition(p, this.position(p, now) + steps / 100)
      : Math.round((now + steps * p.step) * 1000) / 1000
    this.setKnob(path, next, true)
  }

  // ---- Input ----

  private on<K extends keyof DocumentEventMap>(
    target: EventTarget,
    type: K,
    fn: (e: DocumentEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) {
    target.addEventListener(type, fn as EventListener, options)
    this.listeners.push(() => target.removeEventListener(type, fn as EventListener, options))
  }

  private listen() {
    const { el } = this
    this.on(el, 'click', e => {
      const target = e.target as Element
      const unit = target.closest<HTMLElement>('.kent-unit[data-d]')
      if (unit) this.focused = unit.dataset.d as Device
      const cell = target.closest<HTMLElement>('.kent-cell')
      if (cell) {
        // Pointers are handled as they go down; this is a press from the keyboard or a pad.
        if (e.detail === 0) {
          this.moveTo(cell)
          this.press(cell)
          this.commit()
        }
        return
      }
      const act = target.closest<HTMLElement>('[data-kent]')
      if (!act || (act as HTMLButtonElement).disabled) return
      if (act.dataset.kent === 'bar' && e.shiftKey) return this.pickBar(Number(act.dataset.v), true)
      this.act(act.dataset.kent!, act)
    })
    this.on(el, 'focusin', e => {
      const unit = (e.target as Element).closest<HTMLElement>('.kent-unit[data-d]')
      if (unit) this.focused = unit.dataset.d as Device
    })

    this.on(el, 'pointerdown', e => {
      if (e.button) return
      const target = e.target as Element
      const knob = target.closest<HTMLElement>('[data-knob]')
      if (knob) {
        // A second finger makes the drag a fine one.
        if (this.drag) return void (this.drag.fine = true)
        e.preventDefault()
        knob.focus({ preventScroll: true })
        const p = paramOf(knob.dataset.knob!)
        this.drag = {
          pointer: e.pointerId,
          path: knob.dataset.knob!,
          y: e.clientY,
          at: this.position(p, this.shown(p)),
          fine: false,
        }
        return
      }
      const pcf = target.closest<HTMLElement>('[data-pcf]')
      if (pcf) {
        pcf.setPointerCapture(e.pointerId)
        return this.drawPcf(pcf, e.clientY)
      }
      const cell = target.closest<HTMLElement>('.kent-cell')
      if (cell) {
        const before = JSON.stringify(this.doc)
        this.moveTo(cell)
        const value = this.press(cell)
        this.paint = {
          kind: cell.dataset.cell!,
          value,
          pointer: e.pointerId,
          touched: new Set([cell]),
          before,
        }
        if (cell.hasPointerCapture(e.pointerId)) cell.releasePointerCapture(e.pointerId)
      }
    })
    this.on(document, 'pointermove', e => {
      const drag = this.drag
      if (drag && e.pointerId === drag.pointer) {
        const p = paramOf(drag.path)
        drag.at = Math.max(0, Math.min(1, drag.at + (drag.y - e.clientY) / (drag.fine || e.shiftKey ? 720 : 180)))
        drag.y = e.clientY
        return this.setKnob(drag.path, this.atPosition(p, drag.at), false)
      }
      const pcf = (e.target as Element).closest?.<HTMLElement>('[data-pcf]')
      if (pcf && e.buttons & 1) {
        const under = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-pcf]')
        return this.drawPcf(under ?? pcf, e.clientY)
      }
      const paint = this.paint
      if (!paint || e.pointerId !== paint.pointer) return
      const under = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.kent-cell')
      if (!under || paint.touched.has(under) || under.dataset.cell !== paint.kind) return
      paint.touched.add(under)
      this.press(under, paint.value)
    })
    const lift = (e: PointerEvent) => {
      if (this.drag?.pointer === e.pointerId) this.drag = undefined
      const paint = this.paint
      if (paint && paint.pointer === e.pointerId) {
        this.paint = undefined
        // A touch that turned into a scroll changes nothing.
        if (e.type === 'pointercancel') {
          this.doc = JSON.parse(paint.before) as StudioSong
          this.push()
          return this.refresh()
        }
      }
      this.commit()
    }
    this.on(document, 'pointerup', lift)
    this.on(document, 'pointercancel', lift)
    this.on(el, 'dblclick', e => {
      const knob = (e.target as Element).closest<HTMLElement>('[data-knob]')
      if (knob) this.setKnob(knob.dataset.knob!, paramOf(knob.dataset.knob!).def, true)
    })
    this.on(
      el,
      'wheel',
      e => {
        const knob = (e.target as Element).closest<HTMLElement>('[data-knob]')
        if (!knob || document.activeElement !== knob) return
        e.preventDefault()
        this.nudge(knob.dataset.knob!, e.deltaY < 0 ? 2 : -2)
      },
      { passive: false },
    )
    this.on(document, 'keydown', e => this.keydown(e))
    this.on(document, 'keyup', e => {
      // Keep Space from also pressing the button that has focus.
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) e.preventDefault()
    })
    this.on(document, 'visibilitychange', () => document.hidden && this.playing && this.transport(false))
  }

  private drawPcf(bar: HTMLElement, y: number) {
    const rect = bar.getBoundingClientRect()
    this.setPcf(Number(bar.dataset.pcf), Math.round(((rect.bottom - y) / rect.height) * 9))
  }

  private setPcf(i: number, level: number) {
    const digit = Math.max(0, Math.min(9, level))
    this.edit(doc => (doc.pcf.steps = doc.pcf.steps.slice(0, i) + digit + doc.pcf.steps.slice(i + 1)), false)
    this.refreshMaster()
  }

  private keydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement
    const done = () => {
      e.preventDefault()
      e.stopPropagation()
    }
    const dialog = !this.el.querySelector<HTMLElement>('.kent-dialog')!.hidden
    if (target instanceof HTMLInputElement) {
      // The name field takes every key; only Enter and Escape act.
      if (e.code === 'Enter') {
        done()
        this.el.querySelector<HTMLElement>('.kent-dialog [data-kent="name"]')?.click()
      } else if (e.code !== 'Escape') e.stopPropagation()
      return
    }
    if (e.altKey) return
    const command = e.ctrlKey || e.metaKey
    if (command) {
      if (dialog) return
      if (e.code === 'KeyZ') this.step(!e.shiftKey)
      else if (e.code === 'KeyY') this.step(false)
      else if (e.code === 'KeyC') this.copyPattern(this.focused)
      else if (e.code === 'KeyV') this.pastePattern(this.focused)
      else if (e.code === 'KeyS') this.store()
      else return
      return done()
    }
    if (dialog) return
    if (e.code === 'Space') {
      done()
      if (!e.repeat) this.transport(!this.playing)
      return
    }
    if (e.shiftKey && (e.code === 'KeyM' || e.code === 'KeyO')) {
      done()
      const act = e.code === 'KeyM' ? 'mute-channel' : 'solo'
      if (!e.repeat) this.el.querySelector<HTMLElement>(`#kent-${this.focused} [data-kent="${act}"]`)!.click()
      return
    }
    const knob = target.closest<HTMLElement>('[data-knob]')
    if (knob) {
      const path = knob.dataset.knob!
      const by: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }
      if (e.code in by) {
        done()
        return this.nudge(path, by[e.code] * (e.shiftKey ? 0.25 : 1))
      }
      const p = paramOf(path)
      const to = e.code === 'Home' ? p.min : e.code === 'End' ? p.max : e.code === 'Delete' || e.code === 'Backspace' ? p.def : null
      if (to !== null) {
        done()
        return this.setKnob(path, to, true)
      }
    }
    const pcf = target.closest<HTMLElement>('[data-pcf]')
    if (pcf && e.code.startsWith('Arrow')) {
      done()
      const i = Number(pcf.dataset.pcf)
      if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
        this.setPcf(i, Number(this.doc.pcf.steps[i]) + (e.code === 'ArrowUp' ? 1 : -1))
        return this.commit()
      }
      const next = (i + (e.code === 'ArrowRight' ? 1 : 15)) % 16
      return this.el.querySelector<HTMLElement>(`[data-pcf="${next}"]`)!.focus()
    }
    const cell = target.closest<HTMLElement>('.kent-cell')
    if (cell && this.gridKey(cell, e)) return done()
    if (e.shiftKey && e.code === 'Enter' && target.dataset.kent === 'bar') {
      done()
      return this.pickBar(Number(target.dataset.v), true)
    }
    const digit = /^(?:Digit|Numpad)([1-8])$/.exec(e.code)
    if (digit) {
      done()
      return this.choose(this.focused, BANKS[this.bank[this.focused]] + digit[1])
    }
    if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
      done()
      const d = this.focused
      const bank = (this.bank[d] + (e.code === 'BracketLeft' ? BANKS.length - 1 : 1)) % BANKS.length
      return this.choose(d, BANKS[bank] + this.select[d].slice(1))
    }
  }

  private gridKey(cell: HTMLElement, e: KeyboardEvent) {
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    if (e.code in arrows) {
      this.moveCell(cell, ...arrows[e.code])
      return true
    }
    const d = cell.closest<HTMLElement>('[data-d]')!.dataset.d as Device
    const { cell: kind, r, s: at } = cell.dataset as Record<string, string>
    const s = Number(at)
    const clear = e.code === 'Delete' || e.code === 'Backspace' || e.code === 'Period'
    if (d === 'd8' || d === 'd9') {
      if (e.code === 'KeyC' || e.code === 'KeyX' || clear) {
        const now = this.cellValue(d, kind, r, s)
        this.press(cell, clear ? '.' : e.code === 'KeyX' ? (now === '.' ? 'x' : '.') : now === 'X' ? 'x' : 'X')
        this.commit()
        return true
      }
      if (!e.shiftKey && (e.code === 'KeyM' || e.code === 'KeyO')) {
        this.voice[d] = r.split('.')[1]
        this.refreshDevice(d)
        this.el
          .querySelector<HTMLElement>(`[data-kent="voice-${e.code === 'KeyM' ? 'mute' : 'solo'}"][data-d="${d}"]`)!
          .click()
        return true
      }
      return false
    }
    const note = PIANO.indexOf(e.code)
    const length = this.lengthOf(d)
    const flag: Record<string, string> = { KeyZ: 'octdown', KeyX: 'octup', KeyC: 'accent', KeyV: 'slide', Minus: 'tie' }
    if (note >= 0) {
      if (s < length) {
        this.setCell(d, 'note', String(note), s, true)
        this.audition(d, { note })
        this.commit()
      }
      // Writing a note moves on to the next step, on that note's row.
      this.moveTo(
        cell.closest('.kent-grid')!.querySelector<HTMLElement>(`[data-cell="note"][data-r="${note}"][data-s="${(s + 1) % length}"]`),
      )
    } else if (e.code in flag) {
      const kindOf = flag[e.code]
      this.setCell(d, kindOf, kindOf, s, !this.cellValue(d, kindOf, kindOf, s))
      this.commit()
    } else if (clear) {
      this.edit(doc => {
        const steps = editPattern(doc, d, this.select[d])
        if (s < steps.length) steps[s] = rest()
      })
      this.refreshColumn(d, s)
    } else return false
    return true
  }

  /** Commands from a pad, and Escape. Returns true when the workstation used it. */
  command(cmd: Command) {
    if (cmd === 'back') return this.close()
    if (cmd === 'resume') {
      this.transport(!this.playing)
      return true
    }
    const active = document.activeElement as HTMLElement | null
    if (!active || !this.el.contains(active)) return false
    const move: Partial<Record<Command, [number, number]>> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }
    const by = move[cmd]
    if (!by) return false
    if (active.classList.contains('kent-cell')) {
      this.moveCell(active, ...by)
      return true
    }
    if (active.dataset.knob && by[0]) {
      this.nudge(active.dataset.knob, by[0] * 4)
      return true
    }
    return false
  }

  // ---- Drawing ----

  private say(message: string) {
    this.host.notify(message)
    setText(this.el?.querySelector('.kent-status') ?? document.createElement('span'), message)
  }

  private refresh() {
    this.refreshTitle()
    this.refreshTransport()
    for (const d of DEVICES) this.refreshDevice(d)
    this.refreshMixer()
    this.refreshMaster()
    this.refreshChain()
    for (const knob of this.el.querySelectorAll<HTMLElement>('[data-knob]')) this.paintKnob(knob)
  }

  private refreshTitle() {
    const song = this.el.querySelector('.kent-song')!
    setText(song.firstElementChild!, this.doc.name)
    const origin = this.doc.base ? builtinSong(this.doc.base) : undefined
    setText(
      song.lastElementChild!,
      this.savedId
        ? this.dirty
          ? 'Unsaved changes'
          : 'Saved'
        : origin
          ? `Built-in · ${placeName(origin.slot)}${this.dirty ? ' · changed' : ''}`
          : 'Not saved',
    )
    this.el.querySelector<HTMLButtonElement>('[data-kent="delete"]')!.disabled = !this.savedId
    this.el.querySelector<HTMLButtonElement>('[data-kent="revert"]')!.disabled = !origin
    this.el.querySelector<HTMLButtonElement>('[data-kent="undo"]')!.disabled = !this.history.canUndo
    this.el.querySelector<HTMLButtonElement>('[data-kent="redo"]')!.disabled = !this.history.canRedo
  }

  private pressed(selector: string, on: (el: HTMLElement) => boolean) {
    for (const el of this.el.querySelectorAll<HTMLElement>(selector)) setAttr(el, 'aria-pressed', String(on(el)))
  }

  private refreshTransport() {
    const play = this.el.querySelector<HTMLElement>('[data-kent="play"]')!
    if (play.dataset.playing !== String(this.playing)) {
      play.dataset.playing = String(this.playing)
      play.innerHTML = icon(this.playing ? 'pause' : 'play')
      play.setAttribute('aria-label', this.playing ? 'Stop' : 'Play')
    }
    this.pressed('[data-kent="mode"]', el => el.dataset.v === this.mode)
  }

  private paintKnob(knob: HTMLElement) {
    const path = knob.dataset.knob!
    const p = paramOf(path)
    const value = this.shown(p)
    const at = this.position(p, value).toFixed(3)
    if (knob.style.getPropertyValue('--v') !== at) knob.style.setProperty('--v', at)
    const text = p.format(value)
    setText(knob.parentElement!.querySelector('output')!, text)
    setAttr(knob, 'aria-valuemin', String(p.min))
    setAttr(knob, 'aria-valuemax', String(p.max))
    setAttr(knob, 'aria-valuenow', String(Math.round(value * 1000) / 1000))
    setAttr(knob, 'aria-valuetext', text)
    knob.classList.toggle('auto', !!p.lane && this.doc.automation.some(a => a.target === p.lane))
    knob.title = knob.classList.contains('auto') ? 'Automated by the song. Turning it takes over.' : ''
  }

  private refreshKnob(path: string) {
    for (const knob of this.el.querySelectorAll<HTMLElement>(`[data-knob="${path}"]`)) this.paintKnob(knob)
  }

  private paintCell(d: Device, cell: HTMLElement, length: number) {
    const { cell: kind, r, s: at } = cell.dataset as Record<string, string>
    const s = Number(at)
    const value = this.cellValue(d, kind, r, s)
    const on = kind === 'drum' ? value !== '.' && s < length : !!value
    setAttr(cell, 'aria-pressed', String(on))
    cell.classList.toggle('out', s >= length)
    cell.classList.toggle('accent', value === 'X')
    cell.classList.toggle('soft', value === 'o')
    const what =
      kind === 'drum'
        ? `${VOICES[r.split('.')[1]]}${value === 'X' ? ', accent' : value === 'o' ? ', soft' : ''}`
        : kind === 'note'
          ? NOTE_NAMES[(this.doc.tb303[d as 'a'].base + Number(r)) % 12] + (Number(r) === 12 ? ' high' : '')
          : { octdown: 'Octave down', octup: 'Octave up', accent: 'Accent', slide: 'Slide', tie: 'Hold' }[kind]
    setAttr(cell, 'aria-label', `Step ${s + 1}, ${what}`)
  }

  private refreshColumn(d: Device, s: number) {
    const length = this.lengthOf(d)
    for (const cell of this.el.querySelectorAll<HTMLElement>(`.kent-grid[data-d="${d}"] .kent-cell[data-s="${s}"]`))
      this.paintCell(d, cell, length)
    this.refreshPads(d)
  }

  private refreshPads(d: Device) {
    for (const pad of this.el.querySelectorAll<HTMLElement>(`[data-kent="pattern"][data-d="${d}"]`)) {
      const slot = BANKS[this.bank[d]] + (Number(pad.dataset.v) + 1)
      setAttr(pad, 'aria-pressed', String(this.select[d] === slot))
      const pattern = patternOf(this.doc, d, slot)
      const used =
        !!pattern &&
        (Array.isArray(pattern)
          ? pattern.some(step => step.gate === 'note')
          : Object.values(pattern).some(lane => /[Xxo]/.test(lane)))
      pad.classList.toggle('used', used)
    }
  }

  private refreshDevice(d: Device) {
    const unit = this.el.querySelector<HTMLElement>('#kent-' + d)!
    const length = this.lengthOf(d)
    const cells = unit.querySelectorAll<HTMLElement>('.kent-cell')
    for (const cell of cells) this.paintCell(d, cell, length)
    this.refreshPads(d)
    this.pressed(`[data-kent="bank"][data-d="${d}"]`, el => Number(el.dataset.v) === this.bank[d])
    setText(unit.querySelector('[data-length]')!, String(length))
    // One cell of a grid takes Tab; arrows move from there.
    if (!unit.querySelector('.kent-cell[tabindex="0"]'))
      (unit.querySelector<HTMLElement>('[data-cell="note"][data-r="0"]') ?? cells[0]).tabIndex = 0
    if (d === 'a' || d === 'b') {
      const part = this.doc.tb303[d]
      this.pressed(`[data-kent="wave"][data-d="${d}"]`, el => el.dataset.v === part.knobs.waveform)
      const scale = scaleOf(this.doc.key)
      for (const label of unit.querySelectorAll<HTMLElement>('[data-note]')) {
        const n = Number(label.dataset.note)
        setText(label, NOTE_NAMES[(part.base + n) % 12])
        label.parentElement!.classList.toggle('in-key', scale.includes(n % 12))
      }
      for (const knob of unit.querySelectorAll<HTMLElement>('[data-knob]')) this.paintKnob(knob)
    } else {
      const voice = this.voice[d]
      const strip = unit.querySelector<HTMLElement>('[data-strip]')!
      if (strip.dataset.voice !== voice) {
        strip.dataset.voice = voice
        strip.innerHTML = voiceStrip(d, voice)
      }
      const name = MACHINE_OF[d] + '.' + voice
      // Under a muted machine the voice's own settings are set aside.
      strip.classList.toggle('silenced', this.doc.mixer[d].mute)
      this.pressed(`[data-kent="voice-mute"][data-d="${d}"]`, () => !!this.doc.drums.kit[name]?.mute)
      this.pressed(`[data-kent="voice-solo"][data-d="${d}"]`, () => !!this.doc.drums.kit[name]?.solo)
      for (const label of unit.querySelectorAll<HTMLElement>('.kent-voice')) {
        const set = this.doc.drums.kit[MACHINE_OF[d] + '.' + label.dataset.v]
        setAttr(label, 'aria-pressed', String(label.dataset.v === voice))
        label.classList.toggle('muted', !!set?.mute)
        label.classList.toggle('solo', !!set?.solo)
      }
      for (const knob of strip.querySelectorAll<HTMLElement>('[data-knob]')) this.paintKnob(knob)
    }
  }

  private refreshMixer() {
    this.pressed('[data-kent="mute-channel"]', el => this.doc.mixer[el.dataset.d as Device].mute)
    this.pressed('[data-kent="solo"]', el => this.doc.mixer[el.dataset.d as Device].solo)
    this.pressed('[data-kent="dist"]', el => {
      const d = el.dataset.d as Device
      return this.doc.mixer[d].distOn && this.shown(paramOf(d === 'a' || d === 'b' ? d + '.dist' : `mix.${d}.dist`)) > 0
    })
    for (const knob of this.el.querySelectorAll<HTMLElement>('#kent-mixer [data-knob]')) this.paintKnob(knob)
  }

  private refreshMaster() {
    const { on, steps } = this.doc.pcf
    this.pressed('[data-kent="pcf"]', el => el.dataset.v === (on === undefined ? 'bar' : on ? 'on' : 'off'))
    for (const bar of this.el.querySelectorAll<HTMLElement>('[data-pcf]')) {
      const level = steps[Number(bar.dataset.pcf)]
      bar.style.setProperty('--v', String(Number(level) / 9))
      setAttr(bar, 'aria-valuenow', level)
    }
    for (const knob of this.el.querySelectorAll<HTMLElement>('#kent-master [data-knob]')) this.paintKnob(knob)
  }

  private refreshChain() {
    const bars = this.el.querySelector<HTMLElement>('.kent-bars')!
    const { chain, cues } = this.doc
    while (bars.children.length > chain.length) bars.lastElementChild!.remove()
    while (bars.children.length < chain.length) {
      const i = bars.children.length
      bars.insertAdjacentHTML(
        'beforeend',
        `<div class="kent-bar" role="row">${button('bar', `<b>${i + 1}</b><small></small>`, `data-v="${i}"`)}${DEVICES.map(d => button('assign', '', `data-v="${i}" data-d="${d}"`)).join('')}</div>`,
      )
    }
    const from = Math.min(this.bar, this.range),
      to = Math.max(this.bar, this.range)
    chain.forEach((entry, i) => {
      const column = bars.children[i] as HTMLElement
      column.classList.toggle('picked', i >= from && i <= to)
      column.classList.toggle('playing', i === this.playBar)
      const marks = [
        cues && i === cues.hold && cues.drop > cues.hold ? 'Grid' : '',
        cues && i === cues.drop ? 'GO' : '',
        cues && i === cues.peak && cues.peak > cues.drop ? 'Last' : '',
        entry.crash ? '✱' : '',
        entry.sweep ? '↗' : '',
        entry.pcf ? '≈' : '',
      ]
        .filter(Boolean)
        .join(' ')
      const [head, ...cells] = column.children as unknown as HTMLElement[]
      setText(head.lastElementChild!, marks)
      setAttr(head, 'aria-label', `Bar ${i + 1}${marks ? ', ' + marks : ''}`)
      setAttr(head, 'aria-pressed', String(i >= from && i <= to))
      DEVICES.forEach((d, n) => {
        const name = entry[d][0]?.split('.').at(-1) ?? ''
        setText(cells[n], name || '·')
        setAttr(cells[n], 'aria-label', `Bar ${i + 1}, ${NAMES[d]}: ${name || 'silent'}`)
        cells[n].classList.toggle('same', name === this.select[d])
      })
    })
    this.pressed('[data-kent="flag"]', el => chain[this.bar][el.dataset.v as 'pcf'])
    this.pressed('[data-kent="follow"]', () => this.follow)
    setText(
      this.el.querySelector('.kent-sections')!,
      `${chain.length} bar${chain.length > 1 ? 's' : ''}. ` +
        (cues
          ? `In a race: the grid loops bars ${cues.hold + 1}–${Math.max(cues.drop, cues.hold + 1)}, GO starts bar ${cues.drop + 1}, the last lap jumps to bar ${cues.peak + 1}.`
          : 'No named sections: the grid loops the first four bars, GO plays the whole chain, the last lap adds a ride.'),
    )
  }

  // ---- The playhead and meters ----

  /** The step of the rack's song that is sounding now, or -1 when stopped. */
  private now() {
    const status = this.status
    if (!this.playing || !status?.playing || !this.audio) return -1
    const { ctx } = this.audio
    const late = ctx.currentTime - (ctx.outputLatency || 0) - status.time
    const total = (this.mode === 'song' ? this.doc.chain.length : 1) * 16
    const step = status.position + Math.min(0.2, late) * (status.bpm / 15)
    return ((step % total) + total) % total
  }

  private drawPlayhead(step: number) {
    const bar = step < 0 || this.mode !== 'song' ? -1 : Math.floor(step / 16)
    if (bar !== this.playBar) {
      this.playBar = bar
      if (bar >= 0 && this.follow && !this.paint && !this.drag) {
        // The device being worked on stays on its pattern; the others follow the song.
        const held = document.activeElement?.closest<HTMLElement>('.kent-unit[data-d]')?.dataset.d as Device | undefined
        const kept = held && ([this.select[held], this.bank[held]] as const)
        this.show(bar)
        if (held && kept) [this.select[held], this.bank[held]] = kept
        for (const d of DEVICES) this.refreshDevice(d)
        const column = this.el.querySelectorAll<HTMLElement>('.kent-bar')[bar]
        const strip = column?.closest<HTMLElement>('.kent-chain')
        if (strip && (column.offsetLeft < strip.scrollLeft + 70 || column.offsetLeft > strip.scrollLeft + strip.clientWidth - 60))
          strip.scrollLeft = column.offsetLeft - 80
      }
      this.refreshChain()
    }
    const s = step < 0 ? -1 : Math.floor(step) % 16
    const playingBar = this.mode === 'song' ? this.doc.chain[this.playBar] : undefined
    for (const grid of this.el.querySelectorAll<HTMLElement>('.kent-grid')) {
      const d = grid.dataset.d as Device
      // In song mode the lamps run only where the pattern shown is the one playing.
      const shown =
        this.mode === 'pattern' || playingBar?.[d][0]?.split('.').at(-1) === this.select[d]
      const value = s < 0 || !shown ? '' : String(s % this.lengthOf(d))
      if (grid.dataset.now !== value) grid.dataset.now = value
    }
    this.el.dataset.step = s < 0 ? '' : String(Math.floor(step))
  }

  private drawMeters(meter: Meter | null | undefined) {
    const db = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity)
    const bar = (v: number) => Math.max(0, Math.min(1, (v + 48) / 48))
    const peak = db(meter?.peak ?? 0),
      hold = db(meter?.hold ?? 0)
    this.peakShown = Math.max(peak, this.peakShown - 0.8, -48)
    const box = this.el.querySelector<HTMLElement>('.kent-peak')!
    box.style.setProperty('--level', String(bar(this.peakShown)))
    box.style.setProperty('--hold', String(bar(hold)))
    box.classList.toggle('over', hold > -0.3)
    setText(box.querySelector('output')!, Number.isFinite(hold) ? hold.toFixed(1) : '—')
    setAttr(box, 'aria-valuenow', this.peakShown.toFixed(0))
    for (const key of LUFS) {
      const v = meter?.[key]
      setText(this.el.querySelector(`[data-lufs="${key}"]`)!, v !== undefined && v > -70 ? v.toFixed(1) : '—')
    }
    const reduction = meter?.reduction ?? 0
    const gr = this.el.querySelector<HTMLElement>('.kent-gr')!
    gr.style.setProperty('--level', String(Math.min(1, reduction / 12)))
    setText(gr.querySelector('output')!, reduction.toFixed(1) + ' dB')
  }

  private drawSpectrum() {
    const analyser = this.analyser
    if (!analyser) return
    const canvas = this.el.querySelector<HTMLCanvasElement>('.kent-spectrum')!
    analyser.getFloatTimeDomainData(this.wave)
    let sum = 0
    for (const x of this.wave) sum += x * x
    canvas.dataset.level = Math.sqrt(sum / this.wave.length).toFixed(4)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const g = canvas.getContext('2d')!
    const bins = new Uint8Array(analyser.frequencyBinCount)
    analyser.getByteFrequencyData(bins)
    g.clearRect(0, 0, canvas.width, canvas.height)
    g.fillStyle = '#67ecfa'
    const n = this.spectrum.length
    for (let i = 0; i < n; i++) {
      // Bands widen with frequency, as hearing does.
      const from = Math.floor(bins.length ** (i / n)),
        to = Math.max(from + 1, Math.floor(bins.length ** ((i + 1) / n)))
      let top = 0
      for (let k = from; k < to; k++) top = Math.max(top, bins[k])
      const h = (top / 255) * canvas.height
      g.fillRect((i * canvas.width) / n, canvas.height - h, canvas.width / n - 1, h)
    }
  }

  private tick = () => {
    this.drawPlayhead(this.now())
    this.drawMeters(this.status?.meter)
    this.drawSpectrum()
    // Automated knobs move with the song.
    if (this.playing && this.mode === 'song')
      for (const knob of this.el.querySelectorAll<HTMLElement>('.kent-knob.auto')) this.paintKnob(knob)
    this.frame = requestAnimationFrame(this.tick)
  }
}
