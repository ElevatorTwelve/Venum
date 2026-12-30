import { COSTS, HULLS, PAINTS, PARTS, THEMES, UNLOCKS, UPGRADES, specs } from '../race/catalog.ts'
import type { Profile } from '../race/progress.ts'
import { icon, type Icon } from './icons.ts'
import { action, header, pilotStats, segmented, title, tool } from './common.ts'

export const TABS = ['upgrades', 'paint', 'unlocks'] as const
export type GarageView = { tab: (typeof TABS)[number]; part: number }

const symbols: Icon[] = ['speed', 'boost', 'turn', 'cell']
const PANELS = PARTS.findIndex(part => part.name === 'Panels')
const count = (n: number, unit: string) => n + ' ' + unit + (n === 1 ? '' : 's')

function upgrades(p: Profile) {
  const info = specs(p.hull, p.levels)
  const figures = [
    Math.round(info.speed * 3.6) + ' km/h',
    info.accel.toFixed(1) + ' m/s²',
    Math.round(info.grip * 100) + '%',
    info.cell + ' E',
  ]
  return `<div class="mods">
    <h2>Fleet upgrades</h2>
    <p>Spend race credits to improve every ship.</p>
    ${UPGRADES.map(({ name, gain }, i) => {
      const level = p.levels[i],
        cost = COSTS[level]
      return `<div class="mod">
        ${icon(symbols[i])}
        <div><strong>${name} <small>${figures[i]}</small></strong>
          <div class="tiers" aria-label="Level ${level} of 3">${COSTS.map((_, tier) => `<i class="${tier < level ? 'on' : ''}"></i>`).join('')}</div>
          <small>${cost ? gain : 'Fully upgraded'}</small>
        </div>
        <button data-action="upgrade" data-value="${i}" aria-label="${cost ? 'Upgrade ' + name + ' for ' + cost + ' credits' : name + ' at maximum'}"
          ${!cost || cost > p.points ? 'disabled' : ''}>${cost ? icon('points') + cost : 'MAX'}</button>
      </div>`
    }).join('')}
  </div>`
}

function paint(p: Profile, part: number) {
  const livery = p.liveries[p.hull]
  const theme = THEMES[livery.theme]
  const stock = theme.paint < 0 ? HULLS[p.hull].color : theme.paint
  const current = part !== PANELS ? livery.parts[part] : p.paints[p.hull] === stock ? -1 : p.paints[p.hull]
  return `<div class="paintshop">
    <h2>Theme</h2>
    <div class="themes" role="group" aria-label="Paint theme">${THEMES.map((t, i) => {
      const item = UNLOCKS.find(u => u.key === t.key)
      const locked = !!item && !p.unlocks.includes(item.key)
      return `<button data-action="theme" data-value="${i}" aria-pressed="${livery.theme === i}" class="${locked ? 'locked' : ''}" title="${t.detail}">
        <i style="--a:${t.parts[0].color};--b:${t.parts[PANELS].color};--c:${t.parts.at(-1)!.color}"></i>
        <span><b>${t.name}</b><small>${locked ? icon('lock') + item.cost + ' · ' + count(item.races, 'race') : livery.theme === i ? 'Fitted' : 'Owned'}</small></span>
      </button>`
    }).join('')}</div>
    <h2>Component</h2>
    <div class="parts">${segmented(
      'part',
      PARTS.map(x => x.name),
      part,
      'Component',
    )}</div>
    <div class="palette" role="group" aria-label="${PARTS[part].name} colour">
      ${PAINTS.map(
        (
          [name, hex],
          i,
        ) => `<button data-action="part-colour" data-value="${i}" aria-pressed="${current === i}"
        title="${name}" aria-label="${name} ${PARTS[part].name}" style="--paint:${hex}"></button>`,
      ).join('')}
      <button class="stock" data-action="part-colour" data-value="-1" aria-pressed="${current === -1}">Theme default</button>
    </div>
  </div>`
}

/** The nearest thing to work toward, so that the list reads as a ladder. */
export function incentive(p: Profile) {
  const wanted = UNLOCKS.filter(u => !p.unlocks.includes(u.key))
  if (!wanted.length) return 'Everything is unlocked'
  const ready = wanted.find(u => p.races >= u.races && p.points >= u.cost)
  if (ready) return ready.name + ' is ready to unlock'
  const next = wanted.filter(u => p.races < u.races).sort((a, b) => a.races - b.races)[0]
  if (next) return count(next.races - p.races, 'more race') + ' to unlock ' + next.name
  const cheapest = [...wanted].sort((a, b) => a.cost - b.cost)[0]
  return count(cheapest.cost - p.points, 'more credit') + ' for ' + cheapest.name
}

function unlocks(p: Profile) {
  return `<div class="unlocks">
    <h2>Unlocks</h2>
    <p class="incentive">${incentive(p)}</p>
    <ol>${UNLOCKS.map((u, i) => {
      const owned = p.unlocks.includes(u.key)
      const gated = !owned && p.races < u.races
      const short = !owned && !gated && p.points < u.cost
      const state = owned ? 'owned' : gated ? 'gated' : short ? 'short' : 'open'
      const gate = owned
        ? u.detail
        : gated
          ? `Complete ${count(u.races, 'race')} · ${p.races}/${u.races}`
          : short
            ? `Need ${u.cost - p.points} more credits`
            : u.detail
      return `<li class="${state}">
        <div><strong>${u.name}</strong><small class="what">${u.detail}</small><small class="gate">${gate}</small></div>
        <button data-action="unlock" data-value="${i}" ${state === 'open' ? '' : 'disabled'}
          aria-label="${owned ? u.name + ' owned' : 'Unlock ' + u.name + ' for ' + u.cost + ' credits after ' + count(u.races, 'race')}">
          ${owned ? icon('check') + 'Owned' : icon(gated ? 'lock' : 'points') + u.cost}</button>
      </li>`
    }).join('')}</ol>
  </div>`
}

export function garage(p: Profile, view: GarageView) {
  const h = HULLS[p.hull]
  const { tab } = view
  return `<section class="screen">${header(p)}
    <div class="panel garage">
      <div class="setup-title">${title('Hangar', pilotStats(p))}${segmented('tab', ['Upgrades', 'Paint', 'Unlocks'], TABS.indexOf(tab), 'Hangar section')}</div>
      <div class="garage-columns">
        <div class="bay">
          <div class="showroom" aria-label="Drag to rotate your ship"><div class="rotate-hint">${icon('rotate')} Drag to rotate</div></div>
          <div class="ship-line">${tool('hull-prev', 'prev', 'Previous ship')}
            <div><h2>${h.name}</h2><small>${h.class} · ${p.hull + 1} of ${HULLS.length}</small></div>
            ${tool('hull-next', 'next', 'Next ship', 'data-focus')}
          </div>
          ${
            tab === 'paint'
              ? ''
              : `<div class="paints" role="group" aria-label="Livery color">
            ${PAINTS.map(
              (
                [name, hex],
                i,
              ) => `<button data-action="paint" data-value="${i}" aria-pressed="${p.paints[p.hull] === i}"
              title="${name}" aria-label="${name}" style="--paint:${hex}"></button>`,
            ).join('')}
          </div>`
          }
        </div>
        ${tab === 'upgrades' ? upgrades(p) : tab === 'paint' ? paint(p, view.part) : unlocks(p)}
      </div>
      <div class="actions">${action('back', 'Done', 'check', '', 'primary')}</div>
    </div></section>`
}
