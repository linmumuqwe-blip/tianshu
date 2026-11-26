/**
 * DesktopPetService — business orchestration for the desktop pet window.
 *
 * Window infrastructure (BrowserWindow construction options, preload, HTML entry,
 * alwaysOnTop level, position restore) is owned by WindowManager via the
 * `WindowType.DesktopPet` registry entry. This service owns the per-feature policy:
 *
 *   - feature flag gate (`feature.desktop_pet.enabled`) via Activatable lifecycle
 *   - show / hide / toggle driven by IPC from the settings panel and the pet itself
 *   - appearance updates (opacity, scale) forwarded to the live window
 *   - per-pixel click-through while idling on the desktop
 *   - fullscreen auto-hide
 *
 * Click-through is owned by the MAIN process. Electron's
 * `setIgnoreMouseEvents(true, { forward: true })` does not deliver mousemove to the
 * renderer on Windows (the window stays WS_EX_TRANSPARENT and never reacts), so the
 * renderer uploads a coarse hit mask of the sprite alpha channel and this service
 * polls the cursor position to toggle mouse passthrough. That keeps the windows
 * transparent margins click-through without depending on event forwarding.
 */
import { BrowserWindow, net, screen } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import { type Activatable, BaseService, DependsOn, Injectable, Phase, ServicePhase } from '@main/core/lifecycle'
import { WindowType } from '@main/core/window/types'
import type { TraceConsoleProgressEvent } from '@shared/types/traceConsole'

const logger = loggerService.withContext('DesktopPetService')

/** How often the cursor is checked against the sprite hit mask. */
const HIT_POLL_INTERVAL_MS = 60
/** How often app windows are checked for a fullscreen state change. */
const FULLSCREEN_POLL_INTERVAL_MS = 1000

/**
 * Throw physics, mirroring the feel of classic desktop-pet apps: the drag gesture
 * hands the release velocity to a small integrator that lets gravity pull the sprite
 * down, bounces it off the work-area edges and bleeds horizontal speed on the floor.
 */
const PHYSICS_TICK_MS = 16
const PHYSICS_GRAVITY = 1400
const PHYSICS_RESTITUTION = 0.78
const PHYSICS_GROUND_FRICTION = 2.5
/** Below this release speed the gesture is a placement, not a throw. */
const THROW_MIN_SPEED = 260
/** Upper bound so a flick cannot teleport the window across the desktop. */
const THROW_MAX_SPEED = 3600
/** Pointer samples older than this do not contribute to the release velocity. */
const THROW_SAMPLE_WINDOW_MS = 130

/** Weather answers are reused for this long before another request is made. */
const WEATHER_CACHE_TTL_MS = 10 * 60_000

/**
 * WMO weather interpretation codes, collapsed into categories the pet window can
 * localize. Anything unlisted is treated as cloudy rather than inventing a label.
 */
export type PetWeatherCondition = 'clear' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunder'

function weatherConditionOf(code: number): PetWeatherCondition {
  if (code === 0) return 'clear'
  if (code === 1 || code === 2) return 'clear'
  if (code === 3) return 'cloudy'
  if (code === 45 || code === 48) return 'fog'
  if ((code >= 51 && code <= 57) || code === 80 || code === 81) return 'drizzle'
  if ((code >= 61 && code <= 67) || (code >= 82 && code <= 86)) return 'rain'
  if (code >= 71 && code <= 77) return 'snow'
  if (code >= 95) return 'thunder'
  return 'cloudy'
}

export interface PetWeather {
  city: string
  temperature: number
  condition: PetWeatherCondition
  code: number
  fetchedAt: number
}

/**
 * Coarse alpha mask uploaded by the renderer: one byte per cell, row-major,
 * covering the whole window client area (values are 0 or 1).
 */
interface PetHitMask {
  cols: number
  rows: number
  cells: Uint8Array
}

@Injectable('DesktopPetService')
@ServicePhase(Phase.WhenReady)
@DependsOn(['WindowManager', 'TraceConsoleService'])
export class DesktopPetService extends BaseService implements Activatable {
  private windowId: string | null = null
  /** Anchor captured at drag start; null when no drag is in progress. */
  private dragOrigin: { mouseX: number; mouseY: number; winX: number; winY: number } | null = null

