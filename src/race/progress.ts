import {
  COSTS,
  CUP_POINTS,
  GRID_SIZE,
  HULLS,
  PAINTS,
  PARTS,
  PILOTS,
  rounds,
  THEMES,
  UNLOCKS,
  type Camera,
  type Cheats,
  type Difficulty,
  type EventSpec,
  type Hull,
  type Kit,
  type Levels,
  type Livery,
  type Series,
  type UnlockKey,
} from './catalog.ts'
import type { Result } from './race.ts'
import { ROUTES } from './routes.ts'
import { clamp } from '../util.ts'
import { sanitizeLibrary, type Library } from '../music/library.mjs'

export type Options = {
  camera: Camera
  effects: number
  music: number
  muted: boolean
  auto: boolean
  shake: number
  sensitivity: number
  quality: 'Auto' | 'High' | 'Medium' | 'Low'
  /** No motion blur, lens fringes or streaking at speed. Absent until chosen. */
  reduceMotion?: boolean
  touch: 'Auto' | 'On' | 'Off'
  /** Play the opening cinematic before a race. */
  cinematics: boolean
}
export type Cup = {
  difficulty: Difficulty
  results: number[][]
  format: 'Points' | 'Majority'
  /** Index into SERIES. Absent means the first. */
  series?: Series
}
/** A hull's theme (index into THEMES) and per-part PAINTS overrides, -1 for the theme's own. */
export type Paintwork = { theme: number; parts: number[] }
export type Profile = {
  hull: Hull
  paints: number[]
  levels: Levels
  points: number
  races: number
  wins: number
  trophies: number
  best: number[]
  options: Options
  event: EventSpec
  cup: Cup | null
  unlocks: UnlockKey[]
  liveries: Paintwork[]
  /** `found` records that the secret code has been entered. */
  cheats: Cheats & { found: boolean }
}
/** `amount` includes `bonus`, the credits collected on the road. */
export type Award = { amount: number; record: boolean; trophy: boolean; bonus: number }
export const SAVE_KEY = 'venum.profile.1'

export const freshProfile = (): Profile => ({
  hull: 0,
  paints: HULLS.map(h => h.color),
  levels: [0, 0, 0, 0],
  points: 0,
  races: 0,
  wins: 0,
  trophies: 0,
  // Forward and reverse for each of twelve circuits.
  best: Array(24).fill(0),
  options: {
    camera: 'Chase',
    effects: 70,
    music: 36,
    muted: false,
    auto: false,
    shake: 50,
    sensitivity: 100,
    quality: 'Auto',
    touch: 'Auto',
    cinematics: true,
  },
  event: { track: 0, reverse: false, difficulty: 1, laps: 2 },
  cup: null,
  unlocks: [],
  liveries: HULLS.map(() => plain(0)),
  cheats: { found: false, lives: false, shield: false, gun: false, gum: false },
})

const plain = (theme: number): Paintwork => ({ theme, parts: PARTS.map(() => -1) })
const PANELS = PARTS.findIndex(part => part.name === 'Panels')

const index = (x: number, count: number) => Number.isInteger(x) && x >= 0 && x < count
function validCup(cup: Cup) {
  return (
    cup &&
    index(cup.difficulty, 3) &&
    index(cup.series ?? 0, 2) &&
    ['Points', 'Majority'].includes(cup.format) &&
    Array.isArray(cup.results) &&
    cup.results.length <= rounds(cup.series).length &&
    cup.results.every(
      r =>
        Array.isArray(r) &&
        r.length === GRID_SIZE &&
        new Set(r).size === GRID_SIZE &&
        r.every(i => index(i, GRID_SIZE)),
    )
  )
}

