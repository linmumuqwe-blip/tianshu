import * as z from 'zod'

import {
  LOCAL_MODEL_BUNDLE_IDS,
  LOCAL_MODEL_CAPABILITIES,
  LOCAL_MODEL_DOWNLOAD_RESULTS,
  LOCAL_MODEL_ERROR_CODES,
  LOCAL_MODEL_STATUS_HINT_CODES,
  LOCAL_MODEL_STATUSES
} from '@shared/data/presets/localModel'

import { defineRoute } from '../define'

/**
 * Local downloadable model IPC — drives the model cards in the Environment
 * Dependencies settings. Every lifecycle route is parameterized by the bundle `id`
 * and dispatches through the local-model facade, so shipping another model adds a catalog
 * entry, not a route. `local_model.list` is what makes the cards catalog-driven;
 * the acceleration capability route reports platform support. Main publishes live
 * status through Shared Cache; this schema only defines the command surface.
 */

/** Input shared by routes that target one installable bundle. */
const bundleInput = z.object({ id: z.enum(LOCAL_MODEL_BUNDLE_IDS) })

// ── Request: renderer→main calls (zod values, always parsed) ──
export const localModelRequestSchemas = {
  'local_model.get_acceleration_capability': defineRoute({
    input: z.void(),
    output: z.object({ supported: z.boolean() })
  }),
  // Everything installable, in catalog order. `capability` is what the cards render
  // their name/icon from, so a new bundle needs no component change.
  'local_model.list': defineRoute({
    input: z.void(),
    output: z.object({
      models: z.array(z.object({ id: z.enum(LOCAL_MODEL_BUNDLE_IDS), capability: z.enum(LOCAL_MODEL_CAPABILITIES) }))
    })
  }),
  // `errorCode` explains failures; `hintCode` explains complete model files with a
  // missing shared runtime without changing the download-ready status.
  'local_model.get_status': defineRoute({
    input: bundleInput,
    output: z.object({
      status: z.enum(LOCAL_MODEL_STATUSES),
      errorCode: z.enum(LOCAL_MODEL_ERROR_CODES).optional(),
      hintCode: z.enum(LOCAL_MODEL_STATUS_HINT_CODES).optional()
    })
  }),
  // All coalesced callers receive the same terminal result; only genuine failures reject.
  'local_model.download': defineRoute({
    input: bundleInput,
    output: z.object({ result: z.enum(LOCAL_MODEL_DOWNLOAD_RESULTS) })
  }),
  'local_model.cancel': defineRoute({ input: bundleInput, output: z.void() }),
  // `removed: false` means the model was kept because something still depends on it
  // (an embedding model still wired to a knowledge base); the weights are not deleted.
  'local_model.remove': defineRoute({ input: bundleInput, output: z.object({ removed: z.boolean() }) }),
  // llama-server binds a different port per mount, so the renderer asks main which
  // instance is running instead of assuming a fixed port.
  'local_model.monitor_targets': defineRoute({
    input: z.void(),
    output: z.object({
      targets: z.array(z.object({ pid: z.number(), port: z.number(), model: z.string().nullable() }))
    })
  }),
  'local_model.monitor_snapshot': defineRoute({
    input: z.object({ port: z.number() }),
    output: z.object({
      online: z.boolean(),
      target: z.object({ pid: z.number(), port: z.number(), model: z.string().nullable() }).nullable(),
      metricsSupported: z.boolean(),
      error: z.string().nullable(),
      now: z
        .object({
          gen: z.number().nullable(),
          prefill: z.number().nullable(),
          mtp: z.number().nullable(),
          ctxNow: z.number(),
          ctxTotal: z.number(),
          processing: z.number(),
          deferred: z.number(),
          tokTotal: z.number(),
          promptTotal: z.number(),
          pos0: z.number(),
          pos1: z.number(),
          cpu: z.number(),
          ramUsedGB: z.number(),
          ramTotalGB: z.number(),
          proc: z.object({ pid: z.number(), memMB: z.number() }).nullable(),
          params: z.record(z.string(), z.unknown()),
          gpu: z
            .object({
              index: z.number(),
              name: z.string(),
              memUsed: z.number(),
              memTotal: z.number(),
              util: z.number().nullable(),
              temp: z.number().nullable(),
              power: z.number().nullable(),
              pcieGen: z.string().nullable(),
              pcieWidth: z.string().nullable(),
              clkSm: z.number().nullable(),
              clkMem: z.number().nullable()
            })
            .nullable()
        })
        .nullable()
    })
  })
}