  private hitMask: PetHitMask | null = null
  /** Renderer asked to stay interactive (chat bubble or context menu open). */
  private inputLocked = false
  /** Last value pushed to setIgnoreMouseEvents, to avoid redundant native calls. */
  private passthroughApplied: boolean | null = null

  /** Recent pointer samples (screen px) used to derive the release velocity. */
  private dragSamples: { x: number; y: number; t: number }[] = []
  /** Integrator state; null while the sprite is not being thrown. */
  private physicsPos: { x: number; y: number } | null = null
  private physicsVel = { x: 0, y: 0 }
  private physicsTimer: ReturnType<typeof setInterval> | null = null

  private hitPollTimer: ReturnType<typeof setInterval> | null = null
  private fullscreenPollTimer: ReturnType<typeof setInterval> | null = null
  private fullscreenActive = false
  private hiddenByFullscreen = false

  /** Last weather answer per requested city; Open-Meteo is keyless and rate limited. */
  private weatherCache = new Map<string, PetWeather>()

  protected async onInit() {
    const wm = application.get('WindowManager')

    // Mirror trace-console activity into the pet window. Best-effort: the pet may be
    // disabled or hidden, in which case there is nobody to push to.
    this.registerDisposable(
      application.get('TraceConsoleService').onProgress((event) => {
        this.forwardTraceProgress(event)
      })
    )

    // Attach per-instance behavior to each freshly created pet window. Fires once
    // per BrowserWindow creation (never on singleton reopen).
    this.registerDisposable(
      wm.onWindowCreatedByType(WindowType.DesktopPet, ({ window }) => {
        this.setupPetWindow(window)
      })
    )

    // Preference toggle drives activate/deactivate of the heavy resource (BrowserWindow).
    const preferenceService = application.get('PreferenceService')
    this.registerDisposable({
      dispose: preferenceService.subscribeChange('feature.desktop_pet.enabled', (enabled: boolean) => {
        if (enabled) void this.activate()
        else void this.deactivate()
      })
    })
  }

  protected async onReady() {
    const preferenceService = application.get('PreferenceService')
    if (preferenceService.get('feature.desktop_pet.enabled')) {
      await this.activate()
      // showMode is 'manual': activating only creates a hidden window. Reveal it on
      // boot when pet auto-launch is requested (login item is managed by AppService).
      if (preferenceService.get('feature.desktop_pet.auto_launch')) {
        await this.revealPet()
      }
    }
  }

  async onActivate(): Promise<void> {
    try {
      this.createPet()
    } catch (error) {
      this.releaseActivationResources()
      throw error
    }
  }

  async onDeactivate(): Promise<void> {
    this.releaseActivationResources()
  }

  private releaseActivationResources(): void {
    this.stopPetTimers()
    this.stopPhysics()
    this.hitMask = null
    this.passthroughApplied = null
    this.inputLocked = false
    this.dragOrigin = null
    this.dragSamples = []
    this.fullscreenActive = false
    this.hiddenByFullscreen = false
    if (this.windowId) {
      application.get('WindowManager').close(this.windowId)
      this.windowId = null
    }
  }

  private createPet(): void {
    if (this.windowId) return
    const wm = application.get('WindowManager')
    this.windowId = wm.open(WindowType.DesktopPet)
    this.applyAppearance()
    // The registry uses showMode 'manual', so wm.open() leaves the window hidden.
    // The pet is a directly visible companion — reveal it as soon as it is enabled,
    // regardless of how activation was triggered (startup, settings toggle, tray, shortcut).
    const window = this.getPet()
    window?.show()
    if (window) this.keepOnScreen(window)
  }

