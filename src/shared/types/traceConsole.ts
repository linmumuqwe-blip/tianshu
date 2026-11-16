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
}
