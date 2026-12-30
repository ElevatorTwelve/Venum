// The player around the rack, driven by plain messages so it can run in the audio thread or,
// without a worklet, on the main thread. One song at a time: a new one fades the old one out.
// No Node or browser APIs.
import { RATE } from './dsp.mjs'
import { createRack, primeSound } from './engine.mjs'
import { createMeter } from './meter.mjs'

const FADE_OUT = 0.35 // seconds
const FADE_IN = 0.02

export function createDeck() {
  let rack = null
  let waiting = null // the load message of the next song
  let running = true
  let gain = 0
  let playing = true // the transport of the workstation; the game never stops it
  let meter = null
  const mood = new Map() // performance controls carry over to the next song

  const cue = ({ loop, seek, jump }) => {
    if (loop) rack.loop(...loop)
    if (seek !== undefined) rack.seek(seek * 16)
    if (jump !== undefined) rack.jump(jump)
  }

  const swap = () => {
    rack = createRack(waiting.song)
    for (const [path, value] of mood) rack.setParam(path, value)
    cue(waiting)
    rack.hold(!playing)
    meter?.reset()
    waiting = null
  }

  return {
    get song() {
      return rack?.song
    },
    get position() {
      return rack?.position ?? 0
    },
    get bpm() {
      return rack?.bpm ?? 0
    },
    get playing() {
      return playing && running
    },
    /** Meter readings since the last call, or nothing while the meters are off. */
    readings() {
      return meter && { ...meter.read(), reduction: rack?.reduction() ?? 0 }
    },
    /**
     * load {song, loop, seek}, cue {loop, seek, jump} in bars, set {path, value} as setParam,
     * pattern {part: 'a' | 'b' | 'drums', id, value}, chain {value}, run {on}.
     * For the workstation: update {song, loop}, transport {playing}, audition {name, note, accent, through},
     * sound {name, set, buffer}, meters {on, reset}.
     */
    apply(message) {
      const { type } = message
      if (type === 'load') waiting = message
      else if (type === 'run') running = message.on
      else if (type === 'set') {
        if (message.path.startsWith('perform.')) mood.set(message.path, message.value)
        rack?.setParam(message.path, message.value)
      } else if (type === 'cue') {
        // Cues for a song still waiting to start belong to it, not to the one fading out.
        if (waiting) Object.assign(waiting, message, { type: 'load' })
        else if (rack) cue(message)
      } else if (type === 'update') {
        if (waiting) Object.assign(waiting, message, { type: 'load' })
        else if (rack) {
          rack.update(message.song)
          if (message.loop) rack.loop(...message.loop)
        }
      } else if (type === 'transport') {
        playing = message.playing
        rack?.hold(!playing)
      } else if (type === 'audition') rack?.audition(message.name, message)
      else if (type === 'sound') primeSound(message.name, message.set, message.buffer)
      else if (type === 'meters') {
        meter = message.on ? (meter ?? createMeter()) : null
        if (message.reset) meter?.reset()
      } else if (type === 'pattern' || type === 'chain') {
        const song = waiting?.song ?? rack?.song
        if (!song) return
        if (type === 'chain') {
          song.chain = message.value
          rack?.refresh()
        } else {
          const set = message.part === 'drums' ? song.drums.patterns : song.tb303[message.part].patterns
          set[message.id] = message.value
        }
      }
    },
    /** Fill both sides with the next block. */
    render(left, right) {
      if (waiting && (!rack || gain === 0)) swap()
      const target = running && !waiting ? 1 : 0
      if (!rack || (target === 0 && gain === 0)) {
        left.fill(0)
        right.fill(0)
        return
      }
      rack.process(left, right, left.length)
      meter?.add(left, right)
      const step = 1 / ((target ? FADE_IN : FADE_OUT) * RATE)
      for (let i = 0; i < left.length; i++) {
        gain = target ? Math.min(1, gain + step) : Math.max(0, gain - step)
        left[i] *= gain
        right[i] *= gain
      }
    },
  }
}
