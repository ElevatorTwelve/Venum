import type { WebGLRenderer } from 'three'
import { Sound } from './audio.ts'
import { Controls, type Command, navigate, touchActive } from './input.ts'
import { HUD } from './ui/hud.ts'
import { confirmScreen, home, paused } from './ui/common.ts'
import { options, controls, pilotData } from './ui/options.ts'
import { briefing, grandPrix, intro, quick, results } from './ui/events.ts'
import { garage, type GarageView } from './ui/garage.ts'
import { CHEATS, CheatCode, cheatScreen } from './ui/cheats.ts'
import { icon } from './ui/icons.ts'
import {
  PILOTS,
  POWERS,
  THEMES,
  UNLOCKS,
  type Cheats,
  type Difficulty,
  type EventSpec,
  type Hull,
  type Series,
  type TrackId,
} from './race/catalog.ts'
import { reversible, ROUTES } from './race/track.ts'
import { Race, STEP, type Result } from './race/race.ts'
import {
  award,
  backup,
  BACKUP_LIMIT,
  restoreMusic,
  cupOver,
  freshProfile,
  kitOf,
  liveryOf,
  readProfile,
  restore,
  round,
  SAVE_KEY,
  setPart,
  setTheme,
  unlock,
  upgrade,
  type Award,
  type Cup,
  type Profile,
} from './race/progress.ts'
import { MUSIC_KEY, readLibrary, type Library } from './music/library.mjs'
import { Workstation } from './ui/kent.ts'
import { Assets } from './view/assets.ts'
import { createRenderer, Resolution, textureTier } from './view/device.ts'
import { PackError } from './view/packs.ts'
import { worldFor } from './view/worlds/index.ts'
import { Showroom } from './view/showroom.ts'
import { World } from './view/world.ts'
import { Cinematic, CINE_LIMIT } from './view/director.ts'
import { clamp, wrap } from './util.ts'

type Screen =
  | 'home'
  | 'quick'
  | 'cup'
  | 'controls'
  | 'options'
  | 'profile'
  | 'importing'
  | 'hangar'
  | 'music'
  | 'cheats'
  | 'loading'
  | 'intro'
  | 'racing'
  | 'pause'
  | 'retire'
  | 'abandon'
  | 'results'
  | 'error'
type Outcome = { event: EventSpec; result: Result; earned: Award; cheats: Cheats }
const FAIL_BEAT = 1.8
// Metres within which another pilot's wreck is worth calling out.
const WRECK_NOTICE = 150
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

export class Game {
  private ui: HTMLElement
  private screen: Screen = 'home'
  private history: Screen[] = []
  private profile: Profile
  private renderer?: WebGLRenderer
  private assets?: Promise<Assets>
  private room?: Showroom
  private theta?: number
  private world?: World
  /** The chunk that could not be read, if that is what went wrong. */
  private missing = ''
  private retired?: World
  private hud?: HUD
  private resolution = new Resolution()
  private controls: Controls
  private sound: Sound
  private library: Library
  private studio?: Workstation
  private newCup: Cup
  private championship = false
  private outcome?: Outcome
  private event?: EventSpec
  private last = performance.now()
  private accumulator = 0
  /** When the opening cinematic began. */
  private opened = 0
  private noticeTimer = 0
  private serial = 0
  private inputUnlock = 0
  private storageOk = true
  private pending?: Profile
  private pendingMusic?: Library
  private code = new CheatCode()
  private hangar: GarageView = { tab: 'upgrades', part: 1 }
  /** The last circuit chosen in each track group, so switching groups keeps both. */
  private picks: [TrackId, TrackId] = [0, 3]
  private failing = 0
  private lives?: number

