import { describe, expect, it } from 'vitest'

import type { CherryMessagePart, CherryUIMessage } from '@shared/data/types/message'

import {
  applyMessages,
  EMPTY_TRACE_LOG,
  MAX_TRACE_LOG_LINES,
  MAX_TRACE_LOG_LINE_CHARS,
  pushErrorLine,
  settleTraceLog,
  summarizeToolInput,
  summarizeToolOutput,
  type TraceLogState
} from '../traceLogModel'

/** A message carrying exactly the given parts — the projection always hands us whole parts. */
function message(id: string, parts: CherryMessagePart[]): CherryUIMessage {
  return { id, role: 'assistant', parts } as unknown as CherryUIMessage
}

function reasoning(text: string, state: 'streaming' | 'done' = 'done'): CherryMessagePart {
  return { type: 'reasoning', text, state } as unknown as CherryMessagePart
}

function tool(callId: string, input: unknown, state: string, extra: Record<string, unknown> = {}): CherryMessagePart {
  return {
    type: 'dynamic-tool',
    toolName: 'bash',
    toolCallId: callId,
    input,
    state,
    ...extra
  } as unknown as CherryMessagePart
}

/** Fold one message and return the resulting lines. */
function fold(parts: CherryMessagePart[], at = 1_000): TraceLogState {
  return applyMessages(EMPTY_TRACE_LOG, [message('m1', parts)], at)
}

describe('summarizeToolInput', () => {
  it('prefers the command over every other key', () => {
    expect(summarizeToolInput({ command: 'pwd', file_path: '/tmp/a.txt', description: 'check dir' })).toBe('pwd')
  })

  it('falls back to the file path when there is no command', () => {
    expect(summarizeToolInput({ file_path: 'D:\\work\\tianshu\\package.json' })).toBe('D:\\work\\tianshu\\package.json')
    expect(summarizeToolInput({ filePath: 'src/main/index.ts' })).toBe('src/main/index.ts')
    expect(summarizeToolInput({ path: 'src/renderer' })).toBe('src/renderer')
  })

  it('skips keys whose value is empty or not a string', () => {
    expect(summarizeToolInput({ command: '   ', path: 'src' })).toBe('src')
    expect(summarizeToolInput({ command: 42, query: 'trace' })).toBe('trace')
  })

  it('returns strings as-is and compacts unrecognised objects to JSON', () => {
    expect(summarizeToolInput('ls -la')).toBe('ls -la')
    expect(summarizeToolInput({ unknown: 'x' })).toBe('{"unknown":"x"}')
    expect(summarizeToolInput(null)).toBe('')
    expect(summarizeToolInput(undefined)).toBe('')
  })
})

describe('summarizeToolOutput', () => {
  it('prefers the plain structuredContent.output', () => {
    const payload = {
      content: [{ type: 'text', text: 'from content' }],
      structuredContent: { output: '/d/work', exit_code: 0, wall_time_seconds: 0.1 }
    }
    expect(summarizeToolOutput(payload)).toBe('/d/work')
  })

  it('concatenates content texts when there is no structured output', () => {
    expect(
      summarizeToolOutput({
        content: [
          { type: 'text', text: 'a' },
          { type: 'text', text: 'b' }
        ]
      })
    ).toBe('ab')
  })

  it('falls back to pretty JSON for shapes it does not recognise', () => {
    expect(summarizeToolOutput({ weird: 1 })).toBe('{\n  "weird": 1\n}')
    expect(summarizeToolOutput('plain')).toBe('plain')
    expect(summarizeToolOutput(undefined)).toBe('')
  })
})

