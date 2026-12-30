// The game's side of the soundtrack. The rack runs in an AudioWorklet; where there is none it
// runs on the main thread through a ScriptProcessorNode.
import { createDeck, type Message } from './deck.mjs'
import { setRate } from './dsp.mjs'
import type { Song } from './songs.mjs'
import { songBars } from './engine.mjs'

/** The bundled worklet module, written in by tools/build.mjs. */
declare const __RACK_WORKLET__: string

/** `start` plays from the top, `grid` holds in the intro until go(), `race` begins at the drop. */
export type Cue = 'start' | 'grid' | 'race'
/** Live performance controls; see the parameter table in tools/music/README.md. */
export type Mood = { cutoff: number; lowpass: number; level: number; lift: boolean }
/** Meter readings from the rack, while the workstation asks for them. */
export type Meter = {
  peak: number
  hold: number
  momentary: number
  short: number
  integrated: number
  reduction: number
}
/** `time` is when the position is reached, on the audio context's clock. */
export type Status = {
  song?: string
  position: number
  time: number
  bpm: number
  playing: boolean
  load: number
  meter?: Meter | null
}

export class Music {
  /** The last report from the rack: about once a second, or 40 times with the meters on. */
  status?: Status
  private song?: Song
  private post?: (message: Message) => void
  private queue: Message[] = []
  private sent: Partial<Mood> = {}
  private running = true

  constructor(ctx: AudioContext, out: AudioNode) {
    void this.connect(ctx, out)
  }

  private async connect(ctx: AudioContext, out: AudioNode) {
    try {
      // A data URL, because Chrome refuses a Blob URL from a page opened straight off the disk.
      await ctx.audioWorklet.addModule('data:text/javascript,' + encodeURIComponent(__RACK_WORKLET__))
      const node = new AudioWorkletNode(ctx, 'venum-rack', { numberOfInputs: 0, outputChannelCount: [2] })
      node.port.onmessage = e => this.report(e.data)
      node.connect(out)
      this.post = message => node.port.postMessage(message)
    } catch {
      if (!ctx.createScriptProcessor) return
      setRate(ctx.sampleRate)
      const deck = createDeck()
      const node = ctx.createScriptProcessor(4096, 0, 2)
      node.onaudioprocess = e => {
        const out = e.outputBuffer
        deck.render(out.getChannelData(0), out.getChannelData(1))
        const { position, bpm, playing } = deck
        const time = ctx.currentTime + out.duration
        this.report({ song: deck.song?.id, position, time, bpm, playing, load: 0, meter: deck.readings() })
      }
      node.connect(out)
      this.post = message => deck.apply(structuredClone(message))
    }
    for (const message of this.queue.splice(0)) this.post(message)
  }

  /** Called with each report. */
  onStatus?: (status: Status) => void

  private report(status: Status) {
    this.status = status
    // What the rack is playing, readable from the page: about once a second in a race.
    if (status.song) document.body.dataset.track = status.song
    this.onStatus?.(status)
  }

  /** Something else has loaded the deck: the next play() must load its song again. */
  forget() {
    this.song = undefined
    this.sent = {}
  }

  /** Any deck message: this is also how the workstation edits the song that is playing. */
  send(message: Message) {
    if (this.post) this.post(message)
    else this.queue.push(message)
  }

  play(song: Song, cue: Cue) {
    const { hold, drop } = song.cues
    // A song with no named intro waits on the grid in its first four bars.
    const intro = hold < drop ? ([hold, drop] as const) : ([0, Math.min(4, songBars(song))] as const)
    const where = {
      loop: cue === 'grid' ? intro : song.loop,
      seek: cue === 'race' ? drop : 0,
    }
    const same = song === this.song
    this.song = song
    this.send(same ? { type: 'cue', ...where } : { type: 'load', song, ...where })
  }

  /** The lights go out: cut from the intro to the drop. */
  go() {
    if (this.song) this.send({ type: 'cue', loop: this.song.loop, seek: this.song.cues.drop })
  }

  /** Move to the peak section at the next bar line. */
  peak() {
    if (this.song && this.song.cues.peak > this.song.cues.drop)
      this.send({ type: 'cue', jump: this.song.cues.peak })
  }

  mood(mood: Mood) {
    for (const key of Object.keys(mood) as (keyof Mood)[]) {
      if (mood[key] === this.sent[key]) continue
      this.send({ type: 'set', path: 'perform.' + key, value: Number(mood[key]) })
    }
    this.sent = mood
  }

  /** Stop and resume without losing the place, for mute and a hidden tab. */
  run(on: boolean) {
    if (on !== this.running) this.send({ type: 'run', on: (this.running = on) })
  }
}
