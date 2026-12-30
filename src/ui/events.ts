import { DIFFICULTIES, HULLS, PILOTS, SERIES, rounds, type Cheats, type EventSpec } from '../race/catalog.ts'
import { LIVES, type Result } from '../race/race.ts'
import { bestKey, cupOver, standings, type Award, type Cup, type Profile } from '../race/progress.ts'
import { ROUTES, reversible } from '../race/track.ts'
import { formatTime, ordinal } from '../util.ts'
import { icon } from './icons.ts'
import { action, header, segmented, title, tool } from './common.ts'
import { cheatBadge } from './cheats.ts'
import { GROUPS, groupTracks, lengthOf, tags, trackArt } from './tracks.ts'

export function briefing(
  event: EventSpec,
  roundNumber: number,
  series: number = 0,
  cheats?: Cheats,
  lives?: number,
) {
  const circuit = ROUTES[event.track]
  const mode = roundNumber
    ? 'Grand Prix · Round ' + roundNumber + ' / ' + rounds(series ? 1 : 0).length
    : 'Quick Race'
  const left =
    lives === undefined || cheats?.lives ? '' : ' · ' + lives + (lives === 1 ? ' life left' : ' lives left')
  return `<section class="loading" role="status">
    ${trackArt(event.track, 'backdrop')}
    <strong>${mode}</strong>
    <h1>${circuit.name}</h1>
    <span>${event.reverse ? 'Reverse' : 'Forward'} · ${event.laps} ${event.laps === 1 ? 'lap' : 'laps'} · ${DIFFICULTIES[event.difficulty]}${left}</span>
    ${cheatBadge(cheats)}
    <div></div>
    <small>Preparing grid</small>
  </section>`
}

/** Letterbox, title card and callout over the opening cinematic. */
export function intro(event: EventSpec, roundNumber: number, series: number = 0, touch = false) {
  const circuit = ROUTES[event.track]
  const mode = roundNumber
    ? 'Grand Prix · Round ' + roundNumber + ' / ' + rounds(series ? 1 : 0).length
    : 'Quick Race'
  return `<section class="intro" aria-label="Race introduction">
    <div class="bar top"></div><div class="bar bottom"></div>
    <div class="title-card">
      <strong>${mode}</strong>
      <h1>${circuit.name}</h1>
      <span>Sector ${circuit.sector} · ${circuit.mood}</span>
      <span>World: ${circuit.world} · ${event.laps} ${event.laps === 1 ? 'lap' : 'laps'}</span>
    </div>
    <div class="feature" hidden></div>
    <small>${touch ? 'Tap to skip' : 'Press any key to skip'}</small>
  </section>`
}

const selectShip = (profile: Profile) => `<button class="pick-ship" data-action="hangar">
  ${icon('hangar')}<span>${HULLS[profile.hull].name}</span>${icon('next')}
</button>`

