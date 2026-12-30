export type Step =
  { gate: 'rest' | 'tie' } | { gate: 'note'; note: number; octave: number; accent: boolean; slide: boolean }
/** 16 steps of a 303 line, or a drum lane per instrument. */
export type Pattern = Step[] | Record<string, string>
/** The `kent-338/1` song: plain JSON, described in tools/music/README.md. */
export type Song = {
  id: string
  name: string
  slot: string
  bpm: number
  chain: { bars: number; a: string[]; b: string[]; drums?: string[] }[]
  tb303: Record<'a' | 'b', { patterns: Record<string, Step[]> }>
  drums: { patterns: Record<string, Record<string, string>> }
  cues: { hold: number; drop: number; peak: number }
  loop: [number, number]
}
export const SONGS: Song[]
export function songFor(slot: string): Song
