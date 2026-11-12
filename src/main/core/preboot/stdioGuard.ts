/**
 * A main-process `console.*` write must never take the app down.
 *
 * When the app outlives the thing that started it — a build script, a CI wrapper, a debugger
 * session, or a launcher whose shell exited — the inherited stdout/stderr pipe is gone. The next
 * write raises `EPIPE`, Node emits it as an unhandled `'error'` on the stream, and Electron shows
 * its "A JavaScript error occurred in the main process" dialog. Bundled SDKs log through
 * `console` on their own schedule (Claude's `standardizePrompt` warns on each turn), so the
 * dialog can come back forever while the app is otherwise perfectly healthy.
 *
 * Console output is diagnostics, never control flow. A broken console therefore costs a log
 * line, not the session — including for errors other than `EPIPE` (a full disk, `EIO`). This
 * module runs before logging is ready, so it cannot route the report through `loggerService`;
 * it writes one guarded line to the opposite console stream instead.
 */

export interface StdioGuardOptions {
  /** Test seam. Defaults to writing one guarded line to the opposite console stream. */
  onError?: (stream: NodeJS.WritableStream, error: NodeJS.ErrnoException) => void
}

export function guardBrokenStdio(
  streams: NodeJS.WritableStream[] = [process.stdout, process.stderr],
  options: StdioGuardOptions = {}
): void {
  const report = options.onError ?? reportToOtherStream
  for (const stream of streams) {
    stream.on('error', (error: NodeJS.ErrnoException) => {
      if (error?.code === 'EPIPE') return
      // A synchronous `throw` here would be an uncaught exception: `'error'` fires from an I/O
      // callback, outside any promise chain, so nothing upstream could catch it.
      report(stream, error)
    })
  }
}

function reportToOtherStream(stream: NodeJS.WritableStream, error: NodeJS.ErrnoException): void {
  const target = stream === process.stdout ? process.stderr : process.stdout
  try {
    target.write(`[stdio] console stream error (${error?.code ?? 'unknown'}): ${error?.message ?? ''}\n`)
  } catch {
    // Both console streams are gone; there is nothing left to report to.
  }
}
