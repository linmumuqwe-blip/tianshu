/**
 * Built-in balance endpoints for providers already configured under
 * Settings → Model Providers.
 *
 * Unlike `petWallet.ts` (which stores its own hand-written sources and their own
 * keys), these entries reuse the key the user already configured for that
 * provider — see `src/main/services/desktopPet/petProviderBalance.ts`. Nothing
 * here holds a secret; a spec is only "where to ask and how to read the answer".
 *
 * `unavailable` marks a vendor that used to expose a balance API and no longer
 * does. The UI shows a console link instead of a number, so it never pretends to
 * know a balance it cannot read.
 */

import type { PetWalletHeader, PetWalletMethod, PetWalletUnit } from './petWallet'

export interface ProviderBalanceSpec {
  /** Provider id in `packages/provider-registry` / the `user_provider` row. */
  providerId: string
  method: PetWalletMethod
  url: string
  headers: PetWalletHeader[]
  /** Dotted path to the remaining balance inside the JSON response. */
  valuePath: string
  /** Optional dotted path subtracted from `valuePath` (spent credits, etc.). */
  subtractPath: string
  currency: string
  unit: PetWalletUnit
  /** Where the user tops up / checks the account by hand. */
  consoleUrl: string
  /** Set when the vendor stopped offering a balance API. */
  unavailable?: boolean
}

const BEARER: PetWalletHeader[] = [{ name: 'Authorization', value: 'Bearer {{key}}' }]

export const PROVIDER_BALANCE_SPECS: readonly ProviderBalanceSpec[] = [
  {
    providerId: 'deepseek',
    method: 'GET',
    url: 'https://api.deepseek.com/user/balance',
    headers: BEARER,
    valuePath: 'balance_infos.0.total_balance',
    subtractPath: '',
    currency: 'CNY',
    unit: 'amount',
    consoleUrl: 'https://platform.deepseek.com/top_up'
  },
  {
    providerId: 'moonshot',
    method: 'GET',
    url: 'https://api.moonshot.cn/v1/users/me/balance',
    headers: BEARER,
    valuePath: 'data.available_balance',
    subtractPath: '',
    currency: 'CNY',
    unit: 'amount',
    consoleUrl: 'https://platform.moonshot.cn/console/info'
  },
  {
    providerId: 'moonshot-global',
    method: 'GET',
    url: 'https://api.moonshot.ai/v1/users/me/balance',
    headers: BEARER,
    valuePath: 'data.available_balance',
    subtractPath: '',
    currency: 'USD',
    unit: 'amount',
    consoleUrl: 'https://platform.moonshot.ai/console/info'
  },
  {
    providerId: 'zhipu',
    method: 'GET',
    url: 'https://open.bigmodel.cn/api/biz/account/query-customer-account-report',
    headers: BEARER,
    valuePath: 'data.availableBalance',
    subtractPath: '',
    currency: 'CNY',
    unit: 'amount',
    consoleUrl: 'https://open.bigmodel.cn/finance/pay'
  },
  {
    providerId: 'zai',
    method: 'GET',
    url: 'https://api.z.ai/api/biz/account/query-customer-account-report',
    headers: BEARER,
    valuePath: 'data.availableBalance',
    subtractPath: '',
    currency: 'USD',
    unit: 'amount',
    consoleUrl: 'https://z.ai/manage-apikey/billing'
  },
  {
    // Requires a Management Key; a regular model key answers 403.
    providerId: 'openrouter',
    method: 'GET',
    url: 'https://openrouter.ai/api/v1/credits',
    headers: BEARER,
    valuePath: 'data.total_credits',
    subtractPath: 'data.total_usage',
    currency: 'USD',
    unit: 'amount',
    consoleUrl: 'https://openrouter.ai/settings/credits'
  },
  {
    // `/v1/user/info` was retired on 2026-08-14 and no replacement exists yet.
    providerId: 'silicon',
    method: 'GET',
    url: 'https://api.siliconflow.cn/v1/user/info',
    headers: BEARER,
    valuePath: 'data.totalBalance',
    subtractPath: '',
    currency: 'CNY',
    unit: 'amount',
    consoleUrl: 'https://cloud.siliconflow.cn/account/charge',
    unavailable: true
  }
]

export function findProviderBalanceSpec(providerId: string): ProviderBalanceSpec | undefined {
  return PROVIDER_BALANCE_SPECS.find((spec) => spec.providerId === providerId)
}

export function isProviderBalanceSupported(providerId: string): boolean {
  const spec = findProviderBalanceSpec(providerId)
  return Boolean(spec && !spec.unavailable)
}
