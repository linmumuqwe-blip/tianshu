import { describe, expect, it } from 'vitest'

import { runCommandStreaming } from '../miseRunner'

/**
 * These run a real child process (this test binary) instead of mocking spawn: the whole
 * point of the module is turning live pipe output into lines, and a mock that replays a
 * pre-baked string would never catch a buffering bug.
 */
const bin = process.execPath
const base = { cwd: process.cwd(), env: { ...process.env } as Record<string, string>, timeoutMs: 5000 }

describe('runCommandStreaming', () => {
  it('hands every line over as it arrives, in order', async () => {
    const seen: string[] = []
    const result = await runCommandStreaming(
      bin,
      [
        '-e',
        'console.log("one"); setTimeout(() => { console.log("two"); console.log("three") }, 30)'
      ],
      base,
      (line) => seen.push(line)
    )

    expect(seen).toEqual(['one', 'two', 'three'])
    expect(result.stdout.trim().split(/\r?\n/)).toEqual(['one', 'two', 'three'])
    expect(result.stderr).toBe('')
  })

  it('keeps trailing output that never got a newline', async () => {
    const seen: string[] = []
    await runCommandStreaming(bin, ['-e', 'process.stdout.write("no-newline")'], base, (line) => seen.push(line))
    expect(seen).toEqual(['no-newline'])
  })

  it('rejects with the stderr the caller needs to report, on a non-zero exit', async () => {
    type StreamError = Error & { stderr?: string; code?: number; killed?: boolean }
    const failed = (caught: unknown) => caught as StreamError
    const error = await runCommandStreaming(bin, ['-e', 'console.error("boom"); process.exit(3)'], base, () => {}).then(
      () => {
        throw new Error('expected a rejection')
      },
      failed
    )

    expect(error.stderr?.trim()).toBe('boom')
    expect(error.code).toBe(3)
    expect(error.killed).toBe(false)
    expect(error.message).toContain('Command failed')
  })

  it('kills the child when the budget runs out and flags the kill', async () => {
    const error = await runCommandStreaming(
      bin,
      ['-e', 'setTimeout(() => {}, 30000)'],
      { ...base, timeoutMs: 100 },
      () => {}
    ).then(
      () => {
        throw new Error('expected a rejection')
      },
      (caught: unknown) => caught as Error & { killed?: boolean }
    )

    expect(error.killed).toBe(true)
  })

  it('kills the child when the caller aborts', async () => {
    const controller = new AbortController()
    const pending = runCommandStreaming(
      bin,
      ['-e', 'setTimeout(() => {}, 30000)'],
      { ...base, signal: controller.signal },
      () => {}
    )
    setTimeout(() => controller.abort(), 50)

    await expect(pending).rejects.toThrow()
  })
})
