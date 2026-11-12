import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const projectRoot = path.resolve(import.meta.dirname, '../..')

/**
 * Every module that owns an outbound call to an upstream-hosted service. The gate is what
 * makes "this fork never talks to upstream" a property of the build instead of a set of
 * hand-written early returns that the next feature can silently bypass (which is exactly how
 * `fetchStatus()` kept polling after `upload()` had been disabled).
 */
const UPSTREAM_FACING = [
  'src/main/services/sentry.ts',
  'src/renderer/services/sentry.ts',
  'src/main/services/AnalyticsService.ts',
  'src/main/services/AppUpdaterService.ts',
  'src/main/services/diagnostics/CherryDiagnosticUploadClient.ts'
]

describe('private build network gate', () => {
  it('is on for this build', async () => {
    const { PRIVATE_BUILD, isUpstreamNetworkDisabled } = await import('../../src/shared/utils/privateBuild')

    expect(PRIVATE_BUILD).toBe(true)
    expect(isUpstreamNetworkDisabled()).toBe(true)
  })

  it.each(UPSTREAM_FACING)('routes %s through the gate', (file) => {
    const source = readFileSync(path.join(projectRoot, file), 'utf8')

    expect(source).toContain('isUpstreamNetworkDisabled')
  })
})
