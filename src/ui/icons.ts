// Single-weight linework, with custom filled glyphs for the primary race disciplines.
const paths = {
  backup: '<path d="M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6"/>',
  restore: '<path d="M12 16V3m-5 5 5-5 5 5M3 15v6h18v-6"/>',
  race: '<path fill="currentColor" stroke="none" d="M2 22 6.5 2h2L4 22zm7-19q3-2 7 0t7 0l-2.5 11q-3 2-7 0t-7 0z"/><path stroke="none" fill="var(--check,#19212c)" d="M9.6 4h3.1l-.8 3.1H9zm5.6.3 3 .9-.7 3.1-3-.8zm-3.3 2.8 2.6.4-.7 3-2.6-.4zm5.6 1.2 3.2-.4-.7 3-3.2.4zm-9.4 1.8h3.1l-.6 2.7h-3zm5.7.4 3 .8-.5 2.7-3-.7z"/>',
  trophy: '<path d="M6 3h12v5c0 4-2.3 7-6 7s-6-3-6-7zM6 5H2q0 7 5.5 7M18 5h4q0 7-5.5 7M12 15v5m-5 1h10"/>',
  hangar: '<path d="M2 19 12 2l10 17-10-4zM12 3v12m-3 4 3 2 3-2"/>',
  gear: '<path d="m9.6 2-.5 2.4-2 .9-2.2-1.2-2.5 4.2 2 1.7v4l-2 1.7 2.5 4.2 2.2-1.2 2 .9.5 2.4h4.8l.5-2.4 2-.9 2.2 1.2 2.5-4.2-2-1.7v-4l2-1.7-2.5-4.2-2.2 1.2-2-.9-.5-2.4z"/><circle cx="12" cy="12" r="3.5"/>',
  next: '<path d="m9 5 7 7-7 7"/>',
  prev: '<path d="m15 5-7 7 7 7"/>',
  go: '<path d="m4 5 6 7-6 7m9-14 6 7-6 7" stroke-width="3"/>',
  points:
    '<path d="m12 2 9 5v10l-9 5-9-5V7z"/><path d="m8 12 4-4 4 4-4 4z" stroke="none" fill="currentColor"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zm12-1q4 4 0 8m3-11q7 7 0 14"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3zm13 0 6 6m0-6-6 6"/>',
  fullscreen: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>',
  shrink: '<path d="M4 9h5V4m6 0v5h5m-5 11v-5h5M4 15h5v5"/>',
  controls:
    '<path d="M7 6h10c3 0 4 3 5 10q0 5-4 2l-3-3H9l-3 3q-4 3-4-2C3 9 4 6 7 6zM6 11h4m-2-2v4m7-1h.1M18 10h.1"/>',
  left: '<path d="m10 5-7 7 7 7m-6-7h17"/>',
  right: '<path d="m14 5 7 7-7 7m6-7H3"/>',
  enter: '<path d="M21 5v8H3m5-5-5 5 5 5"/>',
  pause: '<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  play: '<path fill="currentColor" d="m6 4 14 8-14 8z"/>',
  boost: '<path d="m5 17 7-6 7 6M5 10l7-6 7 6m-9 10 2-2 2 2"/>',
  pulse: '<path d="m14 2-11 12h7l-1 8 12-13h-8z"/>',
  nova: '<circle cx="12" cy="12" r="3"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5M4 4l3.5 3.5m9 9L20 20M4 20l3.5-3.5m9-9L20 4"/>',
  laser: '<path d="M2 12h13m3-6-2 3m5 3h-3m0 6-2-3"/><circle cx="18" cy="12" r="1.5" fill="currentColor"/>',
  gun: '<path d="M2 7h14m-11 5h16M2 17h14"/>',
  mine: '<circle cx="12" cy="14" r="6"/><path d="M12 8V3m-9 11h3m12 0h3M5 7l2 2m12-2-2 2"/>',
  guard: '<path d="m12 2 8 3v6q0 6-8 11-8-5-8-11V5z"/>',
  camera: '<path d="M2 7h5l2-3h6l2 3h5v13H2z"/><circle cx="12" cy="13" r="4"/>',
  speed: '<path d="M4 18a10 10 0 1 1 16 0zM12 15l5-6M6 12h1m1-4 1 1m3-3v1"/>',
  cell: '<path d="M2 6h18v12H2zm20 4v4M6 10v4m5-4v4m5-4v4"/>',
  restart: '<path d="M5 10a8 8 0 1 1 1 7M4 4v7h7"/>',
  exit: '<path d="M10 4H3v16h7M9 12h13m-5-5 5 5-5 5"/>',
  check: '<path d="m4 12 5 5 11-11"/>',
  home: '<path d="m2 12 10-9 10 9m-17 0v9h5v-7h4v7h5v-9"/>',
  lock: '<path d="M5 10h14v11H5zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  plus: '<path d="M4 12h16M12 4v16"/>',
  minus: '<path d="M4 12h16"/>',
  brake: '<path d="m5 6 7 6 7-6m-14 7 7 6 7-6"/>',
  turn: '<path d="M5 20v-6q0-6 6-6h9m-5-5 5 5-5 5"/>',
  rotate: '<path d="M7 7a8 8 0 1 1-2 7M2 6l5 1-1 5"/>',
} as const
export type Icon = keyof typeof paths
export const icon = (name: Icon) =>
  `<svg class="icon i-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${paths[name]}</svg>`

export const logo = `<svg class="wordmark" viewBox="0 0 628 100" aria-label="Venum" role="img">
  <g transform="translate(24 2) skewX(-14)" fill="currentColor">
    <path d="M-16 0h36l22 64 39-64h35L54 96H23z"/>
    <path d="M118 0h104l-7 22h-73l-3 15h67l-6 20h-64l-3 16h74l-7 23H99z"/>
    <path d="M232 0h31l40 54 9-54h30l-18 96h-29l-42-55-10 55h-30z"/>
    <path d="M354 0h32l-13 67 5 6h35l6-6 13-67h32l-15 78-22 18h-69l-18-20z"/>
    <path d="M476 0h33l18 47 39-47h33l-19 96h-30l11-56-43 49-21-49-11 56h-29z"/>
  </g>
</svg>`
