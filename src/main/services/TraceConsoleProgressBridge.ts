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

/**
 * Whether the console window is open right now.
 *
 * A closed console discards every event, so a producer that has to stream a subprocess
 * (parsing its output to build the events) checks this first and stays on the plain
 * buffered path when nobody is watching.
 */
export function isTraceConsoleOpen(): boolean {
  try {
    return application.get('TraceConsoleService').isOpen()
  } catch {
    // No service graph (tests) or no console service: nothing is being watched.
    return false
  }
}

/**
 * Whether a progress update would reach anybody right now.
 *
 * Same best-effort contract as {@link reportTraceProgress}, and the same two audiences:
 * the console window, or a mirror such as the desktop pet. Producers that have to stream
 * a subprocess to build their updates check this first and stay on the buffered path when
 * nobody is watching.
 */
export function shouldStreamProgress(): boolean {
  try {
    return application.get('TraceConsoleService').shouldStreamProgress()
  } catch {
    return false
  }
}

/** One mid-operation update: a step name, a measured fraction, or transfer counters. */
export type TraceProgressStep = Pick<
  TraceConsoleProgressEvent,
  'fraction' | 'receivedBytes' | 'totalBytes' | 'bytesPerSecond' | 'detail'
>

/** Handed to the operation so it can report the steps it goes through. */
export type TraceStepReporter = (step: TraceProgressStep) => void

/**
 * Report the start/end of a one-shot operation (an install, a backup, a translation).
 *
 * `run` also receives a reporter: a flow that can measure itself calls it with a
 * `fraction` (or transfer counters) to fill in the middle of the row, while one that
 * cannot simply ignores it and still gets an honest lifecycle row instead of nothing.
 * The original error is re-thrown so callers keep their own handling.
 */
export async function withTraceProgress<T>(
  base: Pick<TraceConsoleProgressEvent, 'id' | 'kind' | 'label'>,
  run: (report: TraceStepReporter) => Promise<T>
): Promise<T> {
  reportTraceProgress({ ...base, phase: 'start' })
  const report: TraceStepReporter = (step) => reportTraceProgress({ ...base, phase: 'progress', ...step })
  try {
    const result = await run(report)
    reportTraceProgress({ ...base, phase: 'done' })
    return result
  } catch (error) {
    reportTraceProgress({
      ...base,
      phase: 'error',
      detail: error instanceof Error ? error.message : String(error)
    })
    throw error
  }
}
