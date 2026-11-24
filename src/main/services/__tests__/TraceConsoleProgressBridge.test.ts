import { describe, expect, it, vi } from 'vitest'

const reportProgress = vi.fn()

vi.mock('@application', () => ({
  application: { get: () => ({ reportProgress }) }
}))

const { reportTraceProgress, withTraceProgress, isTraceConsoleOpen } = await import('../TraceConsoleProgressBridge')

const base = { id: 'skill:demo', kind: 'install' as const, label: 'demo' }

describe('withTraceProgress', () => {
  it('closes the row it opened, and hands the caller a reporter for the middle', async () => {
    reportProgress.mockClear()
    const result = await withTraceProgress(base, async (report) => {
      report({ detail: 'download', fraction: 0 })
      report({ detail: 'extract', fraction: 0.6 })
      return 'ok'
    })

    expect(result).toBe('ok')
    expect(reportProgress.mock.calls.map(([event]) => event.phase)).toEqual(['start', 'progress', 'progress', 'done'])
    // Every update keeps the caller's identity, so the renderer folds them onto one row.
    for (const [event] of reportProgress.mock.calls) expect(event.id).toBe('skill:demo')
    expect(reportProgress.mock.calls[1][0]).toMatchObject({ phase: 'progress', detail: 'download', fraction: 0 })
    expect(reportProgress.mock.calls[2][0]).toMatchObject({ phase: 'progress', detail: 'extract', fraction: 0.6 })
  })

  it('still closes the row when the operation throws, and rethrows the original error', async () => {
    reportProgress.mockClear()
    const boom = new Error('extract failed')

    await expect(
      withTraceProgress(base, async (report) => {
        report({ detail: 'extract', fraction: 0.5 })
        throw boom
      })
    ).rejects.toBe(boom)

    expect(reportProgress.mock.calls.map(([event]) => event.phase)).toEqual(['start', 'progress', 'error'])
    expect(reportProgress.mock.calls[2][0]).toMatchObject({ phase: 'error', detail: 'extract failed' })
  })

  it('leaves flows that cannot measure themselves with an honest start/end pair', async () => {
    reportProgress.mockClear()
    await withTraceProgress(base, async () => undefined)
    expect(reportProgress.mock.calls.map(([event]) => event.phase)).toEqual(['start', 'done'])
  })
})

describe('progress bridge without a service graph', () => {
  it('swallows a missing console service instead of failing the producer', () => {
    expect(() => reportTraceProgress({ ...base, phase: 'start' })).not.toThrow()
    expect(isTraceConsoleOpen()).toBe(false)
  })
})