export function readProfile(raw: string | null): Profile {
  const p = freshProfile()
  if (!raw) return p
  try {
    const v = JSON.parse(raw) as Profile
    if (!v || typeof v !== 'object') return p
    for (const k of ['races', 'points', 'trophies', 'wins'] as const) {
      if (index(v[k], Number.MAX_SAFE_INTEGER)) p[k] = v[k]
    }
    if (index(v.hull, HULLS.length)) p.hull = v.hull
    p.paints.forEach((_, i) => {
      if (index(v.paints?.[i], PAINTS.length)) p.paints[i] = v.paints[i]
    })
    p.levels.forEach((_, i) => {
      if (index(v.levels?.[i], COSTS.length + 1)) p.levels[i] = v.levels[i]
    })
    p.best.forEach((_, i) => {
      if (Number.isFinite(v.best?.[i]) && v.best[i] > 0) p.best[i] = v.best[i]
    })
    if (v.cup && validCup(v.cup)) {
      const { difficulty, format, results, series = 0 } = v.cup
      p.cup = { difficulty, format, results, series }
    }
    if (Array.isArray(v.unlocks)) {
      p.unlocks = [...new Set(v.unlocks)].filter(key => UNLOCKS.some(u => u.key === key))
    }
    p.liveries.forEach((livery, hull) => {
      const saved = v.liveries?.[hull]
      if (index(saved?.theme!, THEMES.length) && ownsTheme(p, saved!.theme)) livery.theme = saved!.theme
      livery.parts.forEach((_, i) => {
        if (i !== PANELS && index(saved?.parts?.[i]!, PAINTS.length)) livery.parts[i] = saved!.parts[i]
      })
    })
    for (const k of Object.keys(p.cheats) as (keyof Profile['cheats'])[]) {
      // No toggle stays on without the code having been entered.
      p.cheats[k] = v.cheats?.[k] === true && v.cheats.found === true
    }
    if (index(v.event?.difficulty, 3)) p.event.difficulty = v.event.difficulty
    if (index(v.event?.track, ROUTES.length)) p.event.track = v.event.track
    if (index(v.event?.laps, 6) && v.event.laps > 0) p.event.laps = v.event.laps
    p.event.reverse = v.event?.reverse === true
    const opts = v.options
    if (opts) {
      for (const k of ['effects', 'music', 'shake', 'sensitivity'] as const) {
        if (Number.isFinite(opts[k])) {
          p.options[k] = k === 'sensitivity' ? clamp(opts[k], 60, 140) : clamp(opts[k], 0, 100)
        }
      }
      p.options.auto = opts.auto === true
      p.options.muted = opts.muted === true
      if (opts.reduceMotion === true) p.options.reduceMotion = true
      p.options.cinematics = opts.cinematics !== false
      if (opts.camera === 'Pod') p.options.camera = opts.camera
      if (['Low', 'Medium', 'High'].includes(opts.quality)) p.options.quality = opts.quality
      if (['On', 'Off'].includes(opts.touch)) p.options.touch = opts.touch
    }
    return p
  } catch {
    return freshProfile()
  }
}

// The player's songs make a backup much larger than a profile alone.
const PROFILE_LIMIT = 65536
export const BACKUP_LIMIT = 8 * 1048576

const hasMusic = (music?: Library) =>
  !!music &&
  (music.songs.length > 0 ||
    Object.keys(music.race.assign).length > 0 ||
    !!music.race.override ||
    !music.race.reactive)

/** The save as a file, with the player's songs and race choices when there are any. */
export function backup(profile: Profile, music?: Library) {
  // Songs are long; without indentation they stay a third of the size.
  return hasMusic(music)
    ? JSON.stringify({ version: SAVE_KEY, profile, music })
    : JSON.stringify({ version: SAVE_KEY, profile }, null, 2)
}

/** The songs in a backup, or null when it holds none. */
export function restoreMusic(raw: string): Library | null {
  if (raw.length > BACKUP_LIMIT) return null
  try {
    const data = JSON.parse(raw)
    return data?.version === SAVE_KEY && data.music ? sanitizeLibrary(data.music) : null
  } catch {
    return null
  }
}

// Local autosaves recover individual fields when damaged. A manual restore has to
// match the entire schema before the player is asked to replace a working save.
function matches(clean: unknown, input: unknown): boolean {
  if (!clean || typeof clean !== 'object') return clean === input
  if (!input || typeof input !== 'object' || Array.isArray(clean) !== Array.isArray(input)) return false
  return (
    Object.keys(clean).length === Object.keys(input).length &&
    Object.entries(clean).every(
      ([key, value]) => Object.hasOwn(input, key) && matches(value, Reflect.get(input, key)),
    )
  )
}

export function restore(raw: string): Profile | null {
  if (raw.length > BACKUP_LIMIT) return null
  try {
    const data = JSON.parse(raw)
    if (data?.version !== SAVE_KEY || !data.profile) return null
    if (!data.music && raw.length > PROFILE_LIMIT) return null
    // Backups made with three circuits hold six lap records.
    const best = data.profile.best
    if (Array.isArray(best) && best.length === 6) best.push(...Array(18).fill(0))
    // Older backups predate the hangar unlocks, paint themes, cheats and second series.
    const fresh = freshProfile()
    for (const key of ['unlocks', 'liveries', 'cheats'] as const) data.profile[key] ??= fresh[key]
    // And the cinematic toggle.
    if (data.profile.options) data.profile.options.cinematics ??= true
    if (data.profile.cup) data.profile.cup.series ??= 0
    const cheats = data.profile.cheats
    if (cheats?.found === false) {
      for (const key of ['lives', 'shield', 'gun', 'gum']) if (cheats[key] === true) cheats[key] = false
    }
    const profile = readProfile(JSON.stringify(data.profile))
    if (!matches(profile, data.profile)) return null
    if (profile.wins > profile.races || profile.trophies * 5 > profile.races) return null
    if (profile.cup && profile.cup.results.length > profile.races) return null
    if (UNLOCKS.some(u => u.races > profile.races && profile.unlocks.includes(u.key))) return null
    return profile
  } catch {
    return null
  }
}

