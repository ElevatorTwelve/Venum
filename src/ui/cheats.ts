import type { Cheats } from '../race/catalog.ts'
import type { Profile } from '../race/progress.ts'
import { action, header, title } from './common.ts'

/** The hidden code on the Grand Prix screen. `go` is Space, or X / Start on a controller. */
export const CODE = ['up', 'up', 'down', 'down', 'left', 'right', 'left', 'right', 'b', 'a', 'go'] as const
const DIRECTIONS = 8

/** Matches the last inputs against CODE, so a wrong one can never carry over into a match. */
export class CheatCode {
  private recent: string[] = []

  reset() {
    this.recent.length = 0
  }

  private progress() {
    for (let n = this.recent.length; n > 0; n--) {
      if (this.recent.slice(-n).every((token, i) => token === CODE[i])) return n
    }
    return 0
  }

  /**
   * `consumed` marks the B, A and final press of a code in progress, which must not also
   * work the menu. The directions keep navigating.
   */
  push(token: string) {
    this.recent.push(token)
    if (this.recent.length > CODE.length) this.recent.shift()
    const at = this.progress()
    const done = at === CODE.length
    if (done) this.reset()
    return { consumed: at > DIRECTIONS, done }
  }
}

export const CHEATS: { key: keyof Cheats; name: string; detail: string }[] = [
  { key: 'lives', name: 'Infinite Lives', detail: 'Falls and wrecks never cost a life.' },
  { key: 'shield', name: 'Auto Shield', detail: 'Every incoming attack bounces off your hull.' },
  { key: 'gun', name: 'Machine Gun', detail: 'Hold fire to stream rounds in every race.' },
  {
    key: 'gum',
    name: 'Gum Drops',
    detail: 'Rivals become gumdrops and leave sticky goo when destroyed. It slows everyone, you too.',
  },
]

export function cheatBadge(cheats?: Cheats) {
  const on = CHEATS.filter(c => cheats?.[c.key]).map(c => c.name)
  return on.length ? `<div class="cheat-badge">Cheats · ${on.join(' · ')}</div>` : ''
}

export function cheatScreen(p: Profile) {
  return `<section class="screen">${header(p)}
    <div class="panel cheats">
      ${title('Cheats', 'Play-test switches')}
      <ul>${CHEATS.map(
        (c, i) => `<li><div><strong>${c.name}</strong><p>${c.detail}</p></div>
        <button class="switch" data-action="cheat" data-value="${i}" aria-pressed="${p.cheats[c.key]}" aria-label="${c.name}" ${i ? '' : 'data-focus'}>${p.cheats[c.key] ? 'On' : 'Off'}</button></li>`,
      ).join('')}</ul>
      <div class="actions">${action('back', 'Done', 'check', '', 'primary')}</div>
    </div></section>`
}
