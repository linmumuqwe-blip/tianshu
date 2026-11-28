import { getProviderBalance, listProviderBalances } from '@main/services/desktopPet/petProviderBalance'
import { setProviderLogo } from '@main/services/entityLogo'
import type { providerRequestSchemas } from '@shared/ipc/schemas/provider'
import type { IpcHandlersFor } from '@shared/ipc/types'

/**
 * Provider imperative command handlers. Thin adapter: `provider.set_logo`
 * delegates the create→bind→compensate orchestration to `setProviderLogo`, and
 * the balance routes delegate to the shared provider-balance reader, which
 * reuses the key already configured for that provider.
 */
export const providerHandlers: IpcHandlersFor<typeof providerRequestSchemas> = {
  'provider.set_logo': ({ providerId, image }) => setProviderLogo(providerId, image),
  'provider.balance_get': ({ providerId, refresh }) => getProviderBalance(providerId, { refresh }),
  'provider.balance_list': (input) => listProviderBalances({ refresh: input?.refresh }).then((entries) => ({ entries }))
}