  /** Apply persisted opacity + scale to the live window after creation. */
  private applyAppearance(): void {
    const window = this.getPet()
    if (!window) return
    const preferenceService = application.get('PreferenceService')
    const opacity = preferenceService.get('feature.desktop_pet.opacity')
    const scale = preferenceService.get('feature.desktop_pet.scale')
    if (typeof opacity === 'number') window.setOpacity(Math.min(1, Math.max(0.2, opacity)))
    if (typeof scale === 'number') {
      const baseWidth = 240
      const baseHeight = 280
      const factor = Math.min(2, Math.max(0.5, scale))
      window.setSize(Math.round(baseWidth * factor), Math.round(baseHeight * factor))
    }
  }

  private setupPetWindow(window: BrowserWindow) {
    const onClosed = () => {
      this.windowId = null
      this.stopPetTimers()
      this.stopPhysics()
      this.hitMask = null
      this.passthroughApplied = null
      this.inputLocked = false
      this.dragOrigin = null
      this.dragSamples = []
      this.hiddenByFullscreen = false
    }
    window.on('closed', onClosed)
    this.registerDisposable(() => {
      if (!window.isDestroyed()) window.removeListener('closed', onClosed)
    })
    // Start click-through. The renderer uploads the sprite hit mask as soon as its
    // alpha channel is decoded; until then the poll treats the sprite as hit so the
    // pet is never unexpectedly dead to input.
    this.passthroughApplied = null
    this.applyIgnoreMouseEvents(window, true)
    this.startPetTimers()
    logger.info('Desktop pet window created')
  }

  // ─── Click-through (main-process cursor polling) ─────────────────────────

  private startPetTimers(): void {
    this.stopPetTimers()
    this.hitPollTimer = setInterval(() => this.syncMousePassthrough(), HIT_POLL_INTERVAL_MS)
    this.fullscreenPollTimer = setInterval(() => this.syncFullscreen(), FULLSCREEN_POLL_INTERVAL_MS)
  }

  private stopPetTimers(): void {
    if (this.hitPollTimer) {
      clearInterval(this.hitPollTimer)
      this.hitPollTimer = null
    }
    if (this.fullscreenPollTimer) {
      clearInterval(this.fullscreenPollTimer)
      this.fullscreenPollTimer = null
    }
  }

  private applyIgnoreMouseEvents(window: BrowserWindow, passthrough: boolean): void {
    if (this.passthroughApplied === passthrough) return
    this.passthroughApplied = passthrough
    window.setIgnoreMouseEvents(passthrough)
  }

  /** Decide whether the pet should accept mouse input right now. */
  private syncMousePassthrough(): void {
    const window = this.getPet()
    if (!window || window.isDestroyed() || !window.isVisible()) return
    const interactive = this.inputLocked || this.dragOrigin !== null || this.isCursorOverSprite(window)
    this.applyIgnoreMouseEvents(window, !interactive)
  }

