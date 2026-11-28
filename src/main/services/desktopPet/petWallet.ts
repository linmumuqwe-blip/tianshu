import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { net, safeStorage } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import { atomicWriteFile } from '@main/utils/file'
import { PET_WALLET_KEY_TOKEN } from '@shared/data/presets/petWallet'
import type {
  PetWalletBalance,
  PetWalletMethod,
  PetWalletPresetId,
  PetWalletSourceInput,
  PetWalletSourceView,
  PetWalletUnit
} from '@shared/ipc/schemas/desktopPet'
import { AbsoluteFilePathSchema } from '@shared/types/file'

const logger = loggerService.withContext('PetWallet')

const FETCH_TIMEOUT_MS = 10_000
/** Balances are tiny; anything larger is not a balance document. */
const MAX_RESPONSE_CHARS = 512 * 1024
const BALANCE_TTL_MS = 5 * 60_000

/** Persisted shape: configuration plus the ciphertext of the source's own API key. */
interface StoredWalletSource {
  id: string
  preset: PetWalletPresetId
  name: string
  method: PetWalletMethod
  url: string
  headers: { name: string; value: string }[]
  valuePath: string
  subtractPath: string
  currency: string
  unit: PetWalletUnit
  keyCipher: string | null
}

interface WalletFile {
  version: 1
  sources: StoredWalletSource[]
}

/**
 * Balance sources for the desktop pet wallet.
 *
 * Deliberately a standalone JSON file rather than a `DataApi` table: the app is a
 * fork tracking an upstream rebase, and a new table would mean a new migration
 * number colliding with upstream's on every sync. The file also keeps every
 * source's API key out of the shared database.
 *
 * Keys are encrypted with Electron `safeStorage` and stored **per source** — the
 * wallet never reads the keys under Settings → Model Providers, so a build passed
 * to someone else cannot leak the owner's provider credentials.
 */
export class PetWalletStore {
  private readonly filePath: string
  /** Last balance per source. Memory-only: a stale number must not survive a restart. */
  private readonly lastBalances = new Map<string, PetWalletBalance>()
  private cache: StoredWalletSource[] | null = null

  constructor(userDataDirectory = application.getPath('app.userdata')) {
    this.filePath = path.join(userDataDirectory, 'desktop-pet', 'wallet.json')
  }

  async list(): Promise<PetWalletSourceView[]> {
    const sources = await this.load()
    return sources.map((source) => this.toView(source))
  }

  async save(input: PetWalletSourceInput): Promise<PetWalletSourceView> {
    this.assertUrl(input.url)
    const sources = await this.load()
    const existing = input.id ? sources.find((source) => source.id === input.id) : undefined

    let keyCipher = existing?.keyCipher ?? null
    const incomingKey = input.apiKey?.trim()
    if (incomingKey) {
      keyCipher = this.encryptKey(incomingKey)
    } else if (input.clearKey) {
      keyCipher = null
    }

    const stored: StoredWalletSource = {
      id: existing?.id ?? randomUUID(),
      preset: input.preset,
      name: input.name,
      method: input.method,
      url: input.url,
      headers: input.headers,
      valuePath: input.valuePath,
      subtractPath: input.subtractPath,
      currency: input.currency,
      unit: input.unit,
      keyCipher
    }

    const next = existing
      ? sources.map((source) => (source.id === existing.id ? stored : source))
      : [...sources, stored]
    await this.persist(next)

    // A changed URL/path/key invalidates the cached number.
    if (!existing || this.affectsBalance(existing, stored)) {
      this.lastBalances.delete(stored.id)
    }
    return this.toView(stored)
  }

  async remove(id: string): Promise<void> {
    const sources = await this.load()
    const next = sources.filter((source) => source.id !== id)
    if (next.length === sources.length) return
    await this.persist(next)
    this.lastBalances.delete(id)
  }

  async refresh(id: string): Promise<PetWalletSourceView> {
    const sources = await this.load()
    const source = sources.find((candidate) => candidate.id === id)
    if (!source) throw new Error('not_found')
    const balance = await this.fetchBalance(source)
    this.lastBalances.set(id, balance)
    return this.toView(source)
  }

  /** Refresh every source concurrently; one failing provider never blocks the rest. */
  async refreshAll(): Promise<PetWalletSourceView[]> {
    const sources = await this.load()
    const results = await Promise.allSettled(sources.map((source) => this.refresh(source.id)))
    for (const result of results) {
      if (result.status === 'rejected') logger.warn('wallet refresh failed', result.reason)
    }
    return this.list()
  }

