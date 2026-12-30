import { ROUTES } from './routes.ts'

export const DIFFICULTIES = ['Easy', 'Normal', 'Hard'] as const
export type Difficulty = 0 | 1 | 2
export type Camera = 'Chase' | 'Pod'
export type TrackId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11
export type Hull = 0 | 1 | 2
export type Levels = [number, number, number, number]
export type Loadout = { hull: Hull; paint: number; levels: Levels }
export const POWERS = [
  { key: 'shield', name: 'Auto Shield', detail: 'Blocks every hit and recharges' },
  { key: 'laser', name: 'Laser Cannon', detail: 'Stuns the locked rival and drains it' },
  { key: 'gun', name: 'Machine Gun', detail: 'Rounds drag a rival and feed your boost' },
  { key: 'speed', name: 'Overdrive', detail: 'Free top speed and thrust' },
  { key: 'mine', name: 'Tesla Mine', detail: 'Drop a charge that drains your chaser' },
] as const
export type PowerKey = (typeof POWERS)[number]['key']
export const POWER_TIME = 15
/** What the pilot has installed. Auto Shield and Overdrive need nothing. */
export type Kit = { drift: boolean; laser: boolean; gun: boolean; mine: boolean }
export type Cheats = { lives: boolean; shield: boolean; gun: boolean; gum: boolean }
export type EventSpec = { track: TrackId; reverse: boolean; laps: number; difficulty: Difficulty }
export type RaceConfig = EventSpec &
  Loadout & {
    seed: number
    /** Everything is installed when absent. */
    kit?: Kit
    lives?: number
    cheats?: Cheats
    livery?: Livery
  }

export const HULLS = [
  {
    name: 'Kestrel',
    no: '07',
    class: 'All-rounder',
    speed: 105,
    accel: 29,
    grip: 1,
    cell: 100,
    color: 0,
    span: 3.65,
  },
  {
    name: 'Mantis',
    no: '13',
    class: 'Agility',
    speed: 101,
    accel: 34,
    grip: 1.18,
    cell: 96,
    color: 1,
    span: 4.32,
  },
  {
    name: 'Stratos',
    no: '88',
    class: 'Interceptor',
    speed: 110,
    accel: 24,
    grip: 0.88,
    cell: 108,
    color: 2,
    span: 3.74,
  },
] as const
export const PAINTS = [
  ['Vermilion', '#ff4a0c'],
  ['Glacier', '#12d8fd'],
  ['Solar', '#ffbb00'],
  ['Orchid', '#9656ff'],
  ['Acid', '#a4f92b'],
  ['Fuchsia', '#ff2070'],
  ['Cobalt', '#225bff'],
  ['Graphite', '#263249'],
  ['Arctic', '#e9f1f8'],
  ['Vanta', '#030304'],
  ['Brass', '#b58a3c'],
  ['Copper', '#b4602d'],
  ['Crimson', '#9c0b2c'],
  ['Teal', '#00a88f'],
  ['Magenta', '#e313ff'],
  ['Gunmetal', '#4a525c'],
] as const
/** Recolourable ship components and the model materials that make each one up. */
export const PARTS = [
  { name: 'Hull', materials: ['Ceramic'] },
  { name: 'Panels', materials: ['Livery'] },
  { name: 'Frame', materials: ['Carbon'] },
  { name: 'Trim', materials: ['Alloy', 'Steel'] },
  { name: 'Canopy', materials: ['Visor'] },
  { name: 'Glow', materials: ['Ion', 'Hot', 'Light'] },
] as const
export type Finish = { color: string; roughness: number; metalness: number; emissive: number }
const finish = (color: string, roughness: number, metalness: number, emissive = 0): Finish => ({
  color,
  roughness,
  metalness,
  emissive,
})
/**
 * One finish per part, in PARTS order. The Panels colour always comes from the hull's paint,
 * so a theme picks one of the PAINTS for it (-1 keeps the hull's own colour).
 */
