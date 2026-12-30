import { cupOver, type Profile } from '../race/progress.ts'
import { rounds } from '../race/catalog.ts'
import { icon, logo, type Icon } from './icons.ts'

export const kbd = (label: string) => `<kbd>${label}</kbd>`
export function action(name: string, label: string, glyph?: Icon, extra = '', cls = '') {
  return `<button type="button" class="btn ${cls}" data-action="${name}" ${extra}>
    ${glyph ? icon(glyph) : ''}<span>${label}</span>${icon('go')}</button>`
}
export function tool(name: string, glyph: Icon, label: string, extra = '') {
  return `<button type="button" class="tool" data-action="${name}" aria-label="${label}" title="${label}" ${extra}>${icon(glyph)}</button>`
}
export function segmented(
  action: string,
  options: readonly string[],
  current: number,
  label: string,
  locked = false,
) {
  return `<div class="segmented" role="group" aria-label="${label}">${options
    .map(
      (value, i) =>
        `<button data-action="${action}" data-value="${i}" aria-pressed="${current === i}" ${locked ? 'disabled' : ''}>${value}</button>`,
    )
    .join('')}</div>`
}

export function header(p: Profile, home = false) {
  const fullscreen = !!document.fullscreenElement
  return `<header>
    ${home ? '' : `<button class="back" data-action="back">${icon('left')} Back</button>`}
    <div class="status">
      <button class="bank" data-action="hangar" title="Upgrade in hangar">${icon('points')} <strong>${p.points.toLocaleString('en-US')}</strong> <span>Credits</span></button>
      <span class="separator"></span>
      ${tool('mute', p.options.muted ? 'mute' : 'sound', p.options.muted ? 'Enable sound' : 'Mute sound')}
      ${document.fullscreenEnabled ? tool('fullscreen', fullscreen ? 'shrink' : 'fullscreen', fullscreen ? 'Exit fullscreen' : 'Enter fullscreen') : ''}
    </div>
  </header>`
}

export function hints() {
  return `<div class="hints"><span>${kbd('↑')}${kbd('↓')} Navigate</span><span>${kbd('Enter')} Select</span></div>`
}

export function title(label: string, detail: string) {
  return `<div class="title"><h1>${label}</h1> <span>${detail}</span></div>`
}

export function pilotStats(p: Profile) {
  const count = (value: number, unit: string) => value + ' ' + unit + (value === 1 ? '' : 's')
  return [count(p.races, 'race'), count(p.wins, 'win'), count(p.trophies, 'title')].join(' · ')
}

export function home(p: Profile) {
  const status = p.cup
    ? '<small class="round-hint">' +
      (cupOver(p.cup) ? 'Final' : 'R' + (p.cup.results.length + 1) + '/' + rounds(p.cup.series).length) +
      '</small>'
    : ''
  return `<section class="home screen">
    ${header(p, true)}
    <div class="main-menu">
      <h1>${logo}<span>Anti-Gravity Racing</span></h1>
      <nav class="menu" aria-label="Main menu">
        ${action('quick', 'Quick Race', 'race', 'data-focus')}
        ${action('cup', 'Grand Prix' + status, 'trophy')}
        ${action('hangar', 'Hangar', 'hangar')}
        ${action('options', 'Options', 'gear')}
        ${action('music', 'Music', 'sound')}
      </nav>
    </div>
    <footer>${hints()}
      <button class="guide" data-action="controls">${icon('controls')} How to play</button>
    </footer>
  </section>`
}

export function paused() {
  return `<section class="overlay"><div class="dialog">
    ${title('Paused', '')}
    <nav class="menu" aria-label="Pause menu">
      ${action('resume', 'Resume', 'play', 'data-focus')}
      ${action('restart', 'Restart Race', 'restart')}
      ${action('controls', 'How to Play', 'controls')}
      ${action('options', 'Options', 'gear')}
      ${action('retire', 'Quit Race', 'exit')}
    </nav></div></section>`
}

export function confirmScreen(label: string, warning: string, yes: string) {
  return `<section class="overlay"><div class="dialog confirm">
    ${title(label, '')}<p>${warning}</p>
    <div class="actions">${action('back', 'Cancel', undefined, 'data-focus')}${action(yes, 'Confirm', 'check', '', 'primary')}</div>
  </div></section>`
}