  /** Refresh only sources whose cached balance is missing or expired. */
  async refreshStale(): Promise<PetWalletSourceView[]> {
    const sources = await this.load()
    const now = Date.now()
    const stale = sources.filter((source) => {
      const last = this.lastBalances.get(source.id)
      return !last || now - last.at > BALANCE_TTL_MS
    })
    await Promise.allSettled(stale.map((source) => this.refresh(source.id)))
    return this.list()
  }

  private async fetchBalance(source: StoredWalletSource): Promise<PetWalletBalance> {
    const at = Date.now()
    const key = this.decryptKey(source.keyCipher)
    if (!key) return { ok: false, code: 'no_key', at }

    const headers: Record<string, string> = {}
    for (const header of source.headers) {
      if (!header.name) continue
      headers[header.name] = header.value.replaceAll(PET_WALLET_KEY_TOKEN, key)
    }

    let response: Response
    try {
      response = await net.fetch(source.url, {
        method: source.method,
        headers,
        body: source.method === 'POST' ? '{}' : undefined,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      })
    } catch (error) {
      return { ok: false, code: 'network', detail: this.describe(error), at }
    }

    if (!response.ok) {
      const body = await this.readBody(response)
      return {
        ok: false,
        code: 'http',
        status: response.status,
        detail: body.slice(0, 200) || response.statusText,
        at
      }
    }

    const text = await this.readBody(response)
    let document: unknown
    try {
      document = JSON.parse(text)
    } catch (error) {
      return { ok: false, code: 'unknown', detail: this.describe(error), at }
    }

    const raw = readDottedPath(document, source.valuePath)
    const value = toNumber(raw)
    if (value === null) {
      return { ok: false, code: 'path', detail: source.valuePath, at }
    }
    const subtract = source.subtractPath ? toNumber(readDottedPath(document, source.subtractPath)) : null
    const total = value - (subtract ?? 0)
    if (!Number.isFinite(total)) return { ok: false, code: 'value', at }
    return { ok: true, value: total, at }
  }

  private async readBody(response: Response): Promise<string> {
    try {
      const text = await response.text()
      return text.length > MAX_RESPONSE_CHARS ? text.slice(0, MAX_RESPONSE_CHARS) : text
    } catch {
      return ''
    }
  }

  private describe(error: unknown): string {
    if (error instanceof Error) return error.message.slice(0, 200)
    return String(error).slice(0, 200)
  }

  private toView(source: StoredWalletSource): PetWalletSourceView {
    return {
      id: source.id,
      preset: source.preset,
      name: source.name,
      method: source.method,
      url: source.url,
      headers: source.headers,
      valuePath: source.valuePath,
      subtractPath: source.subtractPath,
      currency: source.currency,
      unit: source.unit,
      hasKey: Boolean(source.keyCipher),
      last: this.lastBalances.get(source.id) ?? null
    }
  }

  private affectsBalance(left: StoredWalletSource, right: StoredWalletSource): boolean {
    return (
      left.url !== right.url ||
      left.method !== right.method ||
      left.valuePath !== right.valuePath ||
      left.subtractPath !== right.subtractPath ||
      left.keyCipher !== right.keyCipher ||
      JSON.stringify(left.headers) !== JSON.stringify(right.headers)
    )
  }

  private assertUrl(url: string): void {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      throw new Error('invalid_url')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('invalid_url')
    }
  }

  private encryptKey(key: string): string {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('encryption_unavailable')
    }
    return safeStorage.encryptString(key).toString('base64')
  }

  private decryptKey(cipher: string | null): string | null {
    if (!cipher) return null
    if (!safeStorage.isEncryptionAvailable()) {
      logger.warn('safeStorage unavailable, cannot read the stored wallet key')
      return null
    }
    try {
      return safeStorage.decryptString(Buffer.from(cipher, 'base64'))
    } catch (error) {
      logger.warn('failed to decrypt wallet key', error as Error)
      return null
    }
  }

  private async load(): Promise<StoredWalletSource[]> {
    if (this.cache) return this.cache
    try {
      const text = await fs.promises.readFile(this.filePath, 'utf8')
      const parsed = JSON.parse(text) as WalletFile
      this.cache = Array.isArray(parsed.sources) ? parsed.sources : []
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') logger.warn('failed to read wallet sources', error as Error)
      this.cache = []
    }
    return this.cache
  }

  private async persist(sources: StoredWalletSource[]): Promise<void> {
    const file: WalletFile = { version: 1, sources }
    await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true })
    // 0o600: the file holds API key ciphertext and must not be group-readable.
    await atomicWriteFile(AbsoluteFilePathSchema.parse(this.filePath), `${JSON.stringify(file, null, 2)}\n`, {
      mode: 0o600
    })
    this.cache = sources
  }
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
function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}