export function quick(p: Profile) {
  const e = p.event
  const group = Number(e.track >= 3)
  const reverse = e.reverse && reversible(e.track)
  const chips = (id: number) =>
    tags(id)
      .map(tag => `<i>${tag}</i>`)
      .join('')
  return `<section class="screen">
    ${header(p)}
    <div class="panel setup">
      <div class="setup-title">${title('Quick Race', 'Select circuit')}${segmented('group', GROUPS, group, 'Track group')}</div>
      <div class="tracks">
        <div class="routes ${group ? 'offworld' : 'circuit'}" role="group" aria-label="Circuit">
          ${groupTracks(group)
            .map(i => {
              const route = ROUTES[i]
              const best = p.best[2 * i + Number(e.reverse && reversible(i))]
              return `<button class="route" data-action="route" data-value="${i}" aria-pressed="${e.track === i}">
              ${trackArt(i)}
              <span class="number">${route.sector}</span>
              <span class="route-caption"><strong>${route.name}</strong>
                <span class="mood">${route.mood}</span>
                <span class="figures"><b>${lengthOf(i)} km</b>${best ? `<small>Best ${formatTime(best)}</small>` : ''}</span>
                <span class="tags">${chips(i)}</span>
              </span>${e.track === i ? icon('check') : ''}
            </button>`
            })
            .join('')}
        </div>
        <p class="track-detail"><span>${ROUTES[e.track].mood}</span><span class="tags">${chips(e.track)}</span></p>
      </div>
      <div class="rules">
        <div><h2>Difficulty</h2>${segmented('difficulty', DIFFICULTIES, e.difficulty, 'Difficulty')}</div>
        <div><h2>Direction</h2>${
          reversible(e.track)
            ? segmented('reverse', ['Forward', 'Reverse'], Number(reverse), 'Direction')
            : segmented('reverse', ['One way'], 0, 'Direction', true)
        }</div>
        <div><h2>Laps</h2><div class="stepper">
          ${tool('less', 'minus', 'Fewer laps', e.laps === 1 ? 'disabled' : '')}
          <strong>${e.laps}</strong>${tool('more', 'plus', 'More laps', e.laps === 5 ? 'disabled' : '')}
        </div></div>
      </div>
      <div class="actions">${selectShip(p)}${action('start', 'Start Race', 'race', 'data-focus', 'primary')}</div>
    </div>
  </section>`
}

function board(cup: Cup) {
  return `<div class="board"><h2>Championship</h2>
    <table><thead><tr><th>Pos</th><th>Pilot</th><th>Wins</th><th>Pts</th></tr></thead><tbody>
      ${standings(cup)
        .map(
          (s, i) => `<tr class="${!s.id ? 'you' : ''}">
        <td>${i + 1}</td><td>${s.name}</td><td>${s.wins}</td><td>${s.points}</td>
      </tr>`,
        )
        .join('')}
    </tbody></table>
  </div>`
}

export function grandPrix(p: Profile, cup: Cup) {
  const index = cup.results.length
  const done = cupOver(cup)
  const locked = !!p.cup
  const champion = standings(cup)[0]
  const calendar = rounds(cup.series)
  const series = cup.series ?? 0
  const heading = !done ? 'Grand Prix' : champion.id === 0 ? 'Champion' : 'Season over'
  const state = done
    ? `${champion.name} · ${champion.points} pts · ${champion.wins} wins`
    : `Round ${index + 1} / ${calendar.length}`
  const format = cup.format === 'Majority' ? 'Best of 9' : '9-race points'
  const detail = locked
    ? `${series ? SERIES[series] + ' · ' : ''}${state} · ${format} · ${DIFFICULTIES[cup.difficulty]}`
    : state
  return `<section class="screen">${header(p)}
    <div class="panel cup">
      ${title(heading, detail)}
      <div class="cup-columns">
        <div><h2>Race calendar</h2>
          <ol class="calendar">${calendar
            .map(
              (event, i) => `<li class="${i === index && !done ? 'current' : ''}">
            <span>${String(i + 1).padStart(2, '0')}</span><b>${ROUTES[event.track].name}</b>
            <small>${event.reverse ? 'Reverse' : 'Forward'}</small><small>${event.laps} laps</small>
            <span>${i < index ? ordinal(cup.results[i].indexOf(0) + 1) : i === index && !done ? icon('go') : '–'}</span>
          </li>`,
            )
            .join('')}</ol>
        </div>
        ${
          !locked
            ? `<div class="cup-setup">
          <h2>Series</h2>
          ${segmented('series', SERIES, series, 'Series')}
          <h2>Format</h2>
          ${segmented('format', ['9-race points', 'Best of 9'], Number(cup.format === 'Majority'), 'Format')}
          <p>${
            cup.format === 'Majority'
              ? 'First to five wins takes the title. After nine races, most wins takes it. Points break ties.'
              : 'Score 15, 12, 10, 8, 6, 4, 2 or 1 points per race. Highest total after nine races wins. Wins break ties.'
          }</p>
          <h2>Difficulty</h2>
          ${segmented('cup-level', DIFFICULTIES, cup.difficulty, 'Difficulty')}
          <p>Progress saves after every finish. You can switch ships and upgrade between rounds.</p>
        </div>`
            : board(cup)
        }
      </div>
      <div class="actions">
        ${done ? action('cup-clear', 'New Season', 'restart') : selectShip(p)}
        ${locked && !done ? ' <button class="text-btn" data-action="abandon">End season</button>' : ''}
        ${p.cheats.found ? '<button class="text-btn" data-action="cheats">Cheats</button>' : ''}
        ${
          done
            ? action('home', 'Main Menu', 'home', 'data-focus', 'primary')
            : action('gp-start', index ? 'Next Race' : 'Start Series', 'race', 'data-focus', 'primary')
        }
      </div>
    </div></section>`
}

