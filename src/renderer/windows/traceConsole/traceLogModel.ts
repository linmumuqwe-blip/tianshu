import { getToolName, isToolUIPart } from 'ai'
import type { TFunction } from 'i18next'

import type { CherryMessagePart, CherryUIMessage } from '@shared/data/types/message'
import type { TraceConsoleProgressEvent } from '@shared/types/traceConsole'

/** One rendered row in the console. */
export type TraceLogKind = 'thinking' | 'tool' | 'result' | 'error' | 'progress'

/**
 * Row label identity. Tool and progress rows carry their own text instead of a fixed
 * label, so the UI can render `Bash` / a bundle id as-is while every other label goes
 * through i18n.
 */
export type TraceLogLabelKey = 'thinking' | 'result' | 'failed' | 'denied' | 'approval' | 'error' | 'tool' | 'progress'

/** Fixed body phrases — the UI translates these; `text` is ignored when set. */
export type TraceLogBodyKey = 'denied' | 'approval' | 'emptyOutput' | 'toolError'

export interface TraceLogLine {
  /** Stable identity — derived from the message part that produced it. */
  id: string
  kind: TraceLogKind
  /** Epoch ms when the row was first created; never moves on later updates. */
  at: number
  /** Which label to render; `'tool'` means "use `label` verbatim". */
  labelKey: TraceLogLabelKey
  /** Tool name — only meaningful when `labelKey === 'tool'`. */
  label: string
  /** Body text (reasoning prose, tool input summary, or tool output). */
  text: string
  /** Set when the body is a fixed sentence that must be translated. */
  bodyKey: TraceLogBodyKey | null
  /** Still receiving text — the row shows a caret. */
  streaming: boolean
  /** Leading glyph override; progress rows show ↓ / ⚙ / ✓ / ✕ instead of the kind's prefix. */
  icon?: string
  /** 0–1 for progress rows that can measure themselves; drives the row's bar. */
  fraction?: number
}

export interface TraceLogState {
  lines: TraceLogLine[]
  /**
   * Ids retired by a clear.
   *
   * The console does not consume deltas: every projection flush hands it the current
   * message list and the log is re-folded from that whole list. Without this watermark a
   * cleared log is refilled by the very next flush (~80ms), so the clear button only ever
   * appeared to work once the turn had ended.
   */
  hidden?: ReadonlySet<string>
}

/** Shape of one backfilled message group from `trace_console.history`. */
export interface TraceHistoryEntry {
  messageId: string
  role: string
  at: number
  parts: CherryMessagePart[]
}

export const EMPTY_TRACE_LOG: TraceLogState = { lines: [] }

/** Rows kept before the oldest are dropped — a long agent run can emit thousands. */
export const MAX_TRACE_LOG_LINES = 2000
/** Per-row body cap; reasoning prose is unbounded and would otherwise eat memory. */
export const MAX_TRACE_LOG_LINE_CHARS = 8000

/**
 * Keys whose value is the "命令 / 文件路径" the console exists to show, in priority
 * order — a shell call reports `command`, a file tool reports `file_path`/`path`.
 */
const TOOL_INPUT_SUMMARY_KEYS = [
  'command',
  'cmd',
  'file_path',
  'filePath',
  'path',
  'notebook_path',
  'pattern',
  'query',
  'url',
  'prompt',
  'description',
  'skill_name',
  'subagent_type'
] as const

function truncate(text: string, limit = MAX_TRACE_LOG_LINE_CHARS): string {
  return text.length > limit ? `${text.slice(0, limit)}\n… (${text.length - limit} more chars)` : text
}

/**
 * Build the one-line human summary of a tool call: the command for shells, the path
 * for file tools, the pattern for searches. Falls back to compact JSON.
 */
export function summarizeToolInput(input: unknown): string {
  if (input === null || input === undefined) return ''
  if (typeof input === 'string') return input

  if (typeof input === 'object') {
    const record = input as Record<string, unknown>
    for (const key of TOOL_INPUT_SUMMARY_KEYS) {
      const value = record[key]
      if (typeof value === 'string' && value.trim()) return value
    }
  }

  try {
    return JSON.stringify(input)
  } catch {
    return String(input)
  }
}

