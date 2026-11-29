import { application } from '@application'
import { readTraceHistory } from '@main/services/traceConsoleHistory'
import type { traceConsoleRequestSchemas } from '@shared/ipc/schemas/traceConsole'
import type { IpcHandlersFor } from '@shared/ipc/types'

/**
 * Trace console handlers — thin delegates to TraceConsoleService, which owns the
 * window lifecycle. The renderer→main direction only ever asks to open, close, or
 * pin; the log content itself arrives over the existing `ai.projection.*` routes and
 * the `ai.projection.changed` event, so there is no content route here.
 */
export const traceConsoleHandlers: IpcHandlersFor<typeof traceConsoleRequestSchemas> = {
  'trace_console.open': async (payload, { senderId }) => {
    application.get('TraceConsoleService').open(payload, senderId)
  },
  'trace_console.close': async () => {
    application.get('TraceConsoleService').close()
  },
  'trace_console.set_pin': async ({ isPinned }, { senderId }) => {
    application.get('TraceConsoleService').setPinned(senderId, isPinned)
  },
  'trace_console.history': async ({ topicId, limit }) => ({ entries: await readTraceHistory(topicId, limit) })
}
