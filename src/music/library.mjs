// The player's own songs and which of them the races play. Stored beside the save, and part of
// its backup. No Node or browser APIs.
import { SONGS, songFor } from './songs.mjs'
import { sanitizeSong, raceSong, studioSong } from './model.mjs'
import { ROUTES } from '../race/routes.ts'

export const MUSIC_KEY = 'venum.music.1'
export const MAX_SONGS = 32
export const MAX_IMPORT = 512 * 1024
/** Everywhere a song can play: the worlds, the menus and the results. */
export const PLACES = [...ROUTES.map(r => r.world), 'menu', 'results']

export const emptyLibrary = () => ({ version: 1, songs: [], race: { assign: {}, override: null, reactive: true } })

/** A library from storage or a backup, with every song checked and every choice pointing at one. */
export function sanitizeLibrary(input) {
  const out = emptyLibrary()
  if (!input || typeof input !== 'object' || input.version !== 1) return out
  const ids = new Set()
  for (const raw of Array.isArray(input.songs) ? input.songs.slice(0, MAX_SONGS) : []) {
    const song = studioSong(raw)
    if (!song || ids.has(song.id)) continue
    ids.add(song.id)
    out.songs.push(song)
  }
  const race = input.race ?? {}
  for (const place of PLACES) {
    const choice = race.assign && Object.hasOwn(race.assign, place) ? race.assign[place] : null
    if (choice === 'mine' || (typeof choice === 'string' && ids.has(choice.replace(/^song:/, '')) && choice.startsWith('song:')))
      out.race.assign[place] = choice
  }
  out.race.override = typeof race.override === 'string' && ids.has(race.override) ? race.override : null
  out.race.reactive = race.reactive !== false
  return out
}

export function readLibrary(raw) {
  try {
    return sanitizeLibrary(JSON.parse(raw))
  } catch {
    return emptyLibrary()
  }
}

/** A song from an imported file, or null. */
export function importSong(text) {
  if (typeof text !== 'string' || text.length > MAX_IMPORT) return null
  try {
    return studioSong(sanitizeSong(JSON.parse(text)))
  } catch {
    return null
  }
}

/** The player's version of a built-in track: the one saved last. */
export const versionOf = (library, builtin) => library.songs.findLast(s => s.base === builtin)

// The track that had a place before the one there now.
const FORMER = { menu: '13-hangar-light' }

/** What 'mine' plays at a place: a version of its track, else one of the track that had the place. */
export const mineAt = (library, place) =>
  versionOf(library, songFor(place).id) ?? (FORMER[place] ? versionOf(library, FORMER[place]) : undefined)

/** Add or replace a song. Returns false when the library is full. */
export function putSong(library, song) {
  const at = library.songs.findIndex(s => s.id === song.id)
  if (at < 0 && library.songs.length >= MAX_SONGS) return false
  if (at >= 0) library.songs.splice(at, 1)
  library.songs.push(song)
  return true
}

export function removeSong(library, id) {
  library.songs = library.songs.filter(s => s.id !== id)
  const { race } = library
  if (race.override === id) race.override = null
  for (const [place, choice] of Object.entries(race.assign))
    if (choice === 'song:' + id) delete race.assign[place]
    else if (choice === 'mine' && !mineAt(library, place)) delete race.assign[place]
}

/** The player's song chosen for a place, or undefined for the circuit's own. */
export function chosenSong(library, place) {
  const byId = id => library.songs.find(s => s.id === id)
  const { override, assign } = library.race
  if (override) return byId(override)
  const choice = assign[place]
  if (choice === 'mine') return mineAt(library, place)
  return choice ? byId(choice.slice(5)) : undefined
}

const prepared = new WeakMap()
/**
 * The song to play at a place. A player's song comes back as the same object until it is saved
 * again, so that the player can tell that it is already playing.
 */
export function songAt(library, place) {
  const mine = chosenSong(library, place)
  if (!mine) return songFor(place)
  if (!prepared.has(mine)) prepared.set(mine, raceSong(mine))
  return prepared.get(mine)
}

export const builtinSong = id => SONGS.find(s => s.id === id)