/** Pretty-print a tool payload, never throwing on cycles. */
export function formatPayload(payload: unknown): string {
  if (payload === null || payload === undefined) return ''
  if (typeof payload === 'string') return payload

  try {
    return JSON.stringify(payload, null, 2)
  } catch {
    return String(payload)
  }
}

/**
 * Render a tool result as the text the command actually produced.
 *
 * Agent tools wrap their output in transport metadata — `{ content: [{ text }],
 * structuredContent: { output, exit_code, wall_time_seconds } }` — and dumping that as
 * JSON buries the one line the user wants under twenty lines of scaffolding. Prefer the
 * plain `output` string, then the concatenated `content` texts, and only fall back to
 * `formatPayload` for shapes we do not recognise.
 */
export function summarizeToolOutput(payload: unknown): string {
  if (payload === null || payload === undefined) return ''
  if (typeof payload === 'string') return payload
  if (typeof payload !== 'object') return String(payload)

  const record = payload as Record<string, unknown>
  const structured = record.structuredContent
  if (structured && typeof structured === 'object') {
    const output = (structured as Record<string, unknown>).output
    if (typeof output === 'string') return output
  }

  const content = record.content
  if (Array.isArray(content)) {
    const text = content
      .map((entry) =>
        entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>).text === 'string'
          ? ((entry as Record<string, unknown>).text as string)
          : ''
      )
      .join('')
    if (text) return text
  }

  return formatPayload(payload)
}

/**
 * Insert a row, or refresh the fields of the row with the same id.
 *
 * `at` is preserved on update: a row's timestamp records when it first appeared, so
 * re-folding a snapshot must not make the whole log look like it happened at once.
 *
 * A row the user cleared is skipped outright rather than re-created — see `hidden`.
 */
function upsert(state: TraceLogState, id: string, patch: Omit<TraceLogLine, 'id' | 'at'>, at: number): TraceLogState {
  if (state.hidden?.has(id)) return state
  const index = state.lines.findIndex((line) => line.id === id)
  if (index >= 0) {
    const current = state.lines[index]
    const text = truncate(patch.text)
    if (
      current.kind === patch.kind &&
      current.labelKey === patch.labelKey &&
      current.label === patch.label &&
      current.text === text &&
      current.bodyKey === patch.bodyKey &&
      current.streaming === patch.streaming &&
      current.icon === patch.icon
    )
      return state
    const lines = state.lines.slice()
    lines[index] = { ...current, ...patch, text }
    return { ...state, lines }
  }

  const lines = [...state.lines, { id, at, ...patch, text: truncate(patch.text) }]
  const dropped = Math.max(0, lines.length - MAX_TRACE_LOG_LINES)
  return { ...state, lines: dropped > 0 ? lines.slice(dropped) : lines }
}

/** Append a synthetic error row (projection-level failures have no part to attach to). */
export function pushErrorLine(state: TraceLogState, message: string, at = Date.now()): TraceLogState {
  return upsert(
    state,
    `error:${at}`,
    { kind: 'error', labelKey: 'error', label: '', text: message, bodyKey: null, streaming: false },
    at
  )
}

/**
 * Fold one message part into the log.
 *
 * Only the two channels the console exists for are consumed: the model's reasoning
 * stream and tool calls (input + result). Assistant prose (`text`) is deliberately
 * ignored — the chat window already renders it, and interleaving it here would bury
 * the tool/thinking alternation the console is meant to expose.
 */
