import { kitOf, type Profile } from '../race/progress.ts'
import { UNLOCKS } from '../race/catalog.ts'
import { ROUTES, reversible } from '../race/track.ts'
import { formatTime } from '../util.ts'
import { action, header, kbd, pilotStats, segmented, title } from './common.ts'
import { icon } from './icons.ts'

export function options(p: Profile, paused: boolean) {
  const o = p.options
  const slider = (key: 'effects' | 'music' | 'sensitivity' | 'shake', name: string, min = 0, max = 100) =>
    `<label class="slider"><span>${name} <output>${o[key]}%</output></span>
      <input type="range" data-setting="${key}" value="${o[key]}" min="${min}" max="${max}" step="5">
    </label>`
  return `<section class="screen">${header(p)}
    <div class="panel options">
      ${title('Options', '')}
      <div class="option-columns">
        <div>
          <h2>Flight</h2>
          <div class="pair">
            <div><label>Default view</label>
              ${segmented('view', ['Chase', 'Pod'], Number(o.camera === 'Pod'), 'Default view')}</div>
            <div><label>Motion effects</label>
              ${segmented('motion', ['Full', 'Reduced'], Number(!!o.reduceMotion), 'Motion effects')}</div>
          </div>
          <div class="pair">
            <div><label>Auto-throttle</label>
              ${segmented('auto', ['Off', 'On'], Number(o.auto), 'Auto-throttle')}</div>
            <div><label>Intro cinematics</label>
              ${segmented('cinematics', ['Off', 'On'], Number(o.cinematics), 'Intro cinematics')}</div>
          </div>
          ${slider('sensitivity', 'Steering sensitivity', 60, 140)}
          ${slider('shake', 'Impact & boost shake')}
        </div>
        <div>
          <h2>Display & audio</h2>
          <label>Graphics</label>
          ${segmented('quality', ['Auto', 'Low', 'High', 'Medium'], ['Auto', 'Low', 'High', 'Medium'].indexOf(o.quality), 'Graphics')}
          <label>Touch controls</label>
          ${segmented('touch', ['Auto', 'Off', 'On'], ['Auto', 'Off', 'On'].indexOf(o.touch), 'Touch controls')}
          ${slider('music', 'Music')}
          ${slider('effects', 'Effects')}
        </div>
      </div>
      <div class="actions">${action('controls', 'How to Play', 'controls')}
        ${paused ? '' : action('profile', 'Pilot Data', 'trophy')}
        ${action('back', 'Done', 'check', 'data-focus', 'primary')}</div>
    </div></section>`
}

export function pilotData(p: Profile, storageOk: boolean) {
  const records = (from: number) => `<table><thead><tr><th>Circuit</th><th>Forward</th><th>Reverse</th></tr></thead>
    <tbody>${ROUTES.slice(from, from + 6)
      .map(
        (route, i) => `<tr><td>${route.name}</td><td>${formatTime(p.best[(from + i) * 2])}</td>
        <td>${reversible(from + i) ? formatTime(p.best[(from + i) * 2 + 1]) : 'One way'}</td></tr>`,
      )
      .join('')}</tbody>
  </table>`
  return `<section class="screen">${header(p)}
    <div class="panel pilot-data">
      ${title('Pilot Data', pilotStats(p))}
      <div><h2>Personal best laps</h2>
        <div class="records">${records(0)}${records(6)}</div>
      </div>
      <p>${storageOk ? 'Progress saves in this browser.' : 'Browser storage is unavailable. Your progress lasts until you close this page.'}
        Export a backup before moving the game or changing browsers.
        It includes your ships, credits, upgrades, unlocks, lap records, settings and Grand Prix.</p>
      <div class="actions">${action('export', 'Export Save', 'backup')}${action('import', 'Import Save', 'restore')}
        ${action('back', 'Done', 'check', 'data-focus', 'primary')}</div>
    </div></section>`
}

const bindings = [
  ['Accelerate', 'W / ↑', 'RT'],
  ['Steer', 'A D / ← →', 'Stick / D-pad'],
  ['Airbrake', 'S / ↓', 'LT'],
  ['Boost', 'Shift', 'A'],
  ['Fire (hold: gun)', 'Space', 'X'],
  ['Shield', 'Q', 'B'],
  ['Drift', 'S + A / D', 'LT + stick'],
  ['Switch view', 'V / C', 'Y'],
  ['Recenter', 'R', 'LB'],
  ['Pause', 'Esc / P', 'Start'],
]

export function controls(p: Profile) {
  const drift = UNLOCKS.find(u => u.key === 'drift')!
  const slide = 'Brake and steer together through a bend to slide. Release to surge forward.'
  return `<section class="screen">${header(p)}
    <div class="panel controls">
      ${title('How to play', '')}
      <div class="control-columns">
        <div><table>
          <thead><tr><th>Flight</th><th>Keyboard</th><th>Gamepad</th></tr></thead>
          <tbody>${bindings.map(([label, keys, pad]) => `<tr><td>${label}</td><td>${kbd(keys)}</td><td>${pad}</td></tr>`).join('')}</tbody>
        </table></div>
        <div class="tips">
          <div>${icon('turn')}<p><b>Fly the inside line</b>Hold accelerate and steer into bends. The pod follows the circuit. Airbrake to tighten turns.</p></div>
          <div>${icon('boost')}<p><b>Chain boosts</b>Tap boost when the countdown turns cyan. Fly over cyan pads for speed and energy. Long jumps need boost, except on Easy. Draft to recharge.</p></div>
          <div>${icon('pulse')}<p><b>Pulse</b>Fire when a rival is marked ahead. A hit slows them down. The pulse recharges in 4.8 seconds.</p></div>
          <div>${icon('nova')}<p><b>Nova</b>Collect orange diamonds. Your next shot hits all rivals within 55 m, including those behind you.</p></div>
          <div>${icon('brake')}<p><b>Drift${kitOf(p).drift ? '' : ' • Locked'}</b>${
            kitOf(p).drift
              ? slide
              : `${slide} Unlock it in Hangar → Unlocks for ${drift.cost} credits after ${drift.races} races.`
          }</p></div>
          <div>${icon('cell')}<p><b>Power-ups</b>Power cells grant 15 seconds of shield, overdrive or an unlocked weapon.</p></div>
          <div>${icon('guard')}<p><b>Shield</b>Block incoming attacks for 1.9 seconds. Costs 15 energy. A successful block returns 10.</p></div>
        </div>
      </div>
      <div class="actions">${action('back', 'Got it', 'check', 'data-focus', 'primary')}</div>
    </div></section>`
}
