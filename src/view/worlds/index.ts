/*
 * The registry: every world by Route.world. A new world module is added here once; nothing else
 * in the shared engine names a world.
 */
import type { Theme, WorldModule } from './types.ts'
import type { Shot } from './shots.ts'
import { world as harbor } from './harbor/index.ts'
import { world as rift } from './rift/index.ts'
import { world as polar } from './polar/index.ts'
import { world as lava } from './lava/index.ts'
import { world as ice } from './ice/index.ts'
import { world as storm } from './storm/index.ts'
import { world as crystal } from './crystal/index.ts'
import { world as ocean } from './ocean/index.ts'
import { world as toxic } from './toxic/index.ts'
import { world as dust } from './dust/index.ts'
import { world as ring } from './ring/index.ts'
import { world as voidStar } from './void/index.ts'

export const WORLDS: Record<string, WorldModule> = {
  harbor,
  rift,
  polar,
  lava,
  ice,
  storm,
  crystal,
  ocean,
  toxic,
  dust,
  ring,
  void: voidStar,
}

export const worldFor = (key: string) => (Object.hasOwn(WORLDS, key) ? WORLDS[key] : harbor)

const each = <V>(pick: (world: WorldModule) => V) =>
  Object.fromEntries(Object.entries(WORLDS).map(([key, world]) => [key, pick(world)])) as Record<string, V>

export const THEMES: Record<string, Theme> = each(w => w.theme)
export const themeFor = (key: string) => worldFor(key).theme
export const CINEMATICS: Record<string, Shot[]> = each(w => w.shots)
