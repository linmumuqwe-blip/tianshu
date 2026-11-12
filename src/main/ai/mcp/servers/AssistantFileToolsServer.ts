import { type CallToolResult, McpServer } from '@modelcontextprotocol/server'

import { loggerService } from '@logger'
import { listAgentSessionAttachments } from '@main/ai/messages/agentSessionAttachments'
import {
  READ_FILE_DESCRIPTION,
  readFile,
  readFileModelOutput
} from '@main/ai/tools/adapters/aiSdk/builtin/ReadFileTool'
import {
  DOWNLOAD_URL_DESCRIPTION,
  DOWNLOAD_URL_TOOL_NAME,
  type DownloadUrlInput,
  downloadUrlInputSchema,
  downloadUrlToWorkspace
} from '@main/ai/tools/downloadUrl'
import {
  LIST_DIRECTORY_DESCRIPTION,
  LIST_DIRECTORY_TOOL_NAME,
  type ListDirectoryInput,
  listDirectoryInputSchema,
  listWorkspaceDirectory
} from '@main/ai/tools/listDirectory'
import {
  MOVE_TO_TRASH_DESCRIPTION,
  MOVE_TO_TRASH_TOOL_NAME,
  moveToTrashInputSchema,
  moveWorkspaceItemToTrash
} from '@main/ai/tools/moveToTrash'
import {
  OPEN_PATH_DESCRIPTION,
  OPEN_PATH_TOOL_NAME,
  type OpenPathInput,
  openLocalPath,
  openPathInputSchema
} from '@main/ai/tools/openPath'
import {
  SAVE_ATTACHMENT_DESCRIPTION,
  SAVE_ATTACHMENT_TOOL_NAME,
  saveAttachmentInputSchema,
  saveAttachmentToWorkspace
} from '@main/ai/tools/saveAttachment'
import { isAbortError } from '@main/utils/error'
import { READ_FILE_TOOL_NAME, readFileInputSchema } from '@shared/ai/builtinTools'
import type { AgentWorkspaceType } from '@shared/data/api/schemas/agentWorkspaces'

const logger = loggerService.withContext('McpServer:AssistantFileTools')

interface AssistantFileToolContext {
  sessionId: string
  workspacePath: string
  workspaceType: AgentWorkspaceType
}

const MAX_FAILURE_TEXT = 500

/** Surface an actionable reason without control characters or unbounded log text. */
function failureText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const sanitized = Array.from(message, (char) => {
    const code = char.charCodeAt(0)
    return code < 0x20 || code === 0x7f ? ' ' : char
  })
    .join('')
    .trim()
  return sanitized ? sanitized.slice(0, MAX_FAILURE_TEXT) : 'Tool execution failed'
}

async function runTool(name: string, signal: AbortSignal, run: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const value = await run()
    return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] }
  } catch (error) {
    if (signal.aborted || isAbortError(error)) throw error
    logger.error(`Tool error: ${name}`, error instanceof Error ? error : { error: String(error) })
    return { content: [{ type: 'text', text: failureText(error) }], isError: true }
  }
}

/**
 * Same wrapper for the tools whose failures the model must read: a schema violation ("URL must
 * start with http"), an existing destination, or a path that does not exist are all things the
 * caller can fix on the next call. Those messages contain only what the model itself supplied.
 */
async function runExplainedTool(
  name: string,
  signal: AbortSignal,
  run: () => Promise<unknown>
): Promise<CallToolResult> {
  try {
    const value = await run()
    return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] }
  } catch (error) {
    if (signal.aborted || isAbortError(error)) throw error
    logger.error(`Tool error: ${name}`, error instanceof Error ? error : { error: String(error) })
    const message = error instanceof Error ? error.message : 'Tool execution failed'
    return { content: [{ type: 'text', text: message }], isError: true }
  }
}

export function createAssistantFileToolsServer(context: AssistantFileToolContext): McpServer {
  const server = new McpServer({ name: 'assistant-files', version: '1.0.0' })

  server.registerTool(
    READ_FILE_TOOL_NAME,
    { description: READ_FILE_DESCRIPTION, inputSchema: readFileInputSchema },
    async (input, ctx) =>
      runTool(READ_FILE_TOOL_NAME, ctx.mcpReq.signal, async () => {
        const result = await readFile(
          input,
          { attachments: listAgentSessionAttachments(context.sessionId) },
          ctx.mcpReq.signal
        )
        const output = readFileModelOutput(result)
        if (output.type !== 'text') throw new Error('read_file returned an unexpected output type')
        return output.value
      })
  )

  server.registerTool(
    LIST_DIRECTORY_TOOL_NAME,
    { description: LIST_DIRECTORY_DESCRIPTION, inputSchema: listDirectoryInputSchema },
    async (input, ctx) =>
      runExplainedTool(LIST_DIRECTORY_TOOL_NAME, ctx.mcpReq.signal, () =>
        listWorkspaceDirectory(context.workspacePath, input as ListDirectoryInput, ctx.mcpReq.signal)
      )
  )

  server.registerTool(
    DOWNLOAD_URL_TOOL_NAME,
    { description: DOWNLOAD_URL_DESCRIPTION, inputSchema: downloadUrlInputSchema },
    async (input, ctx) =>
      runExplainedTool(DOWNLOAD_URL_TOOL_NAME, ctx.mcpReq.signal, () =>
        downloadUrlToWorkspace(context.workspacePath, input as DownloadUrlInput, ctx.mcpReq.signal)
      )
  )

  // Opens whatever the OS would open for that path, including an executable. Approval-gated by
  // the builtin tool policy, so this handler stays a thin translation of "hand it to the OS".
  server.registerTool(
    OPEN_PATH_TOOL_NAME,
    { description: OPEN_PATH_DESCRIPTION, inputSchema: openPathInputSchema },
    async (input, ctx) =>
      runExplainedTool(OPEN_PATH_TOOL_NAME, ctx.mcpReq.signal, () => openLocalPath(input as OpenPathInput))
  )

  server.registerTool(
    SAVE_ATTACHMENT_TOOL_NAME,
    { description: SAVE_ATTACHMENT_DESCRIPTION, inputSchema: saveAttachmentInputSchema },
    async (input, ctx) =>
      runTool(SAVE_ATTACHMENT_TOOL_NAME, ctx.mcpReq.signal, () =>
        saveAttachmentToWorkspace(
          context.workspacePath,
          input,
          listAgentSessionAttachments(context.sessionId),
          ctx.mcpReq.signal
        )
      )
  )

  server.registerTool(
    MOVE_TO_TRASH_TOOL_NAME,
    { description: MOVE_TO_TRASH_DESCRIPTION, inputSchema: moveToTrashInputSchema },
    async (input, ctx) =>
      runTool(MOVE_TO_TRASH_TOOL_NAME, ctx.mcpReq.signal, () =>
        moveWorkspaceItemToTrash(context.workspacePath, input, ctx.mcpReq.signal, context.workspaceType)
      )
  )

  return server
}
