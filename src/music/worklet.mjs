// The AudioWorklet module. tools/build.mjs bundles it into one string inside the page, which
// loads it from a data URL, so it works straight off the disk.
import { setRate } from './dsp.mjs'
import { createDeck } from './deck.mjs'

setRate(sampleRate)

registerProcessor(
  'venum-rack',
  class extends AudioWorkletProcessor {
    constructor() {
      super()
      this.deck = createDeck()
      this.busy = 0 // milliseconds spent rendering since the last load figure
      this.frames = 0
      this.since = 0 // frames since the last report
      this.load = 0
      this.fast = false // the workstation wants a report about 40 times a second
      this.port.onmessage = e => {
        if (e.data.type === 'meters') this.fast = e.data.on
        this.deck.apply(e.data)
      }
    }

    process(_, [[left, right]]) {
      // Only a millisecond clock exists here; summed over a second the average is still fair.
      const from = Date.now()
      this.deck.render(left, right)
      this.busy += Date.now() - from
      this.frames += left.length
      this.since += left.length
      if (this.frames >= sampleRate) {
        this.load = (this.busy / 1000 / this.frames) * sampleRate
        this.busy = this.frames = 0
      }
      if (this.since >= (this.fast ? sampleRate / 40 : sampleRate)) {
        this.since = 0
        const { deck } = this
        this.port.postMessage({
          song: deck.song?.id,
          position: deck.position,
          // The position is the one reached at the end of this block, on the context's clock.
          time: (globalThis.currentTime ?? 0) + left.length / sampleRate,
          bpm: deck.bpm,
          playing: deck.playing,
          load: this.load,
          meter: deck.readings(),
        })
      }
      return true
    }
  },
)