export function upgrade(p: Profile, slot: number) {
  if (!index(slot, p.levels.length)) return false
  const cost = COSTS[p.levels[slot]]
  if (!cost || p.points < cost) return false
  p.points -= cost
  p.levels[slot]++
  return true
}

const ownsTheme = (p: Profile, theme: number) => {
  const key = THEMES[theme]?.key
  return key === 'factory' || p.unlocks.includes(key!)
}

export function unlock(p: Profile, key: string) {
  const item = UNLOCKS.find(u => u.key === key)
  if (!item || p.unlocks.includes(item.key) || p.races < item.races || p.points < item.cost) return false
  p.points -= item.cost
  p.unlocks.push(item.key)
  return true
}

export function kitOf(p: Profile): Kit {
  const owns = (key: UnlockKey) => p.unlocks.includes(key)
  return { drift: owns('drift'), laser: owns('laser'), gun: owns('gun'), mine: owns('mine') }
}

/** Fit an owned theme to a hull. Clears its recolours and takes the theme's panel paint. */
export function setTheme(p: Profile, hull: Hull, theme: number) {
  if (!index(theme, THEMES.length) || !ownsTheme(p, theme)) return false
  p.liveries[hull] = plain(theme)
  const paint = THEMES[theme].paint
  p.paints[hull] = paint < 0 ? HULLS[hull].color : paint
  return true
}

/** Recolour one part with a PAINTS index, or -1 to go back to the theme's colour. */
export function setPart(p: Profile, hull: Hull, part: number, colour: number) {
  if (!index(part, PARTS.length) || (colour !== -1 && !index(colour, PAINTS.length))) return false
  if (part !== PANELS) p.liveries[hull].parts[part] = colour
  else if (colour >= 0) p.paints[hull] = colour
  else {
    const paint = THEMES[p.liveries[hull].theme].paint
    p.paints[hull] = paint < 0 ? HULLS[hull].color : paint
  }
  return true
}

export function liveryOf(p: Profile, hull: Hull): Livery {
  const { theme, parts } = p.liveries[hull]
  const { key, led, parts: finishes } = THEMES[theme]
  return {
    theme: key,
    led,
    parts: PARTS.map(({ name, materials }, i) => {
      const colour = i === PANELS ? p.paints[hull] : parts[i]
      return {
        ...finishes[i],
        name,
        materials,
        color: colour < 0 ? finishes[i].color : PAINTS[colour][1],
        stock: key === 'factory' && colour < 0,
      }
    }),
  }
}

export function standings(cup: Cup) {
  const rows = PILOTS.map((pilot, id) => {
    const places = cup.results.map(r => r.indexOf(id))
    return {
      id,
      name: pilot.name,
      places,
      points: places.reduce((total, place) => total + CUP_POINTS[place], 0),
      wins: places.filter(place => place === 0).length,
    }
  })
  return rows.sort((a, b) => {
    const wins = b.wins - a.wins
    const points = b.points - a.points
    return (
      (cup.format === 'Majority' ? wins || points : points || wins) ||
      (a.places.at(-1) ?? a.id) - (b.places.at(-1) ?? b.id)
    )
  })
}

export function cupOver(cup: Cup) {
  return (
    cup.results.length >= rounds(cup.series).length ||
    (cup.format === 'Majority' && standings(cup)[0].wins >= 5)
  )
}

export function round(cup: Cup): EventSpec {
  return { ...rounds(cup.series)[cup.results.length], difficulty: cup.difficulty }
}

export function bestKey(event: EventSpec) {
  return event.track * 2 + Number(event.reverse)
}

export function award(p: Profile, result: Result, event: EventSpec, gp: boolean): Award {
  const rank = result.order.indexOf(0)
  const lap = Math.min(...result.laps)
  const k = bestKey(event)
  // A retirement on the first lap has no time to record.
  const record = Number.isFinite(lap) && (!p.best[k] || p.best[k] > lap)
  if (record) p.best[k] = lap
  p.races++
  if (rank === 0) p.wins++
  let trophy = false
  if (gp && p.cup && !cupOver(p.cup)) {
    p.cup.results.push([...result.order])
    trophy = cupOver(p.cup) && standings(p.cup)[0].id === 0
    if (trophy) p.trophies++
  }
  const bonus = result.credits ?? 0
  // A retirement is paid for the share of the event it covered.
  const share = result.retired ? result.laps.length / event.laps : 1
  const amount =
    bonus +
    Math.round(
      ([110, 90, 75, 60, 50, 40, 35, 25][rank] + 10 * event.laps) * [0.85, 1, 1.25][event.difficulty] * share,
    ) +
    (record ? 15 : 0) +
    (trophy ? 200 : 0)
  p.points += amount
  return { amount, record, trophy, bonus }
}
