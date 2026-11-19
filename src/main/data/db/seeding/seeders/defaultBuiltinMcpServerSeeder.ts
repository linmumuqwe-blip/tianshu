import { and, eq, isNull } from 'drizzle-orm'
import { v4 as uuidv4 } from 'uuid'

import { application } from '@application'
import { type InsertMcpServerRow, mcpServerTable } from '@data/db/schemas/mcpServer'
import { PRESET_MCP_SERVERS, type McpServerPreset } from '@shared/data/presets/mcpServers'
import { BuiltinMcpServerNames } from '@shared/utils/mcp'

import type { DbType, ISeeder } from '../../types'
import { hashObject } from '../hashObject'

/** git tools that write to the repository; approval is required before any of them runs. */
const GIT_WRITE_TOOLS = ['git_commit', 'git_branch_create'] as const

/**
 * Builtin ids used before the fork dropped the `@cherry/` prefix.
 *
 * Rows installed by an earlier build keep their old name, which would both fail the in-process
 * dispatch (`hasInMemoryImplementation` matches the new ids) and make the seeder insert a second
 * row under the new name. Renaming in place preserves the row id, its switches and its approval
 * list; only the derived tool-id slug changes.
 */
const LEGACY_NAME_MAP: Record<string, string> = {
  '@cherry/flomo': BuiltinMcpServerNames.flomo,
  '@cherry/qveris': BuiltinMcpServerNames.qveris,
  '@cherry/mcp-auto-install': BuiltinMcpServerNames.mcpAutoInstall,
  '@cherry/memory': BuiltinMcpServerNames.memory,
  '@cherry/sequentialthinking': BuiltinMcpServerNames.sequentialThinking,
  '@cherry/brave-search': BuiltinMcpServerNames.braveSearch,
  '@cherry/fetch': BuiltinMcpServerNames.fetch,
  '@cherry/filesystem': BuiltinMcpServerNames.filesystem,
  '@cherry/dify-knowledge': BuiltinMcpServerNames.difyKnowledge,
  '@cherry/python': BuiltinMcpServerNames.python,
  '@cherry/didi-mcp': BuiltinMcpServerNames.didiMcp,
  '@cherry/browser': BuiltinMcpServerNames.browser,
  '@cherry/nowledge-mem': BuiltinMcpServerNames.nowledgeMem,
  '@cherry/git': BuiltinMcpServerNames.git,
  '@cherry/hub': BuiltinMcpServerNames.hub
}

/**
 * Builtin MCP servers this fork ships pre-installed.
 *
 * A fresh profile otherwise starts with an empty MCP list, so the builtin servers that need no
 * configuration would stay invisible until the user found the builtin catalog. All five are
 * in-process (no npx/uv child process):
 *
 * - `fetch` fetches a URL and converts it to text.
 * - `sequential-thinking` provides an explicit step-by-step reasoning tool.
 * - `filesystem` is seeded WITHOUT args, so the factory falls back to `<userData>/Workspace`
 *   instead of granting access to the user's home or a whole drive.
 * - `git` is read-only by default; its two write tools always ask for approval.
 * - `memory` gets an absolute MEMORY_FILE_PATH under the app config directory, so it works
 *   without the placeholder the preset declares for manual installs.
 *
 * Servers that need credentials (`brave-search`, `dify-knowledge`, `qveris`), a language runtime
 * (`python`) or the browser session are deliberately NOT seeded: they stay available in the builtin
 * catalog for the user to switch on.
 */
const SEEDED_BUILTIN_SERVERS = [
  { name: BuiltinMcpServerNames.fetch, isActive: true },
  { name: BuiltinMcpServerNames.sequentialThinking, isActive: true },
  { name: BuiltinMcpServerNames.filesystem, isActive: true },
  { name: BuiltinMcpServerNames.git, isActive: true },
  { name: BuiltinMcpServerNames.memory, isActive: true }
] as const

type SeededPreset = { preset: McpServerPreset; isActive: boolean }

const SEEDED_PRESETS: readonly SeededPreset[] = SEEDED_BUILTIN_SERVERS.flatMap(({ name, isActive }) => {
  const preset = PRESET_MCP_SERVERS.find((candidate) => candidate.name === name)
  return preset ? [{ preset, isActive }] : []
})