export const THEMES = [
  {
    key: 'factory',
    name: 'Factory',
    detail: 'As delivered',
    paint: -1,
    led: false,
    parts: [
      finish('#eceff2', 0.61, 0.44),
      finish('#ff4a0c', 0.5, 0.35),
      finish('#161d28', 0.66, 0.52),
      finish('#86939d', 0.51, 0.87),
      finish('#162433', 0.12, 0.72),
      finish('#62faff', 0.2, 0.15, 1.8),
    ],
  },
  {
    key: 'neon',
    name: 'Neon Dystopia',
    detail: 'Black shell traced with LED lines',
    paint: 14,
    led: true,
    parts: [
      finish('#12101f', 0.34, 0.65),
      finish('#e313ff', 0.3, 0.4, 0.35),
      finish('#07070d', 0.55, 0.5),
      finish('#2a2350', 0.28, 0.85),
      finish('#061a24', 0.08, 0.8, 0.25),
      finish('#19f6ff', 0.2, 0.1, 3.4),
    ],
  },
  {
    key: 'brass',
    name: 'Brass Engine',
    detail: 'Riveted brass, copper and dark iron',
    paint: 10,
    led: false,
    parts: [
      finish('#8a6a2f', 0.42, 0.92),
      finish('#b58a3c', 0.36, 0.95),
      finish('#24201d', 0.68, 0.75),
      finish('#b4602d', 0.34, 0.95),
      finish('#4a2a0c', 0.14, 0.7, 0.2),
      finish('#ffab45', 0.3, 0.1, 2.4),
    ],
  },
  {
    key: 'vanta',
    name: 'Vanta',
    detail: 'Light-drinking matte with gloss black trim',
    paint: 9,
    led: false,
    parts: [
      finish('#020203', 1, 0),
      finish('#030304', 0.95, 0),
      finish('#010102', 1, 0),
      finish('#0b0b0e', 0.06, 0.9),
      finish('#050507', 0.03, 0.95),
      finish('#8f7bff', 0.25, 0.1, 1.4),
    ],
  },
  {
    key: 'ghost',
    name: 'Arctic Ghost',
    detail: 'Pearl white over ice light',
    paint: 8,
    led: true,
    parts: [
      finish('#f4f8fc', 0.22, 0.3),
      finish('#e9f1f8', 0.26, 0.3),
      finish('#9fb4c8', 0.5, 0.45),
      finish('#dfe9f2', 0.18, 0.9),
      finish('#2c5c7a', 0.06, 0.75, 0.15),
      finish('#a8f4ff', 0.2, 0.1, 2.6),
    ],
  },
  {
    key: 'forge',
    name: 'Ember Forge',
    detail: 'Scorched gunmetal with molten seams',
    paint: 12,
    led: true,
    parts: [
      finish('#3a3f46', 0.55, 0.8),
      finish('#9c0b2c', 0.4, 0.55),
      finish('#141113', 0.75, 0.55),
      finish('#6b5249', 0.4, 0.88),
      finish('#2b0d07', 0.1, 0.75, 0.3),
      finish('#ff6a12', 0.25, 0.1, 3),
    ],
  },
] as const
export type ThemeKey = (typeof THEMES)[number]['key']
/** A resolved ship finish. A `stock` part keeps the materials the model ships with. */
export type Livery = {
  theme: ThemeKey
  led: boolean
  parts: (Finish & { name: (typeof PARTS)[number]['name']; materials: readonly string[]; stock: boolean })[]
}
export type UnlockKey = 'drift' | 'laser' | 'gun' | 'mine' | Exclude<ThemeKey, 'factory'>
/** `races` completed races are needed before `cost` points can buy the item. */
export const UNLOCKS: { key: UnlockKey; name: string; detail: string; cost: number; races: number }[] = [
  { key: 'drift', name: 'Drift System', detail: 'Brake and steer to slide, release to surge', cost: 80, races: 2 },
  { key: 'laser', name: 'Laser Cannon', detail: 'Adds the laser to power cells', cost: 150, races: 4 },
  { key: 'gun', name: 'Machine Gun', detail: 'Adds the gun to power cells', cost: 200, races: 6 },
  { key: 'mine', name: 'Tesla Mine', detail: 'Adds the mine to power cells', cost: 180, races: 8 },
  { key: 'ghost', name: 'Arctic Ghost', detail: 'Paint theme', cost: 90, races: 1 },
  { key: 'neon', name: 'Neon Dystopia', detail: 'Paint theme', cost: 120, races: 3 },
  { key: 'brass', name: 'Brass Engine', detail: 'Paint theme', cost: 150, races: 5 },
  { key: 'forge', name: 'Ember Forge', detail: 'Paint theme', cost: 160, races: 7 },
  { key: 'vanta', name: 'Vanta', detail: 'Paint theme', cost: 250, races: 10 },
]
export const UPGRADES = [
  { name: 'Turbines', gain: '+2% top speed' },
  { name: 'Thrusters', gain: '+8% acceleration' },
  { name: 'Stabilizers', gain: '+6% grip' },
  { name: 'Capacitor', gain: '+12 boost energy' },
] as const
export const COSTS = [60, 125, 200]
export function specs(hull: Hull, levels: Levels) {
  const base = HULLS[hull]
  return {
    speed: base.speed * (1 + 0.02 * levels[0]),
    accel: base.accel * (1 + 0.08 * levels[1]),
    grip: base.grip * (1 + 0.06 * levels[2]),
    cell: base.cell + 12 * levels[3],
  }
}

/** `no` is the number a rival's ship carries; the player's carries its hull's. */
export const PILOTS = [
  { name: 'You', no: '07', color: 0, hull: 0 },
  { name: 'Nyx', no: '21', color: 5, hull: 1 },
  { name: 'Apex', no: '34', color: 2, hull: 2 },
  { name: 'Kiro', no: '42', color: 6, hull: 0 },
  { name: 'Lux', no: '55', color: 3, hull: 1 },
  { name: 'Jett', no: '63', color: 4, hull: 2 },
  { name: 'Zen', no: '76', color: 1, hull: 0 },
  { name: 'Vega', no: '91', color: 15, hull: 1 },
] as const

export const GRID_SIZE = PILOTS.length
export const CUP_POINTS = [15, 12, 10, 8, 6, 4, 2, 1]
export const ROUNDS: Omit<EventSpec, 'difficulty'>[] = [
  { track: 0, reverse: false, laps: 2 },
  { track: 1, reverse: false, laps: 2 },
  { track: 2, reverse: false, laps: 2 },
  { track: 1, reverse: true, laps: 2 },
  { track: 2, reverse: true, laps: 2 },
  { track: 0, reverse: true, laps: 2 },
  { track: 2, reverse: false, laps: 3 },
  { track: 0, reverse: false, laps: 3 },
  { track: 1, reverse: false, laps: 3 },
]

export const SERIES = ['Circuit', 'Off-world'] as const
export type Series = 0 | 1
/** The calendar of a series. Off-world runs one round on each circuit after the first three. */
export function rounds(series: Series = 0): Omit<EventSpec, 'difficulty'>[] {
  if (!series) return ROUNDS
  return ROUTES.slice(3, 12).map((_, i) => ({
    track: (i + 3) as TrackId,
    reverse: false,
    laps: i < 6 ? 2 : 3,
  }))
}
