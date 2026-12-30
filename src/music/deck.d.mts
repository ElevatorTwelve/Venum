import type { Pattern, Song } from './songs.mjs'
import type { Meter } from './player.ts'

type Cue = { loop?: readonly [number, number]; seek?: number; jump?: number }
export type Message =
  | ({ type: 'load'; song: Song } & Cue)
  | ({ type: 'cue' } & Cue)
  | { type: 'set'; path: string; value: number | string }
  | { type: 'pattern'; part: 'a' | 'b' | 'drums'; id: string; value: Pattern }
  | { type: 'chain'; value: Song['chain'] }
  | { type: 'run'; on: boolean }
  | { type: 'update'; song: unknown; loop?: readonly [number, number] }
  | { type: 'transport'; playing: boolean }
  | { type: 'audition'; name: string; note?: number; accent?: boolean; through?: boolean }
  | { type: 'sound'; name: string; set: { tune?: number; decay?: number; drive?: number }; buffer: Float32Array }
  | { type: 'meters'; on: boolean; reset?: boolean }

export function createDeck(): {
  readonly song: Song | undefined
  readonly position: number
  readonly bpm: number
  readonly playing: boolean
  readings(): Meter | null
  apply(message: Message): void
  render(left: Float32Array, right: Float32Array): void
}