function resolveSeededEnv(preset: McpServerPreset): Record<string, string> | undefined {
  if (preset.name !== BuiltinMcpServerNames.memory) return preset.env
  // The preset ships `MEMORY_FILE_PATH: 'YOUR_MEMORY_FILE_PATH'` for manual installs; a seeded row
  // must point at the app-owned knowledge graph file instead of a relative placeholder.
  return { ...preset.env, MEMORY_FILE_PATH: application.getPath('feature.mcp.memory_file') }
}

/**
 * Insert the fork's default builtin MCP servers when the profile does not have them yet, and make
 * sure rows seeded by an earlier build still require approval for the tools that write.
 *
 * Idempotent: an existing row keeps its user-edited fields; only a missing approval guard is filled
 * in, and a server the user removed is not re-created (the name is simply absent).
 */
export class DefaultBuiltinMcpServerSeeder implements ISeeder {
  readonly name = 'defaultBuiltinMcpServer'
  readonly description = 'Pre-install the builtin MCP servers that need no configuration'
  readonly version: string = hashObject({
    servers: SEEDED_BUILTIN_SERVERS,
    gitWriteTools: GIT_WRITE_TOOLS,
    // The memory path is resolved in `run()`: paths are not registered yet when seeders are constructed.
    memoryFileVersion: 'app-owned-memory-file',
    // Bumped when the placeholder cleanup for already-installed memory rows must run again.
    memoryPlaceholderFix: 'v2',
    // Bumped when builtin ids are renamed, so the in-place rename below runs once per profile.
    builtinIdNaming: 'clean-v1'
  })

  run(db: DbType): void {
    db.transaction((tx) => {
      // Rename rows installed under the old prefixed ids before seeding. Renaming in place keeps the
      // row id, its switches and its approval list; re-seeding under the new name would duplicate it.
      for (const [legacyName, nextName] of Object.entries(LEGACY_NAME_MAP)) {
        const legacyRow = tx
          .select({ id: mcpServerTable.id })
          .from(mcpServerTable)
          .where(eq(mcpServerTable.name, legacyName))
          .get()
        if (!legacyRow) continue
        const nextRow = tx
          .select({ id: mcpServerTable.id })
          .from(mcpServerTable)
          .where(eq(mcpServerTable.name, nextName))
          .get()
        // Both exist when the renamed server was already installed from the catalog: keep the
        // legacy row untouched instead of merging two different configurations.
        if (nextRow) continue
        tx.update(mcpServerTable).set({ name: nextName }).where(eq(mcpServerTable.id, legacyRow.id)).run()
      }

      // Rows created before the write tools existed have no approval guard yet; install it once.
      tx.update(mcpServerTable)
        .set({ disabledAutoApproveTools: [...GIT_WRITE_TOOLS] })
        .where(
          and(
            eq(mcpServerTable.name, BuiltinMcpServerNames.git),
            eq(mcpServerTable.installSource, 'builtin'),
            isNull(mcpServerTable.disabledAutoApproveTools)
          )
        )
        .run()

      // Memory rows installed from the builtin catalog still carry the preset's placeholder path,
      // which the server would resolve relative to the process CWD. Point them at the app file.
      const memoryRows = tx
        .select({ id: mcpServerTable.id, env: mcpServerTable.env, shouldConfig: mcpServerTable.shouldConfig })
        .from(mcpServerTable)
        .where(and(eq(mcpServerTable.name, BuiltinMcpServerNames.memory), eq(mcpServerTable.installSource, 'builtin')))
        .all()
      const memoryFile = application.getPath('feature.mcp.memory_file')
      for (const row of memoryRows) {
        const configured = row.env?.MEMORY_FILE_PATH?.trim()
        if (configured && configured !== 'YOUR_MEMORY_FILE_PATH') continue
        tx.update(mcpServerTable)
          .set({ env: { ...row.env, MEMORY_FILE_PATH: memoryFile }, shouldConfig: false })
          .where(eq(mcpServerTable.id, row.id))
          .run()
      }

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
          env: resolveSeededEnv(preset),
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
          // A seeded memory server already carries a usable path, so it does not need configuration.
          shouldConfig: preset.name === BuiltinMcpServerNames.memory ? false : preset.shouldConfig,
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