describe('applyMessages', () => {
  it('renders reasoning as a thinking row', () => {
    const { lines } = fold([reasoning('Let me check the directory.')])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      kind: 'thinking',
      labelKey: 'thinking',
      text: 'Let me check the directory.',
      streaming: false
    })
    expect(lines[0].id).toBe('reasoning:m1:0')
  })

  it('marks a reasoning row as streaming while the part streams', () => {
    expect(fold([reasoning('partial', 'streaming')]).lines[0].streaming).toBe(true)
  })

  it('renders a tool call as its command, not raw JSON', () => {
    const { lines } = fold([tool('call_1', { command: 'pwd', intent: '确认目录' }, 'input-available')])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ kind: 'tool', labelKey: 'tool', label: 'bash', text: 'pwd', streaming: false })
    expect(lines[0].id).toBe('tool:call_1')
  })

  it('keeps a tool row streaming only while its input streams', () => {
    expect(fold([tool('call_1', { command: 'pwd' }, 'input-streaming')]).lines[0].streaming).toBe(true)
    expect(fold([tool('call_1', { command: 'pwd' }, 'input-available')]).lines[0].streaming).toBe(false)
  })

  it('appends a result row once the tool produced output', () => {
    const { lines } = fold([tool('call_1', { command: 'pwd' }, 'output-available', { output: '/d/work' })])
    expect(lines.map((line) => line.id)).toEqual(['tool:call_1', 'result:call_1'])
    expect(lines[1]).toMatchObject({ kind: 'result', labelKey: 'result', text: '/d/work', streaming: false })
    // Recognised output needs no translation — the body is the text itself.
    expect(lines[1].bodyKey).toBeNull()
  })

  it('flags an empty output with a translatable body key instead of a baked phrase', () => {
    const { lines } = fold([tool('call_1', { command: 'pwd' }, 'output-available', { output: undefined })])
    expect(lines[1].bodyKey).toBe('emptyOutput')
    expect(lines[1].text).toBe('')
  })

  it('renders a failed tool as an error row carrying errorText', () => {
    const { lines } = fold([
      tool('call_1', { command: 'git status' }, 'output-error', { errorText: 'fatal: not a git repository' })
    ])
    expect(lines[1]).toMatchObject({ kind: 'error', labelKey: 'failed', text: 'fatal: not a git repository' })
    expect(lines[1].bodyKey).toBeNull()
  })

  it('falls back to a translatable body key when a failed tool has no errorText', () => {
    const { lines } = fold([tool('call_1', { command: 'git status' }, 'output-error')])
    expect(lines[1].bodyKey).toBe('toolError')
  })

  it('renders a denied tool as an error row', () => {
    const { lines } = fold([tool('call_1', { command: 'rm -rf /' }, 'output-denied')])
    expect(lines[1]).toMatchObject({ kind: 'error', labelKey: 'denied', bodyKey: 'denied', text: '' })
  })

  it('renders an approval request under its own id so the later output does not overwrite it', () => {
    const { lines } = fold([tool('call_1', { command: 'rm -rf /' }, 'approval-requested')])
    expect(lines[1].id).toBe('approval:call_1')
    expect(lines[1]).toMatchObject({ kind: 'error', labelKey: 'approval', bodyKey: 'approval' })
  })

  it('keeps the mixed order the console exists for', () => {
    const { lines } = fold([
      reasoning('First I look around.'),
      tool('call_1', { command: 'pwd' }, 'output-available', { output: '/d/work' }),
      reasoning('Now the manifest.'),
      tool('call_2', { file_path: 'package.json' }, 'output-available', { output: '2.2.2' })
    ])
    expect(lines.map((line) => line.kind)).toEqual(['thinking', 'tool', 'result', 'thinking', 'tool', 'result'])
    expect(lines.map((line) => line.labelKey)).toEqual(['thinking', 'tool', 'result', 'thinking', 'tool', 'result'])
  })

  it('ignores assistant prose — the chat window already renders it', () => {
    const parts = [{ type: 'text', text: 'Here is what I found.' } as unknown as CherryMessagePart]
    expect(fold(parts).lines).toHaveLength(0)
  })

  it('is idempotent: folding the same snapshot twice returns the same state object', () => {
    const parts = [
      reasoning('Thinking.'),
      tool('call_1', { command: 'pwd' }, 'output-available', { output: '/d/work' })
    ]
    const first = fold(parts)
    const second = applyMessages(first, [message('m1', parts)], 9_999)
    // Same reference, not merely deep-equal — this is what keeps React from re-rendering
    // the whole log on every coalesced projection flush.
    expect(second).toBe(first)
  })

  it('updates a growing part in place instead of appending a second row', () => {
    const first = fold([reasoning('Let me')])
    const second = applyMessages(first, [message('m1', [reasoning('Let me check')])], 2_000)
    expect(second.lines).toHaveLength(1)
    expect(second.lines[0].text).toBe('Let me check')
  })

  it('never moves a row timestamp once it exists', () => {
    const first = fold([reasoning('Let me')], 1_000)
    const second = applyMessages(first, [message('m1', [reasoning('Let me check')])], 5_000)
    expect(second.lines[0].at).toBe(1_000)
  })

  it('stamps new rows with the fold time', () => {
    const state = fold([reasoning('First')], 1_000)
    const next = applyMessages(
      state,
      [message('m1', [reasoning('First'), tool('call_1', { command: 'pwd' }, 'input-available')])],
      5_000
    )
    expect(next.lines.map((line) => line.at)).toEqual([1_000, 5_000])
  })

  it('caps a row body at MAX_TRACE_LOG_LINE_CHARS and says how much was cut', () => {
    const long = 'x'.repeat(MAX_TRACE_LOG_LINE_CHARS + 25)
    const { lines } = fold([reasoning(long)])
    expect(lines[0].text.startsWith('x'.repeat(MAX_TRACE_LOG_LINE_CHARS))).toBe(true)
    expect(lines[0].text).toContain('(25 more chars)')
  })

  it('drops the oldest rows past MAX_TRACE_LOG_LINES', () => {
    let state: TraceLogState = EMPTY_TRACE_LOG
    const total = MAX_TRACE_LOG_LINES + 5
    for (let index = 0; index < total; index += 1) {
      state = applyMessages(state, [message(`m${index}`, [reasoning(`step ${index}`)])])
    }
    expect(state.lines).toHaveLength(MAX_TRACE_LOG_LINES)
    // The five oldest went away; the newest is still last.
    expect(state.lines[0].text).toBe('step 5')
    expect(state.lines.at(-1)?.text).toBe(`step ${total - 1}`)
  })

  it('appends a trimmed row to the tail when its id was already dropped', () => {
    // Boundary behaviour worth pinning: `upsert` looks the id up by scanning the kept
    // window only, so a part that reappears after being trimmed is treated as new and
    // lands at the end rather than resurrecting its old position.
    let state: TraceLogState = EMPTY_TRACE_LOG
    for (let index = 0; index < MAX_TRACE_LOG_LINES + 1; index += 1) {
      state = applyMessages(state, [message(`m${index}`, [reasoning(`step ${index}`)])])
    }
    const droppedId = 'reasoning:m0:0'
    expect(state.lines.some((line) => line.id === droppedId)).toBe(false)

    state = applyMessages(state, [message('m0', [reasoning('step 0 again')])])
    expect(state.lines.at(-1)?.id).toBe(droppedId)
    expect(state.lines).toHaveLength(MAX_TRACE_LOG_LINES)
  })
})

describe('settleTraceLog', () => {
  it('closes every streaming row', () => {
    const { lines } = fold([reasoning('partial', 'streaming'), tool('call_1', { command: 'pwd' }, 'input-streaming')])
    expect(lines.every((line) => line.streaming)).toBe(true)
    const settled = settleTraceLog({ lines })
    expect(settled.lines.every((line) => !line.streaming)).toBe(true)
  })

  it('returns the same state when nothing is streaming', () => {
    const state = fold([reasoning('done')])
    expect(settleTraceLog(state)).toBe(state)
  })
})

describe('pushErrorLine', () => {
  it('appends a synthetic error row with a timestamp-derived id', () => {
    const state = pushErrorLine(EMPTY_TRACE_LOG, 'projection attach failed', 1_234)
    expect(state.lines).toHaveLength(1)
    expect(state.lines[0]).toMatchObject({
      id: 'error:1234',
      kind: 'error',
      labelKey: 'error',
      text: 'projection attach failed',
      at: 1_234,
      streaming: false
    })
  })

  it('appends after existing rows', () => {
    const state = pushErrorLine(fold([reasoning('thinking')]), 'boom', 7_000)
    expect(state.lines.map((line) => line.kind)).toEqual(['thinking', 'error'])
  })
})
