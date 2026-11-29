import { application } from '@application'
import { loggerService } from '@logger'
import { BaseService, DependsOn, Emitter, type Event, Injectable, ServicePhase, Phase } from '@main/core/lifecycle'
import { isMac } from '@main/core/platform'
import type { WindowOptions } from '@main/core/window/types'
import { WindowType } from '@main/core/window/types'
import type { WindowId } from '@shared/ipc/types'
import type { TraceConsoleInitData, TraceConsoleProgressEvent } from '@shared/types/traceConsole'

const logger = loggerService.withContext('TraceConsoleService')

/**
 * Route-level payload — mirrors `traceConsoleRequestSchemas['trace_console.open']`.
 * Declared here rather than imported from the zod schema module so this service does
 * not pull zod values into the main import graph through the schema file.
 */
export interface TraceConsoleTarget {
  topicId: string
  traceId?: string
  title?: string
}

/**
 * Owns the floating trace console window.
 *
 * Scope is deliberately narrow: window lifecycle + handing the renderer its target
 * conversation. The window itself subscribes to that conversation's message projection
 * (`ai.projection.attach` → `ai.projection.changed`), so there is no log plumbing here —
 * see the SCOPE GUARD in `@shared/ipc/schemas/traceConsole`.
 *
 * The projection is the only channel that carries an agent (pi) turn's reasoning and tool
 * calls: those arrive as whole `parts` snapshots, not as `ai.stream.chunk` deltas (the only
 * chunk such a turn emits is `message-metadata`). It is also the only channel that can be
 * subscribed before a turn starts — a stream attach on a topic with no live stream registers
 * no listener at all.
 *
 * Singleton semantics come from the registry entry (`lifecycle: 'singleton'`), so
 * `wm.open` reuses the live instance and pushes fresh initData through
 * `window.reused`, which the renderer watches to re-target without a remount.
 */
@Injectable('TraceConsoleService')
@ServicePhase(Phase.WhenReady)
@DependsOn(['WindowManager'])
export class TraceConsoleService extends BaseService {
  /** The console window currently tracking a conversation, if any. */
  private windowId: WindowId | null = null

  /**
   * Fired for every accepted progress update so other features (the desktop pet)
   * can mirror app activity without depending on the console window being open.
   */
  private readonly _onProgress = new Emitter<TraceConsoleProgressEvent>()
  public readonly onProgress: Event<TraceConsoleProgressEvent> = this._onProgress.event

  /**
   * Last update per progress id, for coalescing. A model download reports hundreds of
   * times a second and every hop is a cross-process send, so sub-1% updates that arrive
   * within a quarter second of the previous one are dropped here rather than in the window.
   */
  private readonly progressWatermarks = new Map<string, { at: number; fraction?: number; detail?: string }>()

  /**
   * Latest update per operation id, replayed into the window when it opens.
   *
   * Kept while the console is closed — that is the whole point: an operation that started
   * before the user opened the window should still have a row. Capped by operation count
   * (not by event count) so a hundred updates of one download cost one entry.
   */
  private readonly recentProgress = new Map<string, TraceConsoleProgressEvent>()

  private static readonly MAX_RECENT_PROGRESS = 100

  protected async onInit() {
    this.registerDisposable(this._onProgress)
    const wm = application.get('WindowManager')
    this.registerDisposable(
      wm.onWindowCreatedByType(WindowType.TraceConsole, ({ window }) => {
        window.on('closed', () => {
          if (this.windowId && !wm.getWindow(this.windowId)) {
            this.windowId = null
          }
        })
      })
    )
  }

  /**
   * Open the console for `target`, or focus the existing instance and re-target it.
   * Returns the window id so callers (and tests) can address the window.
   */
  public open(target: TraceConsoleTarget, senderId: WindowId | null = null): WindowId {
    const wm = application.get('WindowManager')

    const options: Partial<WindowOptions> = {
      title: target.title ? `轨迹 · ${target.title}` : '轨迹控制台',
      darkTheme: true,
      // The console is always dark. Omitted on macOS because an explicit value can
      // clobber the vibrancy-enabled default through the options merge path.
      ...(!isMac && { backgroundColor: '#0b0e14' })
    }

    const windowId = wm.open(WindowType.TraceConsole, { initData: this.buildInitData(target), options })
    this.windowId = windowId

    const win = wm.getWindow(windowId)
    if (win && !win.isDestroyed()) {
      // showMode: 'manual' — the registry deliberately keeps wm.open from showing, so
      // the renderer never presents a blank frame before initData lands.
      if (!win.isVisible()) win.show()
      win.focus()
    }

    logger.info('trace console opened', {
      windowId,
      topicId: target.topicId,
      traceId: target.traceId,
      senderId
    })

    return windowId
  }

  /** Close the console window. Safe to call when it is not open. */
  public close(): void {
    const windowId = this.windowId
    this.windowId = null
    this.progressWatermarks.clear()
    if (!windowId) return
    application.get('WindowManager').close(windowId)
  }

