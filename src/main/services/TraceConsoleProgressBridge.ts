import { application } from '@application'
import type { TraceConsoleProgressEvent } from '@shared/types/traceConsole'

/**
 * Report one download/install progress step to the trace console.
 *
 * Two reasons this is a function rather than a direct `application.get(...)` call at
 * every producer:
 *
 * - **Best-effort by contract.** The console is a diagnostic window the user opens on
 *   demand; a download must never fail (or slow down) because nobody is watching it.
 *   `reportProgress` already returns early when no window exists.
 * - **Unit-test safety.** Producers such as `BundleInstaller` run in tests without the
 *   service graph, where `application.get` throws. Swallowing that keeps the progress
 *   channel out of those tests' way instead of forcing every one of them to register a mock.
 */
export function reportTraceProgress(event: TraceConsoleProgressEvent): void {
  try {
    application.get('TraceConsoleService').reportProgress(event)
  } catch {
    // No service graph (tests) or no console service: progress is simply not recorded.
  }
}
