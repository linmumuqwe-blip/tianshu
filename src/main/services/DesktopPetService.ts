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
import { randomUUID } from 'node:crypto'

import type { Rectangle } from 'electron'
import { BrowserWindow, net, screen } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import { type Activatable, BaseService, DependsOn, Injectable, Phase, ServicePhase } from '@main/core/lifecycle'
import { WindowType } from '@main/core/window/types'
import type { PetWalletSourceInput, PetWalletSourceView } from '@shared/ipc/schemas/desktopPet'
import type { TraceConsoleProgressEvent } from '@shared/types/traceConsole'

import { PetWalletStore } from './desktopPet/petWallet'

const logger = loggerService.withContext('DesktopPetService')

/**
 * Whether a RuntimeActivityService hold belongs to work the pet should comment on.
 *
 * Streamed conversation turns (`ai:stream:<topic>:<model>`) and agent runtimes are what
 * the owner is doing in the app. Plain `ai:generate-text` is deliberately excluded: it
 * is the pet's own whisper and chat call, and mirroring it would make the pet announce
 * "thinking" over the very sentence it is writing. Long jobs are already covered by the
 * trace console.
 */
function isAiActivity(reason: string): boolean {
  return reason.startsWith('ai:stream:') || reason === 'agent:runtime'
}

/** How often the cursor is checked against the sprite hit mask. */
/**
 * The shipped animation frames are 640x360, so the window is kept at 16:9. A
 * portrait window would letterbox the clip to half its height; the aspect lock
 * also stops a manual resize from squashing the artwork.
 */
const DESKTOP_PET_ASPECT_RATIO = 16 / 9
const DESKTOP_PET_BASE_WIDTH = 560
const DESKTOP_PET_BASE_HEIGHT = 315

const HIT_POLL_INTERVAL_MS = 60
/** How often app windows are checked for a fullscreen state change. */
const FULLSCREEN_POLL_INTERVAL_MS = 1000

/**
 * Throw physics, mirroring the feel of classic desktop-pet apps: the drag gesture
 * hands the release velocity to a small integrator that lets gravity pull the sprite
 * down, bounces it off the work-area edges and bleeds horizontal speed on the floor.
 */
const PHYSICS_TICK_MS = 16
/** Fallbacks used when a physics preference is missing or out of range. */
const PHYSICS_GRAVITY = 1400
const PHYSICS_RESTITUTION = 0.78
const PHYSICS_GROUND_FRICTION = 2.5
/** Below this release speed the gesture is a placement, not a throw. */
const THROW_MIN_SPEED = 260
/** Upper bound so a flick cannot teleport the window across the desktop. */
const THROW_MAX_SPEED = 3600
/** Pointer samples older than this do not contribute to the release velocity. */
const THROW_SAMPLE_WINDOW_MS = 130
/**
 * While a drag is in progress the sprite chases the cursor with a spring instead of
 * snapping to it, which is what makes a pet feel carried rather than teleported. The
 * stiffness scales with the throw-power preference.
 */
const DRAG_SPRING_STIFFNESS = 0.24
/** Walking pace of the pet, in logical pixels per second. */
const WALK_SPEED_PX_PER_S = 110
/** Spent speeding up from a standstill, so a walk starts with a lean, not a jolt. */
const WALK_ACCEL_MS = 260
/** Distance over which a walk settles down again before it stops. */
const WALK_DECEL_DISTANCE = 90
/** Walks never park the pet flush against a screen edge. */
const WALK_MARGIN_PX = 60
/** How often the main process tells the pet the cursor is sneaking up on it. */
const CURSOR_POLL_INTERVAL_MS = 400
/** Cursor closer than this counts as sneaking up on the pet. */
const CURSOR_NEAR_RADIUS = 96
/** A chasing pet stops this far short of the cursor instead of sitting on it. */
const CHASE_STOP_DISTANCE = 110
/** Chasing is pointless when the cursor is already this close. */
const CHASE_MIN_DISTANCE = 200
/** A pet that scurries to an edge keeps this much room from it. */
const DASH_MARGIN = 20
/** Landed throws faster than this leave the pet dizzy for a moment. */
const THROWN_DIZZY_SPEED = 900
/** A pet held to a screen corner keeps this much margin from the edges. */
const CORNER_MARGIN = 24

/** Weather answers are reused for this long before another request is made. */
const WEATHER_CACHE_TTL_MS = 10 * 60_000
/** Open-Meteo answers quickly; a hung socket must not freeze the bubble or the settings probe. */
const WEATHER_FETCH_TIMEOUT_MS = 8000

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

