import type { Song } from './songs.mjs'

export function songBars(song: Song | { chain: { bars: number }[] }): number