export function results(
  p: Profile,
  event: EventSpec,
  result: Result,
  award: Award,
  gp: boolean,
  cheats?: Cheats,
) {
  const pos = result.order.indexOf(0) + 1
  const victory = pos === 1
  const cup = gp ? p.cup : null
  const over = cup && cupOver(cup)
  const best = Math.min(...result.laps)
  const time = (id: number) => (result.times[id] ? formatTime(result.times[id]) : 'DNF')
  const winner = result.times[result.order[0]]
  return `<section class="screen results">
    <div class="panel">
      ${title(
        result.retired ? 'Retired' : victory ? 'Victory' : pos <= 3 ? 'Podium' : 'Race Over',
        (cup ? 'Round ' + cup.results.length + ' · ' : '') +
          ROUTES[event.track].name +
          (event.reverse ? ' Reverse' : '') +
          ' · ' +
          DIFFICULTIES[event.difficulty],
      )}
      ${result.retired ? `<p class="retired">Out of lives after ${LIVES} · classified last</p>` : ''}
      ${cheatBadge(cheats)}
      <div class="result-columns">
        <div class="summary">
          <div class="finish-rank"><strong>${ordinal(pos)}</strong> <span> / 8</span></div>
          <p>Race time<b>${time(0)}</b></p>
          <p>Best lap <small class="record">${award.record ? 'New record' : result.laps.length ? '+' + (best - p.best[bestKey(event)]).toFixed(3) : ''}</small><b>${formatTime(best)}</b></p>
          <p>Top speed<b>${Math.round(result.peakSpeed * 3.6)} km/h</b></p>
          <p>Speed pads / Hits<b>${result.pads} / ${result.hits}</b></p>
          ${result.wrecks ? `<p>Times wrecked<b>${result.wrecks}</b></p>` : ''}
          ${award.bonus > 0 ? `<p class="bonus">Road credit bonus<b>+${award.bonus}</b></p>` : ''}
          ${cup ? `<p>${over ? 'Grand Prix finish' : 'Series position'}${award.trophy ? ' <small class="record">Title +200</small>' : ''}<b>${ordinal(standings(cup).findIndex(s => !s.id) + 1)}</b></p>` : ''}
          <div class="earned">${icon('points')} +${award.amount} Credits <small>${p.points.toLocaleString('en-US')} total</small></div>
        </div>
        <div class="board">
          <table><thead><tr><th>Pos</th><th>Pilot</th><th>Time</th><th>Gap</th></tr></thead><tbody>
            ${result.order
              .map(
                (id, i) => `<tr class="${!id ? 'you' : ''}">
              <td>${i + 1}</td><td>${PILOTS[id].name}</td><td>${time(id)}</td>
              <td>${i && result.times[id] && winner ? '+' + (result.times[id] - winner).toFixed(3) : '–'}</td>
            </tr>`,
              )
              .join('')}
          </tbody></table>
        </div>
      </div>
      <div class="actions">
        ${action('home', 'Main Menu', 'home')}
        ${action('hangar', 'Hangar', 'hangar')}
        ${
          cup
            ? action('cup', over ? 'Final Standings' : 'Continue', 'trophy', 'data-focus', 'primary')
            : action('restart', 'Race Again', 'restart', 'data-focus', 'primary')
        }
      </div>
    </div>
  </section>`
}