const WEATHER_CITY_SUFFIX = /(特别行政区|自治区|自治州|新区|开发区|街道|省|市|区|县|镇|乡)$/u

/**
 * Spellings to try for one typed city, most specific first.
 *
 * The geocoder matches bare place names, so "莆田市" has to be retried as "莆田"
 * before the lookup is declared unknown.
 */
function weatherCityCandidates(city: string): string[] {
  const trimmed = city.trim()
  if (!trimmed) return []
  const stripped = trimmed.replace(WEATHER_CITY_SUFFIX, '').trim()
  if (!stripped || stripped === trimmed) return [trimmed]
  return [trimmed, stripped]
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
@DependsOn(['WindowManager', 'TraceConsoleService', 'RuntimeActivityService'])
export class DesktopPetService extends BaseService implements Activatable {
  private windowId: string | null = null
  /** Anchor captured at drag start; null when no drag is in progress. */
  private dragOrigin: { mouseX: number; mouseY: number; winX: number; winY: number } | null = null

  /** 「吃白饭」舞台进行中：窗口被拉成屏幕底部的横条，此时不接收鼠标。 */
  private baifanActive = false

  /** 舞台开始前的窗口位置，收场时原样还原。 */
  private baifanRestore: Rectangle | null = null

  private hitMask: PetHitMask | null = null
  /** Renderer asked to stay interactive (chat bubble or context menu open). */
  private inputLocked = false
  /** Last value pushed to setIgnoreMouseEvents, to avoid redundant native calls. */
  private passthroughApplied: boolean | null = null

  /** Recent pointer samples (screen px) used to derive the release velocity. */
  private dragSamples: { x: number; y: number; t: number }[] = []
  /** Where the carried pet is heading; null while no spring follow is running. */
  private dragTarget: { x: number; y: number } | null = null
  private dragSpringTimer: ReturnType<typeof setInterval> | null = null
  /** Display the pet is confined to when `confine_to_screen` is on. */
  private confineDisplayId: number | null = null

  private walkTimer: ReturnType<typeof setInterval> | null = null
  private walkVec: { x: number; y: number } | null = null
  private walkRemaining = 0
  /** Exact point the current walk is heading for; used to snap on arrival. */
  private walkGoal: { x: number; y: number } | null = null

  /** Milliseconds spent on the current walk. */
  private walkElapsed = 0
  private walkDir: 'left' | 'right' | null = null

  /** Last observed cursor position, used when the pet decides to chase it. */
  private cursorPoint: { x: number; y: number } | null = null
  /** Last proximity verdict pushed to the renderer, so only edges are sent. */
  private cursorNear = false
  private cursorPollTimer: ReturnType<typeof setInterval> | null = null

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
      application.get('TraceConsoleService').subscribeProgress((event) => {
        this.forwardTraceProgress(event)
      })
    )

    // Model calls and agent turns do not produce trace-console rows, yet they are
    // exactly what the owner is doing while the pet sits on the desktop. Runtime
    // activity is the only signal that covers them, so mirror its busy/idle edges.
    this.registerDisposable(
      application.get('RuntimeActivityService').onActivityChanged((change) => {
        if (!isAiActivity(change.reason)) return
        this.forwardAiActivity(change.active)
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
    this.stopWalk(false)
    this.stopPhysics()
    this.stopDragSpring()
    this.dragTarget = null
    this.confineDisplayId = null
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
    // The artwork ships as 16:9 frames (640x360), so the window keeps that aspect
    // ratio: a portrait window would letterbox the clip down to half height.
    window.setAspectRatio(DESKTOP_PET_ASPECT_RATIO)
    if (typeof scale === 'number') {
      const factor = Math.min(2, Math.max(0.5, scale))
      window.setSize(Math.round(DESKTOP_PET_BASE_WIDTH * factor), Math.round(DESKTOP_PET_BASE_HEIGHT * factor))
    }
  }

  private setupPetWindow(window: BrowserWindow) {
    const onClosed = () => {
      this.windowId = null
      this.stopPetTimers()
      this.stopPhysics()
      this.stopDragSpring()
      this.dragTarget = null
      this.confineDisplayId = null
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
    this.cursorPollTimer = setInterval(() => this.syncCursorProximity(), CURSOR_POLL_INTERVAL_MS)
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
    if (this.cursorPollTimer) {
      clearInterval(this.cursorPollTimer)
      this.cursorPollTimer = null
    }
  }

  // ─── Cursor proximity (hide and seek) ────────────────────────────────────

  /**
   * Watch whether the cursor is sneaking up on the pet and tell the renderer when that
   * flips, so the pet can scurry off instead of waiting to be grabbed.
   */
  private syncCursorProximity(): void {
    const window = this.getPet()
    if (!window || window.isDestroyed() || !window.isVisible()) return
    const point = screen.getCursorScreenPoint()
    this.cursorPoint = point
    const bounds = window.getBounds()
    const near =
      Math.hypot(point.x - (bounds.x + bounds.width / 2), point.y - (bounds.y + bounds.height / 2)) <=
      CURSOR_NEAR_RADIUS
    if (near === this.cursorNear) return
    this.cursorNear = near
    application.get('IpcApiService').send(this.windowId as string, 'desktop_pet.cursor_near', { near })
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
    // 舞台覆盖屏幕底部一整条，命中掩码也随窗口尺寸失效：期间一律穿透。
    if (this.baifanActive) {
      this.applyIgnoreMouseEvents(window, true)
      return
    }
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
    // 小游戏期间不要因为别的窗口全屏就把舞台藏掉。
    if (this.baifanActive) return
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

  /** Push one AI busy/idle edge into the live pet window (no-op when hidden or closed). */
  private forwardAiActivity(active: boolean): void {
    const windowId = this.windowId
    if (!windowId) return
    const window = application.get('WindowManager').getWindow(windowId)
    if (!window || window.isDestroyed() || !window.isVisible()) return
    application.get('IpcApiService').send(windowId, 'desktop_pet.ai_activity', { active })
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

  /**
   * Rebuild the pet window (menu item "reload").
   *
   * Closing and reopening is the honest way to reload: the renderer holds decoded clip
   * frames, an audio graph and a speech queue, none of which have a reset path, and a
   * preference that changes the window (scale, opacity) is re-applied by createPet().
   * The preference is left untouched, so the pet comes back on its own.
   */
  async reloadPet(): Promise<void> {
    await this.deactivate()
    await this.activate()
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
      logger.warn(`Desktop pet hit mask rejected (cols=${mask.cols}, rows=${mask.rows}, bytes=${bytes.length})`)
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
    // Grabbing a walking or flying pet stops it where it is: the hand wins.
    this.stopWalk(false)
    this.stopPhysics()
    const [winX, winY] = window.getPosition()
    this.dragOrigin = { mouseX: screenX, mouseY: screenY, winX, winY }
    this.dragTarget = { x: winX, y: winY }
    // Pin the monitor now: a confined pet must not hop to another one mid-gesture.
    this.confineDisplayId = screen.getDisplayMatching(window.getBounds()).id
    this.pushDragSample(screenX, screenY)
    this.startDragSpring()
    // Keep accepting input for the whole gesture even if the cursor slips off the sprite.
    this.syncMousePassthrough()
  }

  dragMove(screenX: number, screenY: number): void {
    if (!this.dragOrigin) return
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    this.pushDragSample(screenX, screenY)
    const { mouseX, mouseY, winX, winY } = this.dragOrigin
    const wanted = { x: winX + (screenX - mouseX), y: winY + (screenY - mouseY) }
    this.dragTarget = this.confineToDisplay(wanted, window.getBounds())
  }

  dragEnd(): void {
    const throwVelocity = this.releaseVelocity()
    this.dragSamples = []
    this.dragOrigin = null
    this.stopDragSpring()
    this.syncMousePassthrough()
    if (!throwVelocity) return
    if (!application.get('PreferenceService').get('feature.desktop_pet.physics_enabled')) return
    this.startPhysics(throwVelocity)
  }

  // ─── Autonomous walking ──────────────────────────────────────────────────

  /**
   * Walk to a screen position at a steady pace. The window is moved here so the
   * renderer only has to play the gait; it learns about the edges through
   * `desktop_pet.walk_state`.
   */
  walkTo(target: { x: number; y: number }): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    this.stopPhysics()
    this.stopDragSpring()
    this.clearWalkTimer()
    const [x, y] = window.getPosition()
    const bounds = window.getBounds()
    const area = this.confineArea() ?? screen.getDisplayMatching(bounds).workArea
    const destination = this.walkDestination(target, bounds, area)
    const dx = destination.x - x
    const dy = destination.y - y
    const distance = Math.hypot(dx, dy)
    if (!Number.isFinite(destination.x) || !Number.isFinite(destination.y) || !Number.isFinite(distance)) {
      logger.warn('Desktop pet walk target is not a finite point', { target, destination, bounds, area })
      return
    }
    if (distance < 2) return
    this.walkGoal = destination
    this.walkVec = { x: dx / distance, y: dy / distance }
    this.walkRemaining = distance
    this.walkElapsed = 0
    this.walkDir = dx < 0 ? 'left' : 'right'
    this.sendWalkState(true)
    this.walkTimer = setInterval(() => this.stepWalk(), PHYSICS_TICK_MS)
  }

  /** Pick a random spot in the current work area and walk over there. */
  wander(): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    const bounds = window.getBounds()
    const area = this.confineArea() ?? screen.getDisplayMatching(bounds).workArea
    const target = {
      x: area.x + Math.random() * Math.max(0, area.width - bounds.width),
      y: area.y + Math.random() * Math.max(0, area.height - bounds.height)
    }
    this.walkTo(target)
  }

  /** Plant the pet where it stands: used when it falls asleep mid-stroll. */
  stopWalking(): void {
    this.stopWalk(true)
  }

  /**
   * Walk up to the cursor but stop a step short of it, which is what makes the pet read
   * as curious rather than as standing on the pointer.
   */
  chaseCursor(): void {
    const window = this.getPet()
    const cursor = this.cursorPoint
    if (!window || window.isDestroyed() || !cursor) return
    const [x, y] = window.getPosition()
    const bounds = window.getBounds()
    const centerX = x + bounds.width / 2
    const centerY = y + bounds.height / 2
    const dx = cursor.x - centerX
    const dy = cursor.y - centerY
    const distance = Math.hypot(dx, dy)
    if (distance < CHASE_MIN_DISTANCE) return
    const scale = (distance - CHASE_STOP_DISTANCE) / distance
    this.walkTo({ x: centerX + dx * scale - bounds.width / 2, y: centerY + dy * scale - bounds.height / 2 })
  }

  /** Scurry to the nearest side of the screen, as if hiding behind it. */
  dashToEdge(): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    const bounds = window.getBounds()
    const [x, y] = window.getPosition()
    const area = this.confineArea() ?? screen.getDisplayMatching(bounds).workArea
    const leftEdge = area.x + DASH_MARGIN
    const rightEdge = area.x + area.width - bounds.width - DASH_MARGIN
    const distanceToLeft = Math.abs(x - leftEdge)
    const distanceToRight = Math.abs(x - rightEdge)
    const targetX = distanceToLeft <= distanceToRight ? leftEdge : rightEdge
    this.walkTo({ x: targetX, y })
  }

  /** Speed multiplier: ease in after a standstill, ease out before arriving. */
  private walkSpeedFactor(): number {
    const rampUp = Math.min(1, this.walkElapsed / WALK_ACCEL_MS)
    const rampDown = Math.min(1, Math.max(0.3, this.walkRemaining / WALK_DECEL_DISTANCE))
    return 0.45 + 0.55 * rampUp * rampDown
  }

  /** Clamp a walk target into the work area, keeping a margin from the screen edges. */
  private walkDestination(
    target: { x: number; y: number },
    bounds: { width: number; height: number },
    area: { x: number; y: number; width: number; height: number }
  ): { x: number; y: number } {
    const minX = area.x + WALK_MARGIN_PX
    const maxX = area.x + area.width - bounds.width - WALK_MARGIN_PX
    const minY = area.y + WALK_MARGIN_PX
    const maxY = area.y + area.height - bounds.height - WALK_MARGIN_PX
    return {
      x: Math.round(Math.min(Math.max(target.x, Math.min(minX, maxX)), Math.max(maxX, minX))),
      y: Math.round(Math.min(Math.max(target.y, Math.min(minY, maxY)), Math.max(maxY, minY)))
    }
  }

  private stepWalk(): void {
    const window = this.getPet()
    const direction = this.walkVec
    if (!window || window.isDestroyed() || !direction) {
      this.stopWalk(true)
      return
    }
    this.walkElapsed += PHYSICS_TICK_MS
    const step = WALK_SPEED_PX_PER_S * this.walkSpeedFactor() * (PHYSICS_TICK_MS / 1000)
    const advance = Math.min(step, this.walkRemaining)
    const [x, y] = window.getPosition()
    if (!Number.isFinite(advance) || !Number.isFinite(x) || !Number.isFinite(y)) {
      logger.warn('Desktop pet walk stopped: non-finite step', { advance, x, y, remaining: this.walkRemaining })
      this.stopWalk(true)
      return
    }
    this.walkRemaining -= advance
    const arrived = this.walkRemaining <= 0.5
    const goal = this.walkGoal
    const target = arrived && goal ? goal : { x: x + direction.x * advance, y: y + direction.y * advance }
    const bounds = window.getBounds()
    const area = this.confineArea() ?? screen.getDisplayMatching(bounds).workArea
    const safe = arrived && goal ? target : this.walkDestination(target, bounds, area)
    if (!Number.isFinite(safe.x) || !Number.isFinite(safe.y)) {
      logger.warn('Desktop pet walk stopped: non-finite position', { target, safe })
      this.stopWalk(true)
      return
    }
    window.setPosition(Math.round(safe.x), Math.round(safe.y))
    if (arrived) this.stopWalk(true)
  }

  private clearWalkTimer(): void {
    if (this.walkTimer) {
      clearInterval(this.walkTimer)
      this.walkTimer = null
    }
    this.walkVec = null
    this.walkGoal = null
    this.walkRemaining = 0
    this.walkElapsed = 0
  }

  /**
   * Stop walking. `notify` is false when the caller starts another walk right away; the
   * idle edge is still sent, because a renderer that only hears about the next walk keeps
   * its gait on for good (a drag or a physics start ends the walk silently today).
   */
  private stopWalk(notify: boolean): void {
    const wasWalking = this.walkTimer !== null || this.walkRemaining > 0
    this.clearWalkTimer()
    if (wasWalking) this.sendWalkState(false)
    if (!notify) this.walkDir = null
  }

  private sendWalkState(walking: boolean): void {
    const windowId = this.windowId
    if (!windowId) return
    const window = application.get('WindowManager').getWindow(windowId)
    if (!window || window.isDestroyed()) return
    application.get('IpcApiService').send(windowId, 'desktop_pet.walk_state', {
      walking,
      dir: this.walkDir ?? 'right'
    })
  }

  // ─── Spring follow ───────────────────────────────────────────────────────

  private dragSpringStiffness(): number {
    const power = this.physicsConfig().throwPower
    // A firmer hand (higher throw power) chases the cursor faster, up to a bound that
    // still reads as "carried" rather than "glued".
    return Math.min(0.6, Math.max(0.08, DRAG_SPRING_STIFFNESS * power))
  }

  private startDragSpring(): void {
    this.stopDragSpring()
    this.dragSpringTimer = setInterval(() => this.stepDragSpring(), PHYSICS_TICK_MS)
  }

  private stopDragSpring(): void {
    if (this.dragSpringTimer) {
      clearInterval(this.dragSpringTimer)
      this.dragSpringTimer = null
    }
  }

  /** Critically-damped-ish chase: the sprite trails the cursor, then catches up. */
  private stepDragSpring(): void {
    const window = this.getPet()
    const target = this.dragTarget
    if (!window || window.isDestroyed() || !target) {
      this.stopDragSpring()
      return
    }
    const [x, y] = window.getPosition()
    const k = this.dragSpringStiffness()
    const nextX = x + (target.x - x) * k
    const nextY = y + (target.y - y) * k
    if (Math.abs(target.x - x) < 1 && Math.abs(target.y - y) < 1) {
      window.setPosition(Math.round(target.x), Math.round(target.y))
      return
    }
    window.setPosition(Math.round(nextX), Math.round(nextY))
  }

  /** Clamp a wanted position into the monitor the pet is pinned to, when confined. */
  private confineToDisplay(
    wanted: { x: number; y: number },
    bounds: { width: number; height: number }
  ): { x: number; y: number } {
    if (!this.physicsConfig().confine) return wanted
    const area = this.confineArea()
    if (!area) return wanted
    return {
      x: Math.min(Math.max(wanted.x, area.x), area.x + area.width - bounds.width),
      y: Math.min(Math.max(wanted.y, area.y), area.y + area.height - bounds.height)
    }
  }

  /** Work area the pet may move in; null means "follow the pet across monitors". */
  private confineArea(): Rectangle | null {
    if (!this.physicsConfig().confine) return null
    const display = this.confineDisplayId
      ? screen.getAllDisplays().find((candidate) => candidate.id === this.confineDisplayId)
      : undefined
    return (display ?? screen.getPrimaryDisplay()).workArea
  }

  /** Physics knobs, read live so changes apply without restarting the app. */
  private physicsConfig(): {
    gravity: number
    restitution: number
    friction: number
    ceilingBounce: boolean
    throwPower: number
    confine: boolean
  } {
    const preference = application.get('PreferenceService')
    const number = (key: Parameters<typeof preference.get>[0], fallback: number, min: number, max: number) => {
      const value = Number(preference.get(key))
      if (!Number.isFinite(value)) return fallback
      return Math.min(max, Math.max(min, value))
    }
    return {
      gravity: number('feature.desktop_pet.physics_gravity', PHYSICS_GRAVITY, 0, 8000),
      restitution: number('feature.desktop_pet.physics_restitution', PHYSICS_RESTITUTION, 0, 1),
      friction: number('feature.desktop_pet.physics_friction', PHYSICS_GROUND_FRICTION, 0, 20),
      ceilingBounce: Boolean(preference.get('feature.desktop_pet.physics_ceiling_bounce')),
      throwPower: number('feature.desktop_pet.physics_throw_power', 1, 0.2, 3),
      confine: Boolean(preference.get('feature.desktop_pet.confine_to_screen'))
    }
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
    const power = this.physicsConfig().throwPower
    // Throw power scales both the launch speed and the cap, so a strong setting
    // throws further instead of being flattened by a fixed ceiling.
    vx *= power
    vy *= power
    const capped = Math.hypot(vx, vy)
    const limit = THROW_MAX_SPEED * power
    if (capped > limit) {
      const scale = limit / capped
      vx *= scale
      vy *= scale
    }
    return { x: vx, y: vy }
  }

  private startPhysics(velocity: { x: number; y: number }): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    this.stopWalk(false)
    const [x, y] = window.getPosition()
    this.physicsPos = { x, y }
    this.physicsVel = { ...velocity }
    this.stopPhysicsTimer()
    this.physicsTimer = setInterval(() => this.stepPhysics(), PHYSICS_TICK_MS)
    const speed = Math.hypot(velocity.x, velocity.y)
    if (speed >= THROWN_DIZZY_SPEED) {
      application.get('IpcApiService').send(this.windowId as string, 'desktop_pet.thrown', { speed })
    }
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
    const config = this.physicsConfig()
    const dt = PHYSICS_TICK_MS / 1000
    const velocity = this.physicsVel
    velocity.y += config.gravity * dt
    pos.x += velocity.x * dt
    pos.y += velocity.y * dt

    const bounds = window.getBounds()
    // Confined pets treat the monitor they were grabbed on as the whole world; the
    // default follows the window so it can fly onto a neighbouring monitor.
    const confined = this.confineArea()
    const area =
      confined ??
      screen.getDisplayMatching({
        x: Math.round(pos.x),
        y: Math.round(pos.y),
        width: bounds.width,
        height: bounds.height
      }).workArea
    const floor = area.y + area.height - bounds.height

    if (pos.x < area.x) {
      pos.x = area.x
      velocity.x = Math.abs(velocity.x) * config.restitution
    } else if (pos.x + bounds.width > area.x + area.width) {
      pos.x = area.x + area.width - bounds.width
      velocity.x = -Math.abs(velocity.x) * config.restitution
    }

    if (pos.y < area.y) {
      pos.y = area.y
      velocity.y = config.ceilingBounce ? Math.abs(velocity.y) * config.restitution : 0
    } else if (pos.y > floor) {
      pos.y = floor
      // A slow landing settles instead of jittering on the floor.
      velocity.y = velocity.y > 120 ? -velocity.y * config.restitution : 0
      velocity.x *= Math.max(0, 1 - config.friction * dt)
    }

    window.setPosition(Math.round(pos.x), Math.round(pos.y))

    const settled = Math.abs(pos.y - floor) <= 1 && velocity.y === 0 && Math.abs(velocity.x) < 40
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

  /**
   * Glue the pet to one screen corner. `none` leaves it where it is, so switching the
   * preference back to `none` does not move a pet the user has since dragged.
   */
  snapToCorner(corner: string): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    const normalized = (corner || 'none').toLowerCase()
    if (!['top_left', 'top_right', 'bottom_left', 'bottom_right'].includes(normalized)) return
    const area = screen.getDisplayMatching(window.getBounds()).workArea
    const bounds = window.getBounds()
    const left = area.x + CORNER_MARGIN
    const right = area.x + area.width - bounds.width - CORNER_MARGIN
    const top = area.y + CORNER_MARGIN
    const bottom = area.y + area.height - bounds.height - CORNER_MARGIN
    this.stopWalk(false)
    this.stopPhysics()
    const x = normalized.endsWith('left') ? left : right
    const y = normalized.startsWith('top') ? top : bottom
    window.setPosition(Math.round(x), Math.round(y))
  }

  /**
   * Menu action "back to the starting spot": bottom-right of the primary monitor,
   * clear of the taskbar. This is also the way out when a drag left the window
   * somewhere the user cannot reach it any more.
   */
  resetPosition(): void {
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    const area = screen.getPrimaryDisplay().workArea
    const bounds = window.getBounds()
    this.stopWalk(false)
    this.stopPhysics()
    window.setPosition(
      Math.round(area.x + area.width - bounds.width - CORNER_MARGIN * 2),
      Math.round(area.y + area.height - bounds.height - CORNER_MARGIN * 2)
    )
  }

  /**
   * System toast for the pet. Unlike a renderer-side `notification.send`, this knows
   * whether the app is in the foreground, so `notify_when_focused = false` can stay
   * quiet while the user is already looking at the window.
   */
  async notifyForPet(type: 'success' | 'error' | 'info', title: string, message: string): Promise<void> {
    const preference = application.get('PreferenceService')
    const focused = BrowserWindow.getFocusedWindow()
    const appFocused = Boolean(focused && !focused.isDestroyed())
    if (appFocused && !preference.get('feature.desktop_pet.notify_when_focused')) return
    await application.get('NotificationService').sendNotification({
      id: randomUUID(),
      type,
      title,
      message,
      timestamp: Date.now(),
      source: 'assistant'
    })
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
    // An empty city means "wherever this machine is": the settings screen offers that
    // as the default so a fresh install still knows the weather without configuration.
    const requested = city.trim() || (await this.ipCity())
    const query = requested
    const key = query.toLowerCase()
    const cached = this.weatherCache.get(key)
    if (cached && Date.now() - cached.fetchedAt < WEATHER_CACHE_TTL_MS) return cached

    // Reply in the UI language so an English build answers "Shanghai", not "上海".
    // Open-Meteo only ships a short list of languages; everything else gets English.
    const uiLanguage = /^zh/i.test(String(application.get('PreferenceService').get('app.language') ?? '')) ? 'zh' : 'en'
    // The English index does not carry Chinese place names: 莆田市 comes back empty with
    // language=en but resolves with language=zh. So a Chinese name is always looked up in
    // Chinese, and every candidate falls back to the other language before the city is
    // reported as unknown.
    const languages = /[\u3400-\u9fff]/u.test(query) ? ['zh', 'en'] : [uiLanguage, uiLanguage === 'zh' ? 'en' : 'zh']
    // Users type what the address bar says ("莆田市", "浦东新区"); the geocoder only
    // knows the bare name, so a rejected query is retried without the suffix before
    // the request is reported as an unknown city.
    let place: { name?: string; latitude?: number; longitude?: number } | undefined
    let lastFailure: string | null = null
    search: for (const candidate of weatherCityCandidates(query)) {
      for (const language of languages) {
        // Each attempt is isolated: one unreachable lookup (a proxy hiccup, a timeout)
        // must not abandon the remaining candidates, or a flaky network would make even
        // a well-known city look unknown.
        try {
          const geoResponse = await net.fetch(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(candidate)}&count=1&language=${language}&format=json`,
            { signal: AbortSignal.timeout(WEATHER_FETCH_TIMEOUT_MS) }
          )
          if (!geoResponse.ok) {
            lastFailure = `Geocoding failed: HTTP ${geoResponse.status}`
            continue
          }
          const geo = (await geoResponse.json()) as {
            results?: { name?: string; latitude?: number; longitude?: number }[]
          }
          const hit = geo.results?.[0]
          if (hit && typeof hit.latitude === 'number' && typeof hit.longitude === 'number') {
            place = hit
            break search
          }
          lastFailure = `Unknown city: ${candidate}`
        } catch (error) {
          lastFailure = `Geocoding request failed: ${error instanceof Error ? error.message : String(error)}`
        }
      }
    }
    if (!place) throw new Error(lastFailure ?? `Unknown city: ${query}`)

    // Name the city in the failure: "the weather host timed out" is otherwise impossible
    // to tell apart from a typo in the city, which is what the settings screen shows.
    let forecast: { current?: { temperature_2m?: number; weather_code?: number } }
    try {
      const forecastResponse = await net.fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code&timezone=auto`,
        { signal: AbortSignal.timeout(WEATHER_FETCH_TIMEOUT_MS) }
      )
      if (!forecastResponse.ok) throw new Error(`HTTP ${forecastResponse.status}`)
      forecast = (await forecastResponse.json()) as typeof forecast
    } catch (error) {
      throw new Error(
        `Weather request failed for ${place.name ?? query}: ${error instanceof Error ? error.message : String(error)}`
      )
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

  /**
   * Balance sources shown on the pet's wallet page.
   *
   * Kept on this service (instead of a new injectable service) because the store is
   * lazily created state with no lifecycle of its own; see `PetWalletStore` for why
   * the sources live in their own encrypted file rather than a database table.
   */
  private walletStore: PetWalletStore | null = null

  private getWalletStore(): PetWalletStore {
    this.walletStore ??= new PetWalletStore()
    return this.walletStore
  }

  async walletList(): Promise<PetWalletSourceView[]> {
    return this.getWalletStore().list()
  }

  async walletSave(input: PetWalletSourceInput): Promise<PetWalletSourceView> {
    return this.getWalletStore().save(input)
  }

  async walletDelete(id: string): Promise<void> {
    await this.getWalletStore().remove(id)
  }

  async walletRefresh(id: string): Promise<PetWalletSourceView> {
    return this.getWalletStore().refresh(id)
  }

  async walletRefreshAll(): Promise<PetWalletSourceView[]> {
    return this.getWalletStore().refreshAll()
  }

  // ─── 「吃白饭」舞台 ───────────────────────────────────────────────────────

  /**
   * 把桌宠窗口暂时拉成屏幕底部的横条，当作小游戏的舞台。
   *
   * 单独开一个窗口本来更干净，但那要动 WindowType 枚举、窗口注册表、渲染入口
   * 和打包配置；改用宠物窗口自己变形，改动面小，收场时还原 bounds 即可。
   */
  async baifanBegin(): Promise<void> {
    const window = this.getPet()
    if (this.baifanActive || !window || window.isDestroyed()) return
    const area = screen.getDisplayMatching(window.getBounds()).workArea
    const height = Math.min(420, Math.round(area.height * 0.45))
    this.baifanRestore = window.getBounds()
    this.baifanActive = true
    window.setBounds({ x: area.x, y: area.y + area.height - height, width: area.width, height })
    // 舞台铺满屏幕底部一条，若还接收鼠标就会挡住下面的窗口；游戏本身不需要点击。
    this.passthroughApplied = null
    this.applyIgnoreMouseEvents(window, true)
  }

  /** 收场：还原窗口位置并交回点击穿透的判定。 */
  async baifanEnd(score: number): Promise<void> {
    this.baifanActive = false
    logger.info(`baifan round finished with score ${score}`)
    const window = this.getPet()
    if (this.baifanRestore && window && !window.isDestroyed()) {
      window.setBounds(this.baifanRestore)
    }
    this.baifanRestore = null
    this.passthroughApplied = null
    this.syncMousePassthrough()
  }

  /**
   * Rough city for this machine, resolved from the public IP.
   *
   * Only used to fill in a weather answer the user did not configure; it never leaves
   * the app otherwise. Failures surface as an error so the caller can stay silent.
   */
  private async ipCity(): Promise<string> {
    // Tried in order; the first one that names a city wins. ipapi.co is deliberately
    // absent — it answers Cloudflare challenges with HTTP 403 for plain fetches.
    const providers: Array<{ url: string; city: (payload: Record<string, unknown>) => string }> = [
      {
        url: 'https://ipwho.is/',
        city: (payload) => (typeof payload.city === 'string' ? payload.city : '')
      },
      {
        url: 'https://ipinfo.io/json',
        city: (payload) => (typeof payload.city === 'string' ? payload.city : '')
      },
      {
        url: 'http://ip-api.com/json/?fields=status,city',
        city: (payload) => (payload.status === 'success' && typeof payload.city === 'string' ? payload.city : '')
      }
    ]

    const failures: string[] = []
    for (const provider of providers) {
      try {
        const response = await net.fetch(provider.url, { signal: AbortSignal.timeout(5000) })
        if (!response.ok) {
          failures.push(`${provider.url} HTTP ${response.status}`)
          continue
        }
        const payload = (await response.json()) as Record<string, unknown>
        const city = provider.city(payload).trim()
        if (city) return city
        failures.push(`${provider.url} no city`)
      } catch (error) {
        failures.push(`${provider.url} ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    throw new Error(`IP lookup failed: ${failures.join('; ')}`)
  }
}
