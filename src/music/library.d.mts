import type { Song } from './songs.mjs'
import type { StudioSong } from './model.mjs'

export type Library = {
  version: 1
  songs: StudioSong[]
  race: {
    /** Place to 'mine' (the player's version of its track) or 'song:<id>'. Absent is the circuit's own. */
    assign: Record<string, string>
    override: string | null
    reactive: boolean
  }
}
export const MUSIC_KEY: string
export const MAX_SONGS: number
export const MAX_IMPORT: number
export const PLACES: string[]
export function emptyLibrary(): Library
export function sanitizeLibrary(input: unknown): Library
export function readLibrary(raw: string | null): Library
export function importSong(text: string): StudioSong | null
export function versionOf(library: Library, builtin: string): StudioSong | undefined
export function mineAt(library: Library, place: string): StudioSong | undefined
export function putSong(library: Library, song: StudioSong): boolean
export function removeSong(library: Library, id: string): void
export function chosenSong(library: Library, place: string): StudioSong | undefined
export function songAt(library: Library, place: string): Song
export function builtinSong(id: string): Song | undefined
