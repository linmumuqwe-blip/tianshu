import * as z from 'zod'

import { defineRoute } from '../define'
import { petWalletBalanceSchema, petWalletUnitSchema } from './desktopPet'
import { LogoImageIntentSchema } from './entityImage'

/**
 * Provider imperative IPC commands. `provider.set_logo` sends business intent +
 * raw bytes (a logo edit can't go through DataApi, which carries no bytes); the
 * main handler delegates to `setProviderLogo`, which creates the `file_entry`,
 * binds it via the provider's `file_ref` slot, and compensates on failure.
 */
export const providerRequestSchemas = {
  'provider.set_logo': defineRoute({
    input: z.strictObject({ providerId: z.string().min(1), image: LogoImageIntentSchema }),
    output: z.void()
  }),
  /**
   * Balance of the account behind one provider's configured API key.
   *
   * `supported: false` means this vendor exposes no balance API we can call with
   * a model key (either it never did, or it retired the endpoint — `unavailable`
   * distinguishes the latter). The UI then shows the console link instead.
   */
  'provider.balance_get': defineRoute({
    input: z.strictObject({ providerId: z.string().min(1), refresh: z.boolean().optional() }),
    output: z.object({
      supported: z.boolean(),
      unavailable: z.boolean(),
      consoleUrl: z.string(),
      currency: z.string(),
      unit: petWalletUnitSchema,
      balance: petWalletBalanceSchema.nullable()
    })
  }),
  /** Same lookup for every enabled provider that has a usable key; one failure never aborts the rest. */
  'provider.balance_list': defineRoute({
    input: z.strictObject({ refresh: z.boolean().optional() }).optional(),
    output: z.object({
      entries: z.array(
        z.object({
          providerId: z.string(),
          providerName: z.string(),
          supported: z.boolean(),
          unavailable: z.boolean(),
          consoleUrl: z.string(),
          currency: z.string(),
          unit: petWalletUnitSchema,
          balance: petWalletBalanceSchema.nullable()
        })
      )
    })
  })
}