  /**
   * Whether a console window is attached right now.
   *
   * Producers use it to skip work they would only throw away: a closed console drops
   * every progress event, so a caller that would have to stream a subprocess to produce
   * them can stay on the cheap path instead.
   */
  /**
   * Live consumers of progress updates that are not the console window itself.
   *
   * Counting subscriptions is what lets a producer decide whether streaming is worth it.
   * The console being closed used to mean "nobody is watching", but the desktop pet
   * mirrors these rows into a window the user already has open, so a closed console is
   * no longer the same as an empty audience.
   */
  private progressSubscribers = 0

  /** Whether any consumer would see an update if one were reported right now. */
  public shouldStreamProgress(): boolean {
    return this.isOpen() || this.progressSubscribers > 0
  }

  /**
   * Track one live progress consumer and return its detach function.
   *
   * Producers ask `shouldStreamProgress()` before paying for a streamed subprocess, so the
   * count has to drop back to zero when the consumer goes away.
   */
  public subscribeProgress(listener: (event: TraceConsoleProgressEvent) => void): () => void {
    this.progressSubscribers += 1
    const subscription = this.onProgress(listener)
    let attached = true
    const detach = () => {
      if (!attached) return
      attached = false
      this.progressSubscribers = Math.max(0, this.progressSubscribers - 1)
      subscription.dispose()
    }
    this.registerDisposable({ dispose: detach })
    return detach
  }

  public isOpen(): boolean {
    if (!this.windowId) return false
    const win = application.get('WindowManager').getWindow(this.windowId)
    return Boolean(win && !win.isDestroyed())
  }

  /**
   * Push one download/install progress update to the console window.
   *
   * A no-op when the console is closed: producers call this unconditionally and must not
   * pay for formatting or IPC when nobody is watching. `start`/`done`/`error` always pass
   * the coalescer so a row can never be left mid-flight.
   */
  public reportProgress(event: TraceConsoleProgressEvent): void {
    // Coalesced BEFORE the window check: an update too small to be worth sending is also
    // not worth remembering. Without this the recording path would take every chunk of a
    // model download while the send path dropped most of them.
    if (!this.acceptUpdate(event)) return

    // Mirror to any feature that wants to reflect app activity (desktop pet).
    // Fired after coalescing but before the window check: the pet cares about
    // activity even when the console itself is closed.
    this._onProgress.fire(event)

    // Recorded before the window check too: the console is opened mid-operation far more
    // often than it is opened first, and the recorded state is what makes that case show
    // anything at all.
    this.rememberProgress(event)

    const windowId = this.windowId
    if (!windowId) return
    const win = application.get('WindowManager').getWindow(windowId)
    if (!win || win.isDestroyed()) return

    application.get('IpcApiService').send(windowId, 'trace_console.progress', event)
  }

  /**
   * Coalescing rule shared by both the send and the record path.
   *
   * A model download reports per chunk; forwarding all of them would flood the window and
   * churn the replay buffer. Sub-1% moves inside a quarter second are dropped, but a
   * changed `detail` always passes — a step-style producer (an install) moves its text
   * while the fraction stays put, and dropping those would freeze the row.
   */
  private acceptUpdate(event: TraceConsoleProgressEvent): boolean {
    const now = Date.now()
    const previous = this.progressWatermarks.get(event.id)
    if (event.phase === 'progress' && previous) {
      const moved = Math.abs((event.fraction ?? 0) - (previous.fraction ?? 0))
      const detailChanged = event.detail !== previous.detail
      if (!detailChanged && moved < 0.01 && now - previous.at < 250) return false
    }

    if (event.phase === 'done' || event.phase === 'error') this.progressWatermarks.delete(event.id)
    else this.progressWatermarks.set(event.id, { at: now, fraction: event.fraction, detail: event.detail })
    return true
  }

  /** Keep the newest update per operation, oldest operation evicted first. */
  private rememberProgress(event: TraceConsoleProgressEvent): void {
    this.recentProgress.delete(event.id)
    this.recentProgress.set(event.id, event)
    while (this.recentProgress.size > TraceConsoleService.MAX_RECENT_PROGRESS) {
      const oldest = this.recentProgress.keys().next().value
      if (oldest === undefined) break
      this.recentProgress.delete(oldest)
    }
  }

  /**
   * Pin the console above other windows. Unlike SubWindowService this does not treat
   * the caller as untrusted: the console is a normal user-owned window and pinning
   * only affects the caller's own window, verified by type.
   */
  public setPinned(senderId: WindowId | null, pinned: boolean): void {
    if (!senderId) return
    const wm = application.get('WindowManager')
    if (wm.getWindowType(senderId) !== WindowType.TraceConsole) return
    wm.behavior.setAlwaysOnTop(senderId, pinned)
  }

  private buildInitData(target: TraceConsoleTarget): TraceConsoleInitData {
    return {
      stableId: `${target.topicId}:${target.traceId ?? ''}`,
      topicId: target.topicId,
      traceId: target.traceId,
      title: target.title ?? null,
      openedAt: Date.now(),
      progress: [...this.recentProgress.values()]
    }
  }
}
