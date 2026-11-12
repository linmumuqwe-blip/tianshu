import { PassThrough } from 'node:stream'

import { describe, expect, it, vi } from 'vitest'

import { guardBrokenStdio } from '../stdioGuard'

function epipe(): NodeJS.ErrnoException {
  const error = new Error('write EPIPE') as NodeJS.ErrnoException
  error.code = 'EPIPE'
  return error
}

describe('guardBrokenStdio', () => {
  it('swallows EPIPE from a console stream that lost its reader', () => {
    const stream = new PassThrough()
    const onError = vi.fn()
    guardBrokenStdio([stream], { onError })

    expect(() => stream.emit('error', epipe())).not.toThrow()
    expect(onError).not.toHaveBeenCalled()
  })

  it('reports every other stream error instead of throwing, so the main process stays up', () => {
    const stream = new PassThrough()
    const reported: Array<{ stream: NodeJS.WritableStream; error: NodeJS.ErrnoException }> = []
    guardBrokenStdio([stream], { onError: (target, error) => reported.push({ stream: target, error }) })

    const error = Object.assign(new Error('disk full'), { code: 'ENOSPC' })
    expect(() => stream.emit('error', error)).not.toThrow()
    expect(reported).toEqual([{ stream, error }])
  })

  it('guards both standard streams by default', () => {
    const stdoutError = process.stdout.listenerCount('error')
    const stderrError = process.stderr.listenerCount('error')

    guardBrokenStdio()

    expect(process.stdout.listenerCount('error')).toBeGreaterThan(stdoutError)
    expect(process.stderr.listenerCount('error')).toBeGreaterThan(stderrError)
  })
})
