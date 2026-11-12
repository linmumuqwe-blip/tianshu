import { eq } from 'drizzle-orm'
import { v4 as uuidv4 } from 'uuid'

import { type InsertMcpServerRow, mcpServerTable } from '@data/db/schemas/mcpServer'
import { PRESET_MCP_SERVERS, type McpServerPreset } from '@shared/data/presets/mcpServers'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

import type { DbType, ISeeder } from '../../types'
import { hashObject } from '../hashObject'

/**
 * Builtin MCP servers this fork ships pre-installed.
 *
 * A fresh profile otherwise starts with an empty MCP list, so the builtin servers that need no
 * configuration would stay invisible until the user found the builtin catalog. All four are
 * in-process (no npx/uv child process):
 *
 * - `@cherry/fetch` fetches a URL and converts it to text.
 * - `@cherry/sequentialthinking` provides an explicit step-by-step reasoning tool.
 * - `@cherry/filesystem` is seeded WITHOUT args, so the factory falls back to `<userData>/Workspace`
 *   instead of granting access to the user's home or a whole drive.
 * - `@cherry/git` is read-only (status/log/diff/show/branches) and takes its repository per call.
 *
 * Servers that need credentials (`brave-search`, `dify-knowledge`, `qveris`), a language runtime
 * (`python`), the browser session or a child process are deliberately NOT seeded: they stay
 * available in the builtin catalog for the user to switch on.
 */
const SEEDED_BUILTIN_SERVERS = [
  { name: BuiltinMcpServerNames.fetch, isActive: true },
  { name: BuiltinMcpServerNames.sequentialThinking, isActive: true },
  { name: BuiltinMcpServerNames.filesystem, isActive: true },
  { name: BuiltinMcpServerNames.git, isActive: true }
] as const

type SeededPreset = { preset: McpServerPreset; isActive: boolean }

const SEEDED_PRESETS: readonly SeededPreset[] = SEEDED_BUILTIN_SERVERS.flatMap(({ name, isActive }) => {
  const preset = PRESET_MCP_SERVERS.find((candidate) => candidate.name === name)
  return preset ? [{ preset, isActive }] : []
})

/**
 * Insert the fork's default builtin MCP servers when the profile does not have them yet.
 *
 * Idempotent: an existing row with the same name is left untouched, so a user who removed or
 * reconfigured a server keeps their choice across upgrades.
 */
export class DefaultBuiltinMcpServerSeeder implements ISeeder {
  readonly name = 'defaultBuiltinMcpServer'
  readonly description = 'Pre-install the builtin MCP servers that need no configuration'
  readonly version: string = hashObject(SEEDED_BUILTIN_SERVERS)

  run(db: DbType): void {
    db.transaction((tx) => {
      for (const { preset, isActive } of SEEDED_PRESETS) {
        const existing = tx
          .select({ id: mcpServerTable.id })
          .from(mcpServerTable)
          .where(eq(mcpServerTable.name, preset.name))
          .get()
        if (existing) continue

        const row: InsertMcpServerRow = {
          id: uuidv4(),
          name: preset.name,
          type: preset.type ?? 'inMemory',
          description: preset.description,
          baseUrl: preset.baseUrl,
          command: preset.command,
          registryUrl: preset.registryUrl,
          args: preset.args,
          env: preset.env,
          headers: preset.headers,
          provider: preset.provider,
          providerUrl: preset.providerUrl,
          logoUrl: preset.logoUrl,
          tags: preset.tags,
          longRunning: preset.longRunning,
          timeout: preset.timeout,
          reference: preset.reference,
          configSample: preset.configSample,
          disabledTools: preset.disabledTools,
          disabledAutoApproveTools: preset.disabledAutoApproveTools,
          shouldConfig: preset.shouldConfig,
          sortOrder: 0,
          isActive,
          installSource: 'builtin',
          isTrusted: preset.isTrusted ?? true
        }
        tx.insert(mcpServerTable).values(row).run()
      }
    })
  }
}
