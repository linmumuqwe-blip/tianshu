import * as z from 'zod'

import type { CherryMessagePart } from '@shared/data/types/message'
import { TraceIdSchema } from '@shared/data/types/trace'
import type { TraceConsoleProgressEvent } from '@shared/types/traceConsole'

import { defineRoute } from '../define'

/**
 * Trace console IPC schemas.
 *
 * SCOPE GUARD — this domain owns the *floating log window* only, not the trace
 * debugging surface. The existing span-tree viewer keeps its own native channel
 * (`IpcChannel.TRACE_GET_DATA`, see `window.api.trace.getData`) and the right-panel
 * `trace` tab; nothing here replaces or migrates it.
 *
 * The console deliberately declares NO streaming event of its own: it attaches to
 * the conversation's message projection (`ai.projection.attach`) and consumes
 * `ai.projection.changed`, whose patches the main process already computes and
 * coalesces per subscription. Adding a second parallel event stream would duplicate
 * that coalescing/back-pressure logic and would drift from the message stream.
 *
 * The projection — not `ai.stream.chunk` — is what carries an agent (pi) turn's
 * reasoning and tool calls: such a turn publishes whole `parts` snapshots and emits
 * only `message-metadata` on the chunk channel.
 *
 * Per window.ts's SCOPE GUARD, opening a *named* window is a feature concern, so
 * these routes live here rather than in the `window` domain.
 */
export const traceConsoleRequestSchemas = {
  /**
   * Open (or focus) the console for one conversation.
   *
   * `traceId` is optional: the window renders from the live message projection, and
   * only uses the trace id to show which container trace it is following. Callers
   * should pass it when they have it so the header can name it.
   */
  'trace_console.open': defineRoute({
    input: z.object({
      topicId: z.string().min(1),
      traceId: TraceIdSchema.optional(),
      title: z.string().optional()
    }),
    output: z.void()
  }),

  /** Close the console window (no-op when it is not open). */
  'trace_console.close': defineRoute({ input: z.void(), output: z.void() }),

  /** Keep the console above other windows — a log pane the user parks on one side. */
  'trace_console.set_pin': defineRoute({
    input: z.object({ isPinned: z.boolean() }),
    output: z.void()
  }),

  /**
   * Backfill the log with the conversation's already-finished turns.
   *
   * The projection only ever holds the *live* overlay — saved history stays in its own
   * store — so a console opened after a turn finished used to start empty, which is
   * exactly the reasoning the user wanted to read. This route reads those stored parts
   * (reasoning, tool inputs, tool outputs) once on attach.
   */
  'trace_console.history': defineRoute({
    input: z.object({
      topicId: z.string().min(1),
      /** Cap on rows fed back; the console keeps at most 2000 regardless. */
      limit: z.number().int().min(1).max(1000).optional()
    }),
    output: z.object({
      entries: z.array(
        z.object({
          messageId: z.string(),
          role: z.string(),
          /** Epoch ms of the message, so backfilled rows keep their real order. */
          at: z.number(),
          parts: z.array(z.custom<CherryMessagePart>())
        })
      )
    })
  })
}

/**
 * The console's only event of its own: download/install progress.
 *
 * AI work still arrives through `ai.projection.changed`, but a model download or a tool
 * install is not part of a turn — it needs its own channel. Main pushes directed updates
 * to the console window (`IpcApiService.send`), coalesced by `TraceConsoleService`, and
 * the window folds them into the same log as progress rows.
 */
export type TraceConsoleEventSchemas = {
  'trace_console.progress': TraceConsoleProgressEvent
}
