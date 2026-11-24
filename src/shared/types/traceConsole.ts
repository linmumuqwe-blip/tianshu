/**
 * Init data for the floating trace console window.
 *
 * Lives in `shared` because both sides need it: `TraceConsoleService` builds it and
 * the window renderer reads it back through `useWindowInitData`. Renderer code must
 * never import from `@main/*`, so the shape cannot be declared next to the service.
 */
export interface TraceConsoleInitData {
  /**
   * Conversation identity (`topicId:traceId`). The renderer resets its log when this
   * changes — the window is reused across conversations, and the init-data contract
   * forbids remounting the consumer with a React `key`.
   */
  stableId: string
  topicId: string
  traceId?: string
  /** Conversation title for the header; null when the caller had none. */
  title: string | null
  openedAt: number
  /**
   * Latest progress update per operation, newest last.
   *
   * A download usually starts before the console is opened, and the console only listens
   * from the moment it exists. Handing over the last known state of each operation means
   * the window opens onto what is actually happening instead of an empty log.
   */
  progress?: TraceConsoleProgressEvent[]
}

/** What a progress row is about. `task` covers long jobs that are neither a download nor an install. */
export type TraceConsoleProgressKind = 'download' | 'install' | 'task'

/** Lifecycle of one progress row. */
export type TraceConsoleProgressPhase = 'start' | 'progress' | 'done' | 'error'

/**
 * One download/install progress update pushed to the console.
 *
 * These are not AI-turn events: a model download or a tool install runs on its own
 * schedule, so the console folds them into the same log — it then answers "what is the
 * app doing right now" without the user watching another panel.
 *
 * `label` is shown verbatim (a bundle id, a tool name, a version) so this payload stays
 * locale-free; the renderer adds only numbers and symbols around it.
 */
export interface TraceConsoleProgressEvent {
  /** Groups the start/progress/done updates of one operation; the row id derives from it. */
  id: string
  kind: TraceConsoleProgressKind
  label: string
  phase: TraceConsoleProgressPhase
  /** 0–1, when the producer knows the total size. */
  fraction?: number
  receivedBytes?: number
  totalBytes?: number
  bytesPerSecond?: number
  /** Failure text, or a phase note such as `verifying`. */
  detail?: string
}