  private isCursorOverSprite(window: BrowserWindow): boolean {
    const mask = this.hitMask
    // Conservative: accept input until the mask arrives.
    if (!mask) return true
    const point = screen.getCursorScreenPoint()
    const bounds = window.getBounds()
    const x = point.x - bounds.x
    const y = point.y - bounds.y
    if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) return false
    const col = Math.min(mask.cols - 1, Math.floor((x / bounds.width) * mask.cols))
    const row = Math.min(mask.rows - 1, Math.floor((y / bounds.height) * mask.rows))
    return mask.cells[row * mask.cols + col] === 1
  }

  // ─── Fullscreen auto-hide ────────────────────────────────────────────────

  /**
   * Windows gives Electron no way to observe other processes' fullscreen state, so
   * this tracks the application's own windows (e.g. the main window or a
   * video/detached window going fullscreen). Hiding the pet while an external app is
   * fullscreen would need a native SHQueryUserNotificationState call.
   */
  private syncFullscreen(): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    const fullscreen = BrowserWindow.getAllWindows().some(
      (candidate) => candidate !== window && !candidate.isDestroyed() && candidate.isFullScreen()
    )
    if (fullscreen === this.fullscreenActive) return
    this.fullscreenActive = fullscreen
    if (this.windowId) {
      application.get('IpcApiService').send(this.windowId, 'desktop_pet.fullscreen_changed', { fullscreen })
    }
    if (!application.get('PreferenceService').get('feature.desktop_pet.auto_hide_fullscreen')) return
    if (fullscreen) {
      if (window.isVisible()) {
        window.hide()
        this.hiddenByFullscreen = true
      }
    } else if (this.hiddenByFullscreen) {
      this.hiddenByFullscreen = false
      window.show()
    }
  }

  private getPet(): BrowserWindow | null {
    if (!this.windowId) return null
    const window = application.get('WindowManager').getWindow(this.windowId)
    if (!window || window.isDestroyed()) return null
    return window
  }

  /** Push one trace progress update into the live pet window (no-op when hidden or closed). */
  private forwardTraceProgress(event: TraceConsoleProgressEvent): void {
    const windowId = this.windowId
    if (!windowId) return
    const window = application.get('WindowManager').getWindow(windowId)
    if (!window || window.isDestroyed() || !window.isVisible()) return
    application.get('IpcApiService').send(windowId, 'desktop_pet.trace_progress', event)
  }

  // ─── IPC-facing API ──────────────────────────────────────────────────────

  showPet(): void {
    if (!this.isActivated) {
      // Self-heal: a destroyed singleton (menu "quit pet", window closed by the OS)
      // must not leave the tray entry and the global shortcut permanently dead.
      void this.activate().catch((error) => logger.error('Failed to activate desktop pet', error))
      return
    }
    const window = this.getPet()
    if (window && !window.isDestroyed()) {
      window.show()
      this.keepOnScreen(window)
    }
  }

  hidePet(): void {
    const window = this.getPet()
    if (window && !window.isDestroyed()) window.hide()
  }

  togglePet(): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) {
      this.showPet()
      return
    }
    if (window.isVisible()) this.hidePet()
    else this.showPet()
  }

  closePet(): void {
    // Destroy the singleton but keep the preference on, so reveal/show re-creates it.
    // Goes through deactivate() so isActivated flips with the window; closing the
    // window directly used to leave isActivated=true and every reveal path dead.
    void this.deactivate().catch((error) => logger.error('Failed to deactivate desktop pet', error))
  }

  setOpacity(opacity: number): void {
    const window = this.getPet()
    if (window && !window.isDestroyed()) window.setOpacity(Math.min(1, Math.max(0.2, opacity)))
  }

  setScale(scale: number): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    const baseWidth = 240
    const baseHeight = 280
    const factor = Math.min(2, Math.max(0.5, scale))
    window.setSize(Math.round(baseWidth * factor), Math.round(baseHeight * factor))
  }

  /**
   * Receive the sprite alpha mask from the renderer (base64, one byte per cell,
   * row-major over the whole client area) and re-evaluate click-through at once.
   */
  setHitMask(mask: { cols: number; rows: number; cells: string }): void {
    const bytes = Buffer.from(mask.cells, 'base64')
    if (mask.cols <= 0 || mask.rows <= 0 || bytes.length !== mask.cols * mask.rows) {
      logger.warn(
        `Desktop pet hit mask rejected (cols=${mask.cols}, rows=${mask.rows}, bytes=${bytes.length})`
      )
      return
    }
    this.hitMask = { cols: mask.cols, rows: mask.rows, cells: Uint8Array.from(bytes) }
    this.syncMousePassthrough()
  }

  /** Renderer keeps the window interactive while a chat bubble or menu is open. */
  setInputLock(locked: boolean): void {
    this.inputLocked = locked
    this.syncMousePassthrough()
  }

  /**
   * Reveal the pet from a tray menu or global shortcut. Creates the window when the
   * preference is on but the singleton was destroyed, then makes sure it is visible.
   */
  async revealPet(): Promise<void> {
    const preferenceService = application.get('PreferenceService')
    if (!preferenceService.get('feature.desktop_pet.enabled')) return
    if (!this.isActivated) await this.activate()
    const window = this.getPet()
    if (window && !window.isDestroyed() && !window.isVisible()) {
      window.show()
      this.keepOnScreen(window)
    }
  }

  /** Global-shortcut entry: hide when visible, otherwise reveal (re-creating if needed). */
  async togglePetFromShortcut(): Promise<void> {
    const window = this.getPet()
    if (window && !window.isDestroyed() && window.isVisible()) {
      this.hidePet()
      return
    }
    await this.revealPet()
  }

  // ─── Dragging (renderer-driven; CSS drag region conflicts with click-through) ──

  dragStart(screenX: number, screenY: number): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    // Grabbing a flying pet stops it where it is: the hand wins over momentum.
    this.stopPhysics()
    const [winX, winY] = window.getPosition()
    this.dragOrigin = { mouseX: screenX, mouseY: screenY, winX, winY }
    this.pushDragSample(screenX, screenY)
    // Keep accepting input for the whole gesture even if the cursor slips off the sprite.
    this.syncMousePassthrough()
  }

  dragMove(screenX: number, screenY: number): void {
    if (!this.dragOrigin) return
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    this.pushDragSample(screenX, screenY)
    const { mouseX, mouseY, winX, winY } = this.dragOrigin
    window.setPosition(winX + (screenX - mouseX), winY + (screenY - mouseY))
  }

  dragEnd(): void {
    const throwVelocity = this.releaseVelocity()
    this.dragSamples = []
    this.dragOrigin = null
    this.syncMousePassthrough()
    if (!throwVelocity) return
    if (!application.get('PreferenceService').get('feature.desktop_pet.physics_enabled')) return
    this.startPhysics(throwVelocity)
  }

  // ─── Throw physics ───────────────────────────────────────────────────────

  private pushDragSample(x: number, y: number): void {
    const now = Date.now()
    this.dragSamples.push({ x, y, t: now })
    // Bound the buffer: only the last few samples inside the velocity window matter.
    const cutoff = now - THROW_SAMPLE_WINDOW_MS * 2
    while (this.dragSamples.length > 2 && this.dragSamples[0].t < cutoff) this.dragSamples.shift()
  }

  /** Derive the release velocity (screen px/s) from the tail of the drag gesture. */
  private releaseVelocity(): { x: number; y: number } | null {
    const samples = this.dragSamples
    if (samples.length < 2) return null
    const last = samples[samples.length - 1]
    const cutoff = last.t - THROW_SAMPLE_WINDOW_MS
    let first = samples[0]
    for (const sample of samples) {
      if (sample.t >= cutoff) {
        first = sample
        break
      }
    }
    const dt = (last.t - first.t) / 1000
    if (dt <= 0.001) return null
    let vx = (last.x - first.x) / dt
    let vy = (last.y - first.y) / dt
    const speed = Math.hypot(vx, vy)
    if (speed < THROW_MIN_SPEED) return null
    if (speed > THROW_MAX_SPEED) {
      const scale = THROW_MAX_SPEED / speed
      vx *= scale
      vy *= scale
    }
    return { x: vx, y: vy }
  }

  private startPhysics(velocity: { x: number; y: number }): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    const [x, y] = window.getPosition()
    this.physicsPos = { x, y }
    this.physicsVel = { ...velocity }
    this.stopPhysicsTimer()
    this.physicsTimer = setInterval(() => this.stepPhysics(), PHYSICS_TICK_MS)
  }

  private stopPhysics(): void {
    this.stopPhysicsTimer()
    this.physicsPos = null
    this.physicsVel = { x: 0, y: 0 }
  }

  private stopPhysicsTimer(): void {
    if (this.physicsTimer) {
      clearInterval(this.physicsTimer)
      this.physicsTimer = null
    }
  }

  /** One integrator step: gravity, work-area collision, floor friction. */
  private stepPhysics(): void {
    const window = this.getPet()
    const pos = this.physicsPos
    if (!window || window.isDestroyed() || !pos) {
      this.stopPhysics()
      return
    }
    const dt = PHYSICS_TICK_MS / 1000
    const velocity = this.physicsVel
    velocity.y += PHYSICS_GRAVITY * dt
    pos.x += velocity.x * dt
    pos.y += velocity.y * dt

    const bounds = window.getBounds()
    const area = screen.getDisplayMatching({
      x: Math.round(pos.x),
      y: Math.round(pos.y),
      width: bounds.width,
      height: bounds.height
    }).workArea
    const floor = area.y + area.height - bounds.height

    if (pos.x < area.x) {
      pos.x = area.x
      velocity.x = Math.abs(velocity.x) * PHYSICS_RESTITUTION
    } else if (pos.x + bounds.width > area.x + area.width) {
      pos.x = area.x + area.width - bounds.width
      velocity.x = -Math.abs(velocity.x) * PHYSICS_RESTITUTION
    }

    if (pos.y < area.y) {
      pos.y = area.y
      velocity.y = Math.abs(velocity.y) * PHYSICS_RESTITUTION
    } else if (pos.y > floor) {
      pos.y = floor
      // A slow landing settles instead of jittering on the floor.
      velocity.y = velocity.y > 120 ? -velocity.y * PHYSICS_RESTITUTION : 0
      velocity.x *= Math.max(0, 1 - PHYSICS_GROUND_FRICTION * dt)
    }

    window.setPosition(Math.round(pos.x), Math.round(pos.y))

    const settled =
      Math.abs(pos.y - floor) <= 1 && velocity.y === 0 && Math.abs(velocity.x) < 40
    if (settled) this.stopPhysics()
  }

  /**
   * Keep the pet reachable: a remembered position on an unplugged monitor (or a
   * throw that ended half off-screen) is moved back onto the primary work area.
   */
  private keepOnScreen(window: BrowserWindow): void {
    const bounds = window.getBounds()
    const intersects = screen.getAllDisplays().some((display) => {
      const area = display.workArea
      return (
        bounds.x < area.x + area.width &&
        bounds.x + bounds.width > area.x &&
        bounds.y < area.y + area.height &&
        bounds.y + bounds.height > area.y
      )
    })
    if (intersects) return
    const area = screen.getPrimaryDisplay().workArea
    window.setPosition(
      Math.round(area.x + (area.width - bounds.width) / 2),
      Math.round(area.y + area.height - bounds.height - 24)
    )
  }

  /** Bring the main application window to the front (pet double-click). */
  openMainWindow(): void {
    application.get('MainWindowService').showMainWindow()
  }

  /**
   * Current weather for one city name.
   *
   * Resolved server-less through Open-Meteo (geocoding + forecast, no API key) because
   * the app ships no weather provider of its own. Failures propagate: the pet treats a
   * missing answer as "do not mention the weather" rather than showing a made-up one.
   */
  async weather(city: string): Promise<PetWeather> {
    const query = city.trim()
    const key = query.toLowerCase()
    const cached = this.weatherCache.get(key)
    if (cached && Date.now() - cached.fetchedAt < WEATHER_CACHE_TTL_MS) return cached

    const geoResponse = await net.fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=zh&format=json`
    )
    if (!geoResponse.ok) throw new Error(`Geocoding failed: HTTP ${geoResponse.status}`)
    const geo = (await geoResponse.json()) as {
      results?: { name?: string; latitude?: number; longitude?: number }[]
    }
    const place = geo.results?.[0]
    if (!place || typeof place.latitude !== 'number' || typeof place.longitude !== 'number') {
      throw new Error(`Unknown city: ${query}`)
    }

    const forecastResponse = await net.fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code&timezone=auto`
    )
    if (!forecastResponse.ok) throw new Error(`Weather failed: HTTP ${forecastResponse.status}`)
    const forecast = (await forecastResponse.json()) as {
      current?: { temperature_2m?: number; weather_code?: number }
    }
    const temperature = forecast.current?.temperature_2m
    if (typeof temperature !== 'number' || !Number.isFinite(temperature)) {
      throw new Error('Weather response without a temperature')
    }
    const code = typeof forecast.current?.weather_code === 'number' ? forecast.current.weather_code : 3

    const result: PetWeather = {
      city: place.name ?? query,
      temperature,
      condition: weatherConditionOf(code),
      code,
      fetchedAt: Date.now()
    }
    this.weatherCache.set(key, result)
    logger.info('resolved desktop pet weather', { city: result.city, code, temperature })
    return result
  }
}