  constructor(ui: HTMLElement) {
    this.ui = ui
    try {
      this.profile = readProfile(localStorage.getItem(SAVE_KEY))
    } catch {
      this.profile = freshProfile()
      this.storageOk = false
    }
    this.newCup = this.season()
    this.library = readLibrary(this.stored(MUSIC_KEY))
    this.sound = new Sound(this.profile.options)
    this.sound.setLibrary(this.library)
    this.controls = new Controls(
      cmd => this.command(cmd),
      () => this.screen === 'racing' || this.screen === 'loading',
      token => this.secret(token),
      () => this.screen === 'intro',
    )
    window.addEventListener('click', () => this.screen === 'intro' && this.command('skip'))
    window.addEventListener('pointerdown', () => this.sound.unlock(), { capture: true })
    window.addEventListener('keydown', () => this.sound.unlock(), { capture: true })
    // Use one selection for mouse, keyboard and controller, including when the
    // pointer stays parked on a button during keyboard navigation.
    ui.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return
      const item = (e.target as Element).closest<HTMLButtonElement>('.menu .btn')
      if (item && item !== document.activeElement) item.focus({ preventScroll: true })
    })
    ui.addEventListener('click', e => {
      const btn = (e.target as Element).closest<HTMLButtonElement>('[data-action]')
      if (!btn || btn.disabled) return
      this.sound.click()
      this.handle(btn.dataset.action!, Number(btn.dataset.value))
    })
    ui.addEventListener('input', e => {
      const input = e.target as HTMLInputElement
      const key = input.dataset.setting as 'shake' | 'music' | 'effects' | 'sensitivity'
      if (!key) return
      this.profile.options[key] = input.valueAsNumber
      input.parentElement!.querySelector('output')!.textContent = input.value + '%'
      this.sound.mix()
      this.save()
    })
    document.addEventListener('fullscreenchange', () => {
      const btn = ui.querySelector<HTMLButtonElement>('[data-action="fullscreen"]')
      if (!btn) return
      btn.title = document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen'
      btn.setAttribute('aria-label', btn.title)
      btn.innerHTML = icon(document.fullscreenElement ? 'shrink' : 'fullscreen')
    })
    this.render()
    if (!this.storageOk) this.notify('Storage unavailable. Progress is kept for this session only.')
    requestAnimationFrame(this.frame)
  }

  private notify(label: string) {
    const el = document.getElementById('notice')!
    el.textContent = label
    clearTimeout(this.noticeTimer)
    this.noticeTimer = window.setTimeout(() => (el.textContent = ''), 3100)
  }

  private save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.profile))
    } catch {
      if (this.storageOk) this.notify('Storage unavailable. Progress is kept for this session only.')
      this.storageOk = false
    }
  }

  private stored(key: string) {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }

  private saveLibrary() {
    try {
      localStorage.setItem(MUSIC_KEY, JSON.stringify(this.library))
      return true
    } catch {
      this.notify('Storage is full or unavailable. Export your song to keep it.')
      return false
    }
  }

  private season(): Cup {
    return { difficulty: this.profile.event.difficulty, format: 'Majority', series: 0, results: [] }
  }

  // The code only listens on the Grand Prix screen.
  private secret(token: string) {
    if (this.screen !== 'cup') return false
    const { consumed, done } = this.code.push(token)
    if (done) {
      this.profile.cheats.found = true
      this.save()
      this.sound.click()
      this.go('cheats', true)
      this.notify('Code accepted • Cheats unlocked!')
    }
    return consumed
  }

  private command(cmd: Command) {
    if (this.screen === 'loading') return
    // The workstation steers its own grids and knobs, and closes its dialogs before leaving.
    if (this.screen === 'music' && this.studio?.command(cmd)) return
    if (this.screen === 'intro') {
      if (cmd !== 'skip' && cmd !== 'pause') return
      this.endIntro()
      // Losing focus leaves the countdown paused.
      if (cmd === 'pause') this.pause()
      return
    }
    // A last-second fire or boost press must not skip results or restart a race.
    if (this.screen === 'results' && performance.now() < this.inputUnlock) return
    if (cmd === 'pause' && this.screen === 'racing') this.pause()
    else if (cmd === 'camera' && this.screen === 'racing') this.toggleCamera()
    else if (cmd === 'back') this.back()
    else if (cmd === 'resume' && this.screen === 'pause') this.resume()
    else if (this.screen !== 'racing' && cmd !== 'resume') navigate(this.ui, cmd)
  }

  private exportSave() {
    const link = document.createElement('a')
    const url = URL.createObjectURL(new Blob([backup(this.profile, this.library)], { type: 'application/json' }))
    link.href = url
    link.download = 'venum-save.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  private importSave() {
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.accept = '.json,application/json'
    const serial = this.serial
    picker.onchange = async () => {
      const file = picker.files?.[0]
      if (!file) return
      const raw = file.size <= BACKUP_LIMIT ? await file.text().catch(() => '') : ''
      const data = raw ? restore(raw) : null
      if (serial !== this.serial) return
      if (!data) return this.notify('Unable to read this save. Choose a Venum backup.')
      this.pending = data
      this.pendingMusic = restoreMusic(raw) ?? undefined
      this.go('importing', true)
    }
    picker.click()
  }

  private go(screen: Screen, push = false) {
    if (push) this.history.push(this.screen)
    else this.history = []
    this.code.reset()
    this.screen = screen
    this.render()
  }

  private back() {
    if (this.screen === 'pause') return this.resume()
    if (this.screen === 'home' || this.screen === 'loading') return
    if (this.screen === 'importing') this.pending = undefined
    this.code.reset()
    this.screen = this.history.pop() || 'home'
    this.render()
  }

  private closeRoom() {
    if (!this.room) return
    this.theta = this.room.angle
    this.room.dispose()
    this.room = undefined
  }

  private getAssets() {
    if (!this.renderer) {
      this.renderer = createRenderer()
      this.renderer.domElement.addEventListener('webglcontextlost', e => {
        e.preventDefault()
        this.fail(new Error('WebGL context lost'))
      })
    }
    if (!this.assets) {
      this.assets = Assets.load(this.renderer)
      // A missing file may be put back and tried again.
      this.assets.catch(() => (this.assets = undefined))
    }
    return this.assets
  }

  private fail(error: unknown) {
    console.error(error)
    this.missing = error instanceof PackError ? error.file : ''
    this.destroyRace()
    this.go('error')
  }

  private async displayShip(serial: number) {
    try {
      const assets = await this.getAssets()
      await assets.hulls(textureTier(this.profile.options.quality))
      if (this.serial !== serial) return
      this.room = new Showroom(this.renderer!, assets, this.ui.querySelector('.showroom')!, this.profile)
      if (this.theta !== undefined) this.room.angle = this.theta
      this.room.draw(0)
    } catch (e) {
      this.fail(e)
    }
  }

  private render(keepFocus = false) {
    // The hangar's room outlives its page, so that a click doesn't rebuild it and its programs.
    if (this.screen !== 'hangar') this.closeRoom()
    const serial = ++this.serial
    const ui = this.ui,
      p = this.profile,
      s = this.screen
    if (s !== 'music' && this.studio) {
      this.studio.dispose()
      this.studio = undefined
      this.sound.closeStudio()
    }
    // Menus and the results have their own songs. A race in hand, or loading, keeps its world's.
    if (s === 'results') this.sound.results()
    else if (!this.world && s !== 'loading' && s !== 'music') this.sound.menu()
    const active = document.activeElement as HTMLElement
    const focusAction = active?.dataset.action,
      focusValue = active?.dataset.value
    document.body.dataset.screen = s
    let html = ''
    switch (s) {
      case 'home':
        html = home(p)
        break
      case 'quick':
        html = quick(p)
        break
      case 'cup':
        html = grandPrix(p, p.cup ?? this.newCup)
        break
      case 'cheats':
        html = cheatScreen(p)
        break
      case 'controls':
        html = controls(p)
        break
      case 'options':
        html = options(p, !!this.world)
        break
      case 'profile':
        html = pilotData(p, this.storageOk)
        break
      case 'importing':
        html = confirmScreen(
          'Replace save?',
          `Import ${this.pending!.races} races and ${this.pending!.points} credits? This replaces your current progress and settings.` +
            (this.pendingMusic ? ` Your songs are replaced by the ${this.pendingMusic.songs.length} in the file.` : ''),
          'restore',
        )
        break
      case 'hangar':
        html = garage(p, this.hangar)
        break
      case 'music':
        // The workstation keeps its own page, so nothing rebuilds it while it is open.
        this.studio ??= new Workstation(ui, {
          library: this.library,
          save: () => this.saveLibrary(),
          sound: this.sound,
          notify: label => this.notify(label),
        })
        return
      case 'pause':
        html = paused()
        break
      case 'retire':
        html = confirmScreen(
          'Quit race?',
          this.championship
            ? 'You can return to this round from Grand Prix. This attempt earns no credits.'
            : 'This attempt ends without awarding credits.',
          'quit',
        )
        break
      case 'abandon':
        html = confirmScreen(
          'End season?',
          'Current standings will be cleared. Your credits and upgrades are safe.',
          'cup-clear',
        )
        break
      case 'results': {
        const o = this.outcome!
        html = results(p, o.event, o.result, o.earned, this.championship, o.cheats)
        break
      }
      case 'loading':
        html = briefing(
          this.event!,
          this.championship ? p.cup!.results.length + 1 : 0,
          p.cup?.series,
          p.cheats,
          this.lives,
        )
        break
      case 'error':
        html =
          '<section class="overlay"><div class="dialog">' +
          (this.missing
            ? `<h1>Game data missing</h1><p>Cannot read <code>${this.missing}</code>. Keep the <code>data</code> folder beside <code>index.html</code>, then reload.</p>`
            : '<h1>3D view unavailable</h1><p>Use a recent browser with WebGL 2 and hardware acceleration enabled. Reload to retry.</p>') +
          '<button class="btn primary" data-action="reload">Reload</button></div></section>'
        break
      case 'intro':
        html = intro(
          this.event!,
          this.championship ? p.cup!.results.length + 1 : 0,
          p.cup?.series,
          touchActive(p.options),
        )
        break
      case 'racing':
        return
    }
    ui.innerHTML = html
    if (s === 'hangar') {
      if (this.room) {
        this.room.attach(ui.querySelector('.showroom')!)
        this.room.refresh(p)
        this.room.draw(0)
      } else void this.displayShip(serial)
    }
    if (s === 'hangar' || this.world) ui.querySelector('.bank')?.setAttribute('disabled', '')
    const target =
      keepFocus && focusAction
        ? Array.from(ui.querySelectorAll<HTMLButtonElement>('[data-action]')).find(
            b => b.dataset.action === focusAction && b.dataset.value === focusValue && !b.disabled,
          )
        : null
    const selected = target ?? ui.querySelector<HTMLElement>('[data-focus]')
    selected?.focus({ preventScroll: true })
    if (!keepFocus) ui.scrollTop = 0
  }

  private handle(name: string, value: number) {
    const p = this.profile,
      o = p.options
    switch (name) {
      case 'home':
        return this.go('home')
      case 'tab':
        this.hangar.tab = (['upgrades', 'paint', 'unlocks'] as const)[value]
        return this.render(true)
      case 'part':
        this.hangar.part = value
        return this.render(true)
      case 'cheats':
        return this.go('cheats', true)
      case 'back':
        return this.back()
      case 'cup':
        return this.go('cup', this.screen !== 'results')
      case 'profile':
        if (!this.world) this.go('profile', true)
        return
      case 'export':
        return this.exportSave()
      case 'import':
        return this.importSave()
      case 'restore':
        if (!this.pending || this.world) return
        this.profile = this.pending
        // A backup made before there were songs leaves them alone.
        if (this.pendingMusic) {
          this.library = this.pendingMusic
          this.sound.setLibrary(this.library)
          this.saveLibrary()
        }
        this.sound.setOptions(this.profile.options)
        this.newCup = this.season()
        this.save()
        this.back()
        this.notify('Save imported')
        return
      case 'hangar':
        this.hangar.tab = 'upgrades'
        return this.go(name, true)
      case 'quick':
        this.picks[p.event.track < 3 ? 0 : 1] = p.event.track
        return this.go(name, true)
      case 'music':
      case 'options':
      case 'controls':
      case 'retire':
      case 'abandon':
        return this.go(name, true)
      case 'reload':
        location.reload()
        return
      case 'start':
        return void this.launch(false, undefined, true)
      case 'gp-start':
        return void this.launch(true, undefined, true)
      case 'restart': {
        // A Grand Prix round keeps the lives it has left, so restarting can't refill them.
        const left = this.championship && this.world ? Math.max(1, this.world.race.lives) : undefined
        // Race Again on the results is a new entry; restarting a race in hand is not.
        return void this.launch(this.championship, left, this.screen === 'results')
      }
      case 'pause':
        return this.pause()
      case 'resume':
        return this.resume()
      case 'quit':
        this.destroyRace()
        return this.go(this.championship ? 'cup' : 'home')
      case 'camera':
        return this.toggleCamera()
      case 'cup-clear':
        this.newCup = { ...p.cup!, results: [] }
        p.cup = null
        this.save()
        return this.go('cup')
      case 'mute':
        o.muted = !o.muted
        this.sound.mix()
        break
      case 'fullscreen':
        if (document.fullscreenElement) void document.exitFullscreen()
        else
          void document.documentElement
            .requestFullscreen()
            .catch(() => this.notify('Fullscreen unavailable in this window'))
        return
      case 'route':
        p.event.track = value as TrackId
        this.picks[value < 3 ? 0 : 1] = p.event.track
        break
      case 'group':
        p.event.track = this.picks[value]
        break
      case 'series':
        this.newCup.series = value as Series
        break
      case 'difficulty':
        p.event.difficulty = value as Difficulty
        break
      case 'cup-level':
        this.newCup.difficulty = value as Difficulty
        break
      case 'format':
        this.newCup.format = value ? 'Majority' : 'Points'
        break
      case 'less':
      case 'more':
        p.event.laps = clamp(p.event.laps + (name === 'more' ? 1 : -1), 1, 5)
        break
      case 'reverse':
        p.event.reverse = !!value
        break
      case 'hull-next':
      case 'hull-prev':
        p.hull = wrap(p.hull + (name === 'hull-next' ? 1 : -1), 3) as Hull
        break
      case 'paint':
        p.paints[p.hull] = value
        break
      case 'theme':
        // A locked theme leads to where it can be bought.
        if (!setTheme(p, p.hull, value)) {
          this.hangar.tab = 'unlocks'
          return this.render(true)
        }
        this.notify(THEMES[value].name + ' fitted')
        break
      case 'part-colour':
        setPart(p, p.hull, this.hangar.part, value)
        break
      case 'unlock':
        if (unlock(p, UNLOCKS[value].key)) this.notify('Unlocked: ' + UNLOCKS[value].name)
        break
      case 'cheat': {
        const { key } = CHEATS[value]
        p.cheats[key] = !p.cheats[key]
        this.notify(CHEATS[value].name + (p.cheats[key] ? ' on' : ' off'))
        break
      }
      case 'upgrade':
        if (upgrade(p, value)) this.notify('Upgrade installed across the fleet')
        break
      case 'auto':
        o.auto = !!value
        break
      case 'cinematics':
        o.cinematics = !!value
        break
      case 'view':
        o.camera = value ? 'Pod' : 'Chase'
        break
      case 'quality':
        o.quality = (['Auto', 'Low', 'High', 'Medium'] as const)[value]
        break
      case 'motion':
        if (value) o.reduceMotion = true
        else delete o.reduceMotion
        break
      case 'touch':
        o.touch = (['Auto', 'Off', 'On'] as const)[value]
        break
      default:
        return
    }
    this.save()
    this.render(true)
  }

  /** `keep` holds the old world until the next one has built its programs, which they share. */
  private destroyRace(keep = false) {
    this.failing = 0
    this.retired?.dispose()
    this.retired = undefined
    if (keep) this.retired = this.world
    else this.world?.dispose()
    this.world = undefined
    this.hud = undefined
    this.sound.drive(null)
    this.controls.reset()
  }

  /**
   * `lives` carries over when the same event restarts after a missed jump or in a Grand Prix.
   * `opening` plays the world's cinematic before the countdown.
   */
  private async launch(gp: boolean, lives?: number, opening = false) {
    const p = this.profile
    if (gp && p.cup && cupOver(p.cup)) return
    this.championship = gp
    if (gp && !p.cup) {
      p.cup = { ...this.newCup, results: [] }
      this.save()
    }
    this.destroyRace(true)
    if (lives === undefined) {
      this.event = gp ? round(p.cup!) : { ...p.event }
      this.event.reverse &&= reversible(this.event.track)
    }
    this.lives = lives
    this.go('loading')
    try {
      await nextFrame()
      await nextFrame()
      const assets = await this.getAssets()
      const bar = this.ui.querySelector<HTMLElement>('.loading div')
      await assets.enter(
        worldFor(ROUTES[this.event!.track].world),
        textureTier(p.options.quality),
        p.hull,
        share => bar?.style.setProperty('--done', String(share)),
      )
      await Promise.all([document.fonts.load('italic 800 90px Barlow'), document.fonts.load('700 45px Play')])
      const race = new Race({
        ...this.event!,
        hull: p.hull,
        paint: p.paints[p.hull],
        levels: [...p.levels],
        kit: kitOf(p),
        lives,
        cheats: { ...p.cheats },
        livery: liveryOf(p, p.hull),
        seed: crypto.getRandomValues(new Uint32Array(1))[0],
      })
      this.world = new World(assets, race)
      this.resolution = new Resolution()
      const tier = this.resolution.resize(this.renderer!, p.options.quality)
      await this.world.prepare(this.renderer!, tier)
      this.world.draw(this.renderer!, 0, p.options, tier)
      this.retired?.dispose()
      this.retired = undefined
      // Nothing draws the world left behind any more.
      assets.sweep()
      const play = opening && p.options.cinematics
      if (play) {
        // Draw the first shot behind the loading screen: whatever it has still to set up
        // must not be taken out of the cinematic's own time.
        this.world.play(new Cinematic(race))
        this.world.draw(this.renderer!, 0, p.options, textureTier(p.options.quality).name)
        // Drawing only queues the work. Reading a pixel back waits until it is done.
        const gl = this.renderer!.getContext()
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
      }
      await nextFrame()
      if (play) this.intro()
      else this.resume()
      if (document.hidden) this.command('pause')
    } catch (e) {
      this.fail(e)
    }
  }

  private toggleCamera() {
    const o = this.profile.options
    o.camera = o.camera === 'Pod' ? 'Chase' : 'Pod'
    this.save()
    this.hud?.message(o.camera + ' view')
  }

  private pause() {
    if (this.screen !== 'racing') return
    this.controls.reset()
    this.sound.drive(null)
    this.sound.pause()
    this.go('pause')
  }

  private resume() {
    if (!this.world) return
    // launch() cleared the previous race's controls. Keep any throttle or steer
    // key held while loading the grid so the first input isn't lost.
    if (this.screen !== 'loading' && this.screen !== 'intro') this.controls.reset()
    this.go('racing')
    const o = this.profile.options
    this.hud = new HUD(this.ui, this.world.race, o, touchActive(o), this.controls.gamepad)
    this.hud.update(this.world, o, 0)
    this.last = performance.now()
    this.accumulator = 0
  }

  /** The sim waits at the start of the countdown while this plays. */
  private intro() {
    this.go('intro')
    this.last = this.opened = performance.now()
  }

  private endIntro() {
    this.world!.play()
    this.resume()
  }

  private playIntro(dt: number) {
    const world = this.world!,
      cine = world.cine!,
      opts = this.profile.options
    // Wall time: a slow machine skips frames and the cinematic still ends on time.
    cine.t = (performance.now() - this.opened) / 1000
    // The frame that hands over comes after the last one drawn: end inside the limit.
    if (cine.done || cine.t > CINE_LIMIT - 0.1) return this.endIntro()
    // The world's song holds in its intro until the lights go out.
    this.sound.drive(world.race)
    this.resolution.resize(this.renderer!, opts.quality)
    world.draw(this.renderer!, dt, opts, textureTier(opts.quality).name)
    const overlay = this.ui.querySelector<HTMLElement>('.intro')!
    overlay.dataset.shot = String(cine.index)
    overlay.classList.toggle('out', cine.total - cine.t < 0.5)
    const feature = overlay.querySelector<HTMLElement>('.feature')!
    const callout = cine.callout
    if (feature.textContent !== callout) feature.textContent = callout
    feature.hidden = !callout || cine.index === 0
  }

  private finish(result: Result) {
    const earned = award(this.profile, result, this.event!, this.championship)
    const cheats = { ...this.world!.race.config.cheats! }
    this.outcome = { event: this.event!, result, earned, cheats }
    this.save()
    this.destroyRace()
    this.inputUnlock = performance.now() + 1100
    this.go('results')
    this.ui.querySelector('.results')?.classList.add('finish-in')
  }

  private messages(r: Race) {
    for (const e of r.events) {
      this.sound.event(e, r.rank === 1)
      // A wreck names the lost ship twice, with the attacker in `value`.
      if (e.from && e.to && e.kind !== 'wreck') continue
      const hud = this.hud!
      // Either the player did it, or a rival did it to the player.
      const mine = !e.from
      const rival = e.to || e.from
      hud.event(e)
      switch (e.kind) {
        case 'rail':
          hud.message('Rail contact', 0, 0.53)
          break
        case 'boost':
          hud.message('Speed pad', 1, 0.8)
          break
        case 'launch':
          hud.message('Launch boost', 2, 0.94)
          break
        case 'cell':
          hud.message('Nova ready', 2)
          break
        case 'block':
          hud.message(e.to ? 'Shielded' : 'Blocked', 2)
          break
        case 'hit':
          hud.message(e.to ? PILOTS[e.to].name + ' hit' : 'You are hit', 2)
          break
        case 'tag':
          if (!mine) hud.message('Taking fire', 2, 0.6)
          break
        case 'beam':
          if (!mine) hud.message('Laser strike', 3)
          break
        case 'recover':
          hud.message('Recentered')
          break
        case 'lap':
          hud.message(r.lap === r.config.laps ? 'Final lap' : 'Lap ' + r.lap, 3, 1.6)
          break
        case 'empty':
          hud.message('Need 15 energy')
          break
        case 'lock':
          hud.message('No target in range')
          break
        case 'fall':
          hud.message('No boost • Falling', 5, 1.3)
          break
        case 'crash':
          hud.message('Impact', 2, 0.8)
          break
        case 'wreck':
          if (mine) hud.message('Hull destroyed • Rebuilding', 4, 2)
          else if (!e.value) hud.message('You wrecked ' + PILOTS[rival].name, 4, 2)
          else if (Math.abs(r.track.gap(r.player.distance, r.pilots[rival].distance)) < WRECK_NOTICE) {
            hud.message(PILOTS[rival].name + ' wrecked', 3, 2)
          }
          break
        case 'life':
          hud.message('Life lost • ' + e.value + ' left', 5, 2.2)
          break
        case 'retire':
          hud.message('Out of lives', 6, 2)
          break
        case 'drift':
          hud.message('Drift surge', 1, 0.8)
          break
        case 'repair':
          hud.message('Repair lane', 2)
          break
        case 'power':
          if (mine) hud.message(POWERS[e.value].name + ' • 15 s', 3, 1.5)
          break
        case 'expire':
          if (mine) hud.message(POWERS[e.value].name + ' offline', 1)
          break
        case 'credit':
          if (mine) hud.message('+' + e.value + ' credits', 1, 0.8)
          break
        case 'mine':
          if (mine) hud.message('Mine dropped', 1, 0.8)
          break
        case 'blast':
          hud.message(e.to ? PILOTS[e.to].name + ' hit your mine' : 'Tesla mine!', 3)
          break
        case 'goo':
          if (mine) hud.message('Stuck in goo', 3, 1.3)
          break
      }
    }
  }

  // Show what happened for a moment, then put the same event back on the grid.
  private failed(r: Race, dt: number) {
    const lives = r.config.cheats?.lives
      ? 'Infinite lives'
      : r.lives + (r.lives === 1 ? ' life left' : ' lives left')
    this.hud!.fail('Jump failed • ' + lives)
    this.failing += dt
    if (this.failing >= FAIL_BEAT) void this.launch(this.championship, r.lives)
  }

  private run(dt: number) {
    const world = this.world!,
      r = world.race,
      opts = this.profile.options
    this.accumulator += dt
    if (this.accumulator >= STEP) {
      const input = this.controls.sample(opts)
      while (this.accumulator >= STEP) {
        r.step(input)
        input.fire = input.guard = input.recover = false
        this.accumulator -= STEP
      }
    }
    this.messages(r)
    if (r.result) return this.finish(r.result)
    this.sound.drive(r)
    if (opts.quality === 'Auto') this.resolution.sample(dt)
    const tier = this.resolution.resize(this.renderer!, opts.quality)
    world.draw(this.renderer!, dt, opts, tier)
    this.hud!.update(world, opts, dt)
    r.events.length = 0
    if (r.failed) this.failed(r, dt)
  }

  private frame = (t: number) => {
    const elapsed = (t - this.last) / 1000
    const dt = clamp(elapsed, 0, 0.18)
    this.last = t
    try {
      this.controls.poll()
      if (this.screen === 'racing') this.run(dt)
      else if (this.screen === 'intro') this.playIntro(dt)
      else if (this.screen === 'hangar') this.room?.draw(dt)
    } catch (e) {
      this.fail(e)
    }
    requestAnimationFrame(this.frame)
  }
}
