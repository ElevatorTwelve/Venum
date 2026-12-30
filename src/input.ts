import type { Options } from './race/progress.ts'
import type { Input } from './race/pilot.ts'
import { clamp } from './util.ts'

export function touchActive(o: Options) {
  return o.touch === 'On' || (o.touch === 'Auto' && matchMedia('(pointer:coarse)').matches)
}

export type Command =
  | 'pause'
  | 'skip'
  | 'camera'
  | 'resume'
  | 'back'
  | 'select'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
export class Controls {
  private held = new Set<string>()
  private pressed = new Set<string>()
  private previous = new Set<number>()
  private pointers = new Map<number, string>()
  private pad?: Gamepad
  private send: (cmd: Command) => void
  private racing: () => boolean
  private code?: (token: string) => boolean
  private swallowed = ''
  private skippable?: () => boolean
  /** Gamepad buttons that skipped something, ignored until let go. */
  private spent = new Set<number>()
  get gamepad() {
    return !!this.pad
  }

  /**
   * `code` sees menu input first. Returning true keeps a press from working the menu.
   * While `skippable`, any press sends 'skip' and does nothing else.
   */
  constructor(
    send: (cmd: Command) => void,
    racing: () => boolean,
    code?: (token: string) => boolean,
    skippable?: () => boolean,
  ) {
    this.send = send
    this.racing = racing
    this.code = code
    this.skippable = skippable
    window.addEventListener('keydown', e => this.keydown(e))
    window.addEventListener('keyup', e => {
      this.held.delete(e.code)
      // Some browsers click a focused button when Space is released.
      if (e.code === this.swallowed) {
        this.swallowed = ''
        e.preventDefault()
      }
    })
    document.addEventListener('pointerdown', e => {
      if (!racing()) return
      const btn = (e.target as Element).closest<HTMLButtonElement>('[data-hold]')
      if (btn) {
        e.preventDefault()
        btn.setPointerCapture(e.pointerId)
        this.pointers.set(e.pointerId, btn.dataset.hold!)
        this.pressed.add(btn.dataset.hold!)
        btn.classList.add('holding')
      }
    })
    const lift = (e: PointerEvent) => {
      const hold = this.pointers.get(e.pointerId)
      this.pointers.delete(e.pointerId)
      if (hold) document.querySelector('[data-hold="' + hold + '"]')?.classList.remove('holding')
    }
    window.addEventListener('pointerup', lift)
    window.addEventListener('pointercancel', lift)
    window.addEventListener('blur', () => {
      this.reset()
      if (racing() || skippable?.()) send('pause')
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (racing() || skippable?.())) send('pause')
    })
  }

  private keydown(e: KeyboardEvent) {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    // A key that skipped must not go on to act when it repeats.
    if (e.repeat && e.code === this.swallowed) return e.preventDefault()
    if (this.skippable?.()) {
      if (/^F\d/.test(e.code)) return
      e.preventDefault()
      // A key held since before must not skip.
      if (e.repeat) return
      this.swallowed = e.code
      return this.send('skip')
    }
    if (this.racing()) {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code))
        e.preventDefault()
      this.held.add(e.code)
      if (e.repeat) return
      if (e.code === 'Escape' || e.code === 'KeyP') return this.send('pause')
      if (e.code === 'KeyV' || e.code === 'KeyC') return this.send('camera')
      this.pressed.add(e.code)
    } else {
      if (this.code && !e.repeat && !/^(Shift|Control|Alt|Meta|CapsLock)/.test(e.code || '')) {
        const tokens: Record<string, string> = {
          ArrowUp: 'up',
          ArrowDown: 'down',
          ArrowLeft: 'left',
          ArrowRight: 'right',
          KeyB: 'b',
          KeyA: 'a',
          Space: 'go',
        }
        if (this.code(tokens[e.code] ?? e.code)) {
          e.preventDefault()
          this.swallowed = e.code
          return
        }
      }
      if (e.code === 'Escape') {
        e.preventDefault()
        if (!e.repeat) this.send('back')
      } else if (e.code === 'KeyP' && !e.repeat) this.send('resume')
      else if (e.code.startsWith('Arrow')) {
        if (e.target instanceof HTMLInputElement && ['ArrowLeft', 'ArrowRight'].includes(e.code)) return
        e.preventDefault()
        this.send(e.code.slice(5).toLowerCase() as Command)
      } else if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) this.send('select')
      }
    }
  }

  reset() {
    this.held.clear()
    this.pressed.clear()
    this.pointers.clear()
  }

  poll() {
    let pad: Gamepad | null | undefined
    // Embedded pages may have the Gamepad API disabled by the host.
    try {
      pad = navigator.getGamepads?.().find(p => p?.connected && p.mapping === 'standard')
    } catch {
      pad = undefined
    }
    if (!pad) {
      if (this.pad && this.racing()) this.send('pause')
      this.pad = undefined
      this.previous.clear()
      return
    }
    this.pad = pad
    const current = new Set<number>()
    pad.buttons.forEach((b, i) => {
      if (b.pressed) current.add(i)
    })
    for (const i of this.spent) if (!current.has(i)) this.spent.delete(i)
    if (this.skippable?.()) {
      if ([...current].some(i => !this.previous.has(i))) {
        this.spent = new Set(current)
        this.send('skip')
      }
      this.previous = current
      return
    }
    if (!this.racing()) {
      if (pad.axes[0] < -0.55) current.add(14)
      if (pad.axes[0] > 0.55) current.add(15)
      if (pad.axes[1] < -0.55) current.add(12)
      if (pad.axes[1] > 0.55) current.add(13)
    }
    for (const i of current) {
      if (this.previous.has(i)) continue
      if (this.racing()) {
        if (i === 9) this.send('pause')
        if (i === 3) this.send('camera')
        if (i === 4) this.pressed.add('recover')
        if (i === 2) this.pressed.add('fire')
        if (i === 1) this.pressed.add('guard')
      } else {
        const cmd: Record<number, Command> = {
          0: 'select',
          1: 'back',
          9: 'resume',
          12: 'up',
          13: 'down',
          14: 'left',
          15: 'right',
        }
        const tokens: Record<number, string> = {
          0: 'a',
          1: 'b',
          2: 'go',
          9: 'go',
          12: 'up',
          13: 'down',
          14: 'left',
          15: 'right',
        }
        if (this.code?.(tokens[i] ?? 'button' + i)) continue
        if (cmd[i]) this.send(cmd[i])
      }
    }
    this.previous = current
  }

  sample(o: Options): Input {
    const axis = this.pad?.axes[0] || 0
    const stick = Math.abs(axis) <= 0.12 ? 0 : (axis - Math.sign(axis) * 0.12) / 0.88
    const button = (i: number) => (this.spent.has(i) ? undefined : this.pad?.buttons[i])
    const trigger = (i: number) => clamp(((button(i)?.value || 0) - 0.04) / 0.96, 0, 1)
    const held = Array.from(this.pointers.values())
    // Preserve taps that begin and end inside a single rendered frame.
    const down = (key: string, arrow: string, hold: string) =>
      this.held.has(key) ||
      this.held.has(arrow) ||
      this.pressed.has(key) ||
      this.pressed.has(arrow) ||
      this.pressed.has(hold) ||
      held.includes(hold)
    const right = down('KeyD', 'ArrowRight', 'right') || !!button(15)?.pressed
    const left = down('KeyA', 'ArrowLeft', 'left') || !!button(14)?.pressed
    // Digital controls ramp more slowly at low sensitivity but still reach full
    // travel in sustained turns. Analog steering also adjusts around the center.
    const response = o.sensitivity / 100
    const steer = Number(right) - Number(left) || Math.sign(stick) * Math.abs(stick) ** (1 / response)
    const brake = down('KeyS', 'ArrowDown', 'brake') ? 1 : trigger(6)
    const gas = o.auto || touchActive(o) || down('KeyW', 'ArrowUp', 'gas') ? 1 : trigger(7)
    const input: Input = {
      steer: clamp(steer, -1, 1),
      response,
      throttle: gas * (1 - brake),
      brake,
      boost: down('ShiftLeft', 'ShiftRight', 'boost') || !!button(0)?.pressed,
      fire: this.pressed.has('Space') || this.pressed.has('fire'),
      firing: this.held.has('Space') || held.includes('fire') || !!button(2)?.pressed,
      guard: this.pressed.has('KeyQ') || this.pressed.has('guard'),
      recover: this.pressed.has('KeyR') || this.pressed.has('recover'),
    }
    this.pressed.clear()
    return input
  }
}

export function navigate(root: HTMLElement, cmd: Command) {
  const controls = Array.from(
    root.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)'),
  ).filter(el => el.getClientRects().length > 0 && el.tabIndex !== -1)
  const active = document.activeElement as HTMLElement | null
  const current =
    active && controls.includes(active)
      ? active
      : root.querySelector<HTMLElement>('[data-focus]') || controls[0]
  if (!current) return
  if (cmd === 'select') {
    if (current instanceof HTMLButtonElement) current.click()
    return
  }
  if (cmd === 'left' || cmd === 'right') {
    if (current instanceof HTMLInputElement) {
      if (cmd === 'left') current.stepDown()
      else current.stepUp()
      current.dispatchEvent(new Event('input', { bubbles: true }))
      return
    }
  }
  const menu = current.closest('.menu')
  const list = menu && (cmd === 'up' || cmd === 'down') ? controls.filter(b => menu.contains(b)) : controls
  const dir = cmd === 'up' || cmd === 'left' ? -1 : 1
  const next = list[(list.indexOf(current) + dir + list.length) % list.length]
  next.focus()
}
