import { net } from 'electron'

import { PET_WALLET_KEY_TOKEN } from '@shared/data/presets/petWallet'
import type { PetWalletHeader, PetWalletMethod } from '@shared/data/presets/petWallet'
import type { PetWalletBalance } from '@shared/ipc/schemas/desktopPet'

const FETCH_TIMEOUT_MS = 10_000
/** Balances are tiny; anything larger is not a balance document. */
const MAX_RESPONSE_CHARS = 512 * 1024

/** Everything needed to ask one endpoint for a number. */
export interface BalanceEndpoint {
  method: PetWalletMethod
  url: string
  headers: PetWalletHeader[]
  valuePath: string
  subtractPath: string
}

/**
 * Ask `endpoint` for a balance and read it out of the JSON answer.
 *
 * `key` is substituted for `{{key}}` in the configured headers; a null key means
 * the caller has no credential yet, which is reported as `no_key` rather than as
 * a network failure. The error codes are shared with the wallet UI, so both the
 * hand-written wallet sources and the built-in provider endpoints fail alike.
 */
export async function fetchBalanceAt(endpoint: BalanceEndpoint, key: string | null): Promise<PetWalletBalance> {
  const at = Date.now()
  if (!key) return { ok: false, code: 'no_key', at }

  const headers: Record<string, string> = {}
  for (const header of endpoint.headers) {
    if (!header.name) continue
    headers[header.name] = header.value.replaceAll(PET_WALLET_KEY_TOKEN, key)
  }

  let response: Response
  try {
    response = await net.fetch(endpoint.url, {
      method: endpoint.method,
      headers,
      body: endpoint.method === 'POST' ? '{}' : undefined,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })
  } catch (error) {
    return { ok: false, code: 'network', detail: describe(error), at }
  }

  if (!response.ok) {
    const body = await readBody(response)
    return {
      ok: false,
      code: 'http',
      status: response.status,
      detail: body.slice(0, 200) || response.statusText,
      at
    }
  }

  const text = await readBody(response)
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch (error) {
    return { ok: false, code: 'unknown', detail: describe(error), at }
  }

  const value = toNumber(readDottedPath(document, endpoint.valuePath))
  if (value === null) {
    // Name the fields the answer actually carries, so a wrong path can be fixed
    // from the tooltip instead of guessing at the vendor's JSON shape. Symbols
    // only: this string is shown verbatim in every locale.
    return { ok: false, code: 'path', detail: `${endpoint.valuePath} → [${topLevelKeys(document).join(', ')}]`, at }
  }
  const subtract = endpoint.subtractPath ? toNumber(readDottedPath(document, endpoint.subtractPath)) : null
  const total = value - (subtract ?? 0)
  if (!Number.isFinite(total)) return { ok: false, code: 'value', at }
  return { ok: true, value: total, at }
}

async function readBody(response: Response): Promise<string> {
  try {
    const text = await response.text()
    return text.length > MAX_RESPONSE_CHARS ? text.slice(0, MAX_RESPONSE_CHARS) : text
  } catch {
    return ''
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 200)
  return String(error).slice(0, 200)
}

/** Up to eight field names of an object answer; empty for arrays and scalars. */
function topLevelKeys(document: unknown): string[] {
  if (document === null || typeof document !== 'object' || Array.isArray(document)) return []
  return Object.keys(document as Record<string, unknown>).slice(0, 8)
}

/**
 * Read `a.b.0.c` out of a JSON document. Array indices are numeric segments;
 * anything else is an object key. Returns `undefined` when a segment is missing.
 */
export function readDottedPath(document: unknown, dottedPath: string): unknown {
  const segments = dottedPath
    .split('.')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
  let cursor: unknown = document
  for (const segment of segments) {
    if (cursor === null || typeof cursor !== 'object') return undefined
    cursor = (cursor as Record<string, unknown>)[segment]
  }
  return cursor
}

/** Accepts numbers and numeric strings; anything else is "not a balance". */
export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}
