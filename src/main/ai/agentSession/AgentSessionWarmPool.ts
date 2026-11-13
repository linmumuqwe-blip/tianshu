/**
 * Tracks which windows hold a session's runtime connection warm, and parks that connection once the
 * last holder releases. Bookkeeping only: priming, idle release and warm-query parking stay with the
 * owning service and arrive as callbacks.
 */
export class AgentSessionWarmPool {
  private readonly holders = new Map<string, Set<Electron.WebContents>>()
  private readonly senders = new Map<Electron.WebContents, { sessionIds: Set<string>; dispose: () => void }>()
  private readonly pendingTeardowns = new Map<string, NodeJS.Timeout>()

  constructor(
    private readonly deps: {
      /** Opens (or re-publishes) the warm connection for a session. */
      primeConnection: (sessionId: string) => Promise<void>
      /** Releases the connection when it is no longer held and still idle. */
      releaseIdleConnection: (sessionId: string) => void
      /** Parks the runtime warm-query entry so teardown does not leak a primed subprocess. */
      closeWarmQuery: (sessionId: string) => void
      /** Grace window between the last release and teardown. */
      releaseDelayMs: number
    }
  ) {}

  /**
   * Acquire a lease for a window displaying this session. The first holder primes the connection;
   * later holders re-prime so the slash-command catalog is republished for windows that mount after
   * the initial publish. An unmanaged sender (no WebContents) cannot be tracked as a holder — it
   * still primes, and the idle TTL reaps the connection if nothing else holds it.
   */
  acquire(sessionId: string, sender: Electron.WebContents | undefined): void {
    const pendingTeardown = this.pendingTeardowns.get(sessionId)
    if (pendingTeardown) {
      clearTimeout(pendingTeardown)
      this.pendingTeardowns.delete(sessionId)
    }
    if (sender && !sender.isDestroyed()) {
      let holders = this.holders.get(sessionId)
      if (!holders) {
        holders = new Set()
        this.holders.set(sessionId, holders)
      }
      holders.add(sender)
      this.trackSender(sessionId, sender)
    }
    // A canceled pending teardown means the backend is still warm and its catalog cache intact —
    // skip the redundant re-prime.
    if (!pendingTeardown) {
      void this.deps.primeConnection(sessionId)
    }
  }

  /**
   * Release one window's lease. Teardown starts only when no window holds the session anymore, and
   * then only after {@link releaseDelayMs} with no re-acquire.
   */
  release(sessionId: string, sender: Electron.WebContents | undefined): void {
    if (sender) {
      const record = this.senders.get(sender)
      if (record) {
        record.sessionIds.delete(sessionId)
        if (record.sessionIds.size === 0) {
          this.senders.delete(sender)
          record.dispose()
        }
      }
      this.dropHolder(sessionId, sender)
      return
    }
    // Unmanaged sender: it was never tracked as a holder, so only tear down when no managed
    // window holds the session either.
    if (!this.holders.has(sessionId)) this.scheduleTeardown(sessionId)
  }

  dispose(): void {
    for (const timer of this.pendingTeardowns.values()) clearTimeout(timer)
    this.pendingTeardowns.clear()
    for (const record of this.senders.values()) record.dispose()
    this.senders.clear()
    this.holders.clear()
  }

  private trackSender(sessionId: string, sender: Electron.WebContents): void {
    let record = this.senders.get(sender)
    if (!record) {
      const onDestroyed = () => this.releaseForSender(sender)
      sender.once('destroyed', onDestroyed)
      record = { sessionIds: new Set(), dispose: () => sender.removeListener('destroyed', onDestroyed) }
      this.senders.set(sender, record)
    }
    record.sessionIds.add(sessionId)
  }

  private releaseForSender(sender: Electron.WebContents): void {
    const record = this.senders.get(sender)
    if (!record) return
    this.senders.delete(sender)
    record.dispose()
    for (const sessionId of record.sessionIds) {
      this.dropHolder(sessionId, sender)
    }
  }

  private dropHolder(sessionId: string, sender: Electron.WebContents): void {
    const holders = this.holders.get(sessionId)
    // Unknown holder (double release, or release without acquire): leave teardown to the idle TTL
    // rather than guessing another window's state.
    if (!holders?.delete(sender)) return
    if (holders.size > 0) return
    this.holders.delete(sessionId)
    this.scheduleTeardown(sessionId)
  }

  private scheduleTeardown(sessionId: string): void {
    const existing = this.pendingTeardowns.get(sessionId)
    if (existing) clearTimeout(existing)
    const timer = setTimeout(() => {
      this.pendingTeardowns.delete(sessionId)
      // Prewarm opens a real runtime connection, so releasing the warm-query park alone would
      // leak the primed subprocess until the idle TTL.
      this.deps.closeWarmQuery(sessionId)
      this.deps.releaseIdleConnection(sessionId)
    }, this.deps.releaseDelayMs)
    timer.unref()
    this.pendingTeardowns.set(sessionId, timer)
  }
}
