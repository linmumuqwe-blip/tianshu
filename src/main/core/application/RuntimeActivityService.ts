import { application } from '@application'
import { BaseService, DependsOn, type Disposable, Emitter, Injectable, Phase, ServicePhase } from '@main/core/lifecycle'

/** Reported when the number of live holds crosses zero in either direction. */
export interface RuntimeActivityChange {
  /** True when the first hold was taken, false when the last one was released. */
  active: boolean
  /** Reason of the hold that flipped the state; empty when nothing is running. */
  reason: string
}

@Injectable('RuntimeActivityService')
@ServicePhase(Phase.WhenReady)
@DependsOn(['PowerService'])
export class RuntimeActivityService extends BaseService {
  private readonly activities = new Map<symbol, Disposable>()
  private readonly _onActivityChanged = new Emitter<RuntimeActivityChange>()
  /** Suppresses the per-hold transition event while {@link onStop} drains everything. */
  private stopping = false

  /**
   * Busy/idle transitions of everything that holds the runtime awake (model calls,
   * agent turns, long jobs). Consumers that only need "is something running" should
   * keep using {@link hasActiveTasks}; this event exists for ambient UI such as the
   * desktop pet, which needs to know when work starts, not just that it is happening.
   */
  readonly onActivityChanged = this._onActivityChanged.event

  begin(reason: string): Disposable {
    const token = Symbol(reason)
    const sleepHold = application.get('PowerService').preventSleep(reason)
    this.activities.set(token, sleepHold)
    if (this.activities.size === 1) this._onActivityChanged.fire({ active: true, reason })
    return {
      dispose: () => {
        if (!this.activities.delete(token)) return
        sleepHold.dispose()
        if (this.activities.size === 0 && !this.stopping) this._onActivityChanged.fire({ active: false, reason })
      }
    }
  }

  hasActiveTasks(): boolean {
    return this.activities.size > 0
  }

  protected onStop(): void {
    const wasActive = this.activities.size > 0
    this.stopping = true
    for (const hold of this.activities.values()) hold.dispose()
    this.activities.clear()
    this.stopping = false
    if (wasActive) this._onActivityChanged.fire({ active: false, reason: '' })
    this._onActivityChanged.dispose()
  }
}
