import type { TraceConsoleProgressEvent } from '@shared/types/traceConsole'
import * as z from 'zod'

import { defineRoute } from '../define'

/**
 * Desktop pet IPC schemas. Commands are thin delegates to DesktopPetService
 * (window lifecycle + fullscreen behavior) and stay independent of WindowManager
 * primitives, mirroring the quickAssistant domain.
 */
export const desktopPetRequestSchemas = {
  'desktop_pet.show': defineRoute({ input: z.void(), output: z.void() }),
  'desktop_pet.hide': defineRoute({ input: z.void(), output: z.void() }),
  'desktop_pet.toggle': defineRoute({ input: z.void(), output: z.void() }),
  'desktop_pet.close': defineRoute({ input: z.void(), output: z.void() }),
  'desktop_pet.set_opacity': defineRoute({ input: z.object({ opacity: z.number() }), output: z.void() }),
  'desktop_pet.set_scale': defineRoute({ input: z.object({ scale: z.number() }), output: z.void() }),
  // The renderer keeps the window interactive while a chat bubble or menu is open.
  'desktop_pet.set_input_lock': defineRoute({ input: z.object({ locked: z.boolean() }), output: z.void() }),
  // Sprite alpha mask: one byte per cell, row-major, base64-encoded.
  'desktop_pet.set_hit_mask': defineRoute({
    input: z.object({ cols: z.number().int().positive(), rows: z.number().int().positive(), cells: z.string() }),
    output: z.void()
  }),
  'desktop_pet.drag_start': defineRoute({
    input: z.object({ screenX: z.number(), screenY: z.number() }),
    output: z.void()
  }),
  'desktop_pet.drag_move': defineRoute({
    input: z.object({ screenX: z.number(), screenY: z.number() }),
    output: z.void()
  }),
  'desktop_pet.drag_end': defineRoute({ input: z.void(), output: z.void() }),
  'desktop_pet.open_main_window': defineRoute({ input: z.void(), output: z.void() }),
  // Current weather for the city the pet was told to care about. Fetched in the main
  // process so the pet window does not need network access of its own.
  'desktop_pet.weather': defineRoute({
    input: z.object({ city: z.string().trim().min(1).max(64) }),
    output: z.object({
      city: z.string(),
      temperature: z.number(),
      condition: z.enum(['clear', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'thunder']),
      code: z.number().int(),
      fetchedAt: z.number()
    })
  })
}

// Directed events pushed from the service to the pet window.
export type DesktopPetEventSchemas = {
  'desktop_pet.fullscreen_changed': { fullscreen: boolean }
  'desktop_pet.trace_progress': TraceConsoleProgressEvent
}
