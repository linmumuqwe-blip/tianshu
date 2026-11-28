import * as z from 'zod'

import type { TraceConsoleProgressEvent } from '@shared/types/traceConsole'

import { defineRoute } from '../define'

/** Template a wallet source was created from; `custom` means fully hand-written. */
export const petWalletPresetIdSchema = z.enum(['moonshot', 'deepseek', 'openrouter', 'custom'])

export const petWalletMethodSchema = z.enum(['GET', 'POST'])

export const petWalletUnitSchema = z.enum(['amount', 'token'])

/** Why a refresh produced no balance. Translated in the renderer (`pet.wallet.error.*`). */
export const petWalletErrorCodeSchema = z.enum(['no_key', 'network', 'http', 'path', 'value', 'unknown'])

/**
 * Outcome of the last refresh. A tagged union rather than nullable fields, so the
 * renderer cannot read `value` without first proving `ok`.
 */
export const petWalletBalanceSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.number(), at: z.number() }),
  z.object({
    ok: z.literal(false),
    code: petWalletErrorCodeSchema,
    status: z.number().int().optional(),
    detail: z.string().optional(),
    at: z.number()
  })
])

/** A source as the UI sees it: configuration plus the last balance, never the key. */
export const petWalletSourceSchema = z.object({
  id: z.string(),
  preset: petWalletPresetIdSchema,
  name: z.string(),
  method: petWalletMethodSchema,
  url: z.string(),
  headers: z.array(z.object({ name: z.string(), value: z.string() })),
  valuePath: z.string(),
  subtractPath: z.string(),
  currency: z.string(),
  unit: petWalletUnitSchema,
  hasKey: z.boolean(),
  last: petWalletBalanceSchema.nullable()
})

/**
 * Save payload. An absent or blank `apiKey` keeps the stored key: the form never
 * carries the secret back to the renderer, so editing a name must not wipe it.
 */
export const petWalletSourceInputSchema = z.object({
  id: z.string().max(64).optional(),
  preset: petWalletPresetIdSchema,
  name: z.string().trim().min(1).max(64),
  method: petWalletMethodSchema,
  url: z.string().trim().min(1).max(2048),
  headers: z.array(z.object({ name: z.string().trim().max(128), value: z.string().max(2048) })).max(20),
  valuePath: z.string().trim().max(256),
  subtractPath: z.string().trim().max(256),
  currency: z.string().trim().min(1).max(8),
  unit: petWalletUnitSchema,
  apiKey: z.string().max(4096).optional(),
  clearKey: z.boolean().optional()
})

