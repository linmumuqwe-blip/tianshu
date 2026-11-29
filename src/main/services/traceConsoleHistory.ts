import { sql } from 'drizzle-orm'

import { application } from '@application'
import { loggerService } from '@logger'
import { extractAgentSessionId, isAgentSessionTopic } from '@shared/ai/agentSessionTopic'
import type { CherryMessagePart } from '@shared/data/types/message'

const logger = loggerService.withContext('TraceConsoleHistory')

/** One message's worth of backfilled parts, in the order the turn produced them. */
export interface TraceHistoryEntry {
  messageId: string
  role: string
  /** Epoch ms — the console keeps backfilled rows in their real order. */
  at: number
  parts: CherryMessagePart[]
}

/** Rows fed to the console when it opens; the console caps itself at 2000 anyway. */
const DEFAULT_LIMIT = 400

/**
 * Parts the console can render.
 *
 * Assistant prose is skipped for the same reason the live log skips it: the chat window
 * already shows it, and interleaving it buries the thinking/tool alternation. Reasoning is
 * the thing this file exists for — it is what the chat folds away behind `深度思考`.
 */
const CONSOLE_PART_TYPES = new Set(['reasoning', 'dynamic-tool', 'tool-invocation'])

function isConsolePart(part: unknown): part is CherryMessagePart {
  if (!part || typeof part !== 'object') return false
  const type = (part as { type?: unknown }).type
  return typeof type === 'string' && (CONSOLE_PART_TYPES.has(type) || type.startsWith('tool-'))
}

/**
 * Normalise one stored payload into the console's parts.
 *
 * Both shapes are real: the agent parts table is declared as a JSON column (so the driver
 * hands back an object) while `message.data` is plain text, and which one arrives depends
 * on the store rather than on the caller. Anything unparsable is dropped instead of logged
 * once per part.
 */
function parseParts(raw: unknown): CherryMessagePart[] {
  if (!raw) return []
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw)
    } catch {
      return []
    }
  }
  const candidates = Array.isArray(parsed) ? parsed : [parsed]
  return candidates.filter(isConsolePart)
}

/**
 * Read a conversation's stored turn parts for the trace console.
 *
 * Two stores, because chat topics and agent (pi) sessions persist differently:
 *  - chat topics keep parts inline in `message.data`;
 *  - agent sessions keep them in `agent_session_message_part`, one row per part, which is
 *    also where the reasoning lives.
 *
 * Returns oldest-first. A failure here is never fatal: an empty log is a valid console.
 */
export async function readTraceHistory(topicId: string, limit = DEFAULT_LIMIT): Promise<TraceHistoryEntry[]> {
  try {
    const db = application.get('DbService').getDb()

    if (isAgentSessionTopic(topicId)) {
      const sessionId = extractAgentSessionId(topicId)
      // No `json_extract` in the WHERE clause on purpose: the payload column is text and a
      // narrowing filter there is invisible when it silently matches nothing. Parsing in JS
      // keeps one definition of "console part" (`isConsolePart`) for both stores.
      const rows = db.all<{ messageId: string; role: string; at: number; payload: string }>(sql`
        SELECT
          m.id AS "messageId",
          m.role AS "role",
          m.created_at AS "at",
          p.payload AS "payload"
        FROM agent_session_message AS m
        JOIN agent_session_message_part AS p ON p.message_id = m.id
        WHERE m.session_id = ${sessionId}
        ORDER BY m.created_at ASC, p.seq ASC
        LIMIT ${limit}
      `)
      const byMessage = new Map<string, TraceHistoryEntry>()
      for (const row of rows) {
        const parts = parseParts(row.payload)
        if (!parts.length) continue
        const entry = byMessage.get(row.messageId)
        if (entry) entry.parts.push(...parts)
        else
          byMessage.set(row.messageId, {
            messageId: row.messageId,
            role: row.role,
            at: Number(row.at) || 0,
            parts: [...parts]
          })
      }
      return [...byMessage.values()]
    }

    const rows = db.all<{ messageId: string; role: string; at: number; data: string }>(sql`
      SELECT id AS "messageId", role AS "role", created_at AS "at", data AS "data"
      FROM message
      WHERE topic_id = ${topicId} AND deleted_at IS NULL
      ORDER BY created_at ASC
      LIMIT ${limit}
    `)
    const entries: TraceHistoryEntry[] = []
    for (const row of rows) {
      let parts: CherryMessagePart[] = []
      try {
        const data: unknown = JSON.parse(row.data)
        parts = Array.isArray((data as { parts?: unknown }).parts)
          ? ((data as { parts: unknown[] }).parts.filter(isConsolePart) as CherryMessagePart[])
          : []
      } catch {
        parts = []
      }
      if (parts.length) entries.push({ messageId: row.messageId, role: row.role, at: Number(row.at) || 0, parts })
    }
    return entries
  } catch (error) {
    logger.warn(`trace history unavailable for ${topicId}: ${error instanceof Error ? error.message : String(error)}`)
    return []
  }
}