function applyPart(state: TraceLogState, message: CherryUIMessage, part: CherryMessagePart, index: number, at: number) {
  if (part.type === 'reasoning') {
    return upsert(
      state,
      `reasoning:${message.id}:${index}`,
      {
        kind: 'thinking',
        labelKey: 'thinking',
        label: '',
        text: part.text,
        bodyKey: null,
        streaming: part.state === 'streaming'
      },
      at
    )
  }

  if (!isToolUIPart(part)) return state

  const toolCallId = part.toolCallId
  let next = upsert(
    state,
    `tool:${toolCallId}`,
    {
      kind: 'tool',
      labelKey: 'tool',
      label: getToolName(part) || 'tool',
      // Prefer the one-line summary (the command / path) over raw JSON: that is the whole
      // point of the console. The full payload is still reachable from the chat window.
      text: summarizeToolInput(part.input),
      bodyKey: null,
      streaming: part.state === 'input-streaming'
    },
    at
  )

  if (part.state === 'output-available') {
    const output = summarizeToolOutput(part.output)
    next = upsert(
      next,
      `result:${toolCallId}`,
      {
        kind: 'result',
        labelKey: 'result',
        label: '',
        text: output,
        bodyKey: output ? null : 'emptyOutput',
        streaming: false
      },
      at
    )
  } else if (part.state === 'output-error') {
    next = upsert(
      next,
      `result:${toolCallId}`,
      {
        kind: 'error',
        labelKey: 'failed',
        label: '',
        text: part.errorText ?? '',
        bodyKey: part.errorText ? null : 'toolError',
        streaming: false
      },
      at
    )
  } else if (part.state === 'output-denied') {
    next = upsert(
      next,
      `result:${toolCallId}`,
      { kind: 'error', labelKey: 'denied', label: '', text: '', bodyKey: 'denied', streaming: false },
      at
    )
  } else if (part.state === 'approval-requested') {
    next = upsert(
      next,
      `approval:${toolCallId}`,
      { kind: 'error', labelKey: 'approval', label: '', text: '', bodyKey: 'approval', streaming: false },
      at
    )
  }

  return next
}

/**
 * Fold a projection message list into the log.
 *
 * The projection publishes whole `parts` snapshots (coalesced at 80ms), not deltas, so
 * this walks messages and parts in order and upserts by derived id: a part that grows
 * updates its own row in place, a part that appears for the first time appends a row at
 * the end. That keeps the mixed ordering the user asked for — reasoning, then the tool
 * call it triggered, then that call's output — while staying idempotent: folding the
 * same snapshot twice changes nothing.
 */
export function applyMessages(
  state: TraceLogState,
  messages: readonly CherryUIMessage[],
  at = Date.now()
): TraceLogState {
  let next = state
  for (const message of messages) {
    for (const [index, part] of message.parts.entries()) {
      next = applyPart(next, message, part, index, at)
    }
  }
  return next
}

/**
 * Fold the conversation's already-finished turns into the log.
 *
 * The projection is a *live overlay*: it holds the turn in flight, not saved history. So a
 * console opened after a turn finished showed nothing at all — and the reasoning the user
 * came to read lives precisely in those finished turns. Rows carry the message's real
 * timestamp so a backfill does not pretend it happened just now, and `applyPart` keeps the
 * reasoning/tool interleaving instead of grouping by kind.
 */
export function applyHistory(state: TraceLogState, entries: readonly TraceHistoryEntry[]): TraceLogState {
  let next = state
  for (const entry of entries) {
    // Only identity is read from the message: `applyPart` derives row ids from
    // `messageId` + part index and never looks at role or metadata.
    const message = { id: entry.messageId } as CherryUIMessage
    entry.parts.forEach((part, index) => {
      next = applyPart(next, message, part, index, entry.at)
    })
  }
  return next
}

/** Close every streaming row — the run ended, so no row keeps its caret. */
export function settleTraceLog(state: TraceLogState): TraceLogState {
  if (!state.lines.some((line) => line.streaming)) return state
  return { ...state, lines: state.lines.map((line) => (line.streaming ? { ...line, streaming: false } : line)) }
}

/**
 * Clear the visible log, remembering what it showed.
 *
 * The rows are not merely dropped from the array: the projection keeps re-publishing the
 * whole message list, so every cleared id is retired as well, otherwise the next coalesced
 * flush would fold them straight back in. Rows that arrive afterwards (a new tool call, a
 * new reasoning block) have ids of their own and still append normally. A row that was
 * mid-stream when the user cleared stays retired, which is the point of pressing clear.
 */
export function clearTraceLog(state: TraceLogState): TraceLogState {
  if (state.lines.length === 0) return state
  const hidden = new Set(state.hidden)
  for (const line of state.lines) hidden.add(line.id)
  return { lines: [], hidden }
}

/** Human-readable byte count; one decimal below 100 keeps the numbers readable. */
function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'] as const
  let value = Math.max(0, bytes)
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