export type PetWalletPresetId = z.infer<typeof petWalletPresetIdSchema>
export type PetWalletMethod = z.infer<typeof petWalletMethodSchema>
export type PetWalletUnit = z.infer<typeof petWalletUnitSchema>
export type PetWalletBalance = z.infer<typeof petWalletBalanceSchema>
export type PetWalletSourceView = z.infer<typeof petWalletSourceSchema>
export type PetWalletSourceInput = z.infer<typeof petWalletSourceInputSchema>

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
  // Autonomous movement: the renderer decides when the pet should move, the service
  // owns the window so the gait can be animated without a second clock in the renderer.
  'desktop_pet.wander': defineRoute({ input: z.void(), output: z.void() }),
  'desktop_pet.walk_to': defineRoute({
    input: z.object({ x: z.number(), y: z.number() }),
    output: z.void()
  }),
  // Falling asleep mid-stroll used to leave the window sliding on: a sleeping pet must
  // be planted where it is.
  'desktop_pet.stop_walk': defineRoute({ input: z.void(), output: z.void() }),
  // Interactive behaviour the renderer asks for once it decides the moment is right:
  // both are resolved in the main process because only it knows where the cursor and
  // the screen edges are.
  'desktop_pet.chase_cursor': defineRoute({ input: z.void(), output: z.void() }),
  'desktop_pet.dash_to_edge': defineRoute({ input: z.void(), output: z.void() }),
  // Glue the pet to a screen corner; `none` is a no-op so the window stays put.
  'desktop_pet.snap_corner': defineRoute({
    input: z.object({
      corner: z.enum(['none', 'top_left', 'top_right', 'bottom_left', 'bottom_right'])
    }),
    output: z.void()
  }),
  // Menu item "back to the starting spot": undoes a drag that parked the pet off
  // screen or in a corner the user cannot reach.
  'desktop_pet.reset_position': defineRoute({ input: z.void(), output: z.void() }),
  // A pet-originated toast. Routed through the service because it decides whether the
  // app currently has focus and must therefore stay quiet.
  'desktop_pet.notify': defineRoute({
    input: z.object({
      type: z.enum(['success', 'error', 'info']),
      title: z.string().max(80),
      message: z.string().max(2000)
    }),
    output: z.void()
  }),
  // Current weather for the city the pet was told to care about. An empty city means
  // "wherever this machine is", resolved from the public IP. Fetched in the main
  // process so the pet window does not need network access of its own.
  'desktop_pet.weather': defineRoute({
    input: z.object({ city: z.string().trim().max(64) }),
    output: z.object({
      city: z.string(),
      temperature: z.number(),
      condition: z.enum(['clear', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'thunder']),
      code: z.number().int(),
      fetchedAt: z.number()
    })
  }),
  // Wallet balances. The sources and their encrypted keys live in the main process
  // (src/main/services/desktopPet/petWallet.ts); the renderer only ever sees the
  // last known balance and whether a key is configured, never the key itself.
  'desktop_pet.wallet_list': defineRoute({
    input: z.void(),
    output: z.object({ sources: z.array(petWalletSourceSchema) })
  }),
  'desktop_pet.wallet_save': defineRoute({
    input: petWalletSourceInputSchema,
    output: z.object({ source: petWalletSourceSchema })
  }),
  'desktop_pet.wallet_delete': defineRoute({
    input: z.object({ id: z.string().max(64) }),
    output: z.void()
  }),
  'desktop_pet.wallet_refresh': defineRoute({
    input: z.object({ id: z.string().max(64) }),
    output: z.object({ source: petWalletSourceSchema })
  }),
  'desktop_pet.wallet_refresh_all': defineRoute({
    input: z.void(),
    output: z.object({ sources: z.array(petWalletSourceSchema) })
  }),
  // Menu item "reload": rebuild the pet window from scratch. Bound scene state
  // (clip cache, speech queue, weather cache) is dropped with it, which is what a
  // user expects from a reload after editing the artwork pack or preferences.
  'desktop_pet.reload': defineRoute({ input: z.void(), output: z.void() }),
  // Edge 在线语音：一句台词换一段 mp3（base64）。必须走主进程——服务端校验 Origin，
  // 渲染进程的 WebSocket 会被固定成 `file://` 而遭拒。
  'desktop_pet.speak_edge': defineRoute({
    input: z.strictObject({ text: z.string().min(1), voice: z.string() }),
    output: z.object({ audio: z.string() })
  }),
  /** 「吃白饭」：把宠物窗口拉成底部横条舞台 / 收场还原。 */
  'desktop_pet.baifan_begin': defineRoute({
    input: z.void(),
    output: z.void()
  }),
  'desktop_pet.baifan_end': defineRoute({
    input: z.object({ score: z.number().int().min(0).max(999) }),
    output: z.void()
  })
}

// Directed events pushed from the service to the pet window.
export type DesktopPetEventSchemas = {
  'desktop_pet.fullscreen_changed': { fullscreen: boolean }
  'desktop_pet.trace_progress': TraceConsoleProgressEvent
  // Busy/idle edges of the app's own model calls and agent turns. Downloads and
  // installs arrive through trace_progress instead.
  'desktop_pet.ai_activity': { active: boolean }
  // Walking edges, so the sprite can switch to its gait and face the right way.
  'desktop_pet.walk_state': { walking: boolean; dir: 'left' | 'right' }
  // The cursor entered or left the pet's personal space; drives hide and seek.
  'desktop_pet.cursor_near': { near: boolean }
  // A hard throw, so the pet can act dizzy once it lands.
  'desktop_pet.thrown': { speed: number }
}
