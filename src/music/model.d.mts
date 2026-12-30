import type { Song, Step } from './songs.mjs'

export type Device = 'a' | 'b' | 'd8' | 'd9'
export type Lanes = Record<string, string>
export type KitVoice = {
  level: number
  pan: number
  send: number
  tune: number
  decay: number
  drive?: number
  mute?: boolean
  solo?: boolean
}
export type Channel = {
  level: number
  pan: number
  delaySend: number
  dist: number
  distOn: boolean
  mute: boolean
  solo: boolean
}
export type Bar = {
  bars: number
  a: string[]
  b: string[]
  d8: string[]
  d9: string[]
  pcf: boolean
  crash: boolean
  bed: boolean
  sweep: boolean
  drums?: string[]
  rise?: number
}
export type Knobs = {
  waveform: 'saw' | 'square'
  tune: number
  cutoff: number
  resonance: number
  envMod: number
  decay: number
  accent: number
  dist: number
}
export type Part = {
  base: number
  level: number
  pan: number
  delaySend: number
  reverbSend: number
  knobs: Knobs
  patterns: Record<string, Step[]>
}
/** A checked song in the editable form. */
export type StudioSong = Omit<Song, 'tb303' | 'drums' | 'chain' | 'cues'> & {
  format: string
  key: string
  shuffle: number
  seed: number
  studio?: 1
  /** The built-in track this is a version of. */
  base?: string
  tb303: Record<'a' | 'b', Part>
  drums: { kit: Record<string, KitVoice>; patterns: Record<string, Lanes> }
  sub: { level: number }
  delay: { steps: number; feedback: number; level: number }
  reverb: { level: number; seconds: number }
  pcf: { steps: string; cutoff: number; resonance: number; on?: boolean }
  compressor: { threshold: number; ratio: number; attack: number; release: number }
  master: { gain: number; drive: number; volume: number }
  mixer: Record<Device, Channel>
  automation: { target: string; points: [number, number][] }[]
  chain: Bar[]
  cues?: { hold: number; drop: number; peak: number }
}
export type Selection = Record<Device, string>

export const FORMAT: string
export const BANKS: string[]
export const PER_BANK: number
export const SLOTS: string[]
export const DEVICES: Device[]
export const MACHINE_OF: Record<'d8' | 'd9', '808' | '909'>
export const SCALES: Record<string, number[]>
export const LIMITS: { bars: number; patterns: number; name: number; tempo: [number, number] }
export const RANGES: Record<string, [number, number, number]>
export function copy<T>(value: T): T
export function newId(): string
export function rest(): Step
export function emptySteps(length?: number): Step[]
export function isDrum(name: string): boolean
export function pieceDefaults(name: string): KitVoice
export function sanitizeSong(input: unknown): StudioSong | null
export function emptyBar(): Bar
export function studioSong(source: unknown): StudioSong | null
export function blankSong(name?: string): StudioSong
export function knobsAt(song: StudioSong, id: 'a' | 'b', bar: number): Knobs
export function playable(
  song: StudioSong,
  options?: { mode?: 'pattern' | 'song'; select?: Partial<Selection>; bar?: number },
): StudioSong
export function raceSong(song: StudioSong): Song
export function shiftSteps(steps: Step[], by: number): Step[]
export function shiftLanes(lanes: Lanes, by: number): Lanes
export function resizeSteps(steps: Step[], length: number): Step[]
export function resizeLanes(lanes: Lanes, length: number): Lanes
export function transposeSteps(steps: Step[], by: number): Step[]
export function scaleOf(key: string): number[]
export function randomSteps(seed: number, key: string, length?: number): Step[]
export function randomLane(seed: number, instrument: string, length?: number): string
export function randomLanes(seed: number, machine: string, length?: number): Lanes
export function songLength(song: StudioSong): number
export function insertBar(song: StudioSong, at: number, entry?: Bar): boolean
export function deleteBar(song: StudioSong, at: number): boolean
export function patternOf(song: StudioSong, device: 'a' | 'b', slot: string): Step[] | undefined
export function patternOf(song: StudioSong, device: 'd8' | 'd9', slot: string): Lanes | undefined
export function patternOf(song: StudioSong, device: Device, slot: string): Step[] | Lanes | undefined
export function setPattern(song: StudioSong, device: Device, slot: string, content: Step[] | Lanes): void
export function editPattern(song: StudioSong, device: 'a' | 'b', slot: string): Step[]
export function editPattern(song: StudioSong, device: 'd8' | 'd9', slot: string): Lanes
export function editPattern(song: StudioSong, device: Device, slot: string): Step[] | Lanes
export function lengthOfLanes(lanes: Lanes | undefined): number
export function createHistory<T>(
  initial: T,
  limit?: number,
): { commit(document: T): boolean; undo(): T | null; redo(): T | null; readonly canUndo: boolean; readonly canRedo: boolean }
export declare function upgradeSnapshot(text: string): string
