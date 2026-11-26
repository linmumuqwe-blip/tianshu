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
import { BrowserWindow, screen } from 'electron'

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

  private hitPollTimer: ReturnType<typeof setInterval> | null = null
  private fullscreenPollTimer: ReturnType<typeof setInterval> | null = null
  private fullscreenActive = false
  private hiddenByFullscreen = false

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
    this.hitMask = null
    this.passthroughApplied = null
    this.inputLocked = false
    this.dragOrigin = null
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
    this.getPet()?.show()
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
      this.hitMask = null
      this.passthroughApplied = null
      this.inputLocked = false
      this.dragOrigin = null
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
    if (window && !window.isDestroyed()) window.show()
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
    if (window && !window.isDestroyed() && !window.isVisible()) window.show()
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
    const [winX, winY] = window.getPosition()
    this.dragOrigin = { mouseX: screenX, mouseY: screenY, winX, winY }
    // Keep accepting input for the whole gesture even if the cursor slips off the sprite.
    this.syncMousePassthrough()
  }

  dragMove(screenX: number, screenY: number): void {
    if (!this.dragOrigin) return
    const window = this.getPet()
    if (!window || window.isDestroyed()) return
    const { mouseX, mouseY, winX, winY } = this.dragOrigin
    window.setPosition(winX + (screenX - mouseX), winY + (screenY - mouseY))
  }

  dragEnd(): void {
    this.dragOrigin = null
    this.syncMousePassthrough()
  }

  /** Bring the main application window to the front (pet double-click). */
  openMainWindow(): void {
    application.get('MainWindowService').showMainWindow()
  }
}