/** Body of a progress row: numbers and units only, so it needs no translation. */
function describeProgress(event: TraceConsoleProgressEvent): string {
  if (event.phase === 'error') return event.detail ?? ''
  const parts: string[] = []
  if (event.fraction !== undefined && Number.isFinite(event.fraction)) {
    parts.push(`${Math.min(100, Math.max(0, Math.round(event.fraction * 100)))}%`)
  }
  if (event.receivedBytes !== undefined && event.totalBytes) {
    parts.push(`${formatBytes(event.receivedBytes)} / ${formatBytes(event.totalBytes)}`)
  }
  if (event.bytesPerSecond) parts.push(`${formatBytes(event.bytesPerSecond)}/s`)
  if (event.detail) parts.push(event.detail)
  return parts.join(' · ')
}

/**
 * Fold one download/install progress update into the log.
 *
 * Rows are keyed by the operation id, so repeated updates rewrite the same row instead of
 * appending hundreds of lines. The glyph carries the state (↓ downloading, ⚙ installing,
 * ✓ done, ✕ failed) and the text stays numeric — nothing here needs translating, so the
 * console reads the same in every locale.
 */
export function applyProgress(state: TraceLogState, event: TraceConsoleProgressEvent, at = Date.now()): TraceLogState {
  const running = event.phase === 'start' || event.phase === 'progress'
  const kind: TraceLogKind = event.phase === 'error' ? 'error' : running ? 'progress' : 'result'
  const icon =
    event.phase === 'error'
      ? '✕'
      : event.phase === 'done'
        ? '✓'
        : event.kind === 'install'
          ? '⚙'
          : event.kind === 'task'
            ? '▸'
            : '↓'
  return upsert(
    state,
    `progress:${event.id}`,
    {
      kind,
      labelKey: 'progress',
      label: event.label,
      text: describeProgress(event),
      bodyKey: null,
      streaming: running,
      icon,
      fraction: event.fraction
    },
    at
  )
}

/** Fixed row labels, translated at render time — the model itself stays locale-free. */
export const TRACE_LOG_LABEL_KEYS: Record<TraceLogLabelKey, string> = {
  thinking: 'trace.console.row.thinking',
  result: 'trace.console.row.result',
  failed: 'trace.console.row.failed',
  denied: 'trace.console.row.denied',
  approval: 'trace.console.row.approval',
  error: 'trace.console.row.error',
  // Tool rows carry the tool name; there is no key to look up.
  tool: '',
  // Progress rows carry the operation label (a bundle id, a tool name) verbatim.
  progress: ''
}

/** Fixed row bodies (empty output, denied, …). */
export const TRACE_LOG_BODY_KEYS: Record<TraceLogBodyKey, string> = {
  denied: 'trace.console.body.denied',
  approval: 'trace.console.body.approval',
  emptyOutput: 'trace.console.body.emptyOutput',
  toolError: 'trace.console.body.toolError'
}

/** The label a row renders — shared by the list and the clipboard so both always agree. */
export function resolveTraceLogLabel(line: TraceLogLine, t: TFunction): string {
  if (line.labelKey === 'tool' || line.labelKey === 'progress') return line.label
  return t(TRACE_LOG_LABEL_KEYS[line.labelKey])
}

/** The body a row renders: the translated phrase when `bodyKey` is set, else its text. */
export function resolveTraceLogBody(line: TraceLogLine, t: TFunction): string {
  return line.bodyKey ? t(TRACE_LOG_BODY_KEYS[line.bodyKey]) : line.text
}

/**
 * Serialise the log for the clipboard.
 *
 * Built from the same resolvers the list uses: copying used to take `label || labelKey`
 * and the raw `text`, which emitted untranslated keys (`thinking:`), English tool names
 * for translated rows, and nothing at all for the fixed-phrase rows whose `text` is empty.
 */
export function formatTraceLogForClipboard(
  lines: readonly TraceLogLine[],
  t: TFunction,
  formatTime: (at: number) => string
): string {
  return lines
    .map((line) => `${formatTime(line.at)} ${resolveTraceLogLabel(line, t)}: ${resolveTraceLogBody(line, t)}`)
    .join('\n')
}
